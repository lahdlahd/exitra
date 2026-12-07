import { describe, expect, it } from "vitest";
import * as rp from "../src/report.ts";
import * as ex from "../src/exact.ts";

const T = 7 * 86400;

describe("planner", () => {
  it("reproduces the brief's demo numbers", () => {
    const a = rp.plan({ positionUsd: 100, limit: 0.1, windowSecs: 6 * 3600, marketSecs: T, seedPrice: 0.5 });
    expect(Math.round(a.depositUsd)).toBe(2056);
    expect(a.sentence).toBe("With $2,056.10 seeded, a $100 position can exit at ≤10% loss until 6 h before close.");
    expect(a.bindingSide).toBe("both"); // P = 0.5 is symmetric
    const b = rp.plan({ positionUsd: 100, limit: 0.1, windowSecs: 6 * 3600, marketSecs: T, seedPrice: 0.5, priceBand: [0.3, 0.7] });
    expect(Math.round(b.depositUsd)).toBe(4863);
    expect([b.bindingPrice, b.bindingSide]).toEqual([0.3, "yes"]);
    expect(b.basis).toBe("scenario");
  });
  it("table matches Appendix A table B", () => {
    const a = rp.plan({ positionUsd: 100, limit: 0.1, windowSecs: 6 * 3600, marketSecs: T, seedPrice: 0.5 });
    const cell = (m: number, w: number) => a.table.find((c) => c.marketHours === m && c.windowHours === w)!.depositUsd;
    expect(Math.round(cell(24, 6)!)).toBe(777);
    expect(Math.round(cell(168, 1)!)).toBe(5036);
    expect(cell(24, 24)).toBeNull();
  });
  it("top-up mode: zero when the market already has enough L0", () => {
    const base = { positionUsd: 100, limit: 0.1, windowSecs: 6 * 3600, marketSecs: T, seedPrice: 0.5 };
    const need = rp.plan(base).lZeroRequiredUsd;
    expect(rp.plan({ ...base, existingLZeroUsd: need * 2 }).alreadyMet).toBe(true);
    const half = rp.plan({ ...base, existingLZeroUsd: need / 2 });
    expect(half.depositUsd).toBeCloseTo(rp.plan(base).depositUsd / 2, 6);
  });
  it("top-up mode with an expected price range: at least the no-range top-up, binding at a range edge", () => {
    const base = { positionUsd: 100, limit: 0.1, windowSecs: 6 * 3600, marketSecs: 3 * 86400, seedPrice: 0.5 };
    const half = rp.plan(base).lZeroRequiredUsd / 2; // an existing market holding half the L0 the point target needs
    const point = rp.plan({ ...base, existingLZeroUsd: half });
    const banded = rp.plan({ ...base, existingLZeroUsd: half, priceBand: [0.3, 0.7] });
    expect(banded.depositUsd).toBeGreaterThan(point.depositUsd);
    expect([0.3, 0.7]).toContain(banded.bindingPrice);
    expect(banded.sentence).toMatch(/^Add \$/);
    // and the same range on a market that already has plenty is still "met"
    const rich = rp.plan({ ...base, existingLZeroUsd: rp.plan({ ...base, priceBand: [0.3, 0.7] }).lZeroRequiredUsd * 1.01, priceBand: [0.3, 0.7] });
    expect(rich.alreadyMet).toBe(true);
  });
  it("refuses a window longer than the market", () => {
    expect(() => rp.plan({ positionUsd: 100, limit: 0.1, windowSecs: T, marketSecs: T, seedPrice: 0.5 })).toThrow(/window/);
  });
});

