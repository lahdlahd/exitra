import Link from "next/link";
import { parseNetwork } from "@/lib/network";

/** Our demo market on devnet (LIVE_RUNS #12), open until 17 Dec 2026: step 3 lands on its Trade panel. */
const DEMO = "D4wNwC7QXvEgzNnJgmcwYqBRkTGBphqxGRh9e9aiq5bR";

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

      <ol className="steps" aria-label="How to use EXITRA">
        <li><Link href={`/plan?network=devnet`}><b>1</b> Plan</Link></li>
        <li aria-hidden="true" className="arrow">→</li>
        <li><Link href={`/plan?network=devnet#create`}><b>2</b> Create on devnet</Link></li>
        <li aria-hidden="true" className="arrow">→</li>
        <li><Link href={`/m/${DEMO}/position?network=devnet&usd=25&limit=0.1&window=6#trade`}><b>3</b> Trade &amp; watch the clock</Link></li>
      </ol>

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
