/**
 * Decoders for PREDICT pm-AMM accounts, by byte offset (Anchor/borsh layout, no padding between fields).
 * Source: anchor/programs/pm_amm/src/state.rs (commit d5b407b6). Market LEN = 443 (429 bytes of fields + 14 padding).
 * u128 fields marked I80F48 hold fixed-point bits: value = bits / 2^48.
 */
import type { CurveState } from "./chain.ts";

export const MARKET_SIZE = 443;
export const LP_POSITION_SIZE = 145;
/** sha256("account:Market")[0..8] */
export const MARKET_DISCRIMINATOR = Uint8Array.from([219, 190, 213, 55, 0, 227, 198, 154]);
/** sha256("account:LpPosition")[0..8] */
export const LP_POSITION_DISCRIMINATOR = Uint8Array.from([105, 241, 37, 200, 224, 2, 252, 90]);

const TWO_48 = 2 ** 48;

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = "";
  while (n > 0n) {
    s = ALPHABET[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
}

class Reader {
  private view: DataView;
  constructor(private buf: Uint8Array, public off = 0) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  pubkey(): string {
    const s = base58(this.buf.subarray(this.off, this.off + 32));
    this.off += 32;
    return s;
  }
  u8(): number {
    return this.view.getUint8(this.off++);
  }
  u16(): number {
    const v = this.view.getUint16(this.off, true);
    this.off += 2;
    return v;
  }
  u64(): bigint {
    const v = this.view.getBigUint64(this.off, true);
    this.off += 8;
    return v;
  }
  i64(): bigint {
    const v = this.view.getBigInt64(this.off, true);
    this.off += 8;
    return v;
  }
  u128(): bigint {
    const lo = this.view.getBigUint64(this.off, true);
    const hi = this.view.getBigUint64(this.off + 8, true);
    this.off += 16;
    return (hi << 64n) | lo;
  }
  bytes(n: number): Uint8Array {
    const b = this.buf.subarray(this.off, this.off + n);
    this.off += n;
    return b;
  }
}

/** I80F48 bits (stored as u128) → number. Values here are non-negative. */
export function i80f48(bits: bigint): number {
  const whole = bits >> 48n;
  const frac = bits & ((1n << 48n) - 1n);
  return Number(whole) + Number(frac) / TWO_48;
}

export interface MarketAccount {
  authority: string;
  marketId: bigint;
  collateralMint: string;
  yesMint: string;
  noMint: string;
  vault: string;
  startTs: number;
  endTs: number;
  lZeroBits: bigint;
  reserveYesBits: bigint;
  reserveNoBits: bigint;
  lastAccrualTs: number;
  cumYesPerShareBits: bigint;
  cumNoPerShareBits: bigint;
  totalYesDistributed: bigint;
  totalNoDistributed: bigint;
  totalLpSharesBits: bigint;
  resolved: boolean;
  winningSide: number;
  bump: number;
  name: string;
  initialPriceBps: number;
  group: string;
  unclaimedExcessYes: bigint;
  unclaimedExcessNo: bigint;
}

function eqPrefix(buf: Uint8Array, disc: Uint8Array): boolean {
  for (let i = 0; i < 8; i++) if (buf[i] !== disc[i]) return false;
  return true;
}

export function decodeMarket(data: Uint8Array): MarketAccount {
  if (data.length !== MARKET_SIZE) throw new Error(`Market: expected ${MARKET_SIZE} bytes, got ${data.length}`);
  if (!eqPrefix(data, MARKET_DISCRIMINATOR)) throw new Error("Market: discriminator mismatch");
  const r = new Reader(data, 8);
  const m: MarketAccount = {
    authority: r.pubkey(),
    marketId: r.u64(),
    collateralMint: r.pubkey(),
    yesMint: r.pubkey(),
    noMint: r.pubkey(),
    vault: r.pubkey(),
    startTs: Number(r.i64()),
    endTs: Number(r.i64()),
    lZeroBits: r.u128(),
    reserveYesBits: r.u128(),
    reserveNoBits: r.u128(),
    lastAccrualTs: Number(r.i64()),
    cumYesPerShareBits: r.u128(),
    cumNoPerShareBits: r.u128(),
    totalYesDistributed: r.u64(),
    totalNoDistributed: r.u64(),
    totalLpSharesBits: r.u128(),
    resolved: r.u8() !== 0,
    winningSide: r.u8(),
    bump: r.u8(),
    name: new TextDecoder().decode(r.bytes(64)).replace(/\0+$/, ""),
    initialPriceBps: r.u16(),
    group: r.pubkey(),
    unclaimedExcessYes: r.u64(),
    unclaimedExcessNo: r.u64(),
  };
  if (r.off !== 429) throw new Error(`Market: decoded ${r.off} bytes, expected 429 + 14 padding`);
  return m;
}

export function curveState(m: MarketAccount): CurveState {
  return {
    lZero: i80f48(m.lZeroBits),
    reserveYes: i80f48(m.reserveYesBits),
    reserveNo: i80f48(m.reserveNoBits),
    lastAccrualTs: m.lastAccrualTs,
    endTs: m.endTs,
    totalLpShares: i80f48(m.totalLpSharesBits),
    resolved: m.resolved,
  };
}

export interface LpPositionAccount {
  owner: string;
  market: string;
  sharesBits: bigint;
  collateralDeposited: bigint;
  yesPerShareCheckpointBits: bigint;
  noPerShareCheckpointBits: bigint;
  bump: number;
  excessYes: bigint;
  excessNo: bigint;
}

export function decodeLpPosition(data: Uint8Array): LpPositionAccount {
  if (data.length !== LP_POSITION_SIZE) throw new Error(`LpPosition: expected ${LP_POSITION_SIZE} bytes, got ${data.length}`);
  if (!eqPrefix(data, LP_POSITION_DISCRIMINATOR)) throw new Error("LpPosition: discriminator mismatch");
  const r = new Reader(data, 8);
  return {
    owner: r.pubkey(),
    market: r.pubkey(),
    sharesBits: r.u128(),
    collateralDeposited: r.u64(),
    yesPerShareCheckpointBits: r.u128(),
    noPerShareCheckpointBits: r.u128(),
    bump: r.u8(),
    excessYes: r.u64(),
    excessNo: r.u64(),
  };
}

/** Unix timestamp from the Clock sysvar account data (slot, epoch_start_timestamp, epoch, leader_schedule_epoch, unix_timestamp). */
export function decodeClockUnixTimestamp(data: Uint8Array): number {
  return Number(new DataView(data.buffer, data.byteOffset, data.byteLength).getBigInt64(32, true));
}

/** SPL token account amount (offset 64). */
export function decodeTokenAmount(data: Uint8Array): bigint {
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(64, true);
}
