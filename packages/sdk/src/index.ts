/**
 * @exitra/sdk: exit liquidity for PREDICT pm-AMM markets.
 *
 *   planSeed()          how much to seed (or top up) so a position can exit at ≤ limit until a window before close  [scenario]
 *   quoteSell()         what selling a position pays now, raw units, PREDICT's swap.rs replica                       [exact]
 *   exitClock()         a position's haircut over the time left and when it crosses the limit                       [exact now, scenario curve]
 *   riskReport()        the market's exitable sizes at ≤5/10/20% now and before close, targets, top-ups               [exact now, scenario later]
 *   buildGuardedSwap()  [set_policy, your PREDICT swap, assert_exit_safe, memo]: one transaction that reverts if unsafe
 *   fetchMarket()       decode a market and the chain clock in one RPC call (all the functions above take its output)
 *
 * Every number comes from deterministic code (packages/engine), the same code the EXITRA app runs. The chain-exact sell
 * was verified against devnet simulateTransaction to the raw unit (docs/VERIFY.md).
 */
import { createHash } from "node:crypto";
import { PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY, TransactionInstruction, type AccountInfo, type Commitment } from "@solana/web3.js";
import { chain, clock, curveState, decodeClockUnixTimestamp, decodeMarket, product, type CurveState, type MarketAccount, type Side } from "@exitra/engine";

export const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/** exitra_guard, devnet. Not deployed on mainnet. */
export const GUARD_PROGRAM_ID = new PublicKey("5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ");
export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const CLOCK_SYSVAR = new PublicKey("SysvarC1ock11111111111111111111111111111111");
/** Memo the EXITRA app puts on every swap it builds; pass `memo: false` to buildGuardedSwap to leave it out. */
export const APP_SWAP_MEMO = "exitra:v1";
export const GUARD_LIMIT_BPS = { min: 201, max: 5000 } as const;
export const GUARD_MAX_WINDOW_SECS = 7 * 86_400;

export type { CurveState, MarketAccount, Side };
export type Scenario = clock.Scenario;
export type PlanInput = product.PlanInput;
export type PlanResult = product.PlanResult;
export type Report = product.Report;
export type ClockResult = clock.ClockResult;

// ---------------------------------------------------------------- reading the chain

/** The two RPC methods the SDK needs; a @solana/web3.js Connection satisfies it. */
export interface AccountReader {
  getMultipleAccountsInfo(keys: PublicKey[], commitment?: Commitment): Promise<(AccountInfo<Buffer> | null)[]>;
}

export interface MarketSnapshot {
  address: string;
  market: MarketAccount;
  /** the curve fields every function here takes */
  state: CurveState;
  /** chain unix time from the Clock sysvar, read in the same call (use it, not the local clock) */
  now: number;
}

export class ExitraError extends Error {
  constructor(
    public code: "not-found" | "not-a-market" | "resolved" | "expired" | "bad-input",
    message: string,
  ) {
    super(message);
    this.name = "ExitraError";
  }
}

/** Decode raw account bytes (for callers that already hold them). */
export function snapshotFromAccounts(address: string, marketOwner: PublicKey | string, marketData: Uint8Array, clockData: Uint8Array): MarketSnapshot {
  if (new PublicKey(marketOwner).toBase58() !== PM_AMM_PROGRAM_ID.toBase58()) throw new ExitraError("not-a-market", "Account is not owned by the PREDICT pm-AMM program.");
  let market: MarketAccount;
  try {
    market = decodeMarket(marketData);
  } catch {
    throw new ExitraError("not-a-market", "Account is not a PREDICT pm-AMM market.");
  }
  return { address, market, state: curveState(market), now: decodeClockUnixTimestamp(clockData) };
}

/** Read a market and the chain clock in one call. */
export async function fetchMarket(conn: AccountReader, address: string | PublicKey, commitment: Commitment = "confirmed"): Promise<MarketSnapshot> {
  const key = new PublicKey(address);
  const [m, c] = await conn.getMultipleAccountsInfo([key, CLOCK_SYSVAR], commitment);
  if (!m) throw new ExitraError("not-found", "No account at this address.");
  if (!c) throw new ExitraError("not-found", "Clock sysvar not returned by the RPC.");
  return snapshotFromAccounts(key.toBase58(), m.owner, m.data, c.data);
}

