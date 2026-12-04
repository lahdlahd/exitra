/**
 * The app's guarded swap through /api/tx (devnet): the server builds [ATAs, set_policy, swap, assert_exit_safe],
 * the dev wallet signs it as the browser would, /api/tx sends it.
 *   npx tsx scripts/test-guarded-swap.ts --base http://localhost:3000 --market <devnet market>
 *  1. limit 50%, next 1 h  → lands; YES rises.
 *  2. limit 2.01%, next 1 h → /api/tx refuses at preflight with ExitUnsafe (the text the panel parses); nothing lands;
 *     the response carries no URL.
 * Sends ONE real devnet swap (case 1), 1 mUSDC.
 */
import { VersionedTransaction } from "@solana/web3.js";
import { devnet } from "./lib/devnet.ts";

const argv = process.argv.slice(2);
const arg = (n: string, d?: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const base = arg("base", "http://localhost:3000")!;
const market = arg("market")!;
let fails = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
};

async function main() {
  const { connection, payer } = await devnet();
  const wallet = payer.publicKey.toBase58();
  const api = async (body: object) => {
    const r = await fetch(`${base}/api/tx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ network: "devnet", ...body }) });
    return { status: r.status, j: await r.json() };
  };
  const yes = async () => BigInt((await api({ action: "balances", wallet, market })).j.yesRaw ?? "0");
  const signAndSend = async (b64: string) => {
    const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
    tx.sign([payer]);
    return api({ action: "send", tx: Buffer.from(tx.serialize()).toString("base64") });
  };

  for (const [name, limit, expectOk] of [["accepted", 0.5, true], ["refused", 0.0201, false]] as const) {
    const b = await api({ action: "swap", wallet, market, direction: "usdcToYes", amountRaw: "1000000", limit, windowSecs: 3600, guard: true });
    check(`${name}: built with guard`, b.status === 200 && b.j.guard?.limitBps === Math.round(limit * 1e4), `HTTP ${b.status} guard=${JSON.stringify(b.j.guard)} preview=${b.j.check?.haircutBps} bps ok=${b.j.check?.ok}`);
    const before = await yes();
    const s = await signAndSend(b.j.tx);
    await new Promise((r) => setTimeout(r, 2000));
    const after = await yes();
    if (expectOk) {
      check(`${name}: landed`, s.status === 200 && s.j.ok === true, `sig ${s.j.signature ?? ""}`);
      check(`${name}: YES rose`, after > before, `${before} → ${after}`);
    } else {
      const msg = String(s.j.message ?? "");
      const m = /ExitUnsafe\{haircut_bps: (\d+), limit_bps: (\d+)\}/.exec(msg);
      check(`${name}: refused at preflight with ExitUnsafe`, s.status === 422 && !!m, m ? `program ${m[1]} bps > ${m[2]}; preview said ${b.j.check?.haircutBps}` : `HTTP ${s.status} ${msg.slice(0, 120)}`);
      check(`${name}: nothing moved`, after === before, `${before} → ${after}`);
      check(`${name}: no URL in the error`, !/https?:\/\//.test(msg));
    }
  }
  console.log(fails ? `${fails} failed` : "all passed");
  process.exit(fails ? 1 : 0);
}
main().catch((e) => {
  console.error(String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[url]"));
  process.exit(1);
});
