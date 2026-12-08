import type { Metadata } from "next";
import Link from "next/link";
import { parseNetwork } from "@/lib/network";
import { IconCheck, IconPlanner } from "@/components/Icons";

export const metadata: Metadata = { title: "Check a Market" };

/** Moved from the old landing page (its "For market creators", "For traders and apps" and "How to read the numbers"),
 *  wording unchanged. The form posts to /go, which redirects to the market's risk report. */
export default async function CheckPage({ searchParams }: { searchParams: Promise<{ network?: string; bad?: string }> }) {
  const sp = await searchParams;
  const net = parseNetwork(sp.network);
  return (
    <>
      <p className="eyebrow">Check a Market</p>
      <h1>Is this market safe to exit?</h1>
      <p className="muted" style={{ maxWidth: 680 }}>Plan the liquidity for a market you are creating, or check one that already exists.</p>

      <div className="grid g2" style={{ marginTop: 22 }}>
        <section className="card feature" aria-labelledby="creators">
          <div className="ico"><IconPlanner /></div>
          <h2 id="creators" style={{ margin: "0 0 4px" }}>For market creators</h2>
          <p>How much should I seed so a $100 position can still exit at ≤10% loss until 6 hours before close?</p>
          <Link href={`/plan?network=${net}`} className="btn">Open the Liquidity Planner</Link>
        </section>
        <section className="card feature" id="check" aria-labelledby="traders">
          <div className="ico"><IconCheck /></div>
          <h2 id="traders" style={{ margin: "0 0 4px" }}>For traders and apps</h2>
          <p>Paste a market address to see how large a position can exit, now and as the close approaches.</p>
          <form action="/go" method="get" className="row" style={{ gridTemplateColumns: "1fr auto" }}>
            <input type="hidden" name="network" value={net} />
            <input name="market" placeholder="Market address" aria-label="Market address" spellCheck={false} autoComplete="off" required />
            <button type="submit">Risk report</button>
          </form>
          {sp.bad && <p className="unmet" style={{ margin: "8px 0 0", fontSize: 14 }}>That does not look like a Solana address.</p>}
        </section>
      </div>

      <h2>How to read the numbers</h2>
      <div className="grid g2">
        <div className="card"><span className="badge exact">exact</span><p style={{ marginTop: 10 }} className="muted">Computed from on-chain state at the stamped slot, with the program&apos;s own maths. Verified against live devnet sells (30/30 to the raw unit).</p></div>
        <div className="card"><span className="badge scenario">scenario</span><p style={{ marginTop: 10 }} className="muted">A projection with a stated assumption: no LP withdrawals, price unchanged, your position the only exit. Always labelled.</p></div>
      </div>
    </>
  );
}
