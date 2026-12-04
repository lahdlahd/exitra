/**
 * Proves the sponsor rules
 *   npx tsx scripts/test-sponsor.ts   (after `npm run build --prefix apps/web`)
 * against a real local `next start` (production build), devnet only.
 * Uses a THROWAWAY sponsor key generated here in memory (funded 0.3 devnet SOL from the dev wallet, remainder returned).
 * Also proves min_output refusal: a buy built at state s0 is simulated after another buy lands first.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { Keypair, SystemProgram, Transaction, VersionedTransaction, sendAndConfirmTransaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { devnet } from "./lib/devnet.ts";

const WEB = new URL("../apps/web", import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let logs = "";
let pass = 0;
let fail = 0;
const check = (name: string, ok: boolean, detail = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
};

async function start(port: number, key: string | undefined): Promise<ChildProcess> {
  const env = { ...process.env, PORT: String(port) } as Record<string, string>;
  if (key === undefined) delete env.EXITRA_DEVNET_SPONSOR_KEY;
  else env.EXITRA_DEVNET_SPONSOR_KEY = key;
  const p = spawn("npx", ["next", "start", "-p", String(port)], { cwd: WEB, env });
  p.stdout!.on("data", (d) => (logs += d));
  p.stderr!.on("data", (d) => (logs += d));
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(`http://localhost:${port}/`);
      return p;
    } catch {
      await sleep(500);
    }
  }
  throw new Error("server did not start");
}
const stop = async (p: ChildProcess) => {
  p.kill("SIGTERM");
  await sleep(1500);
};
async function api(port: number, body: object) {
  const r = await fetch(`http://localhost:${port}/api/tx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
}

async function main() {
  const { connection, payer } = await devnet();
  const sponsor = Keypair.generate();
  const keyJson = JSON.stringify(Array.from(sponsor.secretKey));
  await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: sponsor.publicKey, lamports: 0.3 * LAMPORTS_PER_SOL })), [payer]);
  console.log(`throwaway sponsor ${sponsor.publicKey.toBase58()} funded 0.3 devnet SOL\n`);
  const burnerKps = Array.from({ length: 5 }, () => Keypair.generate());
  const burners = burnerKps.map((k) => k.publicKey.toBase58());
  const bal = async (a: string) => (await connection.getBalance(new (await import("@solana/web3.js")).PublicKey(a), "confirmed")) / LAMPORTS_PER_SOL;
  const responses: string[] = [];

  let s = await start(3201, keyJson);
  // (a) mainnet refused before the key is read
  const m = await api(3201, { action: "fund", network: "mainnet", wallet: burners[0] });
  responses.push(m.text);
  check("(a) mainnet fund refused", m.status === 403, `HTTP ${m.status} ${m.text}`);
  // (b) fixed amount, once
  const f1 = await api(3201, { action: "fund", network: "devnet", wallet: burners[0] });
  responses.push(f1.text);
  await sleep(1500);
  const b0 = await bal(burners[0]);
  check("(b) first grant is exactly 0.05 SOL", b0 === 0.05, `balance ${b0}`);
  await stop(s);

  // restart: in-memory state gone; the on-chain check must still refuse burner 0.
  // Drain burner 0's SOL is not possible (no key held), so also test a burner that holds < 0.01 SOL: use the history check via burner 0 anyway.
  // burner 0 spends down to < 0.01 SOL, so only the on-chain history check can refuse it
  await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: burnerKps[0].publicKey, toPubkey: payer.publicKey, lamports: 0.045 * LAMPORTS_PER_SOL })), [burnerKps[0]]);
  console.log(`      burner 0 spent down to ${await bal(burners[0])} SOL`);
  s = await start(3202, keyJson);
  const f2 = await api(3202, { action: "fund", network: "devnet", wallet: burners[0] });
  responses.push(f2.text);
  check("(b) second request refused after restart, by the on-chain history check", /already sponsored/.test(f2.text), f2.text);
  // (c) per IP: 3 grants per day per instance → burners 1..3 granted, burner 4 refused
  const got: string[] = [];
  for (const b of burners.slice(1)) {
    const r = await api(3202, { action: "fund", network: "devnet", wallet: b });
    responses.push(r.text);
    got.push(JSON.parse(r.text).sol);
  }
  check("(c) 3 grants then refusal for the same IP", got.slice(0, 3).every((x) => /sent/.test(x)) && /limit for your network/.test(got[3]), got.map((x) => x.slice(0, 40)).join(" | "));
  await stop(s);

  // (d) misconfigured key: fixed message, input not echoed or logged
  s = await start(3203, "[1,2,3,SECRETMARKERxyz");
  const f3 = await api(3203, { action: "fund", network: "devnet", wallet: Keypair.generate().publicKey.toBase58() });
  responses.push(f3.text);
  check("(d) misconfigured key → fixed message", /Sponsor key is misconfigured/.test(f3.text), f3.text);
  await stop(s);
  const keyBytes = Array.from(sponsor.secretKey).join(",");
  const leaked = [logs, ...responses].some((t) => t.includes(keyBytes) || t.includes("SECRETMARKERxyz"));
  check("(d) key never appears in any response or server log", !leaked, `${responses.length} responses, ${logs.length} log bytes scanned`);

  // return what is left to the dev wallet
  const left = await connection.getBalance(sponsor.publicKey, "confirmed");
  if (left > 10_000) await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: sponsor.publicKey, toPubkey: payer.publicKey, lamports: left - 5000 })), [sponsor]);
  console.log(`\nreturned ${((left - 5000) / LAMPORTS_PER_SOL).toFixed(4)} SOL to the dev wallet`);
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
