import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { parseNetwork } from "@/lib/network";
import { marketParam } from "@/lib/market-param";
import { DemoMarkets } from "@/components/DemoMarkets";
import { IconClock } from "@/components/Icons";

export const metadata: Metadata = { title: "Exit Clock" };
export const dynamic = "force-dynamic";

type SP = { network?: string; market?: string; side?: string; tokens?: string; usd?: string; limitPct?: string; window?: string };

/** Exit Clock entry: pick a market (no planner needed). With ?market=… it opens that market's Exit Clock,
 *  /m/<market>/position, which reads the position, exit value, exit loss, projections and LP what-if from the chain. */
export default async function ClockPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const net = parseNetwork(sp.network);
  const market = marketParam(sp.market);
  if (market) {
    const p = new URLSearchParams({ network: net });
    for (const k of ["side", "tokens", "usd", "limitPct", "window"] as const) if (sp[k]) p.set(k, sp[k]!);
    redirect(`/m/${market}/position?${p.toString()}`);
  }
  return (
    <>
      <p className="eyebrow">Exit Clock</p>
      <h1>When does your position stop being exitable?</h1>
      <p className="muted" style={{ maxWidth: 700 }}>
        The Exit Clock shows a position&apos;s value and exit loss now (exact, from the chain) and how the exit loss grows as the close approaches
        (scenario), with the time left before it breaks your loss limit and what-ifs such as the largest LP withdrawing.
      </p>

      <div className="card empty" style={{ marginTop: 18 }}>
        <div className="ico"><IconClock /></div>
        <h3>No market selected</h3>
        <p className="muted" style={{ maxWidth: 520, margin: "0 auto 14px" }}>
          Pick a demo market below, or paste any market address. Enter the tokens you hold (or a position in USD); without one, the clock uses a
          $100 position.
        </p>
        <form method="get" className="row" style={{ maxWidth: 720, margin: "0 auto", textAlign: "left" }}>
          <input type="hidden" name="network" value={net} />
          <label style={{ gridColumn: "1 / -1" }}>Market address<input name="market" placeholder="Market address" spellCheck={false} autoComplete="off" required /></label>
          <label>Side<select name="side" defaultValue="yes"><option value="yes">YES</option><option value="no">NO</option></select></label>
          <label>Tokens held<input name="tokens" inputMode="decimal" placeholder="optional" /></label>
          <label>…or position in USD<input name="usd" inputMode="decimal" placeholder="optional" /></label>
          <label>&nbsp;<button type="submit">Open the Exit Clock</button></label>
        </form>
        {sp.market && <p className="unmet" style={{ margin: "10px 0 0" }}>That does not look like a Solana address.</p>}
      </div>

      <h2>Demo markets on devnet</h2>
      <Suspense fallback={<div className="card muted">Reading devnet…</div>}>
        <DemoMarkets actions={["clock", "trade", "report"]} />
      </Suspense>
    </>
  );
}
