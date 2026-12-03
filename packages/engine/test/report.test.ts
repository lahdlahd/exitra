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
