import type { Metadata } from "next";
import Link from "next/link";
import { TitleWithHelp } from "@/components/Help";
import { MarketHelp } from "@/components/MarketHelp";
import { ReadError, buildReport, targetFromParams, type ReportPayload } from "@/lib/chain-read";
import { headline, ogQuery } from "@/lib/headline";
import { explorerAddress, networkConfig, parseNetwork } from "@/lib/network";
import { dur, iso, pct, short, usd } from "@/lib/format";
import { product } from "@exitra/engine";

export const dynamic = "force-dynamic";

type SP = { network?: string; position?: string; limit?: string; window?: string };
type Props = { params: Promise<{ market: string }>; searchParams: Promise<SP> };

async function load(market: string, sp: SP) {
  const cfg = networkConfig(parseNetwork(sp.network));
  try {
    return { cfg, data: await buildReport(cfg, market, targetFromParams(sp)), error: null as ReadError | null };
  } catch (e) {
    if (e instanceof ReadError) return { cfg, data: null as ReportPayload | null, error: e };
    return { cfg, data: null as ReportPayload | null, error: new ReadError("rpc", `Could not compute this page: ${(e as Error).message}`) };
  }
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ market }, sp] = await Promise.all([params, searchParams]);
  const { data } = await load(market, sp);
  if (!data) return { title: "Market risk report" };
  const line = headline(data);
  const image = { url: `/api/og/${market}?${ogQuery(sp)}`, width: 1200, height: 630, alt: `${data.name}: ${line}` };
  return {
    title: `${data.name} — exit risk report`,
    description: `${line} Computed from ${data.network} chain state at slot ${data.slot}.`,
    openGraph: { title: `${data.name} — exit risk report`, description: line, type: "website", images: [image] },
    twitter: { card: "summary_large_image", title: `${data.name} — exit risk report`, description: line, images: [image.url] },
  };
}

const Basis = ({ b }: { b: "exact" | "scenario" }) => <span className={`badge ${b}`}>{b}</span>;

