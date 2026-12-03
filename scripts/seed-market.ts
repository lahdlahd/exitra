/**
 * Create a PREDICT pm-AMM market on devnet, seeded with the EXITRA planner's figure, and record the
 * plan on-chain in a Memo instruction of the same transaction (tier-1 evidence: suggestion ↔ deposit).
 * Then re-reads the market and prints the risk-report verdict for the target.
 *
 * Usage (repo root):
 *   npx tsx scripts/seed-market.ts --name "EXITRA demo: SOL > $70 Dec 5" --hours 24 --position 50 --limit 0.10 --window-hours 6
 *   options: --price 0.5 (seed price)  --band 0.3-0.7  --dry (print the plan, send nothing)
 * Devnet only. Sends ONE real transaction unless --dry.
 */
import { randomBytes } from "node:crypto";
import { PublicKey, TransactionInstruction, ComputeBudgetProgram, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { curveState, decodeClockUnixTimestamp, decodeMarket, decodeTokenAmount, product } from "@exitra/engine";
import { COLLATERAL_MINT, devnet } from "./lib/devnet.js";

export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

const argv = process.argv.slice(2);
const opt = (n: string, d?: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : d;
};
const name = opt("name", "EXITRA demo market")!;
const hours = Number(opt("hours", "24"));
const positionUsd = Number(opt("position", "50"));
const limit = Number(opt("limit", "0.10"));
const windowHours = Number(opt("window-hours", "6"));
const seedPrice = Number(opt("price", "0.5"));
const bandArg = opt("band");
const band = bandArg ? (bandArg.split("-").map(Number) as [number, number]) : undefined;
const dry = argv.includes("--dry");

async function main() {
  if (name.length > 64) throw new Error("--name must be ≤ 64 bytes");
  const p = product.plan({ positionUsd, limit, windowSecs: windowHours * 3600, marketSecs: hours * 3600, seedPrice, priceBand: band });
  const depositUsd = Math.ceil(p.depositUsd * 100) / 100; // round up to the cent
  console.log(`Plan (scenario): ${p.sentence}`);
  console.log(`  binding: ${p.bindingSide === "both" ? "both sides equally" : `${p.bindingSide.toUpperCase()} side`} at P=${p.bindingPrice}; assumptions: ${p.assumptions.join(" ")}`);
  console.log(`  seed: $${depositUsd.toFixed(2)} mUSDC into a ${hours} h market at P0=${seedPrice}`);
  if (dry) return;

  const { connection, payer, client } = await devnet();
  const me = payer.publicKey;
  const usdcAta = getAssociatedTokenAddressSync(COLLATERAL_MINT, me);
  const balInfo = await connection.getAccountInfo(usdcAta);
  const bal = balInfo ? Number(decodeTokenAmount(new Uint8Array(balInfo.data))) / 1e6 : 0;
  if (bal < depositUsd) throw new Error(`Wallet holds ${bal.toFixed(2)} mUSDC; the plan needs ${depositUsd.toFixed(2)}. Lower --position or claim the faucet.`);

  const marketId = randomBytes(6).readUIntLE(0, 6); // u48, like the SDK's randomU48
  const market = client.marketPda(marketId) as PublicKey;
  const endTs = Math.floor(Date.now() / 1000) + Math.round(hours * 3600);
  const memo = `exitra:plan:v1 market=${market.toBase58()} pos=${positionUsd} lim=${limit} win=${windowHours * 3600} len=${Math.round(hours * 3600)} p0=${seedPrice} band=${band ? band.join("-") : seedPrice} seed=${depositUsd.toFixed(2)}`;
  const ixs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    await client.ix.initializeMarket({ authority: me, marketId, endTs, name, initialPriceBps: Math.round(seedPrice * 10_000), collateralMint: COLLATERAL_MINT }),
    createAssociatedTokenAccountIdempotentInstruction(me, usdcAta, me, COLLATERAL_MINT),
    await client.ix.depositLiquidity({ signer: me, market, amount: Math.round(depositUsd * 1e6), collateralMint: COLLATERAL_MINT }),
    new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: me, isSigner: true, isWritable: false }], data: Buffer.from(memo, "utf8") }),
  ];
  const signature = await client.sendIxs(ixs);
  console.log(`\nCreated and seeded: market ${market.toBase58()}`);
  console.log(`  tx ${signature}`);
  console.log(`  memo: ${memo}`);

  // re-read and report from the chain
  const [mi, ci] = await connection.getMultipleAccountsInfo([market, SYSVAR_CLOCK_PUBKEY], "confirmed");
  const m = decodeMarket(new Uint8Array(mi!.data));
  const now = decodeClockUnixTimestamp(new Uint8Array(ci!.data));
  const r = product.report({ state: curveState(m), now, targets: [{ positionUsd, limit, windowSecs: windowHours * 3600 }] });
  const t = r.targets[0];
  console.log(`\nRisk report from chain state (price ${r.price.toFixed(4)}, L0 $${r.lZeroUsd.toFixed(6)}):`);
  console.log(`  target $${positionUsd} at ≤${limit * 100}% until ${windowHours} h before close: ${t.met ? "MET" : `NOT MET — needs $${(t.topUpUsd ?? NaN).toFixed(2)} more`}`);
  if (t.exitableUntilTs) console.log(`  exitable until ${new Date(t.exitableUntilTs * 1000).toISOString()} (${((m.endTs - t.exitableUntilTs) / 3600).toFixed(2)} h before close)`);
  console.log(`  report page: /m/${market.toBase58()}?network=devnet&position=${positionUsd}&limit=${limit}&window=${windowHours}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
