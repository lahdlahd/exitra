/**
 * LP-withdrawal what-if vs the chain, DEVNET ONLY, on our own market (the dev wallet is its LP).
 *
 *   npx tsx scripts/lp-withdraw-check.ts --market <addr> [--fraction 0.5] [--buy-usd 5]
 *
 * 1. If the dev wallet holds no YES on the market, buy --buy-usd of YES (one transaction) to have a position.
 * 2. Before: the Exit Clock's what-if "<fraction> of liquidity withdraws now" for that position, exactly as the app
 *    computes it (engine clock.positionClock), at the current chain time.
 * 3. Withdraw that fraction of the dev wallet's LP shares (one transaction).
 * 4. After: compare the market account with the what-if's predicted state (engine clock.applyScenario replayed at the
 *    withdrawal's own clock), and a keyless simulateTransaction sell of the same YES with the prediction replayed at
 *    the simulation's clock. Prints only public data; writes docs/lp-withdraw/<market>.json.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ComputeBudgetProgram, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { Keypair } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { readFileSync } from "node:fs";
import { chain, clock, curveState, decodeMarket, i80f48 } from "@exitra/engine";
import { createRequire } from "node:module";
import { devnet } from "./lib/devnet.ts";
const BN = createRequire(import.meta.url)("bn.js");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLOCK = new PublicKey("SysvarC1ock11111111111111111111111111111111");
const USDC = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const argv = process.argv.slice(2);
const arg = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const iso = (t: number) => new Date(t * 1000).toISOString().replace(".000Z", "Z");
const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

/** Simulated (never sent) [create ATAs for a fresh public key, move the YES there, sell it]: sigVerify off, so no key
 *  exists or is needed for that holder. Measures the holder's USDC balance after the sell. */
async function simulateSell(c: any, client: any, market: PublicKey, post: any, yes: bigint, me: PublicKey, predicted: chain.CurveState, actual: chain.CurveState) {
  const h = Keypair.generate().publicKey;
  const yesMint = new PublicKey(post.yesMint);
  const hYes = ata(yesMint, h);
  const hUsdc = ata(USDC, h);
  const sellIx = await client.ix.swap({ signer: h, market, direction: "yesToUsdc", amountIn: Number(yes), minOutput: 1, creatorAuthority: new PublicKey(post.authority), collateralMint: USDC } as any);
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(me, hYes, h, yesMint),
    createAssociatedTokenAccountIdempotentInstruction(me, hUsdc, h, USDC),
    createAssociatedTokenAccountIdempotentInstruction(me, ata(new PublicKey(post.noMint), h), h, new PublicKey(post.noMint)),
    createTransferInstruction(ata(yesMint, me), hYes, me, yes),
    sellIx,
  ];
  const msg = new TransactionMessage({ payerKey: me, recentBlockhash: (await c.getLatestBlockhash("confirmed")).blockhash, instructions: ixs }).compileToV0Message();
  const sim = await c.simulateTransaction(new VersionedTransaction(msg), { sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts: { encoding: "base64", addresses: [hUsdc.toBase58(), CLOCK.toBase58()] } });
  if (sim.value.err) throw new Error(`sell simulation failed: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-3).join(" | ")}`);
  const acc = sim.value.accounts!.map((a: any) => Buffer.from(a!.data[0], "base64"));
  const proceeds = acc[0].readBigUInt64LE(64); // fresh account: starts at 0
  const tS = Number(acc[1].readBigInt64LE(32));
  const q = chain.quoteSwap(predicted, "yesToUsdc", yes, tS);
  const fromActual = chain.quoteSwap(actual, "yesToUsdc", yes, tS).userReceives;
  return {
    measurement: "simulated holder: a fresh public key (not the creator), YES moved to it inside the simulation",
    simClockUtc: iso(tS),
    slot: sim.context.slot,
    simulatedProceedsRaw: proceeds.toString(),
    whatIfReplayedRaw: q.userReceives.toString(),
    diffVsWhatIfRaw: (proceeds - q.userReceives).toString(),
    fromActualStateRaw: fromActual.toString(),
    diffVsActualStateRaw: (proceeds - fromActual).toString(),
    swapFeeRaw: q.feeOut.toString(),
  };
}

/** --recheck: rerun only the sell comparison against the saved prediction (flags any market transaction since). */
async function recheck() {
  const market = new PublicKey(arg("market")!);
  const f = resolve(ROOT, "docs/lp-withdraw", `${market.toBase58()}.json`);
  const saved = JSON.parse(readFileSync(f, "utf8"));
  const { connection: c, payer, client } = await devnet();
  const post = decodeMarket(new Uint8Array((await c.getAccountInfo(market, "confirmed"))!.data));
  const val = (field: string, k: "predicted" | "actual") => saved.state.find((r: any) => r.field === field)[k];
  const mk = (k: "predicted" | "actual"): chain.CurveState => ({ lZero: val("lZero", k), reserveYes: val("reserveYes", k), reserveNo: val("reserveNo", k), totalLpShares: val("totalLpShares", k), lastAccrualTs: Math.floor(Date.parse(saved.withdrawalClock) / 1000), endTs: Number(post.endTs), resolved: false });
  const withdrawSig = saved.transactions.find((t: any) => t.step.startsWith("withdraw")).signature;
  const since = await c.getSignaturesForAddress(market, { until: withdrawSig }, "confirmed");
  const sell = await simulateSell(c, client, market, post, BigInt(saved.position.tokensRaw), payer.publicKey, mk("predicted"), mk("actual"));
  console.log(`market transactions since the withdrawal: ${since.length}`);
  console.log("sell after the withdrawal:", sell);
  saved.sellFirstAttempt = { ...saved.sell, note: "holder = the dev wallet, which is also the market's creator: its USDC delta includes the creator's half of the 2% fee, so it overstates the sale" };
  saved.sell = { ...sell, marketTransactionsSinceWithdrawal: since.length };
  writeFileSync(f, JSON.stringify(saved, null, 2) + "\n");
  console.log(`→ ${f.replace(ROOT + "/", "")}`);
}

