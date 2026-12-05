// @exitra/sdk against real data: a devnet market snapshot (LIVE_RUNS #11) and the live run's simulated sells.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { clock } from "@exitra/engine";
import fx from "./fixtures/market.json" with { type: "json" };
import idl from "../src/exitra_guard.idl.json" with { type: "json" };
import {
  ExitraError,
  GUARD_PROGRAM_ID,
  MEMO_PROGRAM_ID,
  PM_AMM_PROGRAM_ID,
  buildGuardedSwap,
  exitClock,
  fetchMarket,
  planSeed,
  planTopUp,
  previewGuard,
  quoteSell,
  riskReport,
  snapshotFromAccounts,
} from "../src/index.ts";

const b64 = (s: string) => Buffer.from(s, "base64");
const reader = (owner = fx.marketOwner) => ({
  async getMultipleAccountsInfo(keys: PublicKey[]) {
    return keys.map((k) =>
      k.toBase58() === fx.market
        ? { data: b64(fx.marketData), owner: new PublicKey(owner), lamports: 1, executable: false }
        : { data: b64(fx.clockData), owner: new PublicKey("Sysvar1111111111111111111111111111111111111"), lamports: 1, executable: false },
    );
  },
});
const snap = () => snapshotFromAccounts(fx.market, fx.marketOwner, b64(fx.marketData), b64(fx.clockData));
const LIVE = resolve(import.meta.dirname, "../../../docs/live-run-24h");
const pred = JSON.parse(readFileSync(resolve(LIVE, "prediction.json"), "utf8"));
const HOLDER_YES = BigInt(pred.tokensRaw); // 94.355982 YES

