import "server-only";
/**
 * Devnet transaction building (unsigned) and relaying (already signed). The browser signs; this server never holds a key.
 * MAINNET IS REFUSED IN CODE: every entry point calls devnetOnly(), which checks both the requested network and the
 * RPC's genesis hash (amendment A1: mainnet is read-only).
 */
import { createRequire } from "node:module";
import { createHash, randomBytes } from "node:crypto";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { chain, clock, curveState, decodeClockUnixTimestamp, decodeMarket, decodeTokenAmount, product } from "@exitra/engine";
import { networkConfig, type Network } from "./network";
import { classifyTxFailure, type TxFailure } from "./tx-errors";
import { scrub } from "./scrub";

// @anchor-lang/core is CommonJS; load it and the SDK through require (as scripts/lib/devnet.ts does).
const require = createRequire(import.meta.url);
const anchor = require("@anchor-lang/core");
const sdk = require("@pm-amm/sdk") as typeof import("@pm-amm/sdk");

export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
export const COLLATERAL_MINT = new PublicKey(process.env.COLLATERAL_MINT || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
/** Memo on every swap the app builds (see buildSwap). */
export const APP_SWAP_MEMO = "exitra:v1";
const CLOCK = new PublicKey("SysvarC1ock11111111111111111111111111111111");

// ---------------- exitra_guard (devnet; docs/LIVE_RUNS.md #7, docs/GUARD_REVIEW.md) ----------------
export const GUARD_PROGRAM_ID = new PublicKey("5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ");
const anchorDisc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
const policyPda = (user: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("policy"), user.toBuffer()], GUARD_PROGRAM_ID)[0];

