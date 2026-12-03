// Offline checks of the on-chain port. The real proof is the M1 devnet comparison (scripts/verify-quotes.ts).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as ch from "../src/chain.ts";
import * as ex from "../src/exact.ts";
import { cdf, pdf } from "../src/normal.ts";
import {
  LP_POSITION_DISCRIMINATOR,
  MARKET_DISCRIMINATOR,
  MARKET_SIZE,
  base58,
  curveState,
  decodeMarket,
} from "../src/decode.ts";
import { CDF_LUT, PHI_LUT } from "../src/lut-tables.ts";

describe("lookup tables", () => {
  it("2049 points each, cubic interpolation within 1e-10 of exact", () => {
    expect(PHI_LUT.length).toBe(2049);
    expect(CDF_LUT.length).toBe(2049);
    for (let z = -5.95; z < 5.95; z += 0.0137) {
      expect(Math.abs(ch.cdfLut(z) - cdf(z))).toBeLessThan(1e-10);
      expect(Math.abs(ch.phiLut(z) - pdf(z))).toBeLessThan(1e-10);
    }
  });
});

describe("on-chain approximations", () => {
  it("erf_fixed (A&S 7.1.26) is within its documented 1.5e-7", () => {
    let worst = 0;
    for (let z = -6; z <= 6; z += 0.01) worst = Math.max(worst, Math.abs(ch.capitalPhiFixed(z) - cdf(z)));
    expect(worst).toBeLessThan(1.5e-7);
    expect(worst).toBeGreaterThan(1e-9); // i.e. NOT exact — this is why chain.ts exists
  });
  it("Φ⁻¹ inverts the on-chain Φ to ~1e-8 (pm_math.rs documents ~1e-8; accrual keeps z)", () => {
    for (let z = -3.5; z <= 3.5; z += 0.05) {
      expect(Math.abs(ch.capitalPhiInvFixed(ch.capitalPhiFixed(z)) - z)).toBeLessThan(1e-8);
    }
  });
  it("exp/ln ports are accurate", () => {
    for (const x of [-19.5, -7.3, -0.4, 0, 0.9, 3.3]) expect(Math.abs(ch.expFixed(x) / Math.exp(x) - 1)).toBeLessThan(1e-9);
    for (const x of [1e-4, 0.02, 0.5, 1, 3, 1e6]) expect(Math.abs(ch.lnFixed(x) - Math.log(x))).toBeLessThan(1e-9);
  });
});

describe("chain quote vs exact maths", () => {
  const T = 7 * 86400;
  const mk = (P: number, l0: number, secsLeft: number, sinceAccrual: number): ch.CurveState => {
    const now = 2_000_000_000;
    const endTs = now + secsLeft;
    const last = now - sinceAccrual;
    const { x, y } = ex.reserves(P, l0 * Math.sqrt(endTs - last));
    return { lZero: l0, reserveYes: x, reserveNo: y, lastAccrualTs: last, endTs, totalLpShares: 1, resolved: false };
  };
  // Sanity only: exact vs on-chain differ by the A&S erf used in accrual (≈ L·u·1e-7 raw units).
  // Bit-level ground truth is chain-harness.test.ts (PREDICT's Rust) and, for M1, devnet.
  it("agrees with exact maths to 1e-4 relative", () => {
    const l0 = 1_000e6 / (ex.cMax(0.5) * Math.sqrt(T)); // $1,000 seeded, raw units
    for (const P of [0.1, 0.5, 0.8]) for (const side of ["yes", "no"] as const) {
      const m = mk(P, l0, 2 * 86400, 600);
      const now = 2_000_000_000;
      const q = ch.quoteSwap(m, side === "yes" ? "yesToUsdc" : "noToUsdc", 50_000_000n, now);
      const L = ex.lEffAt(l0, m.endTs - now);
      const exactGross = ex.sellGross(50e6, ex.zOf(m.reserveYes, m.reserveNo, ex.lEffAt(l0, m.endTs - m.lastAccrualTs)), L, side);
      expect(Math.abs(Number(q.output) - exactGross) / exactGross).toBeLessThan(1e-4);
      expect(q.feeOut).toBe((q.output * 200n) / 10_000n);
      expect(q.userReceives).toBe(q.output - q.feeOut);
      expect(q.accrued).toBe(true);
    }
  });
  it("refuses after end_ts and on resolved markets, like the program", () => {
    const m = mk(0.5, 3000, 100, 0);
    expect(() => ch.quoteSwap(m, "yesToUsdc", 1000n, m.endTs)).toThrow(/MarketExpired/);
    expect(() => ch.quoteSwap({ ...m, resolved: true }, "yesToUsdc", 1000n, m.endTs - 10)).toThrow(/Resolved/);
  });
});

describe("account decoding", () => {
  it("discriminators are sha256('account:<Name>')[0..8]", () => {
    const d = (n: string) => Array.from(createHash("sha256").update(`account:${n}`).digest().subarray(0, 8));
    expect(Array.from(MARKET_DISCRIMINATOR)).toEqual(d("Market"));
    expect(Array.from(LP_POSITION_DISCRIMINATOR)).toEqual(d("LpPosition"));
  });
  it("decodes a synthetic 443-byte Market at the right offsets", () => {
    const buf = new Uint8Array(MARKET_SIZE);
    const dv = new DataView(buf.buffer);
    buf.set(MARKET_DISCRIMINATOR, 0);
    buf.fill(7, 8, 40); // authority
    dv.setBigUint64(40, 42n, true); // market_id
    dv.setBigInt64(176, 1_700_000_000n, true); // start_ts
    dv.setBigInt64(184, 1_700_604_800n, true); // end_ts
    const put128 = (off: number, v: bigint) => {
      dv.setBigUint64(off, v & ((1n << 64n) - 1n), true);
      dv.setBigUint64(off + 8, v >> 64n, true);
    };
    put128(192, 3n << 48n); // l_zero = 3
    put128(208, (1234n << 48n) + (1n << 47n)); // reserve_yes = 1234.5
    put128(224, 5678n << 48n); // reserve_no
    dv.setBigInt64(240, 1_700_000_100n, true); // last_accrual_ts
    put128(296, 10n << 48n); // total_lp_shares
    buf[312] = 0;
    buf[313] = 0;
    buf[314] = 254;
    buf.set(new TextEncoder().encode("Will it rain?"), 315);
    dv.setUint16(379, 5000, true);
    dv.setBigUint64(421, 99n, true);
    const m = decodeMarket(buf);
    expect(m.authority).toBe(base58(new Uint8Array(32).fill(7)));
    expect(m.marketId).toBe(42n);
    expect(m.endTs).toBe(1_700_604_800);
    expect(m.lastAccrualTs).toBe(1_700_000_100);
    expect(m.bump).toBe(254);
    expect(m.name).toBe("Will it rain?");
    expect(m.initialPriceBps).toBe(5000);
    expect(m.unclaimedExcessNo).toBe(99n);
    const c = curveState(m);
    expect(c.lZero).toBe(3);
    expect(c.reserveYes).toBe(1234.5);
    expect(c.reserveNo).toBe(5678);
    expect(c.totalLpShares).toBe(10);
  });
  it("base58 matches a known key (System Program = 32 zero bytes)", () => {
    expect(base58(new Uint8Array(32))).toBe("11111111111111111111111111111111");
  });
});
