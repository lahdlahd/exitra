import type { Metadata } from "next";
import { Planner } from "@/components/Planner";
import { TitleWithHelp } from "@/components/Help";
import { networkConfig, parseNetwork } from "@/lib/network";

export const metadata: Metadata = { title: "Liquidity planner" };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const cfg = networkConfig(parseNetwork((await searchParams).network));
  return (
    <>
      <TitleWithHelp title="How much liquidity does this market need?" label="Liquidity planner">
        <ul className="plain help-list">
          <li>The planner answers: <b>how much must I seed so a $X exit loses at most Y% until Z hours before close?</b></li>
          <li><b>Target position:</b> the largest exit you want to keep cheap. <b>Max exit loss:</b> the most that seller should lose, 2% swap fee included.</li>
          <li><b>Stay exitable until:</b> how close to the close that promise must hold. <b>Market length</b> and <b>seed price:</b> the market you are about to create.</li>
          <li><b>Expected price range:</b> plan for the worst price in a range instead of the seed price.</li>
          <li>The seed is a <span className="badge scenario">scenario</span> (no withdrawals, that position the only exit). Creating it on devnet is <span className="badge exact">exact</span>: one transaction deposits that seed and records the plan on chain.</li>
        </ul>
      </TitleWithHelp>
      <p className="muted" style={{ maxWidth: 680 }}>
        Tell EXITRA the largest position you want traders to be able to leave, at what maximum loss, and how close to the close. It returns the
        smallest seed that keeps that promise on the pm-AMM curve, fee included.
      </p>
      <div style={{ marginTop: 18 }}>
        <Planner network={cfg.network} readOnly={cfg.readOnly} />
      </div>
    </>
  );
}