describe("risk report", () => {
  // $2,056.09 seeded at P=0.5, 7 days: by construction $100 exits at exactly 10% at 6 h before close
  const seed = ex.requiredDeposit(100, 0.5, 0.1, 6 * 3600, T);
  const l0Usd = seed / (ex.cMax(0.5) * Math.sqrt(T));
  const now = 2_000_000_000;
  const { x, y } = ex.reserves(0.5, l0Usd * 1e6 * Math.sqrt(T));
  const state = { lZero: l0Usd * 1e6, reserveYes: x, reserveNo: y, lastAccrualTs: now, endTs: now + T, totalLpShares: 1, resolved: false };
  const r = rp.report({ state, now, lps: [{ owner: "A", share: 0.6 }, { owner: "B", share: 0.4 }] });

  it("max exitable at 10%, 6 h before close ≈ $100 (scenario)", () => {
    const c = r.cells.find((c) => c.limit === 0.1 && c.point === "6 h before close")!;
    expect(c.basis).toBe("scenario");
    expect(c.minUsd!).toBeCloseTo(100, 4);
  });
  it("'now' column is labelled exact and is larger than later columns", () => {
    const now10 = r.cells.find((c) => c.limit === 0.1 && c.point === "now")!;
    expect(now10.basis).toBe("exact");
    expect(now10.minUsd!).toBeGreaterThan(100);
  });
  it("$100 / 10% / 6 h target is met with no top-up, clock ≈ 6 h before close", () => {
    const t = r.targets[0];
    expect(t.met).toBe(true);
    expect(t.topUpUsd).toBe(0);
    expect(Math.abs(state.endTs - t.exitableUntilTs! - 6 * 3600)).toBeLessThan(1);
  });
  it("largest LP leaving moves the clock earlier", () => {
    expect(r.largestLp!.owner).toBe("A");
    expect(r.largestLp!.clockShiftSecs!).toBeGreaterThan(0);
  });
});

describe("risk report on an empty pool (mainnet 6 Dec: live markets with L0 = 0)", () => {
  const now = 2_000_000_000;
  const empty = { lZero: 0, reserveYes: 0, reserveNo: 0, lastAccrualTs: now - 100, endTs: now + 5 * 86400, totalLpShares: 0, resolved: false };

  it("returns a 'no liquidity' report instead of throwing", () => {
    const r = rp.report({ state: empty, now });
    expect(r.noLiquidity).toBe(true);
    expect(r.price).toBeNull();
    expect([r.lZeroUsd, r.lEffUsdNow, r.poolValueUsdNow]).toEqual([0, 0, 0]);
    expect(r.assumptions[0]).toMatch(/^No liquidity: nothing can be exited\./);
    expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity/);
  });
  it("every reachable cell is $0 (now exact), past points stay empty, no target is met", () => {
    const r = rp.report({ state: empty, now });
    const nowCells = r.cells.filter((c) => c.point === "now");
    expect(nowCells.every((c) => c.basis === "exact" && c.minUsd === 0 && c.yesUsd === 0 && c.noUsd === 0)).toBe(true);
    expect(r.cells.every((c) => c.minUsd === 0 || c.minUsd === null)).toBe(true);
    for (const t of r.targets) {
      expect(t.met).toBe(false);
      expect(t.topUpUsd).toBeNull();
      expect(t.exitableUntilTs).toBe(now); // "not exitable even now"
    }
    expect(r.largestLp).toBeNull();
  });
  it("one zero reserve, or zero LP shares, also counts as empty", () => {
    expect(rp.isEmptyPool({ lZero: 5e6, reserveYes: 1e6, reserveNo: 0, totalLpShares: 1 })).toBe(true);
    expect(rp.isEmptyPool({ lZero: 5e6, reserveYes: 1e6, reserveNo: 1e6, totalLpShares: 0 })).toBe(true);
    expect(rp.isEmptyPool({ lZero: 5e6, reserveYes: 1e6, reserveNo: 1e6, totalLpShares: 1 })).toBe(false);
    expect(rp.report({ state: { ...empty, lZero: 5e6, reserveYes: 1e6, totalLpShares: 1 }, now }).noLiquidity).toBe(true);
  });
  it("a funded pool is unchanged (noLiquidity false)", () => {
    const T = 7 * 86400;
    const { x, y } = ex.reserves(0.5, 1000e6 * Math.sqrt(T));
    const r = rp.report({ state: { lZero: 1000e6, reserveYes: x, reserveNo: y, lastAccrualTs: now, endTs: now + T, totalLpShares: 1, resolved: false }, now });
    expect(r.noLiquidity).toBe(false);
    expect(r.price!).toBeCloseTo(0.5, 6);
  });
});
