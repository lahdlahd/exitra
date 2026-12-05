import type { Metadata } from "next";
import Link from "next/link";
import data from "@/data/stats.json";
import { parseNetwork } from "@/lib/network";
import { iso, short } from "@/lib/format";

export const metadata: Metadata = { title: "Evidence" };

type Owner = { ours: boolean; funder: string | null };
type Entry = { n: number | null; title: string };
/** Written by scripts/stats.ts. */
type Snapshot = {
  generatedAt: string;
  slot: number;
  scan: { predictScanned: number; predictSince: string };
  creators: ({ signature: string; time: number; creator: string; market: string; seedUsd: number; depositUsd: number; matched: boolean } & Owner)[];
  guarded: ({ signature: string; time: number; wallet: string; market: string; result: string; haircutBps: number | null; limitBps: number | null } & Owner)[];
  integrations: Entry[];
  feedback: Entry[];
  liveRuns: Entry[];
};
const snap = data as Snapshot;
const tx = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
const acct = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`;
const uniq = <T,>(xs: T[], k: (x: T) => string) => new Set(xs.map(k)).size;
const split = <T extends Owner>(xs: T[], k: (x: T) => string) => ({ others: uniq(xs.filter((x) => !x.ours), k), ours: uniq(xs.filter((x) => x.ours), k) });

function Who({ o, w }: { o: Owner; w: string }) {
  return (
    <>
      <a href={acct(w)} target="_blank" rel="noreferrer" className="mono">{short(w)}</a>{" "}
      {o.ours ? <span className="badge" title={o.funder ? `first SOL from our dev wallet` : "our dev wallet"}>ours</span> : <span className="badge exact">other</span>}
    </>
  );
}

function Tile({ tier, name, value, ours, unit }: { tier: number; name: string; value: number; ours?: number; unit: string }) {
  return (
    <div className="card stat">
      <div className="k">Tier {tier} · {name}</div>
      <div className="v">{value}</div>
      <div className="muted" style={{ fontSize: 13 }}>{unit}</div>
      {ours !== undefined && <div className="stamp" style={{ marginTop: 6 }}>our own tests: {ours} (not counted)</div>}
    </div>
  );
}

export default async function Stats({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const net = parseNetwork((await searchParams).network);
  const created = snap.creators.filter((c) => c.matched);
  const accepted = snap.guarded.filter((g) => g.result === "accepted");
  const t1 = split(created, (c) => c.creator);
  const t2 = split(accepted, (g) => g.wallet);
  return (
    <>
      <h1>Evidence</h1>
      <p className="muted" style={{ maxWidth: 680 }}>
        Who has actually used EXITRA, read from the chain. Five tiers, never added together. An integration is not a user, and our own
        test wallets are shown but never counted.
      </p>
      <p className="stamp">
        <span className="badge exact">exact</span> devnet snapshot at slot {snap.slot.toLocaleString("en-US")}, {snap.generatedAt} · regenerate with{" "}
        <code>npx tsx scripts/stats.ts</code>
      </p>
      {net === "mainnet" && (
        <div className="card alert" style={{ marginTop: 12 }}>
          Mainnet: nothing to count yet. EXITRA is read-only on mainnet (it signs nothing there) and the guard is not deployed there, so every
          number below is devnet.
        </div>
      )}

      <div className="grid g4" style={{ marginTop: 18 }}>
        <Tile tier={1} name="Creators" value={t1.others} ours={t1.ours} unit="seeded a market with the planner's suggestion" />
        <Tile tier={2} name="Traders" value={t2.others} ours={t2.ours} unit="wallets with a guarded trade" />
        <Tile tier={3} name="Integrations" value={snap.integrations.length} unit="other teams' live apps" />
        <Tile tier={4} name="Feedback" value={snap.feedback.length} unit="named quotes, with permission" />
        <Tile tier={5} name="Live runs" value={snap.liveRuns.length} unit="devnet runs, each with transaction links" />
      </div>

      <h2>Tier 1 · Creator usage (main metric)</h2>
      <p className="muted">
        Counts a creator when one successful transaction carries the planner&apos;s <code>exitra:plan:v1</code> record and deposits exactly the
        suggested seed (±$0.01) into the market it names. Found by scanning PREDICT&apos;s devnet transactions since {snap.scan.predictSince.slice(0, 10)}{" "}
        ({snap.scan.predictScanned.toLocaleString("en-US")} scanned).
      </p>
      <div className="scroll">
        <table>
          <thead><tr><th>Creator</th><th>Market</th><th>Suggested seed</th><th>Deposited</th><th>Match</th><th>When (UTC)</th><th>Tx</th></tr></thead>
          <tbody>
            {snap.creators.map((c) => (
              <tr key={c.signature}>
                <td><Who o={c} w={c.creator} /></td>
                <td><Link href={`/m/${c.market}?network=devnet`} className="mono">{short(c.market)}</Link></td>
                <td className="num">${c.seedUsd.toFixed(2)}</td>
                <td className="num">${c.depositUsd.toFixed(2)}</td>
                <td className={c.matched ? "met" : "unmet"}>{c.matched ? "yes" : "no"}</td>
                <td className="num">{iso(c.time).replace("T", " ").replace("Z", "")}</td>
                <td><a href={tx(c.signature)} target="_blank" rel="noreferrer" className="mono">{c.signature.slice(0, 8)}…</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Tier 2 · Trader usage</h2>
      <p className="muted">
        Counts wallets whose guarded trade (swap + <code>assert_exit_safe</code>) landed. Guard refusals that landed are listed but not counted.
        Not measured: refusals caught before sending (they never reach the chain) and clock views (the app collects no analytics).
      </p>
      <div className="scroll">
        <table>
          <thead><tr><th>Wallet</th><th>Market</th><th>Result</th><th>Exit loss</th><th>Limit</th><th>When (UTC)</th><th>Tx</th></tr></thead>
          <tbody>
            {snap.guarded.map((g) => (
              <tr key={g.signature}>
                <td><Who o={g} w={g.wallet} /></td>
                <td><Link href={`/m/${g.market}?network=devnet`} className="mono">{short(g.market)}</Link></td>
                <td className={g.result === "accepted" ? "met" : "unmet"}>{g.result === "accepted" ? "accepted" : "refused (ExitUnsafe)"}</td>
                <td className="num scn">{g.haircutBps === null ? "n/a" : `${(g.haircutBps / 100).toFixed(2)}%`}</td>
                <td className="num">{g.limitBps === null ? "n/a" : `${(g.limitBps / 100).toFixed(2)}%`}</td>
                <td className="num">{iso(g.time).replace("T", " ").replace("Z", "")}</td>
                <td><a href={tx(g.signature)} target="_blank" rel="noreferrer" className="mono">{g.signature.slice(0, 8)}…</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="stamp" style={{ marginTop: 8 }}>
        Exit loss is the guard&apos;s <span className="badge scenario">scenario</span> forecast (no withdrawals, no other trades, same price through the
        window); results and balances are exact.
      </p>

      <h2>Tier 3 · Integrations</h2>
      {snap.integrations.length ? (
        <ul className="plain">{snap.integrations.map((e) => <li key={e.title}>{e.title}</li>)}</ul>
      ) : (
        <p className="muted">None yet. An integration counts only with a public link to another team&apos;s live app (docs/INTEGRATE.md).</p>
      )}

      <h2>Tier 4 · Feedback</h2>
      {snap.feedback.length ? (
        <ul className="plain">{snap.feedback.map((e) => <li key={e.title}>{e.title}</li>)}</ul>
      ) : (
        <p className="muted">None yet. Quotes appear only with the person&apos;s permission (docs/USERS.md).</p>
      )}

      <h2>Tier 5 · Live runs</h2>
      <p className="muted">Our own devnet runs in docs/LIVE_RUNS.md, each with transaction links: predictions checked against real sells, deploys and guarded trades.</p>
      <ul className="plain">{snap.liveRuns.map((e) => <li key={e.title}>{e.n !== null ? `#${e.n} ` : ""}{e.title}</li>)}</ul>
    </>
  );
}
