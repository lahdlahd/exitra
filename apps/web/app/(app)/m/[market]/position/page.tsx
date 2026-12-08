import type { Metadata } from "next";
import Link from "next/link";
import { ReadError, buildPosition, positionFromParams, type PositionPayload } from "@/lib/chain-read";
import { explorerAddress, networkConfig, parseNetwork } from "@/lib/network";
import { dur, iso, pct, short, usd } from "@/lib/format";
import ClockChart, { type ChartSeries } from "@/components/ClockChart";
import { TradePanel } from "@/components/TradePanel";
import { TitleWithHelp } from "@/components/Help";
import { MarketHelp } from "@/components/MarketHelp";
import type { ClockResult } from "@exitra/engine";

export const dynamic = "force-dynamic";

type SP = Record<string, string | undefined>;
type Props = { params: Promise<{ market: string }>; searchParams: Promise<SP> };

export const metadata: Metadata = { title: "Exit Clock" };

const Basis = ({ b }: { b: "exact" | "scenario" }) => <span className={`badge ${b}`}>{b}</span>;

async function load(market: string, sp: SP) {
  const cfg = networkConfig(parseNetwork(sp.network));
  const p = positionFromParams(sp);
  try {
    return { cfg, p, data: await buildPosition(cfg, market, p), error: null as ReadError | null };
  } catch (e) {
    if (e instanceof ReadError) return { cfg, p, data: null as PositionPayload | null, error: e };
    return { cfg, p, data: null as PositionPayload | null, error: new ReadError("rpc", `Could not compute this page: ${(e as Error).message}`) };
  }
}

function crossingText(r: ClockResult, now: number, limit: number): string {
  if (r.crossingSecsBeforeClose === null) return `Exitable at ≤${pct(limit, 0)} until the close.`;
  if (r.crossingSecsBeforeClose >= r.secsLeft) return `Not exitable at ≤${pct(limit, 0)} even now.`;
  return `Stops being exitable at ≤${pct(limit, 0)} in ${dur(r.crossingTs! - now)} (${iso(r.crossingTs!)}, ${dur(r.crossingSecsBeforeClose)} before close).`;
}

