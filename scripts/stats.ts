/**
 * Evidence snapshot for /stats (brief §8). Read-only: loads no key, signs nothing. Devnet only (genesis checked).
 *   npx tsx scripts/stats.ts            → apps/web/data/stats.json (incremental: reuses the previous snapshot)
 *
 * Tier 1, creator usage: a successful PREDICT transaction carrying the planner's `exitra:plan:v1` memo, where the
 *   signer's mUSDC fell by the memo's seed (±$0.01) and the memo's market is in the transaction. Found by scanning
 *   PREDICT's signatures (the RPC returns each one's memo) back to 3 Dec 2026, EXITRA's first day.
 * Tier 2, trader usage, on-chain only (Lahd, 5 Dec: no storage for clock views): the union of
 *   (a) wallets that invoked the guard program in a transaction that landed (set_policy or a guarded swap, accepted or
 *       refused), and
 *   (b) wallets with a successful PREDICT transaction carrying the app's `exitra:v1` memo (every swap the app builds
 *       since 5 Dec carries it; earlier app swaps are not countable).
 *   Refusals caught at preflight never reach the chain. Clock views are not counted.
 * Tiers 3–5 come from docs/INTEGRATE.md, docs/USERS.md and docs/LIVE_RUNS.md (each entry there links its evidence).
 * Each wallet is marked "ours" if it is the dev wallet, its first SOL came from the dev wallet (our scripts' throwaway
 * keys), or it is listed in OUR_WALLETS below (ours, but first funded by the app's SOL sponsor, which funds any visitor,
 * so the funder rule cannot see it); everything else is "others". Ours and others are never added together.
 * Wallets in INVITED_TESTERS are not ours but were asked by us to try the app: they are marked "invited" and counted
 * apart from others (never in the headline numbers). Tier 4 counts only numbered "## N." entries in docs/USERS.md;
 * Wallets in UNATTRIBUTED are not ours and not invited, but their origin is unknown (shared by a tester? Lahd's X post?):
 * they are marked "unattributed" and shown apart too, never in "others" (Lahd, 7 Dec 2026). A wallet in neither list is "other".
 * invited testers' comments ("### " entries under "## Invited testers") are listed apart and counted nowhere.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Connection, PublicKey, type ConfirmedSignatureInfo } from "@solana/web3.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "apps/web/data/stats.json");
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const PM = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const GUARD = new PublicKey("5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ");
const USDC = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
const DEV = "5YjxftdoL62ZqK3DgdwNZizgDeGkY3WacQQxdtCJYZBY";
const SINCE = Date.UTC(2026, 11, 3) / 1000; // 3 Dec 2026 00:00 UTC
const disc = (n: string) => createHash("sha256").update(`global:${n}`).digest().subarray(0, 8);
const ASSERT = disc("assert_exit_safe");

type Owner = { ours: boolean; funder: string | null; invited?: boolean; unattributed?: boolean };

/** Our own wallets whose first SOL came from the app's sponsor (so the dev-funder rule misses them). Each has a LIVE_RUNS entry. */
const OUR_WALLETS: Record<string, string> = {
  gpyX1Fdtuv6NaQt9Sn51Zx7e5fAaFgmEb8MKVVojxEF: "browser E2E burner (LIVE_RUNS #14, #15)",
  "7GwCBbZapgkcLvCQrhWznou22Y8ta6AEc8xpvVAVY1zG": "browser E2E burner, failed attempt (LIVE_RUNS #14)",
  HhC2d7tVP3mQLMM5XXv8Wod9UXveFoEYgBKJSgFSVVDE: "Lahd's Phantom, manual check (LIVE_RUNS #14b)",
  "51zKYMp1UTtZNio2qpsvFAVZ7gHXXzU5JayA8tVKo2ZS": "team: Lahd's second Phantom account (confirmed by Lahd 8 Dec 2026; listed as unattributed 7–8 Dec until then)",
  CMZGLoefYQyubyKtjDzrXrJPAB38DQSqcYgqPQvHS8Bg: "team: Lahd's research partner (8 Dec 2026); never a tester or outside user",
  "14Nhgmf7tUeHDsSZYQ4PeoBuzRodqpsjq9dyQ1JUHuJv": "browser E2E burner on the redesign preview (LIVE_RUNS #17)",
  "89pjAGTonVcTvH8TkVssmwpLv6GzpKJjCVkAt8eT5f6a": "demo video v4 recording burner (8 Dec 2026)",
  "5vsg6PFakVhnJRZVp7EbQcmX5kPsF8aacPT8MdspNN61": "browser E2E burner, navigation release (LIVE_RUNS #16)",
};
/** Not ours (first SOL from the app's public sponsor, like any visitor), but invited by us to test. docs/USERS.md. */
const INVITED_TESTERS: Record<string, string> = {
  HRTto6qxGQh988jEi3qBuiyQ8GAeEMUuZFtHUV351jhh: "invited tester, 7 Dec 2026 (docs/USERS.md, Invited testers)",
  CXSzo548etwqmPV9nf2THxbYYtPV3r7wmXBm4gLj8F9d: "invited tester, 7 Dec 2026 (confirmed by Lahd)",
  "3ahzPGaxATmQYCPc6Krbsiv2NFgB4n3RJeJVxkCZh6N3": "invited tester, 7 Dec 2026 (confirmed by Lahd)",
  GzqYn882JRZieuSGoVBZHFh6EzvqEbZurDcHn3v927z2: "invited tester, 7 Dec 2026 (confirmed by Lahd)",
  "8RWfEzZv9N5cM36EWak6VxAGjrrhSWXK1wq1D9RoFbXj": "invited tester, 7 Dec 2026 (confirmed by Lahd)",
  J5GbcVDcxy2KjeynYoWmvmvNrwYiKKQFZEFWvEpWhfFy: "invited tester, 7 Dec 2026 (confirmed by Lahd)",
  "7zd8pyAqLJWQbZHCvMAy5eXjLout1xk9AB79NL7AbyYL": "invited tester @_iamfaramade, 7 Dec 2026 (docs/USERS.md, Invited testers)",
  HapzmAq3vi1jJdH9KxgHEcQLzofxG1wKb4yf7jepigA8: "invited tester, 7 Dec 2026 (confirmed by Lahd)",
};
/** Not ours, not invited, origin unknown (Lahd can't confirm who they are, 7 Dec 2026). Shown apart, never in "others". */
const UNATTRIBUTED: Record<string, string> = {
  AFEVcVM7SKRV8tXKymbbjGhyrFGoqnvLgGGyTvXvCyxm: "creator, 7 Dec 2026, origin unknown",
  ASFrKvSjY3hBLGPV23fWE1raSe9g5gEugTSiL8cnHPnE: "creator, 7 Dec 2026, origin unknown",
};
type Creator = { signature: string; time: number; creator: string; market: string; seedUsd: number; depositUsd: number; matched: boolean } & Owner;
type Guarded = { signature: string; time: number; wallet: string; kind: "guarded swap" | "set_policy"; market: string | null; result: "accepted" | "refused" | "failed" | "ok"; haircutBps: number | null; limitBps: number | null } & Owner;
type AppSwap = { signature: string; time: number; wallet: string; guarded: boolean } & Owner;
type Entry = { n: number | null; title: string };
export type Snapshot = {
  generatedAt: string;
  network: "devnet";
  slot: number;
  scan: { predictNewestSignature: string | null; predictScanned: number; predictSince: string; guardTxs: number };
  creators: Creator[];
  guarded: Guarded[];
  appSwaps: AppSwap[];
  integrations: Entry[];
  feedback: Entry[];
  invitedFeedback: Entry[];
  liveRuns: Entry[];
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= 6) throw e;
      await sleep(800 * 2 ** i);
    }
  }
}

