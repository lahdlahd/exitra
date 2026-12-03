/**
 * Faithful double-precision port of PREDICT pm-AMM's on-chain maths
 * (sparkfun-labs/pm-amm commit d5b407b6: pm_math.rs, lut.rs, accrual.rs, instructions/swap.rs).
 *
 * Why this exists: on-chain accrual re-derives reserves through erf_fixed (Abramowitz–Stegun 7.1.26,
 * |error| ≈ 1.5e-7) and Acklam + 2 Newton steps. With reserves around 1e9 raw units that moves `y`
 * by many raw units, so an exact-Φ engine cannot match a sell to ±1 raw unit. This module reproduces
 * the same algorithms; the remaining gap to I80F48 is ~2^-48 per operation (far below one raw unit).
 *
 * All amounts are RAW token units (6 decimals). Times are unix seconds.
 */
import { CDF_LUT, LUT_INV_STEP, LUT_N, LUT_STEP, LUT_Z_MIN, PHI_LUT } from "./lut-tables.ts";

const INV_SQRT_2PI = 0.398942280401432677;
const SQRT_2 = 1.414213562373095048;
const LN2 = 0.693147180559945309;
const NEWTON_EPSILON = 1e-13;
const TAIL_CUTOFF = 8;
const Z_SEARCH_MIN = -6;
const Z_SEARCH_MAX = 6;
const NEWTON_SAFE_BOUND = 3;
export const Z_CLAMP_LO = -5.9;
export const Z_CLAMP_HI = 5.9;
export const PRICE_LOWER_BOUND = 0.0001;
export const PRICE_UPPER_BOUND = 0.9999;
export const SWAP_FEE_BPS = 200n;

export class ChainMathError extends Error {}

// ---------- pm_math.rs §1: elementary functions ----------

export function expFixed(x: number): number {
  if (x < -20) return 0;
  if (x > 20) throw new ChainMathError("MathOverflow (exp)");
  let k = 0;
  let r = x;
  while (r > 1 || r < -1) {
    r = r / 2;
    k++;
    if (k > 30) throw new ChainMathError("MathOverflow (exp range)");
  }
  let term = 1;
  let sum = 1;
  for (let n = 1; n <= 12; n++) {
    term = (term * r) / n;
    sum = sum + term;
    if (term > -NEWTON_EPSILON && term < NEWTON_EPSILON) break;
  }
  for (let i = 0; i < k; i++) sum = sum * sum;
  return sum;
}

/** sqrt_fixed converges to |Δ| < 1e-13; Math.sqrt is within that. */
export function sqrtFixed(x: number): number {
  if (x < 0) throw new ChainMathError("MathOverflow (sqrt)");
  return Math.sqrt(x);
}

export function lnFixed(x: number): number {
  if (x <= 0) throw new ChainMathError("MathOverflow (ln)");
  let val = x;
  let k = 0;
  for (let i = 0; i < 50; i++) {
    if (val <= 2) break;
    val = val / 2;
    k++;
  }
  for (let i = 0; i < 50; i++) {
    if (val >= 0.5) break;
    val = val * 2;
    k--;
  }
  const t = (val - 1) / (val + 1);
  const t2 = t * t;
  let sum = t;
  let power = t;
  for (let n = 3; n <= 21; n += 2) {
    power = power * t2;
    sum = sum + power / n;
  }
  sum = sum * 2;
  return sum + LN2 * k;
}

// ---------- pm_math.rs §2: normal distribution (used by accrual) ----------

export function erfFixed(x: number): number {
  const neg = x < 0;
  const ax = neg ? -x : x;
  const p = 0.3275911;
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const t = 1 / (1 + p * ax);
  const t2 = t * t;
  const t3 = t2 * t;
  const t4 = t3 * t;
  const t5 = t4 * t;
  const poly = a1 * t + a2 * t2 + a3 * t3 + a4 * t4 + a5 * t5;
  const expNeg = expFixed(-(ax * ax));
  const result = 1 - poly * expNeg;
  return neg ? -result : result;
}

export function phiFixed(z: number): number {
  if (z > TAIL_CUTOFF || z < -TAIL_CUTOFF) return 0;
  return INV_SQRT_2PI * expFixed(-(z * z) / 2);
}

