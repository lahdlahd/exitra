import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as ck from "../src/clock.ts";
import * as ch from "../src/chain.ts";
import * as ex from "../src/exact.ts";

const T = 7 * 86400;
const NOW = 1_800_000_000;

/** Appendix A market: $1,000 seeded at P = 0.5 over 7 days (L0 = 3.2231761657 USD units). */
function market(lZeroUsd = 3.2231761657, P = 0.5, secsLeft = T): ch.CurveState {
  const lZero = lZeroUsd * 1e6;
  const r = ch.reservesFromPrice(P, ch.lEffective(lZero, secsLeft));
  return { lZero, reserveYes: r.x, reserveNo: r.y, lastAccrualTs: NOW, endTs: NOW + secsLeft, totalLpShares: 1, resolved: false };
}
const pos = { now: NOW, side: "yes" as const, tokensRaw: 200_000_000n, limit: 0.1 };

describe("exit clock", () => {
  it("reproduces Appendix A: $94.88 now (exact) and a 25.37 h crossing (scenario)", () => {
    const r = ck.positionClock({ ...pos, state: market() });
    expect(r.basisNow).toBe("exact");
    expect(r.exitNowUsd!).toBeCloseTo(94.88, 2);
    expect(r.haircutNow!).toBeCloseTo(0.0512, 3);
    expect(r.crossingSecsBeforeClose! / 3600).toBeCloseTo(25.37, 2);
    expect(r.crossingTs).toBe(NOW + T - r.crossingSecsBeforeClose!);
    // exit value now is the swap.rs replica
    const q = ch.quoteSwap(market(), "yesToUsdc", 200_000_000n, NOW);
    expect(r.exitNowUsd).toBe(Number(q.userReceives) / 1e6);
  });

  it("curve runs from now to the close, rises monotonically, and matches exact.haircut", () => {
    const r = ck.positionClock({ ...pos, state: market() });
    expect(r.curve[0].secsBeforeClose).toBe(T);
    expect(r.curve.at(-1)!.secsBeforeClose).toBe(0);
    for (let k = 1; k < r.curve.length; k++) expect(r.curve[k].haircut).toBeGreaterThanOrEqual(r.curve[k - 1].haircut - 1e-12);
    const p6 = ck.positionClock({ ...pos, state: market(), curvePoints: 8 }).curve;
    for (const p of p6.filter((x) => x.secsBeforeClose > 0)) {
      expect(p.haircut).toBeCloseTo(ex.haircut(200, 0.5, ex.lEffAt(3.2231761657, p.secsBeforeClose)), 8);
    }
  });

  it("an X% withdrawal gives the same clock as a market seeded with L0 × (1 − X)", () => {
    const w = ck.positionClock({ ...pos, state: market(), scenario: { kind: "withdraw", fraction: 0.3, label: "30% of liquidity withdraws" } });
    const smaller = ck.positionClock({ ...pos, state: market(3.2231761657 * 0.7) });
    expect(w.basisNow).toBe("scenario");
    expect(w.crossingSecsBeforeClose!).toBeCloseTo(smaller.crossingSecsBeforeClose!, 3);
    expect(w.exitNowUsd!).toBeCloseTo(smaller.exitNowUsd!, 5);
    expect(w.priceAfter).toBeCloseTo(0.5, 8);
    expect(w.crossingSecsBeforeClose!).toBeGreaterThan(ck.positionClock({ ...pos, state: market() }).crossingSecsBeforeClose!);
    expect(w.assumptions[0]).toBe("What-if: 30% of liquidity withdraws.");
  });

  it("withdraw accrues first, as withdraw_liquidity.rs does", () => {
    const s = { ...market(), lastAccrualTs: NOW - 3600, endTs: NOW + T }; // stale accrual
    const after = ck.applyScenario(s, NOW, { kind: "withdraw", fraction: 0.5, label: "x" });
    const acc = ch.accrue(s, NOW);
    expect(after.lastAccrualTs).toBe(NOW);
    expect(after.reserveYes).toBeCloseTo(acc.x * 0.5, 6);
    expect(after.lZero).toBeCloseTo(s.lZero * 0.5, 6);
  });

  it("the whole pool withdrawing leaves no exit", () => {
    const r = ck.positionClock({ ...pos, state: market(), scenario: { kind: "withdraw", fraction: 1, label: "every LP withdraws" } });
    expect(r.exitNowUsd).toBeNull();
    expect(r.exitNowError).toBe("pool would be empty: nothing can be exited");
    expect(r.exitNowError).toBe(ck.EMPTY_POOL_WHATIF);
    expect(r.haircutNow).toBeNull();
    expect(r.crossingSecsBeforeClose).toBeNull(); // no curve, so nothing to cross ("—" in the app)
    expect(r.curve).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/NaN|InsufficientLiquidity/);
  });

  it("a largest-LP what-if at 100% (the only LP leaves) says the pool would be empty", () => {
    const r = ck.positionClock({ ...pos, state: market(), scenario: { kind: "withdraw", fraction: 1, label: "the largest LP (5Yjx…, 100.0% of the pool) withdraws now" } });
    expect(r.exitNowError).toBe(ck.EMPTY_POOL_WHATIF);
    const partial = ck.positionClock({ ...pos, state: market(), scenario: { kind: "withdraw", fraction: 0.6, label: "x" } });
    expect(partial.exitNowError).toBeNull();
    expect(partial.exitNowUsd!).toBeGreaterThan(0);
  });

  it("a same-side sell landing first lowers the exit value and moves the clock earlier", () => {
    const base = ck.positionClock({ ...pos, state: market() });
    const sc = { kind: "trade" as const, direction: "yesToUsdc" as const, amountRaw: 400_000_000n, label: "someone sells 400 YES first" };
    const r = ck.positionClock({ ...pos, state: market(), scenario: sc });
    expect(r.priceAfter).toBeLessThan(0.5);
    expect(r.exitNowUsd!).toBeLessThan(base.exitNowUsd!);
    expect(r.crossingSecsBeforeClose!).toBeGreaterThan(base.crossingSecsBeforeClose!);
    // exit value after the trade = swap.rs replica run on the post-trade state
    const q1 = ch.quoteSwap(market(), "yesToUsdc", 400_000_000n, NOW);
    const post = { ...market(), reserveYes: q1.xNew, reserveNo: q1.yNew };
    expect(r.exitNowUsd).toBe(Number(ch.quoteSwap(post, "yesToUsdc", 200_000_000n, NOW).userReceives) / 1e6);
    // loss is vs today's mark, not the post-trade price
    expect(r.markUsd).toBeCloseTo(100, 6);
  });

  it("NO side is the mirror of YES at P = 0.5", () => {
    const y = ck.positionClock({ ...pos, state: market() });
    const n = ck.positionClock({ ...pos, side: "no", state: market() });
    expect(n.crossingSecsBeforeClose!).toBeCloseTo(y.crossingSecsBeforeClose!, 0);
  });

  it("refuses expired and resolved markets", () => {
    expect(() => ck.positionClock({ ...pos, state: market(), now: NOW + T })).toThrow(/MarketExpired/);
    expect(() => ck.positionClock({ ...pos, state: { ...market(), resolved: true } })).toThrow(/Resolved/);
  });
});