/** [set_policy(limit, window), …swap…, assert_exit_safe]: the policy enforced is exactly the one the panel shows. */
function guardInstructions(user: PublicKey, market: PublicKey, yesAta: PublicKey, noAta: PublicKey, limitBps: number, windowSecs: number) {
  const data = Buffer.alloc(14);
  anchorDisc("set_policy").copy(data, 0);
  data.writeUInt16LE(limitBps, 8);
  data.writeUInt32LE(windowSecs, 10);
  const setPolicy = new TransactionInstruction({
    programId: GUARD_PROGRAM_ID,
    data,
    keys: [
      { pubkey: user, isSigner: true, isWritable: true },
      { pubkey: policyPda(user), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
  });
  const assertExitSafe = new TransactionInstruction({
    programId: GUARD_PROGRAM_ID,
    data: Buffer.from(anchorDisc("assert_exit_safe")),
    keys: [
      { pubkey: user, isSigner: true, isWritable: false },
      { pubkey: policyPda(user), isSigner: false, isWritable: false },
      { pubkey: market, isSigner: false, isWritable: false },
      { pubkey: yesAta, isSigner: false, isWritable: false },
      { pubkey: noAta, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
    ],
  });
  return { setPolicy, assertExitSafe };
}

export class TxError extends Error {
  constructor(public status: number, message: string, public failure?: TxFailure) {
    super(scrub(message));
  }
}

let genesisOk: string | null = null;

/** The only way to get a connection in this module. Throws unless the network is devnet AND the RPC really is devnet. */
export async function devnetOnly(network: Network | string | undefined): Promise<Connection> {
  if (network !== "devnet") throw new TxError(403, "Transactions are devnet only. Mainnet is read-only in EXITRA.");
  const cfg = networkConfig("devnet");
  const connection = new Connection(cfg.rpcUrl!, "confirmed");
  if (genesisOk !== cfg.rpcUrl) {
    const g = await connection.getGenesisHash();
    if (g !== DEVNET_GENESIS) throw new TxError(403, "Refusing: the configured devnet RPC is not devnet.");
    genesisOk = cfg.rpcUrl;
  }
  return connection;
}

function clientFor(connection: Connection, user: PublicKey) {
  const wallet = {
    publicKey: user,
    signTransaction: async () => {
      throw new Error("server never signs");
    },
    signAllTransactions: async () => {
      throw new Error("server never signs");
    },
  };
  const provider = new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
  return sdk.PmAmmClient.fromProvider(provider, PROGRAM_ID, COLLATERAL_MINT);
}

export function parseKey(s: unknown, what: string): PublicKey {
  try {
    return new PublicKey(String(s));
  } catch {
    throw new TxError(400, `Invalid ${what} address.`);
  }
}

async function toTx(connection: Connection, payer: PublicKey, ixs: TransactionInstruction[]) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  return { tx: Buffer.from(new VersionedTransaction(msg).serialize()).toString("base64"), lastValidBlockHeight };
}

async function marketAndClock(connection: Connection, market: PublicKey) {
  const [mi, ci] = await connection.getMultipleAccountsInfo([market, CLOCK], "confirmed");
  if (!mi || !mi.owner.equals(PROGRAM_ID)) throw new TxError(404, "Not a PREDICT pm-AMM market on devnet.");
  return { m: decodeMarket(new Uint8Array(mi.data)), now: decodeClockUnixTimestamp(new Uint8Array(ci!.data)) };
}

// ---------------- swap (buy / sell) ----------------

/** min_output = quote × (1 − 0.5%): if the price drifts more than this before the swap lands, the program refuses it (SlippageExceeded) instead of filling it. */
export const SLIPPAGE = 0.005;

export async function buildSwap(p: { network: string; wallet: string; market: string; direction: chain.Direction; amountRaw: string; limit?: number; windowSecs?: number; guard?: boolean }) {
  const connection = await devnetOnly(p.network);
  const user = parseKey(p.wallet, "wallet");
  const market = parseKey(p.market, "market");
  if (!["usdcToYes", "usdcToNo", "yesToUsdc", "noToUsdc"].includes(p.direction)) throw new TxError(400, "Unsupported direction.");
  const amountIn = BigInt(p.amountRaw);
  if (amountIn <= 0n) throw new TxError(400, "Amount must be positive.");
  const { m, now } = await marketAndClock(connection, market);
  const state = curveState(m);
  let quote: chain.SwapQuote;
  try {
    quote = chain.quoteSwap(state, p.direction, amountIn, now);
  } catch (e) {
    const f = classifyTxFailure((e as Error).message);
    throw new TxError(422, f.code === "rejected" ? "The program would refuse this swap, so nothing was built." : f.message, f);
  }
  const minOutput = (quote.userReceives * BigInt(Math.round((1 - SLIPPAGE) * 10_000))) / 10_000n; // floor: never above the tolerance
  if (minOutput <= 0n) throw new TxError(422, "Trade too small: the minimum output would round to 0.");

  const yesMint = new PublicKey(m.yesMint);
  const noMint = new PublicKey(m.noMint);
  const authority = new PublicKey(m.authority);
  const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);
  const ixs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(COLLATERAL_MINT, user), user, COLLATERAL_MINT),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(yesMint, user), user, yesMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(noMint, user), user, noMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(COLLATERAL_MINT, sdk.PROTOCOL_DAO), sdk.PROTOCOL_DAO, COLLATERAL_MINT),
  ];
  if (!authority.equals(user)) ixs.push(createAssociatedTokenAccountIdempotentInstruction(user, ata(COLLATERAL_MINT, authority), authority, COLLATERAL_MINT));
  const client = clientFor(connection, user);
  let guard: { limitBps: number; windowSecs: number; program: string } | null = null;
  let guardIx: ReturnType<typeof guardInstructions> | null = null;
  if (p.guard) {
    const limitBps = Math.round((p.limit ?? 0) * 10_000);
    if (!(limitBps >= 201 && limitBps <= 5000)) throw new TxError(400, "The guard needs a loss limit from 2.01% to 50%.");
    if (!(Number.isInteger(p.windowSecs) && p.windowSecs! >= 0 && p.windowSecs! <= 7 * 86_400)) throw new TxError(400, "The guard needs a window from 0 to 7 days.");
    guardIx = guardInstructions(user, market, ata(yesMint, user), ata(noMint, user), limitBps, p.windowSecs!);
    guard = { limitBps, windowSecs: p.windowSecs!, program: GUARD_PROGRAM_ID.toBase58() };
    ixs.push(guardIx.setPolicy);
  }
  ixs.push(
    await client.ix.swap({ signer: user, market, direction: p.direction, amountIn: Number(amountIn), minOutput: Number(minOutput), creatorAuthority: authority, collateralMint: COLLATERAL_MINT }),
  );
  if (guardIx) ixs.push(guardIx.assertExitSafe);
  // On-chain usage marker: every swap the app builds carries this memo, so app trades are countable from the chain
  // (scripts/stats.ts reads it from PREDICT's signature list). No accounts, no data beyond the tag.
  ixs.push(new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(APP_SWAP_MEMO, "utf8") }));

  // The guard's check (exitra_guard::assert_exit_safe, same arithmetic: clock.guardCheck) on the position held AFTER this
  // trade: exitable at ≤ limit for at least the next `windowSecs`. Scenario (no withdrawals, no other trades, same price).
  let check: { ok: boolean; reason: string; haircutBps: number | null; side: "yes" | "no"; tokensAfter: string; windowSecs: number } | null = null;
  if (p.limit && p.windowSecs !== undefined) {
    if (!(p.windowSecs >= 0 && p.windowSecs <= 7 * 86_400)) throw new TxError(400, "Window must be within 0–7 days.");
    const side = p.direction === "usdcToYes" || p.direction === "yesToUsdc" ? "yes" : "no";
    const [ai] = await connection.getMultipleAccountsInfo([ata(side === "yes" ? yesMint : noMint, user)], "confirmed");
    const held = ai ? decodeTokenAmount(new Uint8Array(ai.data)) : 0n;
    const after = p.direction.startsWith("usdc") ? held + quote.userReceives : held - amountIn;
    if (after > 0n) {
      const post: chain.CurveState = { ...state, reserveYes: quote.xNew, reserveNo: quote.yNew, lastAccrualTs: now };
      const r = clock.guardCheck(post, now, side, after, Math.round(p.limit * 10_000), p.windowSecs);
      check = { ok: r.ok, reason: r.reason, haircutBps: r.haircutBps, side, tokensAfter: after.toString(), windowSecs: p.windowSecs };
    }
  }
  const built = await toTx(connection, user, ixs);
  return {
    ...built,
    quote: { amountIn: amountIn.toString(), userReceives: quote.userReceives.toString(), minOutput: minOutput.toString(), slippage: SLIPPAGE, priceNew: quote.priceNew, basis: "exact" as const },
    check,
    guard,
  };
}

