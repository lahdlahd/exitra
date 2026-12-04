/**
 * The realistic guarded-trade pair (devnet): a NEW trader, limit 10%, next 1 h, through the app's /api/tx.
 *   npx tsx scripts/guard-demo-pair.ts --base <app url> --market <devnet market> [--big 300] [--small 50]
 *  0. A throwaway trader key is generated in memory (never saved or printed), funded with 0.03 devnet SOL from the dev
 *     wallet and 1,000 mUSDC from the PREDICT devnet faucet.
 *  1. Oversized buy ($big of YES) with "Guard this trade on chain": the app's preview says it fails; /api/tx refuses it
 *     at preflight with ExitUnsafe (what the panel shows). The same signed transaction is then sent with skipPreflight
 *     so the refusal is on chain: it fails with 6010 and nothing moves.
 *  2. Smaller buy ($small): the preview passes; the guarded transaction lands; YES rises.
 *  3. Leftover SOL goes back to the dev wallet (tokens stay with the throwaway key).
 * Aborts before signing anything if the previews don't split as expected.
 */
import { Keypair, SystemProgram, Transaction, VersionedTransaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { devnet } from "./lib/devnet.ts";

const argv = process.argv.slice(2);
const arg = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const base = arg("base", "http://localhost:3000")!;
const market = arg("market")!;
const big = Number(arg("big", "300"));
const small = Number(arg("small", "50"));
const LIMIT = 0.1;
const WINDOW = 3600;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
};

async function main() {
  const { connection: c, payer: dev } = await devnet();
  const trader = Keypair.generate();
  const wallet = trader.publicKey.toBase58();
  const api = async (body: object) => {
    const r = await fetch(`${base}/api/tx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ network: "devnet", ...body }) });
    return { status: r.status, j: await r.json() };
  };
  const bal = async () => (await api({ action: "balances", wallet, market })).j;
  const build = (usd: number) => api({ action: "swap", wallet, market, direction: "usdcToYes", amountRaw: String(Math.round(usd * 1e6)), limit: LIMIT, windowSecs: WINDOW, guard: true });

  console.log(`app ${base} · market ${market} · new trader ${wallet} · limit 10%, next 1 h\n`);
  const fund = await sendAndConfirmTransaction(c, new Transaction().add(SystemProgram.transfer({ fromPubkey: dev.publicKey, toPubkey: trader.publicKey, lamports: 30_000_000 })), [dev]);
  console.log(`funded 0.03 SOL: ${fund}`);
  const f = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet }) });
  console.log(`faucet: HTTP ${f.status}`);
  let b0 = await bal();
  for (let i = 0; i < 20 && BigInt(b0.usdcRaw ?? "0") < BigInt(Math.round((big + small) * 1e6)); i++) { await sleep(2000); b0 = await bal(); }
  console.log(`trader holds ${Number(b0.usdcRaw) / 1e6} mUSDC, ${Number(b0.yesRaw ?? 0) / 1e6} YES\n`);

  // previews first: abort before signing if they don't split
  const pb = await build(big);
  const ps = await build(small);
  console.log(`preview $${big}: ${pb.j.check?.haircutBps} bps on ${Number(pb.j.check?.tokensAfter) / 1e6} YES → ${pb.j.check?.ok ? "passes" : "fails"}`);
  console.log(`preview $${small}: ${ps.j.check?.haircutBps} bps on ${Number(ps.j.check?.tokensAfter) / 1e6} YES → ${ps.j.check?.ok ? "passes" : "fails"}`);
  if (pb.status !== 200 || ps.status !== 200 || pb.j.check?.ok !== false || ps.j.check?.ok !== true) throw new Error("previews do not split as expected; nothing signed");

  // 1. oversized
  const txb = VersionedTransaction.deserialize(Buffer.from(pb.j.tx, "base64"));
  txb.sign([trader]);
  const raw = Buffer.from(txb.serialize());
  const s1 = await api({ action: "send", tx: raw.toString("base64") });
  const msg = String(s1.j.message ?? "");
  const m = /ExitUnsafe\{haircut_bps: (\d+), limit_bps: (\d+)\}/.exec(msg);
  check(`$${big}: app refuses at preflight with ExitUnsafe`, s1.status === 422 && !!m, m ? `program ${m[1]} bps > ${m[2]}; preview said ${pb.j.check?.haircutBps}` : `HTTP ${s1.status} ${msg.slice(0, 160)}`);
  check(`$${big}: no URL in the error`, !/https?:\/\//.test(msg));
  const sig1 = await c.sendRawTransaction(raw, { skipPreflight: true });
  await c.confirmTransaction(sig1, "confirmed").catch(() => undefined);
  let info = null;
  for (let i = 0; i < 20 && !info; i++) { info = await c.getTransaction(sig1, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }); if (!info) await sleep(1500); }
  const onchain = (info?.meta?.logMessages ?? []).find((l) => l.includes("ExitUnsafe{")) ?? "";
  await sleep(1500);
  const b1 = await bal();
  check(`$${big}: on chain (no preflight) fails with 6010`, JSON.stringify(info?.meta?.err ?? null).includes("6010"), `${sig1} · ${onchain.replace("Program log: ", "")}`);
  check(`$${big}: nothing moved`, b1.yesRaw === b0.yesRaw && b1.usdcRaw === b0.usdcRaw, `YES ${Number(b0.yesRaw ?? 0) / 1e6} → ${Number(b1.yesRaw ?? 0) / 1e6} · mUSDC ${Number(b0.usdcRaw) / 1e6} → ${Number(b1.usdcRaw) / 1e6}`);

  // 2. smaller (rebuilt: fresh blockhash and quote)
  const ps2 = await build(small);
  const txs = VersionedTransaction.deserialize(Buffer.from(ps2.j.tx, "base64"));
  txs.sign([trader]);
  const s2 = await api({ action: "send", tx: Buffer.from(txs.serialize()).toString("base64") });
  await sleep(2000);
  const b2 = await bal();
  check(`$${small}: preview passes`, ps2.j.check?.ok === true, `${ps2.j.check?.haircutBps} bps ≤ 1000`);
  check(`$${small}: guarded trade lands`, s2.status === 200 && s2.j.ok === true, `sig ${s2.j.signature ?? JSON.stringify(s2.j).slice(0, 160)}`);
  check(`$${small}: YES rose`, BigInt(b2.yesRaw ?? "0") > BigInt(b1.yesRaw ?? "0"), `YES ${Number(b1.yesRaw ?? 0) / 1e6} → ${Number(b2.yesRaw) / 1e6} · mUSDC ${Number(b1.usdcRaw) / 1e6} → ${Number(b2.usdcRaw) / 1e6}`);
  if (s2.j.signature) {
    let t2 = null;
    for (let i = 0; i < 20 && !t2; i++) { t2 = await c.getTransaction(s2.j.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }); if (!t2) await sleep(1500); }
    const line = (t2?.meta?.logMessages ?? []).find((l) => l.includes("exitra: side=")) ?? "";
    console.log(`      program: ${line.replace("Program log: ", "")}`);
  }

  // 3. return leftover SOL
  const left = await c.getBalance(trader.publicKey, "confirmed");
  if (left > 10_000) {
    const back = await sendAndConfirmTransaction(c, new Transaction().add(SystemProgram.transfer({ fromPubkey: trader.publicKey, toPubkey: dev.publicKey, lamports: left - 5_000 })), [trader]);
    console.log(`returned ${(left - 5_000) / 1e9} SOL to the dev wallet: ${back}`);
  }
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
}
main().catch((e) => {
  console.error(String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[url]"));
  process.exit(1);
});
