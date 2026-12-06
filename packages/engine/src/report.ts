/**
 * Product-level calculations for the Planner (/plan) and Risk Report (/m/<market>).
 * Every output carries a `basis`: "exact" (from current on-chain state) or "scenario" (assumption stated).
 * Money is in USD (1 mUSDC/USDC = $1); chain L0 is converted from raw 6-decimal units.
 */
import * as ch from "./chain.ts";
import * as ex from "./exact.ts";
import type { Side } from "./exact.ts";
import { pdf, ppf } from "./normal.ts";

export const RAW_PER_USD = 1_000_000;

export const PLANNER_ASSUMPTIONS = [
  "No LP withdrawals between now and the window.",
  "The position is the only exit at that moment.",
  "The price stays within the stated band.",
  "The 2% swap fee is included.",
] as const;

const priceOf = (P: number, side: Side) => (side === "yes" ? P : 1 - P);

/** Largest position (USD at current price) exitable at ≤ limit with L_eff = L (USD units). */
export function maxExitableUsd(P: number, limit: number, lEffUsd: number, side: Side): number {
  return ex.kStar(P, limit, side) * lEffUsd * priceOf(P, side);
}

// ---------------- Planner ----------------

export interface PlanInput {
  positionUsd: number;
  limit: number; // e.g. 0.10
  windowSecs: number; // must stay exitable until this long before close
  marketSecs: number; // time left (new market: its full length)
  seedPrice: number; // P0 (new market) or current price (existing)
  priceBand?: [number, number]; // expected range; defaults to [seedPrice, seedPrice]
  existingLZeroUsd?: number; // existing market's L0 in USD units → top-up mode
}

export interface PlanResult {
  basis: "scenario";
  assumptions: readonly string[];
  depositUsd: number; // minimum seed, or top-up if existingLZeroUsd given
  lZeroRequiredUsd: number;
  bindingSide: Side | "both";
  bindingPrice: number;
  alreadyMet: boolean;
  sentence: string;
  /** seed needed by market length × window (same position, limit, band) */
  table: { marketHours: number; windowHours: number; depositUsd: number | null }[];
}

function bandPrices(seed: number, band?: [number, number]): number[] {
  if (!band) return [seed];
  const [lo, hi] = band[0] <= band[1] ? band : [band[1], band[0]];
  // haircut-per-k is worst at the band edges for each side; include edges, seed and a fine grid for safety
  const pts = new Set<number>([seed, lo, hi]);
  for (let i = 1; i < 20; i++) pts.add(lo + ((hi - lo) * i) / 20);
  return [seed, ...[...pts].filter((p) => p !== seed)];
}

export function requiredLZeroUsd(i: Omit<PlanInput, "existingLZeroUsd" | "marketSecs">): { need: number; side: Side | "both"; price: number } {
  let need = -Infinity;
  let side: Side | "both" = "yes";
  let price = i.seedPrice;
  for (const P of bandPrices(i.seedPrice, i.priceBand)) {
    for (const s of ["yes", "no"] as Side[]) {
      const r = ex.requiredLZero(i.positionUsd, P, i.limit, i.windowSecs, s);
      if (r > need * (1 + 1e-9)) {
        need = r;
        side = s;
        price = P;
      } else if (Math.abs(r - need) <= need * 1e-9 && P === price && s !== side) {
        side = "both"; // symmetric case (e.g. P = 0.5): neither side binds alone
      }
    }
  }
  return { need, side, price };
}