// ---------------- create market with the planner's seed ----------------

export async function buildCreateMarket(p: {
  network: string;
  wallet: string;
  name: string;
  hours: number;
  positionUsd: number;
  limit: number;
  windowHours: number;
  seedPrice: number;
  band?: [number, number];
}) {
  const connection = await devnetOnly(p.network);
  const user = parseKey(p.wallet, "wallet");
  const name = String(p.name ?? "").trim();
  if (!name || Buffer.byteLength(name) > 64) throw new TxError(400, "Name must be 1–64 bytes.");
  if (!(p.hours > 0 && p.hours <= 24 * 60)) throw new TxError(400, "Market length must be within 60 days.");
  let plan: ReturnType<typeof product.plan>;
  try {
    plan = product.plan({ positionUsd: p.positionUsd, limit: p.limit, windowSecs: p.windowHours * 3600, marketSecs: p.hours * 3600, seedPrice: p.seedPrice, priceBand: p.band });
  } catch (e) {
    throw new TxError(400, (e as Error).message);
  }
  const depositUsd = Math.ceil(plan.depositUsd * 100) / 100;
  const usdcAta = getAssociatedTokenAddressSync(COLLATERAL_MINT, user);
  const bi = await connection.getAccountInfo(usdcAta);
  const bal = bi ? Number(decodeTokenAmount(new Uint8Array(bi.data))) / 1e6 : 0;
  if (bal < depositUsd) throw new TxError(422, `This wallet holds ${bal.toFixed(2)} mUSDC; the plan needs ${depositUsd.toFixed(2)}.`);

  const client = clientFor(connection, user);
  const marketId = randomBytes(6).readUIntLE(0, 6);
  const market = client.marketPda(marketId) as PublicKey;
  const endTs = Math.floor(Date.now() / 1000) + Math.round(p.hours * 3600);
  const memo = `exitra:plan:v1 market=${market.toBase58()} pos=${p.positionUsd} lim=${p.limit} win=${p.windowHours * 3600} len=${Math.round(p.hours * 3600)} p0=${p.seedPrice} band=${p.band ? p.band.join("-") : p.seedPrice} seed=${depositUsd.toFixed(2)}`;
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    await client.ix.initializeMarket({ authority: user, marketId, endTs, name, initialPriceBps: Math.round(p.seedPrice * 10_000), collateralMint: COLLATERAL_MINT }),
    createAssociatedTokenAccountIdempotentInstruction(user, usdcAta, user, COLLATERAL_MINT),
    await client.ix.depositLiquidity({ signer: user, market, amount: Math.round(depositUsd * 1e6), collateralMint: COLLATERAL_MINT }),
    new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: user, isSigner: true, isWritable: false }], data: Buffer.from(memo, "utf8") }),
  ];
  return { ...(await toTx(connection, user, ixs)), market: market.toBase58(), memo, depositUsd, sentence: plan.sentence };
}

