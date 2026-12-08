import Link from "next/link";
import { CheckHashRedirect } from "@/components/CheckHashRedirect";

/** Our demo market on devnet (LIVE_RUNS #12), open until 17 Dec 2026: step 3 lands on its Trade panel. */
const DEMO = "D4wNwC7QXvEgzNnJgmcwYqBRkTGBphqxGRh9e9aiq5bR";

const STEPS = [
  {
    n: 1,
    title: "Plan",
    text: "Calculate how much liquidity a market needs so traders can exit their positions within a chosen loss limit.",
    href: "/plan?network=devnet",
    cta: "Open the Liquidity Planner",
  },
  {
    n: 2,
    title: "Create on Devnet",
    text: "Create the market and deposit the recommended liquidity.",
    href: "/plan?network=devnet#create",
    cta: "Create a market",
  },
  {
    n: 3,
    title: "Trade & Watch the Clock",
    text: "Trade the market and monitor how exit costs change as the market approaches its close.",
    href: `/m/${DEMO}/position?network=devnet&usd=25&limit=0.1&window=6#trade`,
    cta: "Trade the demo market",
  },
];

export default function Landing() {
  return (
    <>
      <CheckHashRedirect />
      <section className="site-hero">
        <div className="site-in">
          <p className="eyebrow">Exit liquidity for PREDICT pm-AMM markets on Solana</p>
          <h1>Can a trader still get out?</h1>
          <p className="lede">
            On a PREDICT pm-AMM market, pool liquidity shrinks on a fixed schedule. A position that is cheap to exit today costs more to exit
            tomorrow, even if nobody else trades. EXITRA computes that, from the chain, before you are trapped.
          </p>
          <div className="cta-row">
            <Link href="/app?network=devnet" className="btn">Open the App</Link>
            <a href="#how" className="btn ghost">How It Works</a>
          </div>
        </div>
      </section>

      <section className="site-section" id="how">
        <div className="site-in">
          <p className="eyebrow">How It Works</p>
          <h2 className="section-title">Three steps, all on devnet</h2>
          <ol className="step-cards">
            {STEPS.map((s) => (
              <li key={s.n} className="card step-card">
                <span className="step-n">{s.n}</span>
                <h3>{s.title}</h3>
                <p className="muted">{s.text}</p>
                {/* plain <a>: a client-side <Link> drops the # part of the address */}
                <a href={s.href} className="step-link">{s.cta} →</a>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="site-section">
        <div className="site-in">
          <p className="eyebrow">Why it matters</p>
          <h2 className="section-title">Creators plan it, traders watch it, the chain enforces it</h2>
          <div className="grid g2">
            <div className="card">
              <h3>For traders</h3>
              <p className="muted">
                The Exit Clock shows when your position stops being exitable at your loss limit, read from the chain. With &quot;Guard this
                trade&quot; on, a guard program checks in the same transaction that your position could still exit within your limit for the
                next N hours. If not, the transaction fails and nothing moves.
              </p>
            </div>
            <div className="card">
              <h3>For market creators</h3>
              <p className="muted">
                The Liquidity Planner returns the smallest seed that keeps your promise on the pm-AMM curve, fee included: how much to seed so a
                $X exit loses at most Y% until Z hours before close. Creating the market records that plan on chain, next to the deposit.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-in">
          <div className="card cta-band">
            <div>
              <h2 className="section-title" style={{ margin: 0 }}>Try it on devnet</h2>
              <p className="muted" style={{ margin: "6px 0 0" }}>Test tokens only. Connect Phantom or a devnet burner wallet inside the app.</p>
            </div>
            <Link href="/app?network=devnet" className="btn">Open the App</Link>
          </div>
        </div>
      </section>
    </>
  );
}
