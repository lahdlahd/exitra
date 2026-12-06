/**
 * @exitra/widget: drop-in React components for apps on PREDICT pm-AMM markets.
 *
 *   <ExitClock market side tokensRaw limit />   a position's exit clock: exit value now (exact), haircut to the close
 *                                               and when it crosses your limit (scenario). Reads the chain directly.
 *   <RiskBadge market />                        a one-line market badge from EXITRA's report API, linking to the report.
 *
 * All numbers come from @exitra/sdk (deterministic code, the same the EXITRA app runs). Each component labels what is
 * exact (chain state at the stamped time) and what is a scenario (no LP withdrawals, no other trades, same price).
 */
import { useEffect, useMemo, useState } from "react";
import { Connection } from "@solana/web3.js";
import { exitClock, fetchMarket, type ClockResult, type MarketSnapshot, type Side } from "@exitra/sdk";

export const EXITRA_APP = "https://exitra-lahds-projects.vercel.app";
const DEVNET_RPC = "https://api.devnet.solana.com";

// ---------------------------------------------------------------- formatting

export function dur(secs: number): string {
  const s = Math.max(0, Math.round(secs / 60) * 60);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} m`;
  return `${m} m`;
}
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const usd = (x: number) => (Math.abs(x) >= 1000 ? `$${Math.round(x).toLocaleString("en-US")}` : `$${x.toFixed(2)}`);
const lim = (l: number) => `≤${+(l * 100).toFixed(2)}%`;

// ---------------------------------------------------------------- ExitClock

export interface ClockSummary {
  /** one sentence a trader can act on */
  headline: string;
  /** exit value now, or why there is none */
  now: string;
  /** "exact" for the now figure; the crossing is always a scenario */
  status: "ok" | "over" | "no-exit";
}

/** The words <ExitClock/> shows, from an exit-clock result. */
export function clockSummary(c: ClockResult, limit: number): ClockSummary {
  if (c.haircutNow === null || c.exitNowUsd === null) {
    return { status: "no-exit", headline: "This position can't be sold right now: the pm-AMM would refuse the sell.", now: `Exit now: none (${c.exitNowError ?? "refused"})` };
  }
  const now = `Exit now: ${usd(c.exitNowUsd)} for a ${usd(c.markUsd)} position (${pct(c.haircutNow)} loss)`;
  if (c.crossingSecsBeforeClose !== null && c.crossingSecsBeforeClose >= c.secsLeft) {
    return { status: "over", headline: `Not exitable at ${lim(limit)} loss even now.`, now };
  }
  if (c.crossingSecsBeforeClose === null) return { status: "ok", headline: `Exitable at ${lim(limit)} loss until the close.`, now };
  return { status: "ok", headline: `Exitable at ${lim(limit)} loss until ${dur(c.crossingSecsBeforeClose)} before close.`, now };
}

export interface ExitClockProps {
  market: string;
  side: Side;
  /** position size in raw 6-decimal token units (1 token = 1000000) */
  tokensRaw: bigint | string;
  /** maximum exit loss, e.g. 0.1 (default) */
  limit?: number;
  /** RPC to read the market from (default: public devnet) */
  rpcUrl?: string;
  /** a market snapshot you already hold (skips the RPC read; also used for server rendering and tests) */
  snapshot?: MarketSnapshot;
  /** link target for "full report" (default: the EXITRA app); pass null to hide the link */
  reportBase?: string | null;
  network?: "devnet" | "mainnet";
  className?: string;
}

export function ExitClock(p: ExitClockProps) {
  const limit = p.limit ?? 0.1;
  const [snap, setSnap] = useState<MarketSnapshot | null>(p.snapshot ?? null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (p.snapshot) return;
    let live = true;
    fetchMarket(new Connection(p.rpcUrl ?? DEVNET_RPC, "confirmed"), p.market)
      .then((s) => live && setSnap(s))
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [p.market, p.rpcUrl, p.snapshot]);
  const result = useMemo(() => {
    if (!snap) return null;
    try {
      return { c: exitClock(snap, { side: p.side, tokensRaw: BigInt(p.tokensRaw), limit }) };
    } catch (e) {
      return { e: (e as Error).message };
    }
  }, [snap, p.side, p.tokensRaw, limit]);

  const box: React.CSSProperties = { font: "14px/1.45 system-ui, sans-serif", border: "1px solid rgba(127,127,127,.35)", borderRadius: 10, padding: 14, maxWidth: 420 };
  if (err) return <div className={p.className} style={box} role="status">Exit clock unavailable: {err}</div>;
  if (!result) return <div className={p.className} style={box} role="status">Reading the market…</div>;
  if ("e" in result) return <div className={p.className} style={box} role="status">Exit clock unavailable: {result.e}</div>;
  const c = result.c!;
  const s = clockSummary(c, limit);
  const net = p.network ?? "devnet";
  const report = p.reportBase === null ? null : `${p.reportBase ?? EXITRA_APP}/m/${p.market}?network=${net}&limit=${limit}`;
  return (
    <div className={p.className} style={box} data-exitra="exit-clock">
      <div style={{ fontWeight: 600, color: s.status === "ok" ? undefined : "#c0392b" }}>{s.headline}</div>
      <div style={{ opacity: 0.8, fontSize: 13 }}>
        {s.now} <Tag kind="exact" />
      </div>
      <Chart c={c} limit={limit} label={s.headline} />
      <div style={{ opacity: 0.7, fontSize: 12 }}>
        Haircut to the close and the crossing: <Tag kind="scenario" /> (no LP withdrawals, no other trades, same price).
        {report && (
          <>
            {" "}
            <a href={report} target="_blank" rel="noreferrer">Full report</a>
          </>
        )}
      </div>
    </div>
  );
}

function Tag({ kind }: { kind: "exact" | "scenario" }) {
  return (
    <span style={{ fontSize: 10, letterSpacing: ".06em", textTransform: "uppercase", border: `1px ${kind === "exact" ? "solid" : "dashed"} currentColor`, borderRadius: 4, padding: "0 5px", opacity: 0.85 }}>
      {kind}
    </span>
  );
}

const W = 380;
const H = 120;
const PAD = { l: 34, r: 8, t: 8, b: 18 };

/** Haircut (y) against time from now (left) to the close (right), with the limit line and the crossing. */
function Chart({ c, limit, label }: { c: ClockResult; limit: number; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = [...c.curve].sort((a, b) => b.secsBeforeClose - a.secsBeforeClose);
  if (pts.length < 2) return null;
  const yMax = Math.min(1, Math.max(limit * 2, ...pts.map((p) => p.haircut)) * 1.05);
  const x = (s: number) => PAD.l + ((c.secsLeft - s) / c.secsLeft) * (W - PAD.l - PAD.r);
  const y = (h: number) => PAD.t + (1 - Math.min(h, yMax) / yMax) * (H - PAD.t - PAD.b);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.secsBeforeClose).toFixed(1)},${y(p.haircut).toFixed(1)}`).join("");
  const cross = c.crossingSecsBeforeClose !== null && c.crossingSecsBeforeClose < c.secsLeft ? c.crossingSecsBeforeClose : null;
  const hp = hover === null ? null : pts[hover];
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    pts.forEach((p, i) => {
      if (Math.abs(x(p.secsBeforeClose) - px) < Math.abs(x(pts[best].secsBeforeClose) - px)) best = i;
    });
    setHover(best);
  };
  return (
    <div style={{ position: "relative", margin: "8px 0" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Exit loss over the time left. ${label}`} onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ display: "block", touchAction: "none" }}>
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity={0.25} />
        <line x1={PAD.l} x2={W - PAD.r} y1={y(limit)} y2={y(limit)} stroke="currentColor" strokeOpacity={0.6} strokeDasharray="4 4" />
        <text x={PAD.l - 4} y={y(limit) + 4} fontSize={10} textAnchor="end" fill="currentColor">{lim(limit)}</text>
        <text x={PAD.l - 4} y={y(0) + 4} fontSize={10} textAnchor="end" fill="currentColor" fillOpacity={0.7}>0%</text>
        <path d={d} fill="none" stroke="#2a9d8f" strokeWidth={2} strokeLinejoin="round" />
        {cross !== null && <line x1={x(cross)} x2={x(cross)} y1={PAD.t} y2={H - PAD.b} stroke="#c0392b" strokeWidth={1.5} />}
        <text x={PAD.l} y={H - 4} fontSize={10} fill="currentColor" fillOpacity={0.7}>now</text>
        <text x={W - PAD.r} y={H - 4} fontSize={10} textAnchor="end" fill="currentColor" fillOpacity={0.7}>close</text>
        {hp && <circle cx={x(hp.secsBeforeClose)} cy={y(hp.haircut)} r={4} fill="#2a9d8f" stroke="Canvas" strokeWidth={2} />}
      </svg>
      {hp && (
        <div style={{ position: "absolute", top: 0, right: 0, fontSize: 12, padding: "2px 6px", borderRadius: 6, background: "Canvas", border: "1px solid rgba(127,127,127,.35)" }}>
          {dur(hp.secsBeforeClose)} before close: {pct(hp.haircut)} loss
        </div>
      )}
      <details style={{ fontSize: 12, opacity: 0.8 }}>
        <summary>Table</summary>
        <table>
          <tbody>
            {pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 6)) === 0).map((p) => (
              <tr key={p.secsBeforeClose}>
                <td>{dur(p.secsBeforeClose)} before close</td>
                <td style={{ textAlign: "right", paddingLeft: 12 }}>{pct(p.haircut)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- RiskBadge

/** The subset of GET /api/report/<market> the badge reads. */
export interface ReportResponse {
  address: string;
  name: string;
  slot: number;
  chainTime: number;
  endTs: number;
  report: {
    /** true when the pool is empty: nothing can be exited */
    noLiquidity?: boolean;
    cells: { limit: number; point: string; basis: "exact" | "scenario"; minUsd: number }[];
    targets: { positionUsd: number; limit: number; windowSecs: number; met: boolean; windowPastClose: boolean; topUpUsd: number | null }[];
  };
}

/** The badge's words: the most that can exit at `limit` now (exact) and the target line (scenario). */
export function badgeText(r: ReportResponse, limit: number) {
  const cell = r.report.cells.find((c) => c.point === "now" && Math.abs(c.limit - limit) < 1e-9);
  const now = r.report.noLiquidity
    ? "No liquidity: nothing can be exited"
    : cell ? `Up to ${usd(cell.minUsd)} can exit at ${lim(limit)} loss now` : `No figure for ${lim(limit)}`;
  const t = r.report.targets[0];
  const target = !t
    ? null
    : t.windowPastClose
      ? `${usd(t.positionUsd)} at ${lim(t.limit)} until ${dur(t.windowSecs)} before close: past that point already`
      : t.met
        ? `${usd(t.positionUsd)} at ${lim(t.limit)} until ${dur(t.windowSecs)} before close: met`
        : `${usd(t.positionUsd)} at ${lim(t.limit)} until ${dur(t.windowSecs)} before close: needs ${t.topUpUsd === null ? "more liquidity" : `${usd(t.topUpUsd)} more`}`;
  return { now, target, safe: !!t?.met };
}

export const reportApiUrl = (base: string, market: string, network: string, positionUsd: number, limit: number, windowHours: number) =>
  `${base}/api/report/${market}?network=${network}&position=${positionUsd}&limit=${limit}&window=${windowHours}`;

export interface RiskBadgeProps {
  market: string;
  network?: "devnet" | "mainnet";
  /** target position for the second line (default $100) */
  positionUsd?: number;
  /** 0.05, 0.1 (default) or 0.2: the report's limits */
  limit?: 0.05 | 0.1 | 0.2;
  /** hours before close the target must hold (default 6) */
  windowHours?: number;
  /** EXITRA app origin (default: the public app) */
  apiBase?: string;
  /** a report you already fetched (skips the request; also used for server rendering and tests) */
  report?: ReportResponse;
  className?: string;
}

export function RiskBadge(p: RiskBadgeProps) {
  const base = p.apiBase ?? EXITRA_APP;
  const net = p.network ?? "devnet";
  const limit = p.limit ?? 0.1;
  const position = p.positionUsd ?? 100;
  const win = p.windowHours ?? 6;
  const [r, setR] = useState<ReportResponse | null>(p.report ?? null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (p.report) return;
    let live = true;
    fetch(reportApiUrl(base, p.market, net, position, limit, win))
      .then(async (res) => {
        const j = await res.json();
        if (!res.ok) throw new Error(j.message ?? `HTTP ${res.status}`);
        if (live) setR(j);
      })
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [base, p.market, net, position, limit, win, p.report]);
  const style: React.CSSProperties = { display: "inline-grid", gap: 2, font: "13px/1.4 system-ui, sans-serif", border: "1px solid rgba(127,127,127,.35)", borderRadius: 8, padding: "6px 10px", textDecoration: "none", color: "inherit" };
  const href = `${base}/m/${p.market}?network=${net}&position=${position}&limit=${limit}&window=${win}`;
  if (err) return <span className={p.className} style={style}>EXITRA report unavailable</span>;
  if (!r) return <span className={p.className} style={style}>EXITRA: reading…</span>;
  const t = badgeText(r, limit);
  return (
    <a className={p.className} style={style} href={href} target="_blank" rel="noreferrer" data-exitra="risk-badge" title={`EXITRA risk report, slot ${r.slot}`}>
      <span>
        <b>{t.now}</b> <Tag kind="exact" />
      </span>
      {t.target && (
        <span style={{ opacity: 0.85 }}>
          {t.safe ? "✓ " : "✗ "}
          {t.target} <Tag kind="scenario" />
        </span>
      )}
    </a>
  );
}
