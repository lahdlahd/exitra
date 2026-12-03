// Mirrors validate() in reference/exitra_reference.py: PREDICT's own oracle vectors (36 checks).
import { describe, expect, it } from "vitest";
import v from "../../../reference/predict_test_vectors.json" with { type: "json" };
import * as ex from "../src/exact.js";
import { ppf } from "../src/normal.js";

const close = (got: number, exp: number, tol: number) => Math.abs(got - exp) <= tol * Math.max(1, Math.abs(exp));
const V = v as any;

describe("PREDICT oracle/test_vectors.json", () => {
  it("reserves at 11 prices (22 checks)", () => {
    let n = 0;
    for (const r of V.reserves.l_eff_1000) {
      const { x, y } = ex.reserves(r.price, r.l_eff);
      expect(close(x, r.x, 1e-9), `x P=${r.price}`).toBe(true);
      expect(close(y, r.y, 1e-9), `y P=${r.price}`).toBe(true);
      n += 2;
    }
    expect(n).toBe(22);
  });
  it("L0 calibration and L_eff at start (2 checks)", () => {
    const s = V.suggest_l_zero.budget_1000_7d;
    expect(close(s.budget / (ex.cMax(0.5) * Math.sqrt(s.duration_secs)), s.l_zero, 1e-12)).toBe(true);
    expect(close(ex.lEffAt(s.l_zero, s.duration_secs), s.l_eff_0, 1e-12)).toBe(true);
  });
  it("1-day accrual (1 check)", () => {
    const a = V.accrual["1day_at_p_0.5"];
    const x0 = ex.reserves(0.5, ex.lEffAt(a.l_zero, a.end_ts)).x;
    const x1 = ex.reserves(0.5, ex.lEffAt(a.l_zero, a.end_ts - 86400)).x;
    expect(close(x0 - x1, a.delta_x, 1e-9)).toBe(true);
  });
  it("USDC→YES buys at 4 sizes (8 checks)", () => {
    let n = 0;
    for (const r of V.swap["at_p_0.5"]) {
      const { out, priceNew } = ex.buyYesGross(r.delta_in, r.x, r.y, r.l_eff);
      expect(close(out, r.output, 1e-8), `out ${r.delta_in}`).toBe(true);
      expect(close(priceNew, r.price_new, 1e-8), `price ${r.delta_in}`).toBe(true);
      n += 2;
    }
    expect(n).toBe(8);
  });
  it("USDC→YES→USDC round trips (3 checks)", () => {
    const { x, y } = ex.reserves(0.5, 1000);
    for (const d of [1, 10, 100]) {
      const { out, priceNew } = ex.buyYesGross(d, x, y, 1000);
      expect(close(ex.sellGross(out, ppf(priceNew), 1000, "yes"), d, 1e-9)).toBe(true);
    }
  });
});