export function capitalPhiFixed(z: number): number {
  if (z < -TAIL_CUTOFF) return 0;
  if (z > TAIL_CUTOFF) return 1;
  return 0.5 * (1 + erfFixed(z / SQRT_2));
}

function acklamCentral(q: number, r: number): number {
  const num = (((((-39.69683028665376 * r + 220.9460984245205) * r - 275.9285104469687) * r + 138.357751867269) * r -
    30.66479806614716) * r + 2.506628277459239) * q;
  const den = ((((-54.47609879822406 * r + 161.5858368580409) * r - 155.6989798598866) * r + 66.80131188771972) * r -
    13.28068155288572) * r + 1;
  return num / den;
}

function acklamTail(q: number): number {
  const num = ((((-0.007784894002430293 * q - 0.3223964580411365) * q - 2.400758277161838) * q - 2.549732539343734) * q +
    4.374664141464968) * q + 2.938163982698783;
  const den = (((0.007784695709041462 * q + 0.3224671290700398) * q + 2.445134137142996) * q + 3.754408661907416) * q + 1;
  return num / den;
}

export function capitalPhiInvFixed(p: number): number {
  if (p < PRICE_LOWER_BOUND || p > PRICE_UPPER_BOUND) throw new ChainMathError("InvalidPrice");
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let result: number;
  if (p < pLow) {
    result = acklamTail(sqrtFixed(-2 * lnFixed(p)));
  } else if (p > pHigh) {
    result = -acklamTail(sqrtFixed(-2 * lnFixed(1 - p)));
  } else {
    const q = p - 0.5;
    result = acklamCentral(q, q * q);
  }
  for (let i = 0; i < 2; i++) {
    const phiR = phiFixed(result);
    if (phiR < 0.000001) break;
    const cdfR = capitalPhiFixed(result);
    result = result - (cdfR - p) / phiR;
  }
  return result;
}

// ---------- pm_math.rs §3: pool functions ----------

export function lEffective(lZero: number, timeRemainingSecs: number): number {
  if (timeRemainingSecs <= 0) throw new ChainMathError("InvalidDuration");
  return lZero * sqrtFixed(timeRemainingSecs);
}

export function reservesFromPrice(price: number, lEff: number): { x: number; y: number } {
  const u = capitalPhiInvFixed(price);
  const phiU = phiFixed(u);
  return { x: lEff * (u * price + phiU - u), y: lEff * (u * price + phiU) };
}

export function priceFromReserves(x: number, y: number, lEff: number): number {
  return capitalPhiFixed((y - x) / lEff);
}

// ---------- lut.rs ----------

function hermite(f0: number, f1: number, d0: number, d1: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * f0 + (t3 - 2 * t2 + t) * d0 + (-2 * t3 + 3 * t2) * f1 + (t3 - t2) * d1;
}

export function phiLut(z: number): number {
  const zc = Math.min(Math.max(z, LUT_Z_MIN), -LUT_Z_MIN);
  const idxF = (zc - LUT_Z_MIN) * LUT_INV_STEP;
  const i = Math.min(Math.trunc(idxF), LUT_N - 1);
  const t = idxF - i;
  const z0 = LUT_Z_MIN + i * LUT_STEP;
  const z1 = z0 + LUT_STEP;
  const f0 = PHI_LUT[i];
  const f1 = PHI_LUT[i + 1];
  const d0 = -z0 * f0 * LUT_STEP;
  const d1 = -z1 * f1 * LUT_STEP;
  return Math.max(hermite(f0, f1, d0, d1, t), 0);
}

export function cdfLut(z: number): number {
  if (z <= LUT_Z_MIN) return 0;
  if (z >= -LUT_Z_MIN) return 1;
  const idxF = (z - LUT_Z_MIN) * LUT_INV_STEP;
  const i = Math.min(Math.trunc(idxF), LUT_N - 1);
  const t = idxF - i;
  const f0 = CDF_LUT[i];
  const f1 = CDF_LUT[i + 1];
  const d0 = PHI_LUT[i] * LUT_STEP;
  const d1 = PHI_LUT[i + 1] * LUT_STEP;
  return hermite(f0, f1, d0, d1, t);
}

