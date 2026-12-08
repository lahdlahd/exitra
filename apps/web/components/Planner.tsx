"use client";
import { useMemo, useState } from "react";
import { product } from "@exitra/engine";
import { dur, usd } from "@/lib/format";
import { CreateMarket } from "./CreateMarket";

type Mode = "new" | "existing";

interface ExistingMarket {
  name: string;
  price: number | null; // null: the pool is empty (no liquidity, so no price)
  lZeroUsd: number;
  secsLeft: number;
}

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

export function Planner({ network, readOnly }: { network: string; readOnly: boolean }) {
  const [mode, setMode] = useState<Mode>("new");
  const [position, setPosition] = useState("50");
  const [limitPct, setLimitPct] = useState("10");
  const [windowH, setWindowH] = useState("6");
  const [lengthH, setLengthH] = useState("24");
  const [price, setPrice] = useState("0.5");
  const [band, setBand] = useState(false);
  const [bandLo, setBandLo] = useState("0.3");
  const [bandHi, setBandHi] = useState("0.7");
  const [addr, setAddr] = useState("");
  const [existing, setExisting] = useState<ExistingMarket | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoadErr(null);
    setExisting(null);
    setLoading(true);
    try {
      const r = await fetch(`/api/report/${encodeURIComponent(addr.trim())}?network=${network}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.message ?? "Could not read that market.");
      setExisting({ name: j.name, price: j.report.price, lZeroUsd: j.report.lZeroUsd, secsLeft: j.report.secsLeft });
    } catch (e) {
      setLoadErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const out = useMemo(() => {
    try {
      const positionUsd = num(position);
      const limit = num(limitPct) / 100;
      const windowSecs = num(windowH) * 3600;
      if (!(positionUsd > 0)) throw new Error("Enter a position size above $0.");
      if (!(limit > 0.02)) throw new Error("The maximum exit loss must be above 2%: the swap fee alone is 2%.");
      if (limit >= 0.95) throw new Error("Choose a maximum exit loss below 95%.");
      if (!(windowSecs >= 0)) throw new Error("Enter a window of 0 hours or more.");
      let priceBand: [number, number] | undefined;
      if (band) {
        const lo = num(bandLo);
        const hi = num(bandHi);
        if (!(lo >= 0.02 && hi <= 0.98 && lo <= hi)) throw new Error("Price range must satisfy 0.02 ≤ low ≤ high ≤ 0.98.");
        priceBand = [lo, hi];
      }
      if (mode === "existing") {
        if (!existing) return { error: null as string | null, res: null, note: "Load a market to see its top-up." };
        if (existing.price === null) throw new Error("No liquidity: nothing can be exited. This market's pool is empty, so it has no price to plan a top-up from.");
        const res = product.plan({ positionUsd, limit, windowSecs, marketSecs: existing.secsLeft, seedPrice: existing.price, priceBand, existingLZeroUsd: existing.lZeroUsd });
        return { error: null, res, note: null };
      }
      const P = num(price);
      const marketSecs = num(lengthH) * 3600;
      if (!(P >= 0.02 && P <= 0.98)) throw new Error("Seed price must be between 0.02 and 0.98.");
      if (!(marketSecs > 0)) throw new Error("Enter a market length above 0 hours.");
      const res = product.plan({ positionUsd, limit, windowSecs, marketSecs, seedPrice: P, priceBand });
      return { error: null, res, note: null };
    } catch (e) {
      return { error: (e as Error).message, res: null, note: null };
    }
  }, [mode, position, limitPct, windowH, lengthH, price, band, bandLo, bandHi, existing]);

  const cmd = useMemo(() => {
    if (mode !== "new" || !out.res) return null;
    const parts = [`npx tsx scripts/seed-market.ts --name "My market" --hours ${num(lengthH)} --position ${num(position)} --limit ${num(limitPct) / 100} --window-hours ${num(windowH)} --price ${num(price)}`];
    if (band) parts.push(`--band ${num(bandLo)}-${num(bandHi)}`);
    return parts.join(" ");
  }, [mode, out.res, lengthH, position, limitPct, windowH, price, band, bandLo, bandHi]);

  const bandSelect = (
    <label>Expected price range
      <select value={band ? "band" : "none"} onChange={(e) => setBand(e.target.value === "band")}>
        <option value="none">{mode === "new" ? "Stays at seed price" : "Stays at the current price"}</option>
        <option value="band">A range…</option>
      </select>
    </label>
  );

  return (
    <>
      <form className="grid g2" onSubmit={(e) => e.preventDefault()}>
        <section className="card" aria-labelledby="setup">
          <h3 className="group-title" id="setup">Market Setup</h3>
          <div className="seg" role="tablist" aria-label="New or existing market" style={{ marginBottom: 14 }}>
            <button className={mode === "new" ? "on" : ""} onClick={() => setMode("new")} type="button" role="tab" aria-selected={mode === "new"}>New market</button>
            <button className={mode === "existing" ? "on" : ""} onClick={() => setMode("existing")} type="button" role="tab" aria-selected={mode === "existing"}>Existing market</button>
          </div>
          <div className="row" style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            {mode === "new" ? (
              <>
                <label>Market length (h)<input inputMode="decimal" value={lengthH} onChange={(e) => setLengthH(e.target.value)} /></label>
                <label>Seed price (YES)<input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
              </>
            ) : (
              <label style={{ gridColumn: "1 / -1" }}>Market address ({network})
                <span style={{ display: "flex", gap: 8 }}>
                  <input style={{ flex: 1, minWidth: 0 }} value={addr} onChange={(e) => setAddr(e.target.value)} spellCheck={false} placeholder="Paste a market address" />
                  <button type="button" onClick={load} disabled={loading || !addr.trim()}>{loading ? "Reading…" : "Load"}</button>
                </span>
              </label>
            )}
            <div style={{ gridColumn: "1 / -1" }}>{bandSelect}</div>
            {band && (
              <>
                <label>Range low<input inputMode="decimal" value={bandLo} onChange={(e) => setBandLo(e.target.value)} /></label>
                <label>Range high<input inputMode="decimal" value={bandHi} onChange={(e) => setBandHi(e.target.value)} /></label>
              </>
            )}
          </div>
          {mode === "existing" && loadErr && <p className="unmet" style={{ marginTop: 12 }}>{loadErr}</p>}
          {mode === "existing" && existing && (
            <p className="muted" style={{ marginTop: 12 }}>
              {existing.name} · price {existing.price === null ? "none (empty pool)" : existing.price.toFixed(3)} · L₀ {usd(existing.lZeroUsd)} · {dur(existing.secsLeft)} left <span className="badge exact">exact</span>
            </p>
          )}
        </section>
        <section className="card" aria-labelledby="safety">
          <h3 className="group-title" id="safety">Exit Safety Requirements</h3>
          <div style={{ display: "grid", gap: 12 }}>
            <label>Target position (USD)<input inputMode="decimal" value={position} onChange={(e) => setPosition(e.target.value)} /></label>
            <label>Max exit loss (%)<input inputMode="decimal" value={limitPct} onChange={(e) => setLimitPct(e.target.value)} /></label>
            <label>Stay exitable until (h before close)<input inputMode="decimal" value={windowH} onChange={(e) => setWindowH(e.target.value)} /></label>
          </div>
        </section>
      </form>

      {out.error && <div className="card err" style={{ marginTop: 14 }}>{out.error}</div>}
      {out.note && !out.error && <div className="card muted" style={{ marginTop: 14 }}>{out.note}</div>}

      {out.res && (
        <>
          <div className="card result-card" style={{ marginTop: 14 }} aria-live="polite">
            <h3 className="group-title">Recommendation</h3>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span className="badge scenario">scenario</span>
              <span className="muted">{mode === "existing" ? (out.res.alreadyMet ? "Already enough liquidity" : "Top-up needed") : "Minimum seed"}</span>
            </div>
            <div className="big" style={{ margin: "10px 0" }}>{out.res.alreadyMet ? "$0" : product.usdUp(out.res.depositUsd)}</div>
            <p>{out.res.sentence}</p>
            <p className="muted">
              {out.res.bindingSide === "both" ? (
                <>Binding case: <b style={{ color: "var(--text)" }}>both sides equally</b> at price {out.res.bindingPrice.toFixed(3)}.</>
              ) : (
                <>Binding case: <b style={{ color: "var(--text)" }}>{out.res.bindingSide.toUpperCase()}</b> at price {out.res.bindingPrice.toFixed(3)}. The cheap side of a lopsided market is the one that traps.</>
              )}
            </p>
            <div className="facts" style={{ marginBottom: 0 }}>
              <div><div className="k">Target position</div><div className="v">{usd(num(position))}</div></div>
              <div><div className="k">Max exit loss</div><div className="v">{num(limitPct)}%</div></div>
              <div><div className="k">Exit window</div><div className="v">until {num(windowH)} h before close</div></div>
              <div><div className="k">Binding case</div><div className="v">{out.res.bindingSide === "both" ? "YES = NO" : out.res.bindingSide.toUpperCase()}</div></div>
              {mode === "existing" && existing && (
                <>
                  <div><div className="k">Current liquidity L₀ <span className="badge exact">exact</span></div><div className="v">{usd(existing.lZeroUsd)}</div></div>
                  <div><div className="k">Additional liquidity required</div><div className="v">{out.res.alreadyMet ? "$0" : product.usdUp(out.res.depositUsd)}</div></div>
                </>
              )}
            </div>
          </div>

          {mode === "new" && (
            <>
              <h2>Seed by market length and window <span className="badge scenario" style={{ marginLeft: 8 }}>scenario</span></h2>
              <div className="card scroll">
                <table>
                  <thead><tr><th>Market length</th><th>Window 1 h</th><th>Window 6 h</th><th>Window 24 h</th></tr></thead>
                  <tbody>
                    {[24, 72, 168].map((mh) => (
                      <tr key={mh}>
                        <td>{mh} h</td>
                        {[1, 6, 24].map((wh) => {
                          const c = out.res!.table.find((t) => t.marketHours === mh && t.windowHours === wh)!;
                          return <td key={wh} className="num scn">{c.depositUsd === null ? "n/a" : usd(c.depositUsd)}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ marginTop: 10 }}>
                Same position, loss limit and price range as above. Longer markets need much more capital for the same late-exit guarantee.
              </p>
            </>
          )}

          <h2>Assumptions</h2>
          <ul className="plain">{out.res.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>

          {cmd && (
            <>
              <h2 id="create">Create it on devnet</h2>
              {readOnly ? (
                <p className="muted">Mainnet is read-only in this app: it plans and reports, and never builds a transaction.</p>
              ) : (
                <>
                  <p className="muted">One transaction creates the market, deposits the seed above, and records the plan in a Memo next to the deposit.</p>
                  <CreateMarket
                    network={network}
                    hours={num(lengthH)}
                    positionUsd={num(position)}
                    limit={num(limitPct) / 100}
                    windowHours={num(windowH)}
                    seedPrice={num(price)}
                    band={band ? [num(bandLo), num(bandHi)] : undefined}
                  />
                  <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>Or from a terminal: <code>{cmd}</code></p>
                </>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
