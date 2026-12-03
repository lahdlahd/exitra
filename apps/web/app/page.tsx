import Link from "next/link";
import { parseNetwork } from "@/lib/network";

export default async function Home({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const net = parseNetwork((await searchParams).network);
  return (
    <>
      <section className="hero">
        <h1>Can a trader still get out?</h1>
        <p>
          On a PREDICT pm-AMM market, pool liquidity shrinks on a fixed schedule. A position that is cheap to exit today costs more to exit
          tomorrow, even if nobody else trades. EXITRA computes that, from the chain, before you are trapped.
        </p>
      </section>

      <div className="grid g2" style={{ marginTop: 22 }}>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>For market creators</h2>
          <p>How much should I seed so a $100 position can still exit at ≤10% loss until 6 hours before close?</p>
          <Link href={`/plan?network=${net}`}><button>Open the liquidity planner</button></Link>
        </div>
        <div className="card" id="check">
          <h2 style={{ marginTop: 0 }}>For traders and apps</h2>
          <p>Paste a market address to see how large a position can exit, now and as the close approaches.</p>
          <form action="/go" method="get" className="row" style={{ gridTemplateColumns: "1fr auto" }}>
            <input type="hidden" name="network" value={net} />
            <input name="market" placeholder="Market address" aria-label="Market address" spellCheck={false} autoComplete="off" required />
            <button type="submit">Risk report</button>
          </form>
        </div>
      </div>

      <h2>How to read the numbers</h2>
      <div className="grid g2">
        <div className="card"><span className="badge exact">exact</span><p style={{ marginTop: 10 }} className="muted">Computed from on-chain state at the stamped slot, with the program&apos;s own maths. Verified against live devnet sells (30/30 to the raw unit).</p></div>
        <div className="card"><span className="badge scenario">scenario</span><p style={{ marginTop: 10 }} className="muted">A projection with a stated assumption: no LP withdrawals, price unchanged, your position the only exit. Always labelled.</p></div>
      </div>
    </>
  );
}
