/**
 * Proves min_output refusal on devnet: build a buy at state s0 (min_output = quote − 0.5%), let a larger buy land first,
 * then simulate the stale buy — the program must refuse it (SlippageExceeded) rather than fill it at the worse price.
 *   npx tsx scripts/test-slippage.ts --base http://localhost:3000 --market <devnet market you own>
 * Sends ONE real devnet buy (the "other trader") from the dev wallet.
 */
import { VersionedTransaction } from "@solana/web3.js";
import { devnet } from "./lib/devnet.ts";

const argv = process.argv.slice(2);
const arg = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const base = arg("base", "http://localhost:3000")!;
const market = arg("market")!;

async function main() {
  if (!market) throw new Error("--market required");
  const { connection, payer } = await devnet();
  const wallet = payer.publicKey.toBase58();
  const build = async (amountRaw: string) => {
    const r = await fetch(`${base}/api/tx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "swap", network: "devnet", wallet, market, direction: "usdcToYes", amountRaw }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.message);
    return j;
  };
  const sim = async (b64: string) => {
    const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
    const s = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" });
    return { err: s.value.err, logs: (s.value.logs ?? []).filter((l) => /Slippage|Error|error/.test(l)) };
  };
  const stale = await build("5000000");
  console.log(`stale buy built: quote ${Number(stale.quote.userReceives) / 1e6} YES, min_output ${Number(stale.quote.minOutput) / 1e6} (tolerance ${stale.quote.slippage * 100}%)`);
  const before = await sim(stale.tx);
  console.log(`simulated now (no drift): ${before.err ? `REFUSED ${JSON.stringify(before.err)}` : "fills"}`);

  const other = await build("100000000");
  const tx = VersionedTransaction.deserialize(Buffer.from(other.tx, "base64"));
  tx.sign([payer]);
  const sig = await connection.sendRawTransaction(tx.serialize());
  await connection.confirmTransaction(sig, "confirmed");
  console.log(`other trader bought 100 mUSDC of YES first: ${sig} (price now ${other.quote.priceNew.toFixed(4)})`);

  const after = await sim(stale.tx);
  console.log(`stale buy simulated after the drift: ${after.err ? `REFUSED ${JSON.stringify(after.err)}` : "FILLED (bad)"}`);
  for (const l of after.logs) console.log(`  ${l}`);
  const ok = !before.err && !!after.err && after.logs.some((l) => /Slippage/.test(l));
  console.log(ok ? "PASS: fills without drift, refused with SlippageExceeded after drift" : "FAIL");
  process.exit(ok ? 0 : 1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
