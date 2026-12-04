/**
 * LIVE_RUNS #1 follow-up on the planner's test market (devnet). Signs nothing, sends nothing.
 *   npx tsx scripts/live-check.ts --market FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it
 *
 * (1) Computed after the fact from unchanged state: the chain-exact sell of the planned position (100 YES = $50 at
 *     P 0.5) at the 6 h-before-close point, vs the plan's 10% and the continuous haircut curve at that point.
 *     Valid only if the market has had no transaction since the seed (checked here).
 * (2a) Live simulation now: ONE unsigned transaction [buy ≥100 YES, sell 100 YES] via simulateTransaction
 *     (sigVerify off), so the sell runs on the real program at the simulation's own clock time. The simulated buy
 *     shifts the price first, so the comparison is against EXITRA's prediction at the post-buy state and that time:
 *     the chain-exact quote (raw units) and the continuous haircut curve.
 */
import { ComputeBudgetProgram, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { chain, curveState, decodeMarket, exact } from "@exitra/engine";
import { COLLATERAL_MINT, devnet, sdk } from "./lib/devnet.ts";

const argv = process.argv.slice(2);
const market = new PublicKey(argv[argv.indexOf("--market") + 1]);
const POS = 100_000_000n; // 100 YES: the plan's $50 at P 0.5
const WINDOW = 21_600; // plan: 6 h before close
const CLOCK = new PublicKey("SysvarC1ock11111111111111111111111111111111");
const iso = (t: number) => new Date(t * 1000).toISOString().replace(".000", "");
const usd = (raw: bigint | number) => (Number(raw) / 1e6).toFixed(6);
const pct = (x: number) => `${(x * 100).toFixed(3)}%`;
const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);
const u64 = (b: Buffer, o: number) => b.readBigUInt64LE(o);