// ---------- pm_math.rs §4: swap ----------

export function xyFromUFast(u: number, lEff: number): { x: number; y: number } {
  const base = u * cdfLut(u) + phiLut(u);
  return { x: lEff * (base - u), y: lEff * base };
}

function findXFromY(yTarget: number, lEff: number): number {
  let lo = Z_SEARCH_MIN;
  let hi = Z_SEARCH_MAX;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2;
    if (xyFromUFast(mid, lEff).y < yTarget) lo = mid;
    else hi = mid;
  }
  let u = (lo + hi) / 2;
  if (u > -NEWTON_SAFE_BOUND && u < NEWTON_SAFE_BOUND) {
    for (let i = 0; i < 3; i++) {
      const yU = xyFromUFast(u, lEff).y;
      const fPrime = lEff * cdfLut(u);
      u = u - (yU - yTarget) / fPrime;
      u = Math.min(Math.max(u, Z_SEARCH_MIN), Z_SEARCH_MAX);
    }
  } else {
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (xyFromUFast(mid, lEff).y < yTarget) lo = mid;
      else hi = mid;
    }
    u = (lo + hi) / 2;
  }
  return xyFromUFast(u, lEff).x;
}

function findYFromX(xTarget: number, lEff: number): number {
  let lo = Z_SEARCH_MIN;
  let hi = Z_SEARCH_MAX;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) / 2;
    if (xyFromUFast(mid, lEff).x > xTarget) lo = mid;
    else hi = mid;
  }
  let u = (lo + hi) / 2;
  if (u > -NEWTON_SAFE_BOUND && u < NEWTON_SAFE_BOUND) {
    for (let i = 0; i < 3; i++) {
      const xU = xyFromUFast(u, lEff).x;
      const fPrime = lEff * (cdfLut(u) - 1);
      u = u - (xU - xTarget) / fPrime;
      u = Math.min(Math.max(u, Z_SEARCH_MIN), Z_SEARCH_MAX);
    }
  } else {
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (xyFromUFast(mid, lEff).x > xTarget) lo = mid;
      else hi = mid;
    }
    u = (lo + hi) / 2;
  }
  return xyFromUFast(u, lEff).y;
}

export type Direction = "usdcToYes" | "usdcToNo" | "yesToUsdc" | "noToUsdc" | "yesToNo" | "noToYes";

export function computeSwapOutput(
  x: number,
  y: number,
  lEff: number,
  deltaIn: number,
  direction: Direction,
): { output: number; xNew: number; yNew: number; priceNew: number } {
  let output: number;
  let xNew: number;
  let yNew: number;
  switch (direction) {
    case "usdcToYes": {
      yNew = y + deltaIn;
      xNew = findXFromY(yNew, lEff);
      output = deltaIn + (x - xNew);
      break;
    }
    case "usdcToNo": {
      xNew = x + deltaIn;
      yNew = findYFromX(xNew, lEff);
      output = deltaIn + (y - yNew);
      break;
    }
    case "yesToUsdc": {
      const newZ = Math.min(Math.max((y - x - deltaIn) / lEff, Z_CLAMP_LO), Z_CLAMP_HI);
      ({ x: xNew, y: yNew } = xyFromUFast(newZ, lEff));
      output = y - yNew;
      break;
    }
    case "noToUsdc": {
      const newZ = Math.min(Math.max((y - x + deltaIn) / lEff, Z_CLAMP_LO), Z_CLAMP_HI);
      ({ x: xNew, y: yNew } = xyFromUFast(newZ, lEff));
      output = x - xNew;
      break;
    }
    case "yesToNo": {
      xNew = x + deltaIn;
      yNew = findYFromX(xNew, lEff);
      output = y - yNew;
      break;
    }
    case "noToYes": {
      yNew = y + deltaIn;
      xNew = findXFromY(yNew, lEff);
      output = x - xNew;
      break;
    }
  }
  return { output, xNew, yNew, priceNew: cdfLut((yNew - xNew) / lEff) };
}

// ---------- accrual.rs ----------