// ---------------- relay a signed transaction ----------------

/**
 * Swap in a fresh blockhash right before the wallet signs. A transaction built at Preview carries the blockhash of that
 * moment, which expires after ~60-90 s; a user who waits before signing would get "Blockhash not found". Only the
 * blockhash changes: the instructions (and so the previewed min_output) stay exactly as the user saw them. The
 * transaction must still be unsigned (a signature would no longer match the new message). The server signs nothing.
 */
export async function refreshBlockhash(p: { network: string; tx: string }) {
  const connection = await devnetOnly(p.network);
  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(String(p.tx), "base64"));
  } catch {
    throw new TxError(400, "Not a serialized transaction.");
  }
  if (tx.signatures.some((sig) => sig.some((b) => b !== 0))) throw new TxError(400, "Only unsigned transactions can be refreshed.");
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.message.recentBlockhash = blockhash;
  return { tx: Buffer.from(tx.serialize()).toString("base64"), lastValidBlockHeight };
}

export async function sendSigned(p: { network: string; tx: string }) {
  const connection = await devnetOnly(p.network);
  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(String(p.tx), "base64"));
  } catch {
    throw new TxError(400, "Not a serialized transaction.");
  }
  let sig: string;
  try {
    sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed" });
  } catch (e) {
    // never return raw RPC text: classify it into a plain-language message (lib/tx-errors.ts)
    const f = classifyTxFailure((e as Error).message ?? String(e), (e as { logs?: string[] }).logs ?? []);
    throw new TxError(422, f.message, f);
  }
  try {
    const bh = await connection.getLatestBlockhash("confirmed");
    const res = await connection.confirmTransaction({ signature: sig, ...bh }, "confirmed");
    if (res.value.err) {
      const f = classifyTxFailure(JSON.stringify(res.value.err));
      return { signature: sig, ok: false, err: f.message, failure: f };
    }
    return { signature: sig, ok: true, err: null };
  } catch (e) {
    const f = classifyTxFailure("was not confirmed in time");
    return { signature: sig, ok: false, err: f.message, failure: f };
  }
}

// ---------------- balances and burner funding ----------------

export async function balances(p: { network: string; wallet: string; market?: string }) {
  const connection = await devnetOnly(p.network);
  const user = parseKey(p.wallet, "wallet");
  const keys = [getAssociatedTokenAddressSync(COLLATERAL_MINT, user)];
  let mints: { yes: PublicKey; no: PublicKey } | null = null;
  if (p.market) {
    const { m } = await marketAndClock(connection, parseKey(p.market, "market"));
    mints = { yes: new PublicKey(m.yesMint), no: new PublicKey(m.noMint) };
    keys.push(getAssociatedTokenAddressSync(mints.yes, user), getAssociatedTokenAddressSync(mints.no, user));
  }
  const [infos, lamports] = await Promise.all([connection.getMultipleAccountsInfo(keys, "confirmed"), connection.getBalance(user, "confirmed")]);
  const amt = (i: (typeof infos)[number]) => (i ? decodeTokenAmount(new Uint8Array(i.data)).toString() : "0");
  return { sol: lamports / 1e9, usdcRaw: amt(infos[0]), yesRaw: mints ? amt(infos[1]) : null, noRaw: mints ? amt(infos[2]) : null };
}

