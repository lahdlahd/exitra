/**
 * End-to-end smoke test of the browser flow, against a running app (local or deployed), DEVNET ONLY.
 * Does what the browser does: a fresh in-memory burner keypair (never written anywhere) → fund via /api/tx →
 * creator: create a market with the planner's seed → trader: buy YES with the exit check → Exit Clock page renders.
 *
 *   npx tsx scripts/e2e-flow.ts --base http://localhost:3000 [--fund-from-dev]
 * --fund-from-dev: devnet's RPC airdrop is closed, so send the burner 0.1 devnet SOL from the devnet dev wallet
 *                  (scripts/lib/devnet.ts loads the key itself; it is never printed).
 *
 * Sends real devnet transactions from the throwaway burner. Never touches mainnet (the app refuses it too).
 */
import { Keypair, SystemProgram, Transaction, VersionedTransaction, sendAndConfirmTransaction } from "@solana/web3.js";

const argv = process.argv.slice(2);
const base = (argv[argv.indexOf("--base") + 1] && argv.includes("--base") ? argv[argv.indexOf("--base") + 1] : "http://localhost:3000").replace(/\/$/, "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(body: Record<string, unknown>) {
  const r = await fetch(`${base}/api/tx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ network: "devnet", ...body }) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${body.action}: HTTP ${r.status} ${j.message}`);
  return j;
}
async function signSend(kp: Keypair, b64: string) {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  tx.sign([kp]);
  return api({ action: "send", tx: Buffer.from(tx.serialize()).toString("base64") });
}

async function main() {
  // 0. mainnet must be refused by the server
  const m = await fetch(`${base}/api/tx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "balances", network: "mainnet", wallet: Keypair.generate().publicKey.toBase58() }) });
  console.log(`mainnet refused: ${m.status === 403 ? "yes" : `NO (HTTP ${m.status})`}`);
  if (m.status !== 403) process.exit(1);

  const kp = Keypair.generate();
  const me = kp.publicKey.toBase58();
  console.log(`burner ${me}`);
  console.log("fund:", await api({ action: "fund", wallet: me }));
  if (argv.includes("--fund-from-dev")) {
    const { devnet } = await import("./lib/devnet.ts");
    const { connection, payer } = await devnet();
    const sig = await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: kp.publicKey, lamports: 100_000_000 })), [payer]);
    console.log(`  0.1 devnet SOL from the dev wallet: ${sig}`);
  }
  let b = { sol: 0, usdcRaw: "0" };
  for (let i = 0; i < 20; i++) {
    b = await api({ action: "balances", wallet: me });
    if (b.sol > 0.05 && Number(b.usdcRaw) > 0) break;
    await sleep(3000);
  }
  console.log(`balances: ${b.sol} SOL, ${Number(b.usdcRaw) / 1e6} mUSDC`);
  if (!(b.sol > 0.05 && Number(b.usdcRaw) > 0)) throw new Error("Burner not funded (devnet airdrop or faucet refused). Fund it and retry.");

  // creator flow
  const plan = { hours: 24, positionUsd: 20, limit: 0.1, windowHours: 2, seedPrice: 0.5 };
  const c = await api({ action: "create-market", wallet: me, name: `EXITRA e2e ${new Date().toISOString().slice(0, 16)}`, ...plan });
  console.log(`create-market: seed $${c.depositUsd} → ${c.market}`);
  const cs = await signSend(kp, c.tx);
  console.log(`  tx ${cs.signature} ok=${cs.ok}`);
  if (!cs.ok) throw new Error(cs.err);
  await sleep(2000);
  const rep = await (await fetch(`${base}/api/report/${c.market}?network=devnet&position=${plan.positionUsd}&limit=${plan.limit}&window=${plan.windowHours}`)).json();
  console.log(`  report target: ${rep.report.targets[0].met ? "Met" : "NOT met"}`);

  // trader flow
  const s = await api({ action: "swap", wallet: me, market: c.market, direction: "usdcToYes", amountRaw: "10000000", limit: 0.1, windowSecs: 2 * 3600 });
  console.log(`buy $10 YES: quote ${Number(s.quote.userReceives) / 1e6} YES (exact), exit check ${s.check?.ok ? "passes" : `fails (${s.check?.reason})`}`);
  const ss = await signSend(kp, s.tx);
  console.log(`  tx ${ss.signature} ok=${ss.ok}`);
  await sleep(2000);
  const after = await api({ action: "balances", wallet: me, market: c.market });
  console.log(`  holds ${Number(after.yesRaw) / 1e6} YES (quoted ${Number(s.quote.userReceives) / 1e6})`);
  const page = await fetch(`${base}/m/${c.market}/position?network=devnet&side=yes&tokens=${Number(after.yesRaw) / 1e6}&limit=0.1&window=2`);
  const html = await page.text();
  const line = html.replace(/<[^>]+>/g, " ").match(/(Stops being exitable[^.]*\.|Exitable at[^.]*\.|Not exitable[^.]*\.)/);
  console.log(`clock page: HTTP ${page.status} — ${line ? line[0] : "(no clock line found)"}`);
  console.log(`\nmarket ${c.market}\ncreate ${cs.signature}\nbuy    ${ss.signature}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
