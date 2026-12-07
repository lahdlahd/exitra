/**
 * Exit Clock (traders): one position, its exit value now, its haircut over the time left, and when it crosses a loss limit.
 *
 * Labels (same convention as the Risk Report):
 * - `exitNow` with no scenario: **exact** — chain.ts replica of swap.rs at the current chain state and time.
 * - the haircut curve and the crossing time: **scenario** — the same pool as L_eff shrinks toward the close,
 *   assuming no LP withdrawals, no other trades, and an unchanged price.
 * - anything computed after a what-if (withdrawal, trade first): **scenario**, with that assumption stated.
 *
 * Losses are always measured against the position's mark at today's price (before any what-if), so a
 * trade that moves the price against you shows up as a larger loss rather than being hidden by a new mark.
 */
import * as ch from "./chain.ts";
import * as ex from "./exact.ts";
import type { Side } from "./exact.ts";
import { brentq } from "./brent.ts";
import { ppf } from "./normal.ts";

const RAW = 1_000_000;
const priceOf = (P: number, side: Side) => (side === "yes" ? P : 1 - P);
const sellDir = (side: Side): ch.Direction => (side === "yes" ? "yesToUsdc" : "noToUsdc");

export type Scenario =
  | { kind: "none" }
  /** LPs holding `fraction` of the pool withdraw now (withdraw_liquidity.rs: accrue, then reserves and L0 × (1 − fraction)). */
  | { kind: "withdraw"; fraction: number; label: string }
  /** A swap lands before your exit (swap.rs replica). */
  | { kind: "trade"; direction: ch.Direction; amountRaw: bigint; label: string };

/** Market state after a what-if, at chain time `now`. Throws ChainMathError if the trade itself would fail on-chain. */
export function applyScenario(state: ch.CurveState, now: number, sc: Scenario): ch.CurveState {
  if (sc.kind === "none") return state;
  if (sc.kind === "withdraw") {
    if (!(sc.fraction >= 0 && sc.fraction <= 1)) throw new RangeError("withdraw fraction must be within 0..1");
    const acc = ch.accrue(state, now);
    const keep = 1 - sc.fraction;
    return {
      ...state,
      lZero: state.lZero * keep,
      reserveYes: acc.x * keep,
      reserveNo: acc.y * keep,
      lastAccrualTs: acc.lastAccrualTs,
      totalLpShares: state.totalLpShares * keep,
    };
  }
  const q = ch.quoteSwap(state, sc.direction, sc.amountRaw, now);
  return { ...state, reserveYes: q.xNew, reserveNo: q.yNew, lastAccrualTs: q.accrued ? Math.min(now, state.endTs) : state.lastAccrualTs };
}

export interface ClockInput {
  state: ch.CurveState;
  now: number; // chain unix time
  side: Side;
  tokensRaw: bigint; // position size in raw 6-decimal token units
  limit: number; // max exit loss, e.g. 0.10
  scenario?: Scenario;
  curvePoints?: number;
}

export interface ClockResult {
  scenario: Scenario;
  basisNow: "exact" | "scenario";
  secsLeft: number;
  /** YES price today (before the what-if) and after it */
  priceToday: number;
  priceAfter: number;
  /** mark value at today's price, USD */
  markUsd: number;
  /** what a full sell pays now, USD (swap.rs replica); null if the chain would refuse the sell */
  exitNowUsd: number | null;
  exitNowError: string | null;
  haircutNow: number | null;
  /** seconds before close when the loss first exceeds `limit`; null = never before the close; = secsLeft if already over */
  crossingSecsBeforeClose: number | null;
  /** unix time of the crossing (null = never); always a scenario */
  crossingTs: number | null;
  /** haircut vs seconds before close, from now to the close; scenario */
  curve: { secsBeforeClose: number; haircut: number }[];
  assumptions: string[];
}

/** Continuous haircut s seconds before close, vs the mark at today's price (exact.ts curve, no raw-unit floors). */
function haircutAt(delta: number, z: number, lZeroUsd: number, s: number, side: Side, mark: number): number {
  if (!(lZeroUsd > 0) || s <= 0) return 1;
  const h = 1 - ex.sellNet(delta, z, ex.lEffAt(lZeroUsd, s), side) / mark;
  return Math.min(1, Math.max(h, 0));
}

/** Shown instead of a sell quote when a what-if leaves the pool with nothing in it (e.g. the only LP withdraws). */
export const EMPTY_POOL_WHATIF = "pool would be empty: nothing can be exited";

