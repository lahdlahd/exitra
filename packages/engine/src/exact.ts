/**
 * "Exact" pm-AMM maths in double precision, mirroring reference/exitra_reference.py line for line.
 * Used for the planner, exit-clock scenarios and Appendix A. Live sell quotes use ./chain.ts.
 * Units are homogeneous: pass reserves/L in raw units and amounts in raw units, or both in USD.
 */
import { brentq } from "./brent.ts";
import { cdf, pdf, ppf } from "./normal.ts";

export const FEE_BPS = 200;
export const Z_CLAMP = 5.9;

export type Side = "yes" | "no";

/** y/L_eff on the curve: u·Φ(u) + φ(u). dg/du = Φ(u). */
export function g(u: number): number {
  return u * cdf(u) + pdf(u);
}

/** Paper eq. (5)/(6): x = L(g(u) − u), y = L·g(u), u = Φ⁻¹(P). */
export function reserves(P: number, lEff: number): { x: number; y: number } {
  const u = ppf(P);
  return { x: lEff * (g(u) - u), y: lEff * g(u) };
}

export function lEffAt(lZero: number, secsLeft: number): number {
  if (secsLeft <= 0) throw new Error("market expired: swaps are refused after end_ts");
  return lZero * Math.sqrt(secsLeft);
}

/** z from stored reserves; use L_eff at market.last_accrual_ts. */
export function zOf(x: number, y: number, lEffAtLastAccrual: number): number {
  return (y - x) / lEffAtLastAccrual;
}

const clampZ = (z: number) => Math.max(-Z_CLAMP, Math.min(Z_CLAMP, z));

/** Curve output of a sell before the fee. */
export function sellGross(delta: number, z: number, L: number, side: Side = "yes"): number {
  if (side === "yes") {
    const z1 = clampZ(z - delta / L);
    return L * (g(z) - g(z1));
  }
  const z1 = clampZ(z + delta / L);
  return L * (g(z) - z - (g(z1) - z1));
}

/** Sell output after the 2% fee (continuous; on-chain floors raw units — see chain.ts). */
export function sellNet(delta: number, z: number, L: number, side: Side = "yes"): number {
  const gross = sellGross(delta, z, L, side);
  return gross - (gross * FEE_BPS) / 10_000;
}

/** USDC→YES before fee: y_new = y + d; x_new on the curve; out = d + x − x_new. */
export function buyYesGross(usdc: number, x: number, y: number, L: number): { out: number; priceNew: number } {
  const y1 = y + usdc;
  const z1 = brentq((z) => L * g(z) - y1, -12, 12);
  const x1 = L * (g(z1) - z1);
  return { out: usdc + (x - x1), priceNew: cdf(z1) };
}

/** Loss vs marking the position at the current price, fee included. */
export function haircut(delta: number, P: number, L: number, side: Side = "yes"): number {
  const z = ppf(P);
  const mark = delta * (side === "yes" ? P : 1 - P);
  return 1 - sellNet(delta, z, L, side) / mark;
}

/** Seconds before close at which the haircut first exceeds `limit`; null if never within the market. */
export function exitClock(
  delta: number,
  P: number,
  lZero: number,
  secsLeftNow: number,
  limit: number,
  side: Side = "yes",
): number | null {
  const f = (s: number) => haircut(delta, P, lEffAt(lZero, s), side) - limit;
  if (f(secsLeftNow) > 0) return secsLeftNow; // already unsafe now
  if (f(1.0) <= 0) return null; // safe until the last second
  return brentq(f, 1.0, secsLeftNow);
}

/** deposit_liquidity.rs / suggest_l_zero_for_max_reserve: ΔL0 = D / (c_max·√τ). */
export function cMax(P: number): number {
  const u = ppf(P);
  const cy = u * P + pdf(u);
  return Math.max(cy, cy - u);
}

/** δ/L_eff at which the haircut equals the limit (depends only on P and the limit). */
export function kStar(P: number, limit: number, side: Side = "yes"): number {
  if (limit <= FEE_BPS / 10_000) throw new RangeError("limit must exceed the 2% fee");
  return brentq((k) => haircut(k, P, 1.0, side) - limit, 1e-12, 50);
}

export function requiredLZero(positionUsd: number, P: number, limit: number, windowSecs: number, side: Side = "yes"): number {
  const price = side === "yes" ? P : 1 - P;
  const delta = positionUsd / price;
  return delta / kStar(P, limit, side) / Math.sqrt(windowSecs);
}

/** Minimum USDC to deposit now (top-up if the market already has liquidity). Price held at P. */
export function requiredDeposit(
  positionUsd: number,
  P: number,
  limit: number,
  windowSecs: number,
  secsLeftNow: number,
  existingLZero = 0,
  side: Side | "both" = "both",
): number {
  const sides: Side[] = side === "both" ? ["yes", "no"] : [side];
  const need = Math.max(...sides.map((s) => requiredLZero(positionUsd, P, limit, windowSecs, s)));
  return Math.max(0, need - existingLZero) * cMax(P) * Math.sqrt(secsLeftNow);
}

/** Worst case across an expected price range, seeded at prices[0]. */
export function requiredDepositBand(
  positionUsd: number,
  prices: number[],
  limit: number,
  windowSecs: number,
  secsLeftNow: number,
): { deposit: number; bindingPrice: number; bindingSide: Side } {
  let need = -Infinity;
  let bindingPrice = prices[0];
  let bindingSide: Side = "yes";
  for (const P of prices) {
    for (const s of ["yes", "no"] as Side[]) {
      const r = requiredLZero(positionUsd, P, limit, windowSecs, s);
      if (r > need) {
        need = r;
        bindingPrice = P;
        bindingSide = s;
      }
    }
  }
  return { deposit: need * cMax(prices[0]) * Math.sqrt(secsLeftNow), bindingPrice, bindingSide };
}
