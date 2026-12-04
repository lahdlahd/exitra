/**
 * Evidence for docs/GUARD_REVIEW.md (read-only, devnet):
 *  A. the guard's hard-coded Market byte offsets agree with the engine decoder (verified on live data in M1) on real markets;
 *  B. the accepted live guarded tx (LIVE_RUNS #7): the guard's logged numbers vs the app's clock.guardCheck from chain state.
 *   npx tsx scripts/guard-review-checks.ts
 */
import { readFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { clock, curveState, decodeMarket } from "@exitra/engine";
import { devnet } from "./lib/devnet.ts";

const OFF = { YES_MINT: 80, NO_MINT: 112, END_TS: 184, L_ZERO: 192, RESERVE_YES: 208, RESERVE_NO: 224, LAST_ACCRUAL_TS: 240, TOTAL_LP_SHARES: 296, RESOLVED: 312 };
const MARKETS = ["G6JQJvXZyV837zvAFDBF4c8j5UmiE8bJjCqri8W7RVDx", "FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it", "8F2HkUvxz9QVxKTvmFoRAok4hid1g5CEo2GCkTHo5TVj", "Earj3ksEXidnoehR3mNQwXGpUfCgJdanZznt3uhJHjJ8"];
// the accepted guarded tx is taken from LIVE_RUNS #7 (its "**Accepted**" row links the signature)
const runs = readFileSync(new URL("../docs/LIVE_RUNS.md", import.meta.url), "utf8");
const ACCEPTED = /\*\*Accepted\*\*.*?solscan\.io\/tx\/([1-9A-HJ-NP-Za-km-z]+)/.exec(runs)![1];

async function main() {
  const { connection: c } = await devnet();
  let bad = 0;
  console.log("A. offsets vs engine decoder");
  for (const a of MARKETS) {
    const ai = await c.getAccountInfo(new PublicKey(a), "confirmed");
    const d = Buffer.from(ai!.data);
    const m = decodeMarket(new Uint8Array(d));
    const pk = (o: number) => new PublicKey(d.subarray(o, o + 32)).toBase58();
    const u128 = (o: number) => (d.readBigUInt64LE(o + 8) << 64n) | d.readBigUInt64LE(o);
    const checks: [string, unknown, unknown][] = [
      ["size", d.length, 443],
      ["yes_mint", pk(OFF.YES_MINT), m.yesMint],
      ["no_mint", pk(OFF.NO_MINT), m.noMint],
      ["end_ts", Number(d.readBigInt64LE(OFF.END_TS)), m.endTs],
      ["l_zero", u128(OFF.L_ZERO).toString(), BigInt(m.lZeroBits).toString()],
      ["reserve_yes", u128(OFF.RESERVE_YES).toString(), BigInt(m.reserveYesBits).toString()],
      ["reserve_no", u128(OFF.RESERVE_NO).toString(), BigInt(m.reserveNoBits).toString()],
      ["last_accrual_ts", Number(d.readBigInt64LE(OFF.LAST_ACCRUAL_TS)), m.lastAccrualTs],
      ["total_lp_shares", u128(OFF.TOTAL_LP_SHARES).toString(), BigInt(m.totalLpSharesBits).toString()],
      ["resolved", d[OFF.RESOLVED] !== 0, m.resolved],
    ];
    const fails = checks.filter(([, x, y]) => String(x) !== String(y));
    bad += fails.length;
    console.log(`  ${a.slice(0, 8)}…  ${fails.length ? "MISMATCH " + fails.map((f) => f[0]).join(",") : `all ${checks.length} fields agree`}`);
  }

  console.log("\nB. accepted guarded tx: program log vs app preview from chain state");
  const tx = await c.getTransaction(ACCEPTED, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const log = tx!.meta!.logMessages!.find((l) => l.includes("exitra: side="))!;
  console.log(`  program: ${log.replace("Program log: ", "")}`);
  const sigs = await c.getSignaturesForAddress(new PublicKey(MARKETS[0]), { limit: 5 }, "confirmed");
  const after = sigs.filter((s) => (s.slot ?? 0) > tx!.slot && !s.err);
  if (after.length) {
    console.log(`  skipped: ${after.length} successful transaction(s) touched the market after it, so today's state is not the post-trade state`);
  } else {
    const ai = await c.getAccountInfo(new PublicKey(MARKETS[0]), "confirmed");
    const st = curveState(decodeMarket(new Uint8Array(ai!.data)));
    const amount = BigInt(/amount=(\d+)/.exec(log)![1]);
    const r = clock.guardCheck(st, tx!.blockTime!, "yes", amount, 5000, 3600);
    console.log(`  app:     amount=${amount} out_at_window=${r.outRaw} mark=${r.markRaw} haircut_bps=${r.haircutBps}  (state = market now; only failed txs since)`);
    const prog = { out: BigInt(/out_at_window=(\d+)/.exec(log)![1]), mark: BigInt(/mark=(\d+)/.exec(log)![1]), bps: Number(/haircut_bps=(\d+)/.exec(log)![1]) };
    console.log(`  diff:    out ${r.outRaw! - prog.out} raw, mark ${r.markRaw! - prog.mark} raw, ${r.haircutBps! - prog.bps} bps`);
  }
  process.exit(bad ? 1 : 0);
}
main().catch((e) => {
  console.error(String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[url]"));
  process.exit(1);
});