function live(s: Pick<MarketSnapshot, "state" | "now">) {
  if (s.state.resolved) throw new ExitraError("resolved", "The market is resolved.");
  if (s.now >= s.state.endTs) throw new ExitraError("expired", "The market has closed.");
}

// ---------------------------------------------------------------- planner

/**
 * Minimum seed (new market) or top-up (existing market: pass `existingLZeroUsd`) so a `positionUsd` position can exit at
 * ≤ `limit` loss until `windowSecs` before close. Scenario: no LP withdrawals, the position is the only exit, the price
 * stays in the band; the 2% fee is included. A limit ≤ 2% is impossible (the fee alone is 2%).
 */
export function planSeed(input: PlanInput): PlanResult {
  if (!(input.positionUsd > 0)) throw new ExitraError("bad-input", "positionUsd must be positive.");
  if (!(input.limit > 0.02 && input.limit < 1)) throw new ExitraError("bad-input", "limit must be above 2% (the swap fee) and below 100%.");
  if (!(input.seedPrice > 0 && input.seedPrice < 1)) throw new ExitraError("bad-input", "seedPrice must be between 0 and 1.");
  return product.plan(input);
}

/** planSeed for a market that exists: the top-up from its live state. */
export function planTopUp(s: MarketSnapshot, target: { positionUsd: number; limit: number; windowSecs: number; priceBand?: [number, number] }): PlanResult {
  live(s);
  return planSeed({ ...target, marketSecs: s.state.endTs - s.now, seedPrice: chain.spotPrice(s.state), existingLZeroUsd: s.state.lZero / 1e6 });
}

// ---------------------------------------------------------------- exact sell quote

export interface SellQuote {
  basis: "exact";
  /** what the seller receives, raw 6-decimal USDC units (after the 2% fee, floored as on chain) */
  userReceivesRaw: bigint;
  feeRaw: bigint;
  /** YES price after the sell */
  priceAfter: number;
  /** loss vs the mark at today's price (fee included) */
  haircut: number;
}

/** What selling `tokensRaw` of `side` pays at chain time `now` (default: the snapshot's). Throws if the chain would refuse it. */
export function quoteSell(s: Pick<MarketSnapshot, "state" | "now">, side: Side, tokensRaw: bigint, now: number = s.now): SellQuote {
  live({ state: s.state, now });
  if (tokensRaw <= 0n) throw new ExitraError("bad-input", "tokensRaw must be positive.");
  const q = chain.quoteSwap(s.state, side === "yes" ? "yesToUsdc" : "noToUsdc", tokensRaw, now);
  const P = chain.spotPrice(s.state);
  const mark = (Number(tokensRaw) / 1e6) * (side === "yes" ? P : 1 - P);
  return { basis: "exact", userReceivesRaw: q.userReceives, feeRaw: q.feeIn + q.feeOut, priceAfter: q.priceNew, haircut: 1 - Number(q.userReceives) / 1e6 / mark };
}

// ---------------------------------------------------------------- exit clock and report

/** A position's exit clock: exit value now (exact), haircut curve to the close and the limit crossing (scenario). */
export function exitClock(s: Pick<MarketSnapshot, "state" | "now">, position: { side: Side; tokensRaw: bigint; limit: number; scenario?: Scenario }): ClockResult {
  live(s);
  return clock.positionClock({ state: s.state, now: s.now, side: position.side, tokensRaw: position.tokensRaw, limit: position.limit, scenario: position.scenario });
}

/** The shareable risk report for a market (what /m/<market> shows). `lps` (LP shares) is optional. */
export function riskReport(s: Pick<MarketSnapshot, "state" | "now">, opts: { lps?: product.LpShare[]; targets?: product.ReportInput["targets"] } = {}): Report {
  live(s);
  return product.report({ state: s.state, now: s.now, lps: opts.lps, targets: opts.targets });
}

// ---------------------------------------------------------------- guarded swap

const disc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);