// ---- devnet SOL sponsor (devnet's RPC airdrop is closed) ----
// EXITRA_DEVNET_SPONSOR_KEY: a DEVNET-ONLY keypair (JSON byte array), set by Lahd in the Vercel dashboard.
// The key is never logged, returned or put in an error message: parse failures map to one fixed string.
// Rules, checked in this order:
//   (a) devnet only: the caller (fundDevnet) has already passed devnetOnly() — network === "devnet" AND devnet genesis hash.
//   (c) per IP: at most SPONSOR_PER_IP_PER_DAY grants per client IP per 24 h, and SPONSOR_PER_HOUR in total per hour.
//       These counters live in server memory, so they are per instance (best effort on serverless).
//   (b) once per address, checked ON CHAIN (durable across instances): refused if the wallet already holds ≥ 0.01 SOL,
//       or if any of its past transactions involves the sponsor's address.
//   Then it sends a fixed SPONSOR_LAMPORTS (0.05 devnet SOL).
const SPONSOR_LAMPORTS = 50_000_000; // 0.05 devnet SOL, fixed
const SPONSOR_PER_IP_PER_DAY = 3;
const SPONSOR_PER_HOUR = 30;
const ipLog = new Map<string, number[]>();
let hourLog: number[] = [];

function sponsorKey(): Keypair | null {
  const raw = process.env.EXITRA_DEVNET_SPONSOR_KEY;
  if (!raw) return null;
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  } catch {
    throw new TxError(500, "Sponsor key is misconfigured."); // fixed text: the parse error (which can quote the input) is dropped
  }
}

async function alreadySponsored(connection: Connection, user: PublicKey, sponsor: PublicKey): Promise<boolean> {
  const sigs = await connection.getSignaturesForAddress(user, { limit: 25 }, "confirmed");
  if (sigs.length >= 25) return true; // not a fresh burner
  if (sigs.length === 0) return false;
  const txs = await connection.getTransactions(sigs.map((x) => x.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  return txs.some((t) => t?.transaction.message.staticAccountKeys.some((k) => k.equals(sponsor)));
}

async function sponsorSol(connection: Connection, user: PublicKey, ip: string): Promise<string> {
  const kp = sponsorKey();
  if (!kp) return "sponsor not configured on this server; get devnet SOL at faucet.solana.com";
  const now = Date.now();
  // (c) per-IP and global limits
  const mine = (ipLog.get(ip) ?? []).filter((t) => now - t < 86_400_000);
  if (mine.length >= SPONSOR_PER_IP_PER_DAY) return "sponsor limit for your network reached (3 per day); use faucet.solana.com";
  hourLog = hourLog.filter((t) => now - t < 3_600_000);
  if (hourLog.length >= SPONSOR_PER_HOUR) return "sponsor hourly limit reached; try later or use faucet.solana.com";
  // (b) once per address, on chain
  if ((await connection.getBalance(user, "confirmed")) >= 10_000_000) return "wallet already has devnet SOL";
  if (await alreadySponsored(connection, user, kp.publicKey)) return "this wallet was already sponsored";
  mine.push(now);
  ipLog.set(ip, mine);
  hourLog.push(now);
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: user, lamports: SPONSOR_LAMPORTS }));
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = kp.publicKey;
  tx.sign(kp);
  const sig = await connection.sendRawTransaction(tx.serialize());
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return `0.05 devnet SOL sent by the EXITRA sponsor (${sig.slice(0, 8)}…)`;
}

/** Devnet SOL from the EXITRA sponsor + PREDICT's public mUSDC faucet (1,000 per wallet per hour). */
export async function fundDevnet(p: { network: string; wallet: string }, ip: string) {
  const connection = await devnetOnly(p.network); // (a) throws 403 for anything but devnet, before the key is ever read
  const user = parseKey(p.wallet, "wallet");
  const out: { sol: string; usdc: string } = { sol: "", usdc: "" };
  try {
    out.sol = await sponsorSol(connection, user, ip);
  } catch (e) {
    out.sol = scrub(`no devnet SOL sent: ${(e as Error).message}`).slice(0, 160);
  }
  try {
    const r = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: user.toBase58() }),
      signal: AbortSignal.timeout(20_000),
    });
    out.usdc = r.ok ? "1,000 mUSDC requested from the PREDICT faucet" : `faucet answered HTTP ${r.status}`;
  } catch (e) {
    out.usdc = scrub(`faucet unreachable: ${(e as Error).message}`).slice(0, 160);
  }
  return out;
}