export default async function PositionClock({ params, searchParams }: Props) {
  const [{ market }, sp] = await Promise.all([params, searchParams]);
  const { cfg, p, data, error } = await load(market, sp);
  const net = `network=${cfg.network}`;

  const form = (
    <form className="row card" method="get" style={{ marginTop: 18 }}>
      <input type="hidden" name="network" value={cfg.network} />
      <label>Side<select name="side" defaultValue={p.side}><option value="yes">YES</option><option value="no">NO</option></select></label>
      <label>Tokens held<input name="tokens" inputMode="decimal" defaultValue={p.tokens ?? ""} placeholder={data ? data.tokens.toFixed(2) : "e.g. 200"} /></label>
      <label>…or position in USD<input name="usd" inputMode="decimal" defaultValue={p.tokens === null ? (p.usd ?? "") : ""} /></label>
      <label>Max exit loss %<input name="limitPct" inputMode="decimal" defaultValue={+(p.limit * 100).toFixed(2)} /></label>
      <label>Must stay exitable until (h before close)<input name="window" inputMode="decimal" defaultValue={p.windowSecs / 3600} /></label>
      <label>What-if: % of liquidity withdraws<input name="withdraw" inputMode="decimal" defaultValue={p.withdrawPct} /></label>
      <label>What-if: sell first, USD<input name="trade" inputMode="decimal" defaultValue={p.tradeUsd} /></label>
      <label>&nbsp;<button type="submit">Update clock</button></label>
    </form>
  );

  if (!data) {
    return (
      <>
        <h1>Exit Clock</h1>
        <div className="card err"><p style={{ margin: 0 }}>{error!.message}</p></div>
        <p className="muted" style={{ marginTop: 14 }}><Link href={`/clock?${net}`}>Choose another market</Link></p>
      </>
    );
  }

  const b = data.base;
  const L = p.limit;
  const series: ChartSeries[] = [b, ...data.whatIfs]
    .filter((r) => r.curve.length > 0)
    .map((r, i) => ({
      key: String(i),
      name: r.scenario.kind === "none" ? "As the pool is now" : r.scenario.kind === "trade" ? `Sell of $${p.tradeUsd} lands first` : r.scenario.label.startsWith("the largest") ? "Largest LP leaves" : `${p.withdrawPct}% withdraws`,
      points: r.curve.map((c) => ({ s: c.secsBeforeClose, h: c.haircut })),
      crossingS: r.crossingSecsBeforeClose !== null && r.crossingSecsBeforeClose < r.secsLeft ? r.crossingSecsBeforeClose : null,
    }));
  const unsafeNow = b.crossingSecsBeforeClose !== null && b.crossingSecsBeforeClose >= b.secsLeft;
  const S = p.side.toUpperCase();

  return (
    <>
      <p className="eyebrow"><Link href={`/clock?${net}`}>Exit Clock</Link> / market · <Link href={`/clock?${net}`}>choose another</Link></p>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
        <span className="badge">{cfg.label}</span>
        <a className="stamp" href={explorerAddress(cfg, data.address)} target="_blank" rel="noreferrer">{short(data.address)} ↗</a>
      </div>
      <TitleWithHelp title={<>Exit Clock · {data.name}</>} label="Exit Clock"><MarketHelp /></TitleWithHelp>
      {!cfg.readOnly && <p style={{ margin: "4px 0 10px" }}><a href="#trade" className="btn">Trade ↓</a></p>}
      <p className="stamp">
        {data.tokens.toLocaleString("en-US", { maximumFractionDigits: 6 })} {S} · slot {data.slot.toLocaleString("en-US")} · chain time {iso(data.chainTime)} · read {data.fetchedAt.replace(/\.\d+Z$/, "Z")}
      </p>

      <div className={`card alert ${unsafeNow ? "bad" : ""}`} style={{ marginTop: 18 }}>
        <p style={{ margin: 0, fontSize: 20 }}>{crossingText(b, data.chainTime, L)}</p>
        <p className="muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
          <Basis b="scenario" /> Assumes no LP withdrawals, no other trades and an unchanged price from here to the close. Recomputed from chain state on every load.
        </p>
      </div>

      <div className="grid g4" style={{ marginTop: 14 }}>
        <div className="card stat"><div className="k">Value at today&apos;s price</div><div className="v">{usd(b.markUsd)}</div><Basis b="exact" /></div>
        <div className="card stat">
          <div className="k">Sell everything now</div>
          <div className="v">{b.exitNowUsd === null ? "refused" : usd(b.exitNowUsd)}</div>
          <Basis b="exact" />
        </div>
        <div className="card stat"><div className="k">Exit loss now</div><div className="v">{b.haircutNow === null ? "n/a" : pct(b.haircutNow, 2)}</div><Basis b="exact" /></div>
        <div className="card stat"><div className="k">Time to close</div><div className="v">{dur(b.secsLeft)}</div><Basis b="exact" /></div>
      </div>
      {b.exitNowError && <p className="unmet" style={{ marginTop: 8 }}>The program would refuse this sell now: {b.exitNowError}.</p>}

      <h2>Exit loss over the time left</h2>
      <ClockChart series={series} secsLeft={b.secsLeft} limit={L} />
      <p className="muted" style={{ marginTop: 8, fontSize: 14 }}>
        <Basis b="scenario" /> Every line is a scenario: the pool shrinks on its fixed schedule (L_eff = L₀·√time left) with nothing else changing after the what-if. Dots mark where each line
        crosses your {pct(L, 0)} limit. Loss is measured against your position&apos;s value at today&apos;s price; the 2% fee is included.
      </p>

      <h2>What-ifs</h2>
      <div className="card scroll">
        <table>
          <thead>
            <tr><th>Scenario</th><th>Sell now pays</th><th>Loss now</th><th>Crosses {pct(L, 0)}</th><th>vs as-is</th></tr>
          </thead>
          <tbody>
            {[b, ...data.whatIfs].map((r, i) => {
              const shift = r.crossingSecsBeforeClose === null || b.crossingSecsBeforeClose === null ? null : r.crossingSecsBeforeClose - b.crossingSecsBeforeClose;
              return (
                <tr key={i}>
                  <td style={{ maxWidth: 360 }}>
                    {r.scenario.kind === "none" ? "As the pool is now" : r.scenario.label[0].toUpperCase() + r.scenario.label.slice(1)} <Basis b={r.basisNow} />
                  </td>
                  <td className="num">{r.exitNowUsd === null ? <span className="unmet">{r.exitNowError}</span> : usd(r.exitNowUsd)}</td>
                  <td className="num">{r.haircutNow === null ? "—" : pct(r.haircutNow, 2)}</td>
                  <td className="num scn">
                    {r.curve.length === 0 ? "—" : r.crossingSecsBeforeClose === null ? "never" : r.crossingSecsBeforeClose >= r.secsLeft ? "already" : `${dur(r.crossingSecsBeforeClose)} before close`}
                  </td>
                  <td className="num scn">{i === 0 ? "" : shift === null ? "—" : shift > 60 ? `${dur(shift)} earlier` : shift < -60 ? `${dur(-shift)} later` : "same"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!data.lpAvailable && <p className="muted" style={{ marginTop: 8, fontSize: 14 }}>This RPC blocks program-account queries, so the largest-LP what-if is not shown.</p>}

      <h2>Exit check (what the guard enforces)</h2>
      <div className={`card ${data.check.ok ? "" : "alert bad"}`}>
        <p style={{ margin: 0 }}>
          Still exitable at ≤{pct(L, 0)} {p.windowSecs / 3600} h before close?{" "}
          <b className={data.check.ok ? "met" : "unmet"}>
            {data.check.ok ? "Yes" : data.check.reason === "window-past-expiry" ? "No: the window reaches past the close" : "No"}
          </b>{" "}
          <Basis b="scenario" />
        </p>
        {data.check.haircutAtWindow !== null && (
          <p className="muted" style={{ margin: "6px 0 0" }}>Loss at that point: {pct(data.check.haircutAtWindow, 2)} (same assumptions as the curve).</p>
        )}
      </div>

      {!cfg.readOnly && (
        <section id="trade">
          <h2>Trade on devnet</h2>
          <TradePanel network={cfg.network} market={data.address} side={p.side} limit={L} />
        </section>
      )}

      <h2>Change the position or the what-ifs</h2>
      {form}

      <h2>Assumptions</h2>
      <ul className="plain">{b.assumptions.map((a) => <li key={a}>{a}</li>)}<li>What-if trades and withdrawals replay the program&apos;s own swap and withdraw maths on today&apos;s state.</li></ul>
      <p className="muted" style={{ marginTop: 18, fontSize: 13 }}>
        The PREDICT pm-AMM program is unaudited and has a single-key upgrade authority; markets are resolved manually by their creator. EXITRA is unaudited too. This page is informational, not advice.
      </p>
      <p style={{ marginTop: 16 }}><Link href={`/m/${data.address}?${net}`}>← Market risk report</Link></p>
    </>
  );
}
