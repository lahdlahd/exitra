/**
 * Guard on devnet, end to end: one ACCEPTED and one REFUSED `[swap, assert_exit_safe]` transaction, both landed on chain.
 *   npx tsx scripts/guard-live.ts --market <devnet market> [--usd 2]
 * Devnet only (scripts/lib/devnet.ts checks the genesis hash). Signs with the dev wallet.
 *  1. set_policy(limit 50%, window 1 h)         → buy $usd of YES + assert → accepted, YES balance rises
 *  2. set_policy(limit 2.01%, window 1 h)       → same buy + assert, sent with skipPreflight so it lands and fails:
 *     ExitUnsafe (6010), the swap reverts with it, YES and USDC balances unchanged.
 *  3. policy left at 50% / 1 h.
 */
import { createHash } from "node:crypto";
import {
  ComputeBudgetProgram,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
  type Connection,
  type Keypair,
} from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { decodeMarket } from "@exitra/engine";
import { COLLATERAL_MINT, devnet, sdk } from "./lib/devnet.ts";

const GUARD = new PublicKey("5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ");
const argv = process.argv.slice(2);
const arg = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const market = new PublicKey(arg("market") ?? (() => { throw new Error("--market required"); })());
const usdRaw = BigInt(Math.round(Number(arg("usd", "2")) * 1e6));

const disc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
const policyPda = (user: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("policy"), user.toBuffer()], GUARD)[0];
const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

function setPolicyIx(user: PublicKey, bps: number, windowSecs: number) {
  const data = Buffer.alloc(14);
  disc("set_policy").copy(data, 0);
  data.writeUInt16LE(bps, 8);
  data.writeUInt32LE(windowSecs, 10);
  return new TransactionInstruction({
    programId: GUARD,
    data,
    keys: [
      { pubkey: user, isSigner: true, isWritable: true },
      { pubkey: policyPda(user), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
  });
}

function assertIx(user: PublicKey, yesMint: PublicKey, noMint: PublicKey) {
  return new TransactionInstruction({
    programId: GUARD,
    data: Buffer.from(disc("assert_exit_safe")),
    keys: [
      { pubkey: user, isSigner: true, isWritable: false },
      { pubkey: policyPda(user), isSigner: false, isWritable: false },
      { pubkey: market, isSigner: false, isWritable: false },
      { pubkey: ata(yesMint, user), isSigner: false, isWritable: false },
      { pubkey: ata(noMint, user), isSigner: false, isWritable: false },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
    ],
  });
}

async function tokenBal(c: Connection, a: PublicKey) {
  try {
    return BigInt((await c.getTokenAccountBalance(a, "confirmed")).value.amount);
  } catch {
    return 0n;
  }
}

async function guardedBuy(c: Connection, payer: Keypair, client: any, m: ReturnType<typeof decodeMarket>, skipPreflight: boolean) {
  const user = payer.publicKey;
  const yesMint = new PublicKey(m.yesMint);
  const noMint = new PublicKey(m.noMint);
  const authority = new PublicKey(m.authority);
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(COLLATERAL_MINT, user), user, COLLATERAL_MINT),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(yesMint, user), user, yesMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(noMint, user), user, noMint),
    createAssociatedTokenAccountIdempotentInstruction(user, ata(COLLATERAL_MINT, sdk.PROTOCOL_DAO), sdk.PROTOCOL_DAO, COLLATERAL_MINT),
  );
  if (!authority.equals(user)) tx.add(createAssociatedTokenAccountIdempotentInstruction(user, ata(COLLATERAL_MINT, authority), authority, COLLATERAL_MINT));
  tx.add(await client.ix.swap({ signer: user, market, direction: "usdcToYes", amountIn: Number(usdRaw), minOutput: 1, creatorAuthority: authority, collateralMint: COLLATERAL_MINT }));
  tx.add(assertIx(user, yesMint, noMint));
  const before = { yes: await tokenBal(c, ata(yesMint, user)), usdc: await tokenBal(c, ata(COLLATERAL_MINT, user)) };
  let sig: string;
  if (skipPreflight) {
    tx.feePayer = user;
    tx.recentBlockhash = (await c.getLatestBlockhash("confirmed")).blockhash;
    tx.sign(payer);
    sig = await c.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    await c.confirmTransaction(sig, "confirmed").catch(() => undefined);
  } else {
    sig = await sendAndConfirmTransaction(c, tx, [payer], { commitment: "confirmed" });
  }
  let info = null;
  for (let i = 0; i < 20 && !info; i++) {
    info = await c.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    if (!info) await new Promise((r) => setTimeout(r, 1500));
  }
  const after = { yes: await tokenBal(c, ata(yesMint, user)), usdc: await tokenBal(c, ata(COLLATERAL_MINT, user)) };
  const logs = (info?.meta?.logMessages ?? []).filter((l) => /exitra:|ExitUnsafe|Error Code|consumed/.test(l) && !/Token|Associated|ComputeBudget/.test(l));
  return { sig, err: info?.meta?.err ?? null, logs, before, after };
}

async function main() {
  const { connection: c, payer, client } = await devnet();
  const mi = await c.getAccountInfo(market, "confirmed");
  if (!mi) throw new Error("market not found on devnet");
  const m = decodeMarket(new Uint8Array(mi.data));
  console.log(`guard ${GUARD.toBase58()} · market ${market.toBase58()} · buy ${Number(usdRaw) / 1e6} mUSDC of YES each time\n`);
  const fmt = (x: bigint) => (Number(x) / 1e6).toFixed(6);

  const p1 = await sendAndConfirmTransaction(c, new Transaction().add(setPolicyIx(payer.publicKey, 5000, 3600)), [payer]);
  console.log(`set_policy 5000 bps / 3600 s: ${p1}`);
  const a = await guardedBuy(c, payer, client, m, false);
  console.log(`ACCEPTED ${a.sig}  err=${JSON.stringify(a.err)}`);
  a.logs.forEach((l) => console.log(`   ${l}`));
  console.log(`   YES ${fmt(a.before.yes)} → ${fmt(a.after.yes)} · mUSDC ${fmt(a.before.usdc)} → ${fmt(a.after.usdc)}\n`);

  const p2 = await sendAndConfirmTransaction(c, new Transaction().add(setPolicyIx(payer.publicKey, 201, 3600)), [payer]);
  console.log(`set_policy 201 bps / 3600 s: ${p2}`);
  const r = await guardedBuy(c, payer, client, m, true);
  console.log(`REFUSED  ${r.sig}  err=${JSON.stringify(r.err)}`);
  r.logs.forEach((l) => console.log(`   ${l}`));
  console.log(`   YES ${fmt(r.before.yes)} → ${fmt(r.after.yes)} · mUSDC ${fmt(r.before.usdc)} → ${fmt(r.after.usdc)}  (unchanged = the swap reverted)\n`);

  const p3 = await sendAndConfirmTransaction(c, new Transaction().add(setPolicyIx(payer.publicKey, 5000, 3600)), [payer]);
  console.log(`policy restored to 5000 bps / 3600 s: ${p3}`);
  const ok = !a.err && a.after.yes > a.before.yes && JSON.stringify(r.err)?.includes("6010") && r.after.yes === r.before.yes && r.after.usdc === r.before.usdc;
  console.log(ok ? "PASS" : "FAIL");
  process.exit(ok ? 0 : 1);
}
main().catch((e) => {
  console.error(String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[url]"));
  process.exit(1);
});