async function main() {
  if (argv.includes("--recheck")) return recheck();
  const market = new PublicKey(arg("market")!);
  const fractionWanted = Number(arg("fraction", "0.5"));
  const buyUsd = Number(arg("buy-usd", "5"));
  const { connection: c, payer, client } = await devnet();
  const me = payer.publicKey;
  const readMarket = async () => decodeMarket(new Uint8Array((await c.getAccountInfo(market, "confirmed"))!.data));
  const chainNow = async () => Number((await c.getAccountInfo(CLOCK, "confirmed"))!.data.readBigInt64LE(32));
  const tokenBal = async (a: PublicKey) => {
    const i = await c.getAccountInfo(a, "confirmed");
    return i ? i.data.readBigUInt64LE(64) : 0n;
  };
  let m = await readMarket();
  if (m.authority !== me.toBase58()) throw new Error("not our market (authority is not the dev wallet)");
  const yesAta = ata(new PublicKey(m.yesMint), me);
  const txs: { step: string; signature: string }[] = [];

  // 1. a position to watch
  let yes = await tokenBal(yesAta);
  if (yes === 0n) {
    const sig = await client.send.swap(market, "usdcToYes", Math.round(buyUsd * 1e6), 1);
    txs.push({ step: `buy $${buyUsd} YES`, signature: sig });
    console.log(`buy: ${sig}`);
    yes = await tokenBal(yesAta);
    m = await readMarket();
  }
  console.log(`position: ${Number(yes) / 1e6} YES`);

  // 2. the app's what-if, before
  const lp = await client.fetchLpPosition(market, me);
  if (!lp) throw new Error("the dev wallet has no LP position on this market");
  const sharesBits = BigInt(lp.shares.toString());
  const totalBits = m.totalLpSharesBits;
  const burnBits = (sharesBits * BigInt(Math.round(fractionWanted * 1e6))) / 1_000_000n;
  const fraction = Number(burnBits) / Number(totalBits); // of the whole pool
  const pre = curveState(m);
  const t0 = await chainNow();
  const label = `${(fraction * 100).toFixed(2)}% of liquidity withdraws now`;
  const whatIf = clock.positionClock({ state: pre, now: t0, side: "yes", tokensRaw: yes, limit: 0.1, scenario: { kind: "withdraw", fraction, label } });
  const asIs = clock.positionClock({ state: pre, now: t0, side: "yes", tokensRaw: yes, limit: 0.1 });
  console.log(`before (chain time ${iso(t0)}): LP shares ours ${i80f48(sharesBits)} of ${i80f48(totalBits)}; burning ${i80f48(burnBits)} = ${(fraction * 100).toFixed(4)}% of the pool`);
  console.log(`what-if (app): sell now pays $${asIs.exitNowUsd!.toFixed(6)} as-is → $${whatIf.exitNowUsd!.toFixed(6)} after the withdrawal; crossing ${asIs.crossingSecsBeforeClose === null ? "never" : (asIs.crossingSecsBeforeClose / 3600).toFixed(3) + " h"} → ${whatIf.crossingSecsBeforeClose === null ? "never" : (whatIf.crossingSecsBeforeClose / 3600).toFixed(3) + " h"} before close`);

  // 3. the real withdrawal
  const wsig = await client.send.withdrawLiquidity(market, new BN(burnBits.toString()));
  txs.push({ step: `withdraw ${(fraction * 100).toFixed(2)}% of the pool`, signature: wsig });
  console.log(`withdraw: ${wsig}`);
  const post = await readMarket();
  const tW = Number(post.lastAccrualTs); // the withdrawal accrues first, so this is its own clock

  // 4a. state: predicted (what-if replayed at the withdrawal's clock) vs actual
  const predicted = clock.applyScenario(pre, tW, { kind: "withdraw", fraction, label });
  const actual = curveState(post);
  const rows = (["lZero", "reserveYes", "reserveNo", "totalLpShares"] as const).map((k) => ({
    field: k,
    predicted: predicted[k],
    actual: actual[k],
    diff: actual[k] - predicted[k],
    relDiff: predicted[k] === 0 ? null : (actual[k] - predicted[k]) / predicted[k],
  }));
  console.table(rows);

  // 4b. sell: keyless simulation from a holder that is NOT the market's creator (the creator collects half the 2% fee,
  //     so a creator's own USDC balance would overstate the sale), vs the what-if replayed at the simulation's clock
  const sell = await simulateSell(c, client, market, post, yes, me, predicted, actual);
  console.log("sell after the withdrawal:", sell);

  const out = {
    market: market.toBase58(),
    lp: me.toBase58(),
    position: { side: "yes", tokensRaw: yes.toString() },
    fraction,
    before: { chainTime: iso(t0), whatIf: { label, exitNowUsd: whatIf.exitNowUsd, crossingSecsBeforeClose: whatIf.crossingSecsBeforeClose }, asIs: { exitNowUsd: asIs.exitNowUsd, crossingSecsBeforeClose: asIs.crossingSecsBeforeClose } },
    withdrawalClock: iso(tW),
    state: rows,
    sell,
    transactions: txs,
  };
  const f = resolve(ROOT, "docs/lp-withdraw", `${market.toBase58()}.json`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(out, null, 2) + "\n");
  console.log(`→ ${f.replace(ROOT + "/", "")}`);
}
main().catch((e) => {
  console.error(String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[url]").slice(0, 600));
  process.exit(1);
});