export interface CurveState {
  lZero: number; // I80F48 value
  reserveYes: number; // x, raw units
  reserveNo: number; // y, raw units
  lastAccrualTs: number;
  endTs: number;
  totalLpShares: number; // I80F48 value
  resolved: boolean;
}

/** Reserves after accrue_first(market, now). Price (z) is preserved up to erf_fixed's approximation. */
export function accrue(m: CurveState, now: number): { x: number; y: number; lastAccrualTs: number; noop: boolean } {
  const noop = { x: m.reserveYes, y: m.reserveNo, lastAccrualTs: m.lastAccrualTs, noop: true };
  if (m.resolved || m.totalLpShares === 0 || m.lZero === 0) return noop;
  const clampedNow = Math.min(now, m.endTs);
  if (clampedNow - m.lastAccrualTs <= 0) return noop;
  const tRemOld = m.endTs - m.lastAccrualTs;
  const tRemNew = m.endTs - clampedNow;
  if (tRemNew <= 0) return { x: 0, y: 0, lastAccrualTs: clampedNow, noop: false };
  const lOld = lEffective(m.lZero, tRemOld);
  const lNew = lEffective(m.lZero, tRemNew);
  const raw = priceFromReserves(m.reserveYes, m.reserveNo, lOld);
  const price = Math.min(Math.max(raw, PRICE_LOWER_BOUND), PRICE_UPPER_BOUND);
  const r = reservesFromPrice(price, lNew);
  return { x: r.x, y: r.y, lastAccrualTs: clampedNow, noop: false };
}

// ---------- swap.rs handler (quote only) ----------

const feeOf = (amount: bigint) => (amount * SWAP_FEE_BPS) / 10_000n;

export interface SwapQuote {
  direction: Direction;
  amountIn: bigint;
  feeIn: bigint;
  /** curve output truncated to u64 (before the output fee) */
  output: bigint;
  feeOut: bigint;
  /** what the user receives */
  userReceives: bigint;
  xNew: number;
  yNew: number;
  priceNew: number;
  lEff: number;
  now: number;
  accrued: boolean;
}

const isUsdcIn = (d: Direction) => d === "usdcToYes" || d === "usdcToNo";
const isUsdcOut = (d: Direction) => d === "yesToUsdc" || d === "noToUsdc";

/** Exact replica of swap.rs: what `swap(direction, amountIn)` pays at unix time `now`. */
export function quoteSwap(m: CurveState, direction: Direction, amountIn: bigint, now: number): SwapQuote {
  if (amountIn <= 0n) throw new ChainMathError("InvalidBudget");
  const feeIn = isUsdcIn(direction) ? feeOf(amountIn) : 0n;
  const swapIn = amountIn - feeIn;
  if (swapIn <= 0n) throw new ChainMathError("InvalidBudget");
  if (m.resolved) throw new ChainMathError("MarketAlreadyResolved");
  if (m.lZero <= 0) throw new ChainMathError("InsufficientLiquidity");
  const acc = accrue(m, now);
  if (m.endTs - now <= 0) throw new ChainMathError("MarketExpired");
  const lEff = lEffective(m.lZero, m.endTs - now);
  const r = computeSwapOutput(acc.x, acc.y, lEff, Number(swapIn), direction);
  const output = BigInt(Math.trunc(Math.max(r.output, 0)));
  if (output <= 0n) throw new ChainMathError("InsufficientOutput");
  const feeOut = isUsdcOut(direction) ? feeOf(output) : 0n;
  return {
    direction,
    amountIn,
    feeIn,
    output,
    feeOut,
    userReceives: output - feeOut,
    xNew: r.xNew,
    yNew: r.yNew,
    priceNew: r.priceNew,
    lEff,
    now,
    accrued: !acc.noop,
  };
}

/** Current YES price as the program would compute it at `now` (z from L_eff at last accrual). */
export function spotPrice(m: CurveState): number {
  if (m.endTs - m.lastAccrualTs <= 0) throw new ChainMathError("InvalidDuration");
  return priceFromReserves(m.reserveYes, m.reserveNo, lEffective(m.lZero, m.endTs - m.lastAccrualTs));
}