export function positionClock(i: ClockInput): ClockResult {
  const sc = i.scenario ?? { kind: "none" };
  const secsLeft = i.state.endTs - i.now;
  if (i.state.resolved) throw new ch.ChainMathError("MarketAlreadyResolved");
  if (secsLeft <= 0) throw new ch.ChainMathError("MarketExpired");
  if (i.tokensRaw <= 0n) throw new RangeError("position must be positive");

  const priceToday = ch.spotPrice(i.state);
  const delta = Number(i.tokensRaw) / RAW;
  const markUsd = delta * priceOf(priceToday, i.side);

  const after = applyScenario(i.state, i.now, sc);
  const emptied = !(after.lZero > 0 && after.reserveYes > 0 && after.reserveNo > 0);
  const priceAfter = emptied ? priceToday : ch.spotPrice(after);

  let exitNowUsd: number | null = null;
  let exitNowError: string | null = null;
  if (emptied) exitNowError = EMPTY_POOL_WHATIF;
  else {
    try {
      exitNowUsd = Number(ch.quoteSwap(after, sellDir(i.side), i.tokensRaw, i.now).userReceives) / RAW;
    } catch (e) {
      exitNowError = e instanceof ch.ChainMathError ? e.message : String(e);
    }
  }
  const haircutNow = exitNowUsd === null ? null : 1 - exitNowUsd / markUsd;

  const lZeroUsd = after.lZero / RAW;
  const z = ppf(Math.min(Math.max(priceAfter, ch.PRICE_LOWER_BOUND), ch.PRICE_UPPER_BOUND));
  const h = (s: number) => haircutAt(delta, z, lZeroUsd, s, i.side, markUsd);
  let crossing: number | null;
  if (emptied) crossing = null; // no pool, no curve: there is nothing to cross
  else if (h(secsLeft) > i.limit) crossing = secsLeft;
  else if (h(1) <= i.limit) crossing = null;
  else crossing = brentq((s) => h(s) - i.limit, 1, secsLeft);

  const n = Math.max(8, i.curvePoints ?? 120);
  const curve: ClockResult["curve"] = [];
  for (let k = 0; !emptied && k <= n; k++) {
    // denser near the close, where the haircut rises fastest: s = secsLeft·(1 − k/n)²
    const s = Math.max(secsLeft * (1 - k / n) ** 2, 0);
    curve.push({ secsBeforeClose: s, haircut: h(s) });
  }

  const assumptions = [
    "Curve and crossing time: no LP withdrawals, no other trades and an unchanged price from here to the close.",
    "Loss is measured against the position's value at today's price; the 2% swap fee is included.",
  ];
  if (sc.kind !== "none") assumptions.unshift(`What-if: ${sc.label}.`);

  return {
    scenario: sc,
    basisNow: sc.kind === "none" ? "exact" : "scenario",
    secsLeft,
    priceToday,
    priceAfter,
    markUsd,
    exitNowUsd,
    exitNowError,
    haircutNow,
    crossingSecsBeforeClose: crossing,
    crossingTs: crossing === null ? null : i.state.endTs - crossing,
    curve,
    assumptions,
  };
}

/**
 * Client-side version of the guard's check (brief §6.4), used before signing and as the fallback if the guard is cut:
 * is the position still exitable at ≤ limit `windowSecs` before close? Scenario (same assumptions as the curve).
 */
export function exitSafe(i: ClockInput, windowSecs: number): { ok: boolean; reason: "ok" | "window-past-expiry" | "exit-unsafe"; haircutAtWindow: number | null; clock: ClockResult } {
  const clock = positionClock(i);
  if (windowSecs >= clock.secsLeft) return { ok: false, reason: "window-past-expiry", haircutAtWindow: null, clock };
  const after = applyScenario(i.state, i.now, clock.scenario);
  const z = ppf(Math.min(Math.max(clock.priceAfter, ch.PRICE_LOWER_BOUND), ch.PRICE_UPPER_BOUND));
  const hw = haircutAt(Number(i.tokensRaw) / RAW, z, after.lZero / RAW, windowSecs, i.side, clock.markUsd);
  const ok = hw <= i.limit;
  return { ok, reason: ok ? "ok" : "exit-unsafe", haircutAtWindow: hw, clock };
}

/** The guard's rounding against the user (programs/exitra_guard/src/math.rs): raw units shaved off the output, bps added. */
export const GUARD_SAFETY_RAW = 2n;
export const GUARD_SAFETY_BPS = 2;

/**
 * The check `exitra_guard::assert_exit_safe` enforces, run off-chain on the same numbers:
 * "exitable at ≤ limit for at least the next `windowSecs`". The haircut only grows as the close nears (L_eff shrinks),
 * so the whole window is safe iff a sell at `now + windowSecs` is: swap.rs at that time incl. accrual (chain.ts replica),
 * against the mark at today's price; output − 2 raw, mark rounded up, bps rounded up + 2 (as the program does).
 * **Scenario**: assumes no LP withdrawals, no other trades, and an unchanged price until then. Can differ from the
 * program by ≤ 1 bp at the boundary (chain.ts uses PREDICT's erf, the program its LUT).
 */
export function guardCheck(
  state: ch.CurveState,
  now: number,
  side: Side,
  tokensRaw: bigint,
  limitBps: number,
  windowSecs: number,
): { ok: boolean; reason: "ok" | "window-past-expiry" | "exit-unsafe"; haircutBps: number | null; outRaw: bigint | null; markRaw: bigint | null } {
  if (now + windowSecs >= state.endTs) return { ok: false, reason: "window-past-expiry", haircutBps: null, outRaw: null, markRaw: null };
  if (tokensRaw <= 0n) return { ok: true, reason: "ok", haircutBps: 0, outRaw: 0n, markRaw: 0n };
  let out = 0n;
  try {
    out = ch.quoteSwap(state, sellDir(side), tokensRaw, now + windowSecs).userReceives;
  } catch {
    out = 0n; // the program would refuse the sell: no exit
  }
  const mark = BigInt(Math.max(1, Math.ceil(Number(tokensRaw) * priceOf(ch.spotPrice(state), side))));
  const safe = out > GUARD_SAFETY_RAW ? out - GUARD_SAFETY_RAW : 0n;
  const bps = (safe >= mark ? 0 : Number(((mark - safe) * 10_000n + mark - 1n) / mark)) + GUARD_SAFETY_BPS;
  const ok = bps <= limitBps;
  return { ok, reason: ok ? "ok" : "exit-unsafe", haircutBps: bps, outRaw: out, markRaw: mark };
}