export const policyAddress = (user: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("policy"), user.toBuffer()], GUARD_PROGRAM_ID)[0];
export const ataOf = (owner: PublicKey, mint: PublicKey) => PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()], ATA_PROGRAM_ID)[0];

export interface GuardedSwapInput {
  user: PublicKey;
  /** the market snapshot (for its address and YES / NO mints) */
  market: Pick<MarketSnapshot, "address" | "market">;
  /** your PREDICT swap instruction on THIS market, e.g. from @pm-amm/sdk `client.ix.swap(...)` */
  swapIx: TransactionInstruction;
  /** maximum loss to exit, basis points, 201–5000 */
  limitBps: number;
  /** the position must stay exitable at ≤ limit for at least this long, 0 to 7 days */
  windowSecs: number;
  /** add the `exitra:v1` memo (default true), which makes the trade countable from the chain */
  memo?: boolean;
}

/**
 * [set_policy, swap, assert_exit_safe, memo?]: put these in ONE transaction (after any compute-budget and ATA-creation
 * instructions; give it about 1.4M compute units). If the position after the swap would lose more than the limit to exit
 * at now + window, the guard fails with ExitUnsafe (6010) and the whole transaction, swap included, reverts.
 * The guard requires the signer's associated token accounts and the order [PREDICT on this market …, assert], none after.
 */
export function buildGuardedSwap(i: GuardedSwapInput): TransactionInstruction[] {
  if (!(Number.isInteger(i.limitBps) && i.limitBps >= GUARD_LIMIT_BPS.min && i.limitBps <= GUARD_LIMIT_BPS.max)) throw new ExitraError("bad-input", "limitBps must be an integer from 201 to 5000.");
  if (!(Number.isInteger(i.windowSecs) && i.windowSecs >= 0 && i.windowSecs <= GUARD_MAX_WINDOW_SECS)) throw new ExitraError("bad-input", "windowSecs must be an integer from 0 to 604800.");
  if (!i.swapIx.programId.equals(PM_AMM_PROGRAM_ID)) throw new ExitraError("bad-input", "swapIx must be a PREDICT pm-AMM instruction.");
  const market = new PublicKey(i.market.address);
  if (!i.swapIx.keys.some((k) => k.pubkey.equals(market))) throw new ExitraError("bad-input", "swapIx must trade this market.");
  const policy = policyAddress(i.user);
  const data = Buffer.alloc(14);
  disc("set_policy").copy(data, 0);
  data.writeUInt16LE(i.limitBps, 8);
  data.writeUInt32LE(i.windowSecs, 10);
  const setPolicy = new TransactionInstruction({
    programId: GUARD_PROGRAM_ID,
    data,
    keys: [
      { pubkey: i.user, isSigner: true, isWritable: true },
      { pubkey: policy, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
  });
  const assertExitSafe = new TransactionInstruction({
    programId: GUARD_PROGRAM_ID,
    data: Buffer.from(disc("assert_exit_safe")),
    keys: [
      { pubkey: i.user, isSigner: true, isWritable: false },
      { pubkey: policy, isSigner: false, isWritable: false },
      { pubkey: market, isSigner: false, isWritable: false },
      { pubkey: ataOf(i.user, new PublicKey(i.market.market.yesMint)), isSigner: false, isWritable: false },
      { pubkey: ataOf(i.user, new PublicKey(i.market.market.noMint)), isSigner: false, isWritable: false },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
    ],
  });
  const out = [setPolicy, i.swapIx, assertExitSafe];
  if (i.memo !== false) out.push(new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(APP_SWAP_MEMO, "utf8") }));
  return out;
}

/**
 * What the guard will decide, before you send: the program's arithmetic (clock.guardCheck, 0 bp apart from the program on
 * 480 test cases and on live transactions). Pass the position you will hold AFTER the swap and the post-swap state.
 */
export function previewGuard(s: Pick<MarketSnapshot, "state" | "now">, position: { side: Side; tokensRaw: bigint }, limitBps: number, windowSecs: number) {
  return clock.guardCheck(s.state, s.now, position.side, position.tokensRaw, limitBps, windowSecs);
}
