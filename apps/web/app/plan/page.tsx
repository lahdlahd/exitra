import type { Metadata } from "next";
import { Planner } from "@/components/Planner";
import { networkConfig, parseNetwork } from "@/lib/network";

export const metadata: Metadata = { title: "Liquidity planner" };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const cfg = networkConfig(parseNetwork((await searchParams).network));
  return (
    <>
      <h1>How much liquidity does this market need?</h1>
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