describe("client-side exit check (guard fallback)", () => {
  it("accepts inside the clock, refuses past it, and refuses a window past the close", () => {
    const i = { ...pos, state: market() };
    const ok = ck.exitSafe(i, 26 * 3600); // crossing is 25.37 h before close
    expect(ok.ok).toBe(true);
    expect(ok.haircutAtWindow!).toBeLessThanOrEqual(0.1);
    const bad = ck.exitSafe(i, 6 * 3600);
    expect(bad).toMatchObject({ ok: false, reason: "exit-unsafe" });
    expect(bad.haircutAtWindow!).toBeCloseTo(0.183, 3); // Appendix A: 18.3% at 6 h
    expect(ck.exitSafe(i, T)).toMatchObject({ ok: false, reason: "window-past-expiry" });
  });
});

describe("guardCheck (the guard's own check, off-chain)", () => {
  // the guard's fixtures: chain.ts truth at now+window; guard bps = ceil(...) + 2 must match the Rust program's rounding
  const cases = JSON.parse(readFileSync(new URL("../../../programs/exitra_guard/tests/fixtures/cases.json", import.meta.url), "utf8")) as any[];
  const Q = 2 ** 48;
  it("is never below what the chain charges, and within 4 bps of it, over the guard's 480 cases", () => {
    let worst = 0;
    for (const c of cases) {
      const st = { lZero: Number(BigInt(c.l_zero_bits)) / Q, reserveYes: Number(BigInt(c.reserve_yes_bits)) / Q, reserveNo: Number(BigInt(c.reserve_no_bits)) / Q, lastAccrualTs: c.last_accrual_ts, endTs: c.end_ts, totalLpShares: 1, resolved: false };
      const r = ck.guardCheck(st, c.now, c.side, BigInt(c.delta_raw), 10_000, c.window_secs);
      expect(r.haircutBps!).toBeGreaterThanOrEqual(c.chain_bps);
      worst = Math.max(worst, r.haircutBps! - c.chain_bps);
    }
    expect(worst).toBeLessThanOrEqual(4);
  });
  it("refuses a window that reaches the close, and grows with the window", () => {
    const c = cases.find((x) => x.p === 0.5 && x.side === "yes" && x.window_secs === 3600 && x.delta_raw === "200000000") ?? cases[0];
    const st = { lZero: Number(BigInt(c.l_zero_bits)) / Q, reserveYes: Number(BigInt(c.reserve_yes_bits)) / Q, reserveNo: Number(BigInt(c.reserve_no_bits)) / Q, lastAccrualTs: c.now, endTs: c.end_ts, totalLpShares: 1, resolved: false };
    expect(ck.guardCheck(st, c.now, "yes", 200_000_000n, 1000, c.end_ts - c.now).reason).toBe("window-past-expiry");
    const h1 = ck.guardCheck(st, c.now, "yes", 200_000_000n, 1000, 3600).haircutBps!;
    const h24 = ck.guardCheck(st, c.now, "yes", 200_000_000n, 1000, 24 * 3600).haircutBps!;
    expect(h24).toBeGreaterThan(h1);
  });
});
