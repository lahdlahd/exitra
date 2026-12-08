import type { Metadata } from "next";
import Link from "next/link";
import data from "@/data/stats.json";
import { parseNetwork } from "@/lib/network";
import { iso, short } from "@/lib/format";
import { TitleWithHelp } from "@/components/Help";

export const metadata: Metadata = { title: "Evidence" };

type Owner = { ours: boolean; funder: string | null; invited?: boolean; unattributed?: boolean };
type Entry = { n: number | null; title: string };
/** Written by scripts/stats.ts. */
type Snapshot = {
  generatedAt: string;
  slot: number;
  scan: { predictScanned: number; predictSince: string };
  creators: ({ signature: string; time: number; creator: string; market: string; seedUsd: number; depositUsd: number; matched: boolean } & Owner)[];
  guarded: ({ signature: string; time: number; wallet: string; kind: string; market: string | null; result: string; haircutBps: number | null; limitBps: number | null } & Owner)[];
  appSwaps: ({ signature: string; time: number; wallet: string; guarded: boolean } & Owner)[];
  integrations: Entry[];
  feedback: Entry[];
  invitedFeedback?: Entry[];
  liveRuns: Entry[];
};
const snap = data as Snapshot;
const tx = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
const acct = (a: string) => `https://solscan.io/account/${a}?cluster=devnet`;
const uniq = <T,>(xs: T[], k: (x: T) => string) => new Set(xs.map(k)).size;
/** others never include invited testers; the three groups are never added together */
const split = <T extends Owner>(xs: T[], k: (x: T) => string) => ({
  others: uniq(xs.filter((x) => !x.ours && !x.invited && !x.unattributed), k),
  unattributed: uniq(xs.filter((x) => !x.ours && !x.invited && x.unattributed), k),
  invited: uniq(xs.filter((x) => !x.ours && x.invited), k),
  ours: uniq(xs.filter((x) => x.ours), k),
});

function Who({ o, w }: { o: Owner; w: string }) {
  return (
    <>
      <a href={acct(w)} target="_blank" rel="noreferrer" className="mono">{short(w)}</a>{" "}
      {o.ours ? (
        <span className="badge" title={o.funder ? `first SOL from our dev wallet` : "our dev wallet"}>ours</span>
      ) : o.invited ? (
        <span className="badge scenario" title="not ours, but asked by us to try the app: shown apart, not in the headline count">invited tester</span>
      ) : o.unattributed ? (
        <span className="badge" title="not ours and not invited, origin unknown (maybe shared by a tester or from our X post): shown apart, not in the headline count">unattributed</span>
      ) : (
        <span className="badge exact">other</span>
      )}
    </>
  );
}

function Tile({ tier, name, value, ours, invited, unattributed, unit }: { tier: number; name: string; value: number; ours?: number; invited?: number; unattributed?: number; unit: string }) {
  return (
    <div className="card stat">
      <div className="k">Tier {tier} · {name}</div>
      <div className="v">{value}</div>
      <div className="muted" style={{ fontSize: 13 }}>{unit}</div>
      {invited !== undefined && invited > 0 && <div className="stamp" style={{ marginTop: 6 }}>invited testers: {invited} (shown apart)</div>}
      {unattributed !== undefined && unattributed > 0 && <div className="stamp" style={{ marginTop: 6 }}>unattributed: {unattributed} (shown apart)</div>}
      {ours !== undefined && <div className="stamp" style={{ marginTop: 6 }}>our own tests: {ours} (not counted)</div>}
    </div>
  );
}