describe("fetchMarket", () => {
  it("decodes the market and the chain clock from one call", async () => {
    const s = await fetchMarket(reader(), fx.market);
    expect(s.address).toBe(fx.market);
    expect(new Date(s.state.endTs * 1000).toISOString()).toBe("2026-12-06T09:07:42.000Z");
    expect(s.now).toBeGreaterThan(pred.recordedAt);
    expect(s.market.name).toContain("EXITRA 24h live run");
  });
  it("refuses an account PREDICT does not own", async () => {
    await expect(fetchMarket(reader("11111111111111111111111111111111"), fx.market)).rejects.toMatchObject({ code: "not-a-market" });
  });
  it("reports a missing account", async () => {
    await expect(fetchMarket({ getMultipleAccountsInfo: async () => [null, null] }, fx.market)).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("quoteSell (exact)", () => {
  const checkpoints = readdirSync(LIVE).filter((f) => f.startsWith("checkpoint-")).map((f) => JSON.parse(readFileSync(resolve(LIVE, f), "utf8"))).filter((c) => c.ok && c.predictionStillValid);
  it("has live-run checkpoints to compare against", () => expect(checkpoints.length).toBeGreaterThanOrEqual(2));
  it("equals the simulated devnet sells of the live run to the raw unit", () => {
    for (const c of checkpoints) {
      const q = quoteSell(snap(), "yes", HOLDER_YES, c.simClock);
      expect(q.userReceivesRaw.toString()).toBe(c.simulatedProceedsRaw);
      expect(q.haircut).toBeCloseTo(c.simulatedLoss, 9);
    }
  });
  it("refuses a non-positive size and a closed market", () => {
    expect(() => quoteSell(snap(), "yes", 0n)).toThrow(ExitraError);
    expect(() => quoteSell(snap(), "yes", 1n, snap().state.endTs)).toThrow(/closed/);
  });
});

describe("planSeed (scenario)", () => {
  it("reproduces the brief's figures: $100 at ≤10% until 6 h before close needs $777 (24 h) and $2,056 (7 d)", () => {
    const base = { positionUsd: 100, limit: 0.1, windowSecs: 6 * 3600, seedPrice: 0.5 };
    expect(Math.round(planSeed({ ...base, marketSecs: 24 * 3600 }).depositUsd)).toBe(777);
    const week = planSeed({ ...base, marketSecs: 7 * 86400 });
    expect(Math.round(week.depositUsd)).toBe(2056);
    expect(week.basis).toBe("scenario");
  });
  it("reproduces the live run's seed: $50 at ≤10% until 6 h, 24 h, P 0.5 → $388.57", () => {
    expect(planSeed({ positionUsd: 50, limit: 0.1, windowSecs: 21600, marketSecs: 86400, seedPrice: 0.5 }).depositUsd.toFixed(2)).toBe("388.57");
  });
  it("refuses a limit at or under the 2% fee", () => {
    expect(() => planSeed({ positionUsd: 100, limit: 0.02, windowSecs: 3600, marketSecs: 86400, seedPrice: 0.5 })).toThrow(/2%/);
  });
  it("tops up an existing market from its live state", () => {
    const small = planTopUp(snap(), { positionUsd: 10, limit: 0.2, windowSecs: 3600 });
    expect(small.alreadyMet).toBe(true);
    const big = planTopUp(snap(), { positionUsd: 1000, limit: 0.1, windowSecs: 3600 });
    expect(big.depositUsd).toBeGreaterThan(0);
  });
});

describe("exitClock and riskReport", () => {
  it("places the live run's 10% crossing between T−6 h (9.02%) and T−3 h (11.93%), as predicted at seed time", () => {
    const c = exitClock(snap(), { side: "yes", tokensRaw: HOLDER_YES, limit: 0.1 });
    expect(c.crossingSecsBeforeClose).toBeGreaterThan(3 * 3600);
    expect(c.crossingSecsBeforeClose).toBeLessThan(6 * 3600);
    expect(c.basisNow).toBe("exact");
  });
  it("builds the report the /m/<market> page shows", () => {
    const r = riskReport(snap());
    expect(r.cells).toHaveLength(12);
    expect(r.poolValueUsdNow).toBeGreaterThan(0);
    expect(r.price).toBeCloseTo(pred.price, 9);
  });
});

describe("buildGuardedSwap", () => {
  const user = Keypair.generate().publicKey;
  const s = snap();
  const swapIx = new TransactionInstruction({ programId: PM_AMM_PROGRAM_ID, keys: [{ pubkey: user, isSigner: true, isWritable: true }, { pubkey: new PublicKey(fx.market), isSigner: false, isWritable: true }], data: Buffer.alloc(8) });
  const ixs = buildGuardedSwap({ user, market: s, swapIx, limitBps: 1000, windowSecs: 3600 });
  const byName = (n: string) => idl.instructions.find((i) => i.name === n)!;

  it("orders [set_policy, swap, assert_exit_safe, memo]", () => {
    expect(ixs.map((i) => i.programId.toBase58())).toEqual([GUARD_PROGRAM_ID, PM_AMM_PROGRAM_ID, GUARD_PROGRAM_ID, MEMO_PROGRAM_ID].map((k) => k.toBase58()));
    expect(ixs[3].data.toString()).toBe("exitra:v1");
    expect(buildGuardedSwap({ user, market: s, swapIx, limitBps: 1000, windowSecs: 3600, memo: false })).toHaveLength(3);
  });
  it("matches the deployed program's IDL: discriminators, arguments and account count", () => {
    expect([...ixs[0].data.subarray(0, 8)]).toEqual(byName("set_policy").discriminator);
    expect(ixs[0].data.readUInt16LE(8)).toBe(1000);
    expect(ixs[0].data.readUInt32LE(10)).toBe(3600);
    expect(ixs[0].keys).toHaveLength(byName("set_policy").accounts.length);
    expect([...ixs[2].data]).toEqual(byName("assert_exit_safe").discriminator);
    expect(ixs[2].keys).toHaveLength(byName("assert_exit_safe").accounts.length);
  });
  it("passes the signer's ATAs, the policy PDA and the instructions sysvar", () => {
    const k = ixs[2].keys.map((x) => x.pubkey.toBase58());
    expect(k[0]).toBe(user.toBase58());
    expect(k[1]).toBe(PublicKey.findProgramAddressSync([Buffer.from("policy"), user.toBuffer()], GUARD_PROGRAM_ID)[0].toBase58());
    expect(k[2]).toBe(fx.market);
    expect(k[3]).toBe(getAssociatedTokenAddressSync(new PublicKey(s.market.yesMint), user).toBase58());
    expect(k[4]).toBe(getAssociatedTokenAddressSync(new PublicKey(s.market.noMint), user).toBase58());
    expect(k[5]).toBe("Sysvar1nstructions1111111111111111111111111");
  });
  it("refuses what the program would refuse, before signing", () => {
    expect(() => buildGuardedSwap({ user, market: s, swapIx, limitBps: 200, windowSecs: 3600 })).toThrow(/201/);
    expect(() => buildGuardedSwap({ user, market: s, swapIx, limitBps: 5001, windowSecs: 3600 })).toThrow(/5000/);
    expect(() => buildGuardedSwap({ user, market: s, swapIx, limitBps: 1000, windowSecs: 8 * 86400 })).toThrow(/604800/);
    const other = new TransactionInstruction({ programId: PM_AMM_PROGRAM_ID, keys: [{ pubkey: user, isSigner: true, isWritable: true }], data: Buffer.alloc(8) });
    expect(() => buildGuardedSwap({ user, market: s, swapIx: other, limitBps: 1000, windowSecs: 3600 })).toThrow(/this market/);
  });
  it("previews the guard with the program's arithmetic", () => {
    const p = previewGuard(s, { side: "yes", tokensRaw: HOLDER_YES }, 1000, 3600);
    expect(p).toEqual(clock.guardCheck(s.state, s.now, "yes", HOLDER_YES, 1000, 3600));
    expect(p.ok).toBe(true);
  });
});