/** Money someone must deposit: rounded UP to the cent, so depositing the shown figure always meets the target. */
export const usdUp = (x: number) => `$${(Math.ceil(x * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtUsd = (x: number) => (Number.isInteger(x) ? `$${x.toLocaleString("en-US")}` : usdUp(x));
const fmtDur = (secs: number) => (secs >= 86400 && secs % 86400 === 0 ? `${secs / 86400} d` : secs >= 3600 ? `${+(secs / 3600).toFixed(1)} h` : `${Math.round(secs / 60)} min`);

export function plan(i: PlanInput): PlanResult {
  if (i.windowSecs >= i.marketSecs) throw new RangeError("The window must be shorter than the time left in the market.");
  const { need, side, price } = requiredLZeroUsd(i);
  const existing = i.existingLZeroUsd ?? 0;
  const rawDeposit = Math.max(0, need - existing) * ex.cMax(i.seedPrice) * Math.sqrt(i.marketSecs);
  // money is shown in cents; under half a cent is "already met" (avoids $0.00 top-ups from 1e-7 price noise)
  const depositUsd = i.existingLZeroUsd !== undefined && rawDeposit < 0.005 ? 0 : rawDeposit;
  const alreadyMet = i.existingLZeroUsd !== undefined && depositUsd === 0;
  const lim = `${+(i.limit * 100).toFixed(2)}%`;
  const sentence = alreadyMet
    ? `This market already lets a ${fmtUsd(i.positionUsd)} position exit at ≤${lim} loss until ${fmtDur(i.windowSecs)} before close.`
    : i.existingLZeroUsd !== undefined
      ? `Add ${usdUp(depositUsd)} so a ${fmtUsd(i.positionUsd)} position can exit at ≤${lim} loss until ${fmtDur(i.windowSecs)} before close.`
      : `With ${usdUp(depositUsd)} seeded, a ${fmtUsd(i.positionUsd)} position can exit at ≤${lim} loss until ${fmtDur(i.windowSecs)} before close.`;

  const table: PlanResult["table"] = [];
  for (const mh of [24, 72, 168]) {
    for (const wh of [1, 6, 24]) {
      const ms = mh * 3600;
      const ws = wh * 3600;
      table.push({
        marketHours: mh,
        windowHours: wh,
        depositUsd: ws >= ms ? null : requiredLZeroUsd({ ...i, windowSecs: ws }).need * ex.cMax(i.seedPrice) * Math.sqrt(ms),
      });
    }
  }
  return { basis: "scenario", assumptions: PLANNER_ASSUMPTIONS, depositUsd, lZeroRequiredUsd: need, bindingSide: side, bindingPrice: price, alreadyMet, sentence, table };
}

// ---------------- Risk report ----------------

export interface LpShare {
  owner: string;
  share: number; // fraction of total LP shares
}

export interface ReportInput {
  state: ch.CurveState; // decoded market
  now: number; // chain unix time (Clock sysvar)
  lps?: LpShare[];
  targets?: { positionUsd: number; limit: number; windowSecs: number }[];
}

export const REPORT_LIMITS = [0.05, 0.1, 0.2] as const;
export const REPORT_POINTS = [
  { label: "now", secsBeforeClose: null as number | null },
  { label: "24 h before close", secsBeforeClose: 24 * 3600 },
  { label: "6 h before close", secsBeforeClose: 6 * 3600 },
  { label: "1 h before close", secsBeforeClose: 3600 },
];
export const DEFAULT_TARGETS = [
  { positionUsd: 100, limit: 0.1, windowSecs: 6 * 3600 },
  { positionUsd: 500, limit: 0.1, windowSecs: 6 * 3600 },
  { positionUsd: 100, limit: 0.05, windowSecs: 24 * 3600 },
];

export interface ReportCell {
  limit: number;
  point: string;
  basis: "exact" | "scenario";
  yesUsd: number | null;
  noUsd: number | null;
  /** largest position exitable on either side */
  minUsd: number | null;
}

export interface Report {
  /** true when the pool holds nothing to sell into (no liquidity or a zero reserve): nothing can be exited */
  noLiquidity: boolean;
  /** YES spot price; null when there is no liquidity (an empty pool has no price) */
  price: number | null;
  lZeroUsd: number;
  secsLeft: number;
  lEffUsdNow: number;
  /** pool value V = L_eff·φ(Φ⁻¹(P)) in USD (paper §7) */
  poolValueUsdNow: number;
  cells: ReportCell[];
  targets: {
    positionUsd: number;
    limit: number;
    windowSecs: number;
    basis: "scenario";
    met: boolean;
    /** null when the window reaches past the market's close (target not applicable) */
    topUpUsd: number | null;
    windowPastClose: boolean;
    exitableUntilTs: number | null; // unix time the haircut first exceeds the limit (binding side); null = until close
  }[];
  largestLp: { owner: string; share: number; clockShiftSecs: number | null } | null;
  assumptions: readonly string[];
}

export const NO_LIQUIDITY_MESSAGE = "No liquidity: nothing can be exited.";

/** A pool with no liquidity or an empty reserve has no price, and any sell into it returns nothing. */
export function isEmptyPool(s: Pick<ch.CurveState, "lZero" | "reserveYes" | "reserveNo" | "totalLpShares">): boolean {
  return !(s.lZero > 0 && s.reserveYes > 0 && s.reserveNo > 0 && s.totalLpShares > 0);
}

/** Report for an empty pool: every exitable size is $0 (exact now; later columns assume no deposits), no target is met. */
function emptyReport(r: ReportInput, secsLeft: number): Report {
  const cells: ReportCell[] = [];
  for (const limit of REPORT_LIMITS)
    for (const pt of REPORT_POINTS) {
      const s = pt.secsBeforeClose ?? secsLeft;
      cells.push(
        s > secsLeft
          ? { limit, point: pt.label, basis: "scenario", yesUsd: null, noUsd: null, minUsd: null }
          : { limit, point: pt.label, basis: pt.secsBeforeClose === null ? "exact" : "scenario", yesUsd: 0, noUsd: 0, minUsd: 0 },
      );
    }
  const targets = (r.targets ?? DEFAULT_TARGETS).map((t) => ({
    ...t,
    basis: "scenario" as const,
    met: false,
    topUpUsd: null,
    windowPastClose: !(t.windowSecs < secsLeft),
    exitableUntilTs: r.now, // not exitable even now
  }));
  return {
    noLiquidity: true,
    price: null,
    lZeroUsd: 0,
    secsLeft,
    lEffUsdNow: 0,
    poolValueUsdNow: 0,
    cells,
    targets,
    largestLp: null,
    assumptions: [`${NO_LIQUIDITY_MESSAGE} The pool has no liquidity, so any sell returns nothing until an LP deposits. Later columns assume no deposits.`],
  };
}

/** Seconds before close at which a position stops being exitable at ≤limit (binding side). null = never. */
export function exitClockUsd(positionUsd: number, P: number, lZeroUsd: number, secsLeft: number, limit: number): number | null {
  let worst: number | null = null;
  for (const s of ["yes", "no"] as Side[]) {
    const delta = positionUsd / priceOf(P, s);
    const c = ex.exitClock(delta, P, lZeroUsd, secsLeft, limit, s);
    if (c !== null && (worst === null || c > worst)) worst = c;
  }
  return worst;
}

export function report(r: ReportInput): Report {
  const { state, now } = r;
  if (state.resolved) throw new Error("Market is resolved: swaps are closed.");
  const secsLeft = state.endTs - now;
  if (secsLeft <= 0) throw new Error("Market has passed end_ts: swaps are refused.");
  if (isEmptyPool(state)) return emptyReport(r, secsLeft);
  const P = ch.spotPrice(state);
  const lZeroUsd = state.lZero / RAW_PER_USD;
  const cells: ReportCell[] = [];
  for (const limit of REPORT_LIMITS) {
    for (const pt of REPORT_POINTS) {
      const s = pt.secsBeforeClose ?? secsLeft;
      if (s > secsLeft) {
        cells.push({ limit, point: pt.label, basis: "scenario", yesUsd: null, noUsd: null, minUsd: null });
        continue;
      }
      const L = ex.lEffAt(lZeroUsd, s);
      const yesUsd = maxExitableUsd(P, limit, L, "yes");
      const noUsd = maxExitableUsd(P, limit, L, "no");
      cells.push({ limit, point: pt.label, basis: pt.secsBeforeClose === null ? "exact" : "scenario", yesUsd, noUsd, minUsd: Math.min(yesUsd, noUsd) });
    }
  }
  const targets = (r.targets ?? DEFAULT_TARGETS).map((t) => {
    const valid = t.windowSecs < secsLeft;
    const topUpUsd = valid ? plan({ ...t, marketSecs: secsLeft, seedPrice: P, existingLZeroUsd: lZeroUsd }).depositUsd : null;
    const clock = exitClockUsd(t.positionUsd, P, lZeroUsd, secsLeft, t.limit);
    return {
      ...t,
      basis: "scenario" as const,
      met: valid && topUpUsd === 0,
      topUpUsd,
      windowPastClose: !valid,
      exitableUntilTs: clock === null ? null : state.endTs - clock,
    };
  });
  let largestLp: Report["largestLp"] = null;
  if (r.lps && r.lps.length) {
    const top = [...r.lps].sort((a, b) => b.share - a.share)[0];
    const t0 = targets[0];
    const before = exitClockUsd(t0.positionUsd, P, lZeroUsd, secsLeft, t0.limit);
    const after = top.share >= 1 ? secsLeft : exitClockUsd(t0.positionUsd, P, lZeroUsd * (1 - top.share), secsLeft, t0.limit);
    largestLp = {
      owner: top.owner,
      share: top.share,
      clockShiftSecs: before === null && after === null ? null : (after ?? 0) - (before ?? 0),
    };
  }
  return {
    noLiquidity: false,
    price: P,
    lZeroUsd,
    secsLeft,
    lEffUsdNow: ex.lEffAt(lZeroUsd, secsLeft),
    poolValueUsdNow: ex.lEffAt(lZeroUsd, secsLeft) * pdf(ppf(P)),
    cells,
    targets,
    largestLp,
    assumptions: ["Future columns assume no LP withdrawals and an unchanged price.", ...PLANNER_ASSUMPTIONS.slice(1)],
  };
}
