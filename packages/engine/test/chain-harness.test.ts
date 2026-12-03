// The TS port (src/chain.ts) vs PREDICT's real pm_math.rs + lut.rs compiled with I80F48
// (reference/chain-harness). 2,880 cases: 3 seeds × 5 prices × 4 times-left × 3 accrual gaps × 4 sizes × 4 directions.
import { describe, expect, it } from "vitest";
import cases from "./fixtures/chain.json" with { type: "json" };
import * as ch from "../src/chain.js";
import { i80f48 } from "../src/decode.js";

type Case = {
  dir: ch.Direction;
  amount: string;
  now: number;
  endTs: number;
  lastAccrualTs: number;
  lZeroBits: string;
  xBits: string;
  yBits: string;
  output: string;
  xNewBits: string;
  yNewBits: string;
};

describe("chain.ts vs PREDICT Rust (I80F48)", () => {
  const all = cases as Case[];
  it("covers 2,880 cases", () => expect(all.length).toBe(2880));

  it("curve output (u64, before output fee) matches to ≤1 raw unit in every case", () => {
    let worst = 0n;
    let exact = 0;
    let off = 0;
    let worstReserve = 0;
    let refused = 0;
    for (const c of all) {
      const m: ch.CurveState = {
        lZero: i80f48(BigInt(c.lZeroBits)),
        reserveYes: i80f48(BigInt(c.xBits)),
        reserveNo: i80f48(BigInt(c.yBits)),
        lastAccrualTs: c.lastAccrualTs,
        endTs: c.endTs,
        totalLpShares: 1,
        resolved: false,
      };
      let q: ch.SwapQuote;
      try {
        q = ch.quoteSwap(m, c.dir, BigInt(c.amount), c.now);
      } catch (e) {
        // program refuses output 0 with InsufficientOutput; Rust's output must then be 0 (or 1 at a floor boundary)
        expect(String(e)).toMatch(/InsufficientOutput/);
        expect(BigInt(c.output) <= 1n).toBe(true);
        refused++;
        continue;
      }
      const d = q.output - BigInt(c.output);
      const ad = d < 0n ? -d : d;
      if (ad > worst) worst = ad;
      if (ad === 0n) exact++;
      else off++;
      const xr = i80f48(BigInt(c.xNewBits));
      const yr = i80f48(BigInt(c.yNewBits));
      worstReserve = Math.max(worstReserve, Math.abs(q.xNew - xr), Math.abs(q.yNew - yr));
    }
    console.log(`chain port vs Rust: ${exact} exact, ${off} off, ${refused} refused (output 0), worst |Δoutput| = ${worst} raw, worst |Δreserve| = ${worstReserve.toExponential(2)} raw`);
    expect(worst <= 1n).toBe(true);
    expect(worstReserve).toBeLessThan(0.01);
  });
});