export default async function MarketReport({ params, searchParams }: Props) {
  const [{ market }, sp] = await Promise.all([params, searchParams]);
  const { cfg, data, error } = await load(market, sp);

  if (!data) {
    return (
      <>
        <h1>Market risk report</h1>
        <div className="card err">
          <p style={{ margin: 0 }}>{error!.message}</p>
          {error!.code === "not-configured" && (
            <p className="muted" style={{ margin: "10px 0 0" }}>Mainnet reads need an RPC endpoint in the server environment. Nothing is hard-coded.</p>
          )}
        </div>
        <p className="muted" style={{ marginTop: 14 }}>
          <Link href={`/check?network=${cfg.network}`}>Check another market</Link>
        </p>
      </>
    );
  }

  const r = data.report;
  const points = ["now", "24 h before close", "6 h before close", "1 h before close"];
  const limits = [0.05, 0.1, 0.2];
  const cell = (limit: number, point: string) => r.cells.find((c) => c.limit === limit && c.point === point)!;

  return (
    <>
      <p className="eyebrow"><Link href={`/reports?network=${cfg.network}`}>Risk Reports</Link> / market · <Link href={`/reports?network=${cfg.network}`}>choose another</Link></p>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
        <span className="badge">{cfg.label}</span>
        <a className="stamp" href={explorerAddress(cfg, data.address)} target="_blank" rel="noreferrer">{short(data.address)} ↗</a>
      </div>
      <TitleWithHelp title={data.name} label="Market risk report"><MarketHelp /></TitleWithHelp>
      {!cfg.readOnly && (
        <p style={{ margin: "4px 0 10px" }}>
          {/* a plain <a>: a client-side <Link> drops the #trade hash on this navigation */}
          <a href={`/m/${data.address}/position?network=${cfg.network}${sp.position ? `&usd=${encodeURIComponent(sp.position)}` : ""}${sp.limit ? `&limit=${encodeURIComponent(sp.limit)}` : ""}${sp.window ? `&window=${encodeURIComponent(sp.window)}` : ""}#trade`} className="btn">Trade →</a>
        </p>
      )}
      <p className="stamp">
        Computed from chain state · slot {data.slot.toLocaleString("en-US")} · chain time {iso(data.chainTime)} · read {data.fetchedAt.replace(/\.\d+Z$/, "Z")}
      </p>

      {r.noLiquidity && (
        <div className="card err" style={{ marginTop: 18 }}>
          <p style={{ margin: 0, fontSize: 20 }}><b>{product.NO_LIQUIDITY_MESSAGE}</b></p>
          <p className="muted" style={{ margin: "8px 0 0" }}>
            This market&apos;s pool is empty (no liquidity on chain), so any sell returns nothing and it has no price. It becomes exitable
            once an LP deposits. <Basis b="exact" />
          </p>
        </div>
      )}

      <div className="grid g4" style={{ marginTop: 18 }}>
        <div className="card stat"><div className="k">YES price</div><div className="v">{r.price === null ? "none" : r.price.toFixed(4)}</div><Basis b="exact" /></div>
        <div className="card stat"><div className="k">Pool value now</div><div className="v">{usd(r.poolValueUsdNow)}</div><Basis b="exact" /></div>
        <div className="card stat"><div className="k">Time to close</div><div className="v">{dur(r.secsLeft)}</div><Basis b="exact" /></div>
        <div className="card stat"><div className="k">Liquidity L₀ (USD units)</div><div className="v">{r.lZeroUsd.toPrecision(4)}</div><Basis b="exact" /></div>
      </div>

      <h2>Do common targets hold?</h2>
      <div className="grid g2">
        {r.targets.map((t) => (
          <div className={`card alert ${t.met ? "good" : "bad"}`} key={`${t.positionUsd}-${t.limit}-${t.windowSecs}`}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <b>${t.positionUsd.toLocaleString("en-US")} at ≤{pct(t.limit, 0)} loss, until {t.windowSecs / 3600} h before close</b>
              <Basis b="scenario" />
            </div>
            <p className={t.met ? "met" : "unmet"} style={{ margin: "10px 0 4px", fontSize: 20 }}>
              {t.met ? "Met" : t.windowPastClose ? "Window reaches past the close" : r.noLiquidity ? "No liquidity" : `Needs ${product.usdUp(t.topUpUsd ?? 0)} more`}
            </p>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              {t.exitableUntilTs === null
                ? "Exitable at this limit until the close."
                : t.exitableUntilTs <= data.chainTime
                  ? "Not exitable at this loss limit even now."
                  : `Exitable at this limit until ${iso(t.exitableUntilTs)} (${dur(data.endTs - t.exitableUntilTs)} before close).`}
            </p>
          </div>
        ))}
      </div>

      <h2>Largest position that can exit</h2>
      <div className="card scroll">
        <table>
          <thead>
            <tr><th>Max exit loss</th>{points.map((p) => <th key={p}>{p}</th>)}</tr>
          </thead>
          <tbody>
            {limits.map((l) => (
              <tr key={l}>
                <td>≤{pct(l, 0)}</td>
                {points.map((p) => {
                  const c = cell(l, p);
                  return (
                    <td key={p} className={`num ${c.basis === "exact" ? "exa" : "scn"}`} title={c.minUsd === null ? "" : `YES side ${usd(c.yesUsd)} · NO side ${usd(c.noUsd)}`}>
                      {c.minUsd === null ? "—" : usd(c.minUsd)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ marginTop: 10, fontSize: 14 }}>
        <span className="badge exact">exact</span> column: from the pool as it is now. <span className="badge scenario">scenario</span> columns: the same pool as its
        liquidity shrinks toward the close, with no LP withdrawals and an unchanged price. Each cell is the smaller of the YES and NO sides (hover for both).
        Fee included. — means that point is already past.
      </p>

      <h2>Liquidity providers</h2>
      <div className="card">
        {!data.lpAvailable ? (
          <p className="muted" style={{ margin: 0 }}>LP positions need an RPC that allows program-account queries; this one does not, so LP concentration is not shown.</p>
        ) : r.largestLp ? (
          <>
            <p style={{ margin: 0 }}>
              Largest LP holds <b>{pct(r.largestLp.share, 1)}</b> of the pool ({short(r.largestLp.owner)}) <Basis b="exact" />
            </p>
            <p className="muted" style={{ margin: "8px 0 0" }}>
              If they withdraw, the first target above stops being exitable{" "}
              {r.largestLp.clockShiftSecs === null ? "at no earlier time." : r.largestLp.clockShiftSecs >= 0 ? `${dur(r.largestLp.clockShiftSecs)} earlier.` : "later."} <Basis b="scenario" />
            </p>
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>No LP positions found.</p>
        )}
      </div>

      <h2>Assumptions</h2>
      <ul className="plain">{r.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
      <p className="muted" style={{ marginTop: 18, fontSize: 13 }}>
        The PREDICT pm-AMM program is unaudited and has a single-key upgrade authority; markets are resolved manually by their creator. EXITRA is unaudited too. This page is informational, not advice.
      </p>
      <p style={{ marginTop: 16 }}>
        <Link href={`/m/${data.address}/position?network=${cfg.network}`}>Exit Clock for your position →</Link>
        {" · "}
        <Link href={`/plan?network=${cfg.network}`}>Plan a top-up →</Link>
      </p>
    </>
  );
}