async function main() {
  const { connection: c, payer, client } = await devnet();
  const sigs = await c.getSignaturesForAddress(market, { limit: 10 }, "confirmed");
  const mi = await c.getAccountInfo(market, "confirmed");
  if (!mi) throw new Error("market not found");
  const m = decodeMarket(new Uint8Array(mi.data));
  const state = curveState(m);
  const P0 = chain.spotPrice(state);
  const L0usd = state.lZero / 1e6;
  console.log(`market ${market.toBase58()} · close ${iso(state.endTs)} · transactions ever: ${sigs.length} · price ${P0.toFixed(6)}`);

  // ---------------- (1) computed after the fact from unchanged state ----------------
  const t6 = state.endTs - WINDOW;
  console.log(`\n(1) computed after the fact from unchanged state — sell 100 YES at ${iso(t6)} (6 h before close)`);
  if (sigs.length !== 1) console.log("    WARNING: the market has transactions after the seed; (1) is NOT valid");
  const out6 = chain.quoteSwap(state, "yesToUsdc", POS, t6).userReceives;
  const mark6 = (Number(POS) / 1e6) * P0;
  const loss6 = 1 - Number(out6) / 1e6 / mark6;
  const curve6 = exact.haircut(Number(POS) / 1e6, P0, exact.lEffAt(L0usd, WINDOW), "yes");
  console.log(`    plan (scenario): 10.000% at this point (seed sized so the loss reaches the limit 6 h before close)`);
  console.log(`    haircut curve (scenario, continuous model): ${pct(curve6)}`);
  console.log(`    chain-exact replica (swap.rs incl. accrual, M1-verified): receives ${usd(out6)} mUSDC (${out6} raw) vs mark $${mark6.toFixed(6)} → loss ${pct(loss6)} (${(loss6 * 1e4).toFixed(4)} bps)`);

  // ---------------- (2a) live simulation now ----------------
  const user = payer.publicKey;
  const yesMint = new PublicKey(m.yesMint);
  const noMint = new PublicKey(m.noMint);
  const authority = new PublicKey(m.authority);
  const usdcAta = ata(COLLATERAL_MINT, user);
  const yesAta = ata(yesMint, user);
  const nowGuess = Math.floor(Date.now() / 1000);
  // smallest buy (to 0.01 mUSDC) that yields ≥ 100.5 YES at the expected time, so the sell of exactly 100 YES is covered
  let lo = 40_000_000n, hi = 80_000_000n;
  while (hi - lo > 10_000n) {
    const mid = (lo + hi) / 2n;
    if (chain.quoteSwap(state, "usdcToYes", mid, nowGuess).userReceives >= 100_500_000n) hi = mid;
    else lo = mid;
  }
  const buyIn = hi;
  const pre = await c.getMultipleAccountsInfo([usdcAta, yesAta], "confirmed");
  const tok = (a: { data: Buffer } | null) => (a ? u64(a.data, 64) : 0n);
  const usdcPre = tok(pre[0]);
  const yesPre = tok(pre[1]);
  if (usdcPre < buyIn) throw new Error(`dev wallet has ${usd(usdcPre)} mUSDC, needs ${usd(buyIn)} for the simulated buy`);
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(user, yesAta, user, yesMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(noMint, user), user, noMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(COLLATERAL_MINT, sdk.PROTOCOL_DAO), sdk.PROTOCOL_DAO, COLLATERAL_MINT),
  ];
  if (!authority.equals(user)) ixs.push(createAssociatedTokenAccountIdempotentInstruction(user, ata(COLLATERAL_MINT, authority), authority, COLLATERAL_MINT));
  ixs.push(await client.ix.swap({ signer: user, market, direction: "usdcToYes", amountIn: Number(buyIn), minOutput: 1, creatorAuthority: authority, collateralMint: COLLATERAL_MINT }));
  ixs.push(await client.ix.swap({ signer: user, market, direction: "yesToUsdc", amountIn: Number(POS), minOutput: 1, creatorAuthority: authority, collateralMint: COLLATERAL_MINT }));
  const msg = new TransactionMessage({ payerKey: user, recentBlockhash: (await c.getLatestBlockhash("confirmed")).blockhash, instructions: ixs }).compileToV0Message();
  const sim = await c.simulateTransaction(new VersionedTransaction(msg), {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
    accounts: { encoding: "base64", addresses: [usdcAta.toBase58(), yesAta.toBase58(), CLOCK.toBase58()] },
  });
  if (sim.value.err) {
    console.log((sim.value.logs ?? []).slice(-8).join("\n"));
    throw new Error(`simulation failed: ${JSON.stringify(sim.value.err)}`);
  }
  const acc = sim.value.accounts!.map((a) => Buffer.from(a!.data[0], "base64"));
  const usdcPost = u64(acc[0], 64);
  const yesPost = u64(acc[1], 64);
  const simTime = Number(acc[2].readBigInt64LE(32));
  const bought = yesPost - yesPre + POS;
  const usdcDelta = usdcPost - usdcPre; // = −buyIn + sell proceeds + creator fee cuts kept (see below)

  // EXITRA's prediction at the post-buy state and the simulation's clock time
  const buyQ = chain.quoteSwap(state, "usdcToYes", buyIn, simTime);
  const post: chain.CurveState = { ...state, reserveYes: buyQ.xNew, reserveNo: buyQ.yNew, lastAccrualTs: simTime };
  const Ppost = chain.spotPrice(post);
  const sellQuote = chain.quoteSwap(post, "yesToUsdc", POS, simTime);
  const sellQ = sellQuote.userReceives;
  // swap.rs:241-244: total fee split, creator_cut = fee − ⌊fee/2⌋. The dev wallet created this market, so its
  // creator cut of BOTH swaps lands back in the same USDC account; remove it to isolate the sell's proceeds.
  const cut = (fee: bigint) => fee - fee / 2n;
  const creatorCuts = cut(buyQ.feeIn + buyQ.feeOut) + cut(sellQuote.feeIn + sellQuote.feeOut);
  const sellOut = usdcDelta + buyIn - creatorCuts;
  const secsLeft = state.endTs - simTime;
  const markPost = (Number(POS) / 1e6) * Ppost;
  const curveNow = exact.haircut(Number(POS) / 1e6, Ppost, exact.lEffAt(L0usd, secsLeft), "yes");
  const lossSim = 1 - Number(sellOut) / 1e6 / markPost;
  console.log(`\n(2a) live simulation at T−${(secsLeft / 3600).toFixed(2)} h (simulation clock ${iso(simTime)}, slot ${sim.context.slot}); price shifted by the simulated buy`);
  console.log(`    simulated buy: ${usd(buyIn)} mUSDC → ${usd(bought)} YES (predicted ${usd(buyQ.userReceives)}, diff ${bought - buyQ.userReceives} raw); price ${P0.toFixed(6)} → ${Ppost.toFixed(6)}`);
  console.log(`    USDC balance change in the simulation: ${usd(usdcDelta)} = −buy ${usd(buyIn)} + sell proceeds + creator fee cuts ${usd(creatorCuts)} (wallet is the market creator)`);
  console.log(`    simulated sell of 100 YES: receives ${usd(sellOut)} mUSDC`);
  console.log(`    EXITRA chain-exact quote at post-buy state, same time: ${usd(sellQ)} mUSDC (diff ${sellOut - sellQ} raw units)`);
  console.log(`    loss vs mark at post-buy price ($${markPost.toFixed(6)}): simulated ${pct(lossSim)} · haircut curve (scenario, continuous) ${pct(curveNow)}`);
  console.log(`    compute units: ${sim.value.unitsConsumed}`);
}
main().catch((e) => {
  console.error(String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[url]"));
  process.exit(1);
});
