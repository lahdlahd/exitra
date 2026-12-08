import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { parseNetwork } from "@/lib/network";
import { marketParam } from "@/lib/market-param";
import { DemoMarkets } from "@/components/DemoMarkets";
import { IconReport } from "@/components/Icons";

export const metadata: Metadata = { title: "Risk Reports" };
export const dynamic = "force-dynamic";

/** Risk Reports: choose a market; each report is /m/<market> (unchanged URL). Check a Market (/check) stays a separate page. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ network?: string; market?: string }> }) {
  const sp = await searchParams;
  const net = parseNetwork(sp.network);
  const market = marketParam(sp.market);
  if (market) redirect(`/m/${market}?network=${net}`);
  return (
    <>
      <p className="eyebrow">Risk Reports</p>
      <h1>Market risk reports</h1>
      <p className="muted" style={{ maxWidth: 700 }}>
        For one market: its price, pool value and time to close (exact), whether common targets hold, the largest position that can exit at
        ≤5/10/20% loss now and as the close approaches, and how concentrated its liquidity providers are.
      </p>
      <div className="card" style={{ marginTop: 18 }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
          <div className="feature"><div className="ico" style={{ margin: 0 }}><IconReport /></div></div>
          <h3 style={{ margin: 0 }}>Open a report</h3>
        </div>
        <form method="get" className="row" style={{ gridTemplateColumns: "1fr auto" }}>
          <input type="hidden" name="network" value={net} />
          <input name="market" placeholder={`Market address (${net})`} aria-label="Market address" spellCheck={false} autoComplete="off" required />
          <button type="submit">Risk report</button>
        </form>
        {sp.market && <p className="unmet" style={{ margin: "10px 0 0" }}>That does not look like a Solana address.</p>}
      </div>
      <h2>Demo markets on devnet</h2>
      <Suspense fallback={<div className="card muted">Reading devnet…</div>}>
        <DemoMarkets actions={["report", "clock", "trade"]} />
      </Suspense>
    </>
  );
}