export default async function Stats({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const net = parseNetwork((await searchParams).network);
  const created = snap.creators.filter((c) => c.matched);
  const t1 = split(created, (c) => c.creator);
  const t2 = split<Owner & { wallet: string }>([...snap.guarded, ...snap.appSwaps], (g) => g.wallet);
  const guardWallets = split(snap.guarded, (g) => g.wallet);
  const appWallets = split(snap.appSwaps, (g) => g.wallet);
  return (
    <>
      <TitleWithHelp title="Evidence" label="Evidence tiers">
        <ul className="plain help-list">
          <li><b>Tier 1, creators:</b> wallets that created a market with the planner&apos;s exact seed, found on chain. <b>Tier 2, traders:</b> wallets that used the guard or swapped through the app.</li>
          <li><b>Tier 3, integrations:</b> other teams&apos; live apps. <b>Tier 4, feedback:</b> quotes given with permission. <b>Tier 5, live runs:</b> our own test runs, each with transaction links.</li>
          <li>Tiers are never added together, and our own test wallets are shown but never counted.</li>
          <li><b>Invited testers</b> are people we asked to try the app. Their wallets are real and not ours, but they did not find EXITRA on their own, so they are labelled and shown apart from the headline numbers.</li>
          <li><b>Unattributed</b> wallets are not ours and not invited, but we can&apos;t say how they found EXITRA (perhaps a tester shared it, or our X post), so they are shown apart too.</li>
        </ul>
      </TitleWithHelp>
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

      <ul className="jump" aria-label="Sections">
        <li><a href="#tier1">Tier 1 · Creators</a></li>
        <li><a href="#tier2">Tier 2 · Traders</a></li>
        <li><a href="#guard">Guard transactions</a></li>
        <li><a href="#tier3">Tier 3 · Integrations</a></li>
        <li><a href="#tier4">Tier 4 · Feedback</a></li>
        <li><a href="#tier5">Tier 5 · Live runs</a></li>
      </ul>
      <div className="grid g4" style={{ marginTop: 18 }}>
        <Tile tier={1} name="Creators" value={t1.others} invited={t1.invited} unattributed={t1.unattributed} ours={t1.ours} unit="seeded a market with the planner's suggestion" />
        <Tile tier={2} name="Traders" value={t2.others} invited={t2.invited} unattributed={t2.unattributed} ours={t2.ours} unit="wallets on chain: invoked the guard or traded through the app" />
        <Tile tier={3} name="Integrations" value={snap.integrations.length} unit="other teams' live apps" />
        <Tile tier={4} name="Feedback" value={snap.feedback.length} unit="quotes, with permission (named or anonymous)" />
        <Tile tier={5} name="Live runs" value={snap.liveRuns.length} unit="devnet runs, each with transaction links" />
      </div>

      <h2 id="tier1">Tier 1 · Creator usage (main metric)</h2>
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

      <h2 id="tier2">Tier 2 · Trader usage (on chain only)</h2>
      <p className="muted">
        Counts each wallet once if either is true, from transactions that landed on devnet:
      </p>
      <ul className="plain" style={{ marginBottom: 12 }}>
        <li>
          <b>It invoked the guard program</b> (<code>set_policy</code>, or a guarded swap that was accepted or refused):{" "}
          {guardWallets.others} other, {guardWallets.invited} invited tester, {guardWallets.unattributed} unattributed, {guardWallets.ours} ours.
        </li>
        <li>
          <b>It swapped through the EXITRA app</b>: every swap the app builds carries the memo <code>exitra:v1</code>, so it can be found on
          chain: {appWallets.others} other, {appWallets.invited} invited tester, {appWallets.unattributed} unattributed, {appWallets.ours} ours. The memo was added on 5 Dec 2026; app swaps before that cannot be counted.
        </li>
      </ul>
      <p className="muted">
        Not counted: Exit Clock views (the app stores nothing about visitors) and guard refusals caught before sending (they never reach the
        chain).
      </p>
      <h3 className="stamp" id="guard" style={{ margin: "14px 0 6px" }}>Guard program transactions</h3>
      <p className="muted" style={{ fontSize: 14 }}>
        On chain: {snap.guarded.filter((g) => g.kind === "guarded swap" && g.result === "accepted").length} guarded swaps accepted,{" "}
        {snap.guarded.filter((g) => g.result === "refused").length} refused by the guard (ExitUnsafe), {snap.guarded.filter((g) => g.kind === "set_policy").length} policy updates. Each row says
        whose wallet it was: ours, invited tester, unattributed or other.
      </p>
      <div className="scroll">
        <table>
          <thead><tr><th>Wallet</th><th>Instruction</th><th>Market</th><th>Result</th><th>Exit loss</th><th>Limit</th><th>When (UTC)</th><th>Tx</th></tr></thead>
          <tbody>
            {snap.guarded.map((g) => (
              <tr key={g.signature}>
                <td><Who o={g} w={g.wallet} /></td>
                <td>{g.kind}</td>
                <td>{g.market ? <Link href={`/m/${g.market}?network=devnet`} className="mono">{short(g.market)}</Link> : "—"}</td>
                <td className={g.result === "refused" || g.result === "failed" ? "unmet" : "met"}>{g.result === "refused" ? "refused (ExitUnsafe)" : g.result}</td>
                <td className="num scn">{g.haircutBps === null ? "—" : `${(g.haircutBps / 100).toFixed(2)}%`}</td>
                <td className="num">{g.limitBps === null ? "—" : `${(g.limitBps / 100).toFixed(2)}%`}</td>
                <td className="num">{iso(g.time).replace("T", " ").replace("Z", "")}</td>
                <td><a href={tx(g.signature)} target="_blank" rel="noreferrer" className="mono">{g.signature.slice(0, 8)}…</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="stamp" style={{ margin: "18px 0 6px" }}>App swaps (memo <code>exitra:v1</code>)</h3>
      {snap.appSwaps.length ? (
        <div className="scroll">
          <table>
            <thead><tr><th>Wallet</th><th>Guarded</th><th>When (UTC)</th><th>Tx</th></tr></thead>
            <tbody>
              {snap.appSwaps.map((a) => (
                <tr key={a.signature}>
                  <td><Who o={a} w={a.wallet} /></td>
                  <td>{a.guarded ? "yes" : "no"}</td>
                  <td className="num">{iso(a.time).replace("T", " ").replace("Z", "")}</td>
                  <td><a href={tx(a.signature)} target="_blank" rel="noreferrer" className="mono">{a.signature.slice(0, 8)}…</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">None yet.</p>
      )}
      <p className="stamp" style={{ marginTop: 8 }}>
        Exit loss is the guard&apos;s <span className="badge scenario">scenario</span> forecast (no withdrawals, no other trades, same price through the
        window); results and balances are exact.
      </p>

      <h2 id="tier3">Tier 3 · Integrations</h2>
      {snap.integrations.length ? (
        <ul className="plain">{snap.integrations.map((e) => <li key={e.title}>{e.title}</li>)}</ul>
      ) : (
        <p className="muted">None yet. An integration counts only with a public link to another team&apos;s live app (docs/INTEGRATE.md).</p>
      )}

      <h2 id="tier4">Tier 4 · Feedback</h2>
      {snap.feedback.length ? (
        <ul className="plain">{snap.feedback.map((e) => <li key={e.title}>{e.title}</li>)}</ul>
      ) : (
        <p className="muted">None yet. Quotes appear only with the person&apos;s permission (docs/USERS.md).</p>
      )}
      {!!snap.invitedFeedback?.length && (
        <p className="muted" style={{ marginTop: 10 }}>
          Also {snap.invitedFeedback.length} comment{snap.invitedFeedback.length > 1 ? "s" : ""} from invited testers, listed in docs/USERS.md and not
          counted here: {snap.invitedFeedback.map((e) => e.title).join("; ")}.
        </p>
      )}

      <h2 id="tier5">Tier 5 · Live runs</h2>
      <p className="muted">Our own devnet runs in docs/LIVE_RUNS.md, each with transaction links: predictions checked against real sells, deploys and guarded trades.</p>
      <ul className="plain">{snap.liveRuns.map((e) => <li key={e.title}>{e.n !== null ? `#${e.n} ` : ""}{e.title}</li>)}</ul>
    </>
  );
}