async function main() {
  const rpc = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
  const c = new Connection(rpc, { commitment: "confirmed", disableRetryOnRateLimit: false });
  if ((await c.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("Refusing to run: not devnet");
  const prev: Snapshot | null = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : null;
  const slot = await c.getSlot("confirmed");

  // ---------- tier 1: scan PREDICT signatures for planner memos ----------
  const hits: ConfirmedSignatureInfo[] = [];
  const appHits: ConfirmedSignatureInfo[] = [];
  let before: string | undefined;
  let newest: string | null = null;
  let scanned = 0;
  for (;;) {
    const page = await retry(() => c.getSignaturesForAddress(PM, { limit: 1000, before, until: prev?.scan.predictNewestSignature ?? undefined }, "confirmed"));
    if (!page.length) break;
    newest ??= page[0].signature;
    scanned += page.length;
    for (const s of page) {
      if (s.err || (s.blockTime ?? 0) < SINCE) continue;
      if (s.memo?.includes("exitra:plan:v1")) hits.push(s);
      if (/(^|[\s\]])exitra:v1(\s|$|;)/.test(s.memo ?? "")) appHits.push(s);
    }
    before = page[page.length - 1].signature;
    process.stdout.write(`\rPREDICT signatures scanned: ${scanned} (back to ${new Date((page[page.length - 1].blockTime ?? 0) * 1000).toISOString()})`);
    if ((page[page.length - 1].blockTime ?? 0) < SINCE || page.length < 1000) break;
    await sleep(250);
  }
  console.log();

  const owners = new Map<string, Owner>();
  async function ownerOf(w: string): Promise<Owner> {
    if (w === DEV) return { ours: true, funder: null };
    if (owners.has(w)) return owners.get(w)!;
    if (OUR_WALLETS[w]) {
      const o = { ours: true, funder: null };
      owners.set(w, o);
      return o;
    }
    // first SOL in: walk the wallet's transactions oldest first (up to 20) to the first system transfer or account
    // creation that credits it, inner instructions included. (A burner's oldest transaction is often the mUSDC faucet.)
    const all: ConfirmedSignatureInfo[] = [];
    let b: string | undefined;
    for (let i = 0; i < 10; i++) {
      const p = await retry(() => c.getSignaturesForAddress(new PublicKey(w), { limit: 1000, before: b }, "confirmed"));
      all.push(...p);
      if (p.length < 1000) break;
      b = p[p.length - 1].signature;
    }
    let funder: string | null = null;
    for (const s of all.reverse().slice(0, 20)) {
      const t = await retry(() => c.getParsedTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }));
      const ixs = [...(t?.transaction.message.instructions ?? []), ...(t?.meta?.innerInstructions ?? []).flatMap((x) => x.instructions)];
      for (const ix of ixs) {
        const p = (ix as any).parsed;
        if ((ix as any).program === "system" && p && (p.type === "transfer" || p.type === "createAccount") && (p.info.destination === w || p.info.newAccount === w)) {
          funder = p.info.source;
          break;
        }
      }
      if (funder) break;
    }
    const o: Owner = { ours: funder === DEV, funder };
    if (INVITED_TESTERS[w] && !o.ours) o.invited = true;
    else if (UNATTRIBUTED[w] && !o.ours) o.unattributed = true;
    owners.set(w, o);
    return o;
  }

  const creators: Creator[] = [...(prev?.creators ?? [])];
  for (const h of hits) {
    if (creators.some((x) => x.signature === h.signature)) continue;
    const t = await retry(() => c.getTransaction(h.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }));
    if (!t) continue;
    const keys = t.transaction.message.staticAccountKeys.map((k) => k.toBase58());
    const creator = keys[0];
    const market = /market=([1-9A-HJ-NP-Za-km-z]{32,44})/.exec(h.memo!)?.[1] ?? "";
    const seedUsd = Number(/seed=([\d.]+)/.exec(h.memo!)?.[1] ?? NaN);
    const bal = (arr: any[]) => Number(arr.find((x: any) => x.mint === USDC && x.owner === creator)?.uiTokenAmount.amount ?? 0);
    const depositUsd = (bal(t.meta?.preTokenBalances ?? []) - bal(t.meta?.postTokenBalances ?? [])) / 1e6;
    creators.push({ signature: h.signature, time: h.blockTime ?? 0, creator, market, seedUsd, depositUsd, matched: keys.includes(market) && Math.abs(depositUsd - seedUsd) <= 0.01, ...(await ownerOf(creator)) });
  }
  creators.sort((a, b) => b.time - a.time);

  // ---------- tier 2: guarded trades ----------
  const gsigs: ConfirmedSignatureInfo[] = [];
  let gb: string | undefined;
  for (;;) {
    const p = await retry(() => c.getSignaturesForAddress(GUARD, { limit: 1000, before: gb }, "confirmed"));
    gsigs.push(...p);
    if (p.length < 1000) break;
    gb = p[p.length - 1].signature;
  }
  const guarded: Guarded[] = [];
  for (const s of gsigs) {
    const cached = prev?.guarded.find((x) => x.signature === s.signature);
    if (cached && cached.kind) {
      guarded.push(cached);
      continue;
    }
    const t = await retry(() => c.getTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }));
    if (!t) continue;
    const msg = t.transaction.message;
    const keys = msg.staticAccountKeys.map((k) => k.toBase58());
    const gix = msg.compiledInstructions.filter((i) => keys[i.programIdIndex] === GUARD.toBase58());
    if (!gix.length) continue;
    const ix = gix.find((i) => Buffer.from(i.data).subarray(0, 8).equals(ASSERT));
    const err = JSON.stringify(t.meta?.err ?? null);
    const log = (t.meta?.logMessages ?? []).find((l) => l.includes("exitra: side=")) ?? "";
    const num = (k: string) => (new RegExp(`${k}=(\\d+)`).exec(log)?.[1] ? Number(new RegExp(`${k}=(\\d+)`).exec(log)![1]) : null);
    const wallet = keys[gix[0].accountKeyIndexes[0]];
    const ok = t.meta?.err === null;
    guarded.push({
      signature: s.signature,
      time: s.blockTime ?? 0,
      wallet,
      kind: ix ? "guarded swap" : "set_policy",
      market: ix ? keys[ix.accountKeyIndexes[2]] : null,
      result: ix ? (ok ? "accepted" : err.includes("6010") ? "refused" : "failed") : ok ? "ok" : "failed",
      haircutBps: num("haircut_bps"),
      limitBps: num("limit_bps"),
      ...(await ownerOf(wallet)),
    });
  }

  // ---------- tier 2b: app swaps (exitra:v1 memo) ----------
  const appSwaps: AppSwap[] = [...(prev?.appSwaps ?? [])];
  for (const h of appHits) {
    if (appSwaps.some((x) => x.signature === h.signature)) continue;
    const t = await retry(() => c.getTransaction(h.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }));
    if (!t) continue;
    const keys = t.transaction.message.staticAccountKeys.map((k) => k.toBase58());
    appSwaps.push({ signature: h.signature, time: h.blockTime ?? 0, wallet: keys[0], guarded: keys.includes(GUARD.toBase58()), ...(await ownerOf(keys[0])) });
  }
  appSwaps.sort((a, b) => b.time - a.time);

  // entries carried over from the previous snapshot keep their old flags: apply OUR_WALLETS to every entry
  for (const x of creators) if (OUR_WALLETS[x.creator]) Object.assign(x, { ours: true, funder: null });
  for (const x of [...guarded, ...appSwaps]) if (OUR_WALLETS[x.wallet]) Object.assign(x, { ours: true, funder: null });
  for (const x of creators) if (INVITED_TESTERS[x.creator] && !x.ours) x.invited = true;
  for (const x of [...guarded, ...appSwaps]) if (INVITED_TESTERS[x.wallet] && !x.ours) x.invited = true;
  for (const x of creators) if (UNATTRIBUTED[x.creator] && !x.ours && !x.invited) x.unattributed = true;
  for (const x of [...guarded, ...appSwaps]) if (UNATTRIBUTED[x.wallet] && !x.ours && !x.invited) x.unattributed = true;

  // ---------- tiers 3–5 from the docs ----------
  const doc = (f: string) => readFileSync(resolve(ROOT, "docs", f), "utf8");
  const heads = (md: string): Entry[] =>
    [...md.matchAll(/^## (?:(\d+)\. )?(.+)$/gm)].map((m) => ({ n: m[1] ? Number(m[1]) : null, title: m[2].trim() }));
  // entries ("- …") under one "## <title>" heading (INTEGRATE.md also holds the integration guide above its evidence)
  const section = (md: string, title: string): Entry[] => {
    const i = md.indexOf(`## ${title}`);
    if (i < 0) return [];
    const body = md.slice(i).split(/\n## /)[0];
    return [...body.matchAll(/^- (.+)$/gm)].map((m) => ({ n: null, title: m[1].trim() }));
  };
  const snap: Snapshot = {
    generatedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
    network: "devnet",
    slot,
    scan: { predictNewestSignature: newest ?? prev?.scan.predictNewestSignature ?? null, predictScanned: scanned + (prev?.scan.predictScanned ?? 0), predictSince: new Date(SINCE * 1000).toISOString().replace(".000Z", "Z"), guardTxs: gsigs.length },
    creators,
    guarded,
    appSwaps,
    integrations: section(doc("INTEGRATE.md"), "Live integrations (evidence)"),
    feedback: heads(doc("USERS.md")).filter((e) => e.n !== null),
    invitedFeedback: [...(doc("USERS.md").split(/^## Invited testers/m)[1] ?? "").matchAll(/^### (.+)$/gm)].map((m) => ({ n: null, title: m[1].trim() })),
    liveRuns: heads(doc("LIVE_RUNS.md")),
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(snap, null, 2) + "\n");

  const tally = <T extends Owner>(xs: T[], key: (x: T) => string) => ({
    others: new Set(xs.filter((x) => !x.ours && !x.invited && !x.unattributed).map(key)).size,
    unattributed: new Set(xs.filter((x) => !x.ours && !x.invited && x.unattributed).map(key)).size,
    invited: new Set(xs.filter((x) => !x.ours && x.invited).map(key)).size,
    ours: new Set(xs.filter((x) => x.ours).map(key)).size,
  });
  const t1 = tally(creators.filter((x) => x.matched), (x) => x.creator);
  const t2 = tally([...guarded, ...appSwaps], (x) => x.wallet);
  console.log(`snapshot ${snap.generatedAt} slot ${slot} → ${OUT.replace(ROOT + "/", "")}`);
  console.log(`tier 1 creators (planner memo + matching deposit): others ${t1.others} · invited testers ${t1.invited} · unattributed ${t1.unattributed} · ours ${t1.ours}  [${creators.length} memo txs]`);
  console.log(`tier 2 wallets on chain (guard invoked ∪ app swap): others ${t2.others} · invited testers ${t2.invited} · unattributed ${t2.unattributed} · ours ${t2.ours}  [guard txs ${guarded.length}: ${guarded.filter((g) => g.result === "accepted").length} accepted, ${guarded.filter((g) => g.result === "refused").length} refused, ${guarded.filter((g) => g.kind === "set_policy").length} set_policy, ${guarded.filter((g) => g.result === "failed").length} failed; app swaps ${appSwaps.length}]`);
  console.log(`tier 3 integrations ${snap.integrations.length} · tier 4 feedback ${snap.feedback.length} (+${snap.invitedFeedback.length} invited tester, not counted) · tier 5 live runs ${snap.liveRuns.length}`);
}
main().catch((e) => {
  console.error(String(e?.message ?? e).replace(/https?:\/\/\S+/g, "[url]"));
  process.exit(1);
});
