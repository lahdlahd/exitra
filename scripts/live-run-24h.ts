/**
 * 24 h live run (brief M4): the Exit Clock's predicted haircut curve, recorded at seed time, vs real sells simulated
 * at checkpoints. Devnet only.
 *
 *   setup  npx tsx scripts/live-run-24h.ts setup --market <market seeded by seed-market.ts> [--usd 50]
 *          SIGNS (dev wallet + a throwaway holder key that lives only in memory): funds the holder with 0.02 SOL and
 *          $usd mUSDC, the holder buys $usd of YES, then writes docs/live-run-24h/prediction.json:
 *          the post-buy market state, the holder's public key and YES amount, the market's transaction list so far,
 *          the serialized "sell all YES" instruction, and the predicted curve (every 30 min to the close).
 *   check  npx tsx scripts/live-run-24h.ts check [--out docs/live-run-24h]
 *          SIGNS NOTHING, loads no key: simulateTransaction(sigVerify: false) of [compute limit, sell all YES] with the
 *          holder's PUBLIC key as fee payer. Reads the simulation's own Clock, and compares the simulated proceeds with
 *          the prediction at THAT timestamp (so a late checkpoint is still valid). Flags any other transaction on the
 *          market since setup. Writes checkpoint-<UTC>.json.
 *
 * Prediction, two forms, both recorded at seed time:
 *   chain-exact: chain.quoteSwap(post-buy state, sell all YES, at t), the M1-verified replica of PREDICT's swap.rs
 *   curve:       exact.haircut(tokens, P, L_eff(t)), the continuous model the clock chart draws (scenario)
 * Both assume no other trades and no LP withdrawals. If another transaction touches the market, the checkpoint says so.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { chain, curveState, decodeMarket, exact } from "@exitra/engine";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const USDC = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const CLOCK = new PublicKey("SysvarC1ock11111111111111111111111111111111");
const argv = process.argv.slice(2);
const mode = argv[0];
const arg = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const OUTDIR = resolve(ROOT, arg("out", "docs/live-run-24h")!);
const PRED = resolve(OUTDIR, "prediction.json");
const iso = (t: number) => new Date(t * 1000).toISOString().replace(".000Z", "Z");
const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Point = { t: number; utc: string; hoursLeft: number; exactOutRaw: string; exactLoss: number; curveLoss: number };
type Prediction = {
  market: string;
  holder: string;
  tokensRaw: string;
  price: number;
  markRaw: string;
  recordedAt: number;
  endTs: number;
  lZeroUsd: number;
  state: { lZero: number; reserveYes: number; reserveNo: number; lastAccrualTs: number; endTs: number; totalLpShares: number };
  knownSignatures: { signature: string }[];
  sellIx: { programId: string; keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; dataB64: string };
  planReference: string;
  curve: Point[];
};

async function conn() {
  const c = new Connection(process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com", "confirmed");
  if ((await c.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("Refusing to run: not devnet");
  return c;
}

function predict(state: chain.CurveState, tokens: bigint, P: number, lZeroUsd: number, t: number): Omit<Point, "t" | "utc" | "hoursLeft"> {
  const out = chain.quoteSwap(state, "yesToUsdc", tokens, t).userReceives;
  const mark = (Number(tokens) / 1e6) * P;
  return {
    exactOutRaw: out.toString(),
    exactLoss: 1 - Number(out) / 1e6 / mark,
    curveLoss: exact.haircut(Number(tokens) / 1e6, P, exact.lEffAt(lZeroUsd, state.endTs - t), "yes"),
  };
}

async function setup() {
  const { devnet, sdk } = await import("./lib/devnet.ts");
  const { connection: c, payer: dev, client } = await devnet();
  const market = new PublicKey(arg("market") ?? (() => { throw new Error("--market required"); })());
  const usdRaw = BigInt(Math.round(Number(arg("usd", "50")) * 1e6));
  if (existsSync(PRED)) throw new Error(`${PRED} exists: one live run per folder`);
  const m0 = decodeMarket(new Uint8Array((await c.getAccountInfo(market, "confirmed"))!.data));
  const yesMint = new PublicKey(m0.yesMint);
  const noMint = new PublicKey(m0.noMint);
  const authority = new PublicKey(m0.authority);
  const holder = Keypair.generate(); // in memory only; never saved or printed. Only its public key is kept.
  const h = holder.publicKey;

  // fund: 0.02 SOL + $usd mUSDC from the dev wallet
  const fund = await sendAndConfirmTransaction(
    c,
    new Transaction().add(
      SystemProgram.transfer({ fromPubkey: dev.publicKey, toPubkey: h, lamports: 20_000_000 }),
      createAssociatedTokenAccountIdempotentInstruction(dev.publicKey, ata(USDC, h), h, USDC),
      createTransferInstruction(ata(USDC, dev.publicKey), ata(USDC, h), dev.publicKey, usdRaw),
    ),
    [dev],
  );
  console.log(`funded holder ${h.toBase58()}: ${fund}`);

  // the holder buys $usd of YES
  const buyTx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(h, ata(yesMint, h), h, yesMint),
    createAssociatedTokenAccountIdempotentInstruction(h, ata(noMint, h), h, noMint),
    createAssociatedTokenAccountIdempotentInstruction(h, ata(USDC, sdk.PROTOCOL_DAO), sdk.PROTOCOL_DAO, USDC),
    createAssociatedTokenAccountIdempotentInstruction(h, ata(USDC, authority), authority, USDC),
    await client.ix.swap({ signer: h, market, direction: "usdcToYes", amountIn: Number(usdRaw), minOutput: 1, creatorAuthority: authority, collateralMint: USDC }),
  );
  const buy = await sendAndConfirmTransaction(c, buyTx, [holder]);
  console.log(`holder bought $${Number(usdRaw) / 1e6} of YES: ${buy}`);
  await sleep(2000);

  // record the prediction from the post-buy state
  const [mi, ti, ci] = await c.getMultipleAccountsInfo([market, ata(yesMint, h), CLOCK], "confirmed");
  const m = decodeMarket(new Uint8Array(mi!.data));
  const state = curveState(m);
  const tokens = ti!.data.readBigUInt64LE(64);
  const now = Number(ci!.data.readBigInt64LE(32));
  const P = chain.spotPrice(state);
  const lZeroUsd = state.lZero / 1e6;
  const sell = await client.ix.swap({ signer: h, market, direction: "yesToUsdc", amountIn: Number(tokens), minOutput: 1, creatorAuthority: authority, collateralMint: USDC });
  const curve: Point[] = [];
  for (let t = now; t < state.endTs; t += 1800) curve.push({ t, utc: iso(t), hoursLeft: (state.endTs - t) / 3600, ...predict(state, tokens, P, lZeroUsd, t) });
  const sigs = (await c.getSignaturesForAddress(market, { limit: 100 }, "confirmed")).map((s) => s.signature);
  const pred: Prediction = {
    market: market.toBase58(),
    holder: h.toBase58(),
    tokensRaw: tokens.toString(),
    price: P,
    markRaw: String(Math.round(Number(tokens) * P)),
    recordedAt: now,
    endTs: state.endTs,
    lZeroUsd,
    state: { lZero: state.lZero, reserveYes: state.reserveYes, reserveNo: state.reserveNo, lastAccrualTs: state.lastAccrualTs, endTs: state.endTs, totalLpShares: state.totalLpShares },
    knownSignatures: sigs.map((signature) => ({ signature })),
    sellIx: { programId: sell.programId.toBase58(), keys: sell.keys.map((k: any) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })), dataB64: Buffer.from(sell.data).toString("base64") },
    planReference: "plan (scenario): a $50 position exitable at ≤10% loss until 6 h before close, seed $388.57 at P0 = 0.5",
    curve,
  };
  mkdirSync(OUTDIR, { recursive: true });
  writeFileSync(PRED, JSON.stringify(pred, null, 2) + "\n");
  const at = (hl: number) => curve.reduce((a, b) => (Math.abs(b.hoursLeft - hl) < Math.abs(a.hoursLeft - hl) ? b : a));
  console.log(`prediction recorded at ${iso(now)} (close ${iso(state.endTs)}): ${Number(tokens) / 1e6} YES at P ${P.toFixed(6)}`);
  for (const hl of [23.5, 18, 12, 6, 3, 1]) {
    const p = at(hl);
    console.log(`  T−${p.hoursLeft.toFixed(1)} h ${p.utc}: chain-exact loss ${(p.exactLoss * 100).toFixed(3)}% · curve ${(p.curveLoss * 100).toFixed(3)}%`);
  }
  console.log(`known market transactions: ${sigs.length}`);
}

async function check() {
  const c = await conn();
  const pred: Prediction = JSON.parse(readFileSync(PRED, "utf8"));
  const market = new PublicKey(pred.market);
  const holder = new PublicKey(pred.holder);
  const m = decodeMarket(new Uint8Array((await c.getAccountInfo(market, "confirmed"))!.data));
  const usdcAta = ata(USDC, holder);
  const yesAta = ata(new PublicKey(m.yesMint), holder);
  const sellIx = new TransactionInstruction({
    programId: new PublicKey(pred.sellIx.programId),
    keys: pred.sellIx.keys.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
    data: Buffer.from(pred.sellIx.dataB64, "base64"),
  });
  const msg = new TransactionMessage({
    payerKey: holder,
    recentBlockhash: (await c.getLatestBlockhash("confirmed")).blockhash,
    instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), sellIx],
  }).compileToV0Message();
  const pre = await c.getMultipleAccountsInfo([usdcAta, yesAta], "confirmed");
  const usdcPre = pre[0]!.data.readBigUInt64LE(64);
  const yesPre = pre[1]!.data.readBigUInt64LE(64);
  const sim = await c.simulateTransaction(new VersionedTransaction(msg), {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
    accounts: { encoding: "base64", addresses: [usdcAta.toBase58(), CLOCK.toBase58()] },
  });
  // other transactions on the market since setup
  const sigs = await c.getSignaturesForAddress(market, { limit: 1000 }, "confirmed");
  const known = new Set(pred.knownSignatures.map((k) => k.signature));
  const others = sigs.filter((s) => !known.has(s.signature)).map((s) => ({ signature: s.signature, utc: s.blockTime ? iso(s.blockTime) : null, failed: !!s.err }));
  const state: chain.CurveState = { ...pred.state, resolved: false } as chain.CurveState;
  const tokens = BigInt(pred.tokensRaw);
  let result: Record<string, unknown>;
  if (sim.value.err) {
    result = { ok: false, error: sim.value.err, logs: (sim.value.logs ?? []).slice(-6) };
  } else {
    const acc = sim.value.accounts!.map((a) => Buffer.from(a!.data[0], "base64"));
    const proceeds = acc[0].readBigUInt64LE(64) - usdcPre;
    const t = Number(acc[1].readBigInt64LE(32));
    const p = predict(state, tokens, pred.price, pred.lZeroUsd, t);
    const mark = (Number(tokens) / 1e6) * pred.price;
    const loss = 1 - Number(proceeds) / 1e6 / mark;
    // same sell from the market's CURRENT state (always valid, even after other trades)
    const live = chain.quoteSwap(curveState(m), "yesToUsdc", tokens, t).userReceives;
    result = {
      ok: true,
      simClockUtc: iso(t),
      simClock: t,
      slot: sim.context.slot,
      hoursLeft: (pred.endTs - t) / 3600,
      holderYesRaw: yesPre.toString(),
      simulatedProceedsRaw: proceeds.toString(),
      simulatedLoss: loss,
      predictedAtSeed: { exactOutRaw: p.exactOutRaw, exactLoss: p.exactLoss, curveLoss: p.curveLoss },
      diffVsExactRaw: (proceeds - BigInt(p.exactOutRaw)).toString(),
      diffVsCurvePctPoints: (loss - p.curveLoss) * 100,
      quoteFromCurrentStateRaw: live.toString(),
      unitsConsumed: sim.value.unitsConsumed,
    };
  }
  const out = { checkedAt: iso(Math.floor(Date.now() / 1000)), market: pred.market, holder: pred.holder, otherTransactions: others, predictionStillValid: others.length === 0, ...result };
  mkdirSync(OUTDIR, { recursive: true });
  const f = resolve(OUTDIR, `checkpoint-${out.checkedAt.replace(/[:]/g, "")}.json`);
  writeFileSync(f, JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(out, null, 2));
  console.log(`→ ${f.replace(ROOT + "/", "")}`);
  if (others.length) console.log(`FLAG: ${others.length} other transaction(s) on the market since setup: the seed-time prediction no longer describes this state`);
}

(mode === "setup" ? setup() : mode === "check" ? check() : Promise.reject(new Error("usage: live-run-24h.ts setup|check"))).catch((e) => {
  console.error(String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[url]"));
  process.exit(1);
});
