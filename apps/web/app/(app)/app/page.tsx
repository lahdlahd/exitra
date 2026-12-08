import type { Metadata } from "next";
import { Suspense } from "react";
import { parseNetwork } from "@/lib/network";
import { DemoMarkets } from "@/components/DemoMarkets";
import { WalletSummary } from "@/components/WalletSummary";
import { IconCheck, IconClock, IconPlanner, IconReport, IconTrade } from "@/components/Icons";

export const metadata: Metadata = { title: "Home" };
export const dynamic = "force-dynamic";

const FEATURES = [
  { title: "Liquidity Planner", text: "Calculate the liquidity needed to support target trade sizes within a chosen exit-loss limit.", href: "/plan", cta: "Open the planner", Icon: IconPlanner },
  { title: "Trade", text: "Access available markets and buy or sell positions.", href: "/trade", cta: "Open Trade", Icon: IconTrade },
  { title: "Exit Clock", text: "Monitor your position's exit costs and understand how they change over time.", href: "/clock", cta: "Open the Exit Clock", Icon: IconClock },
  { title: "Check a Market", text: "Enter a market address to examine its exit safety.", href: "/check", cta: "Check a market", Icon: IconCheck },
  { title: "Risk Reports", text: "View detailed market risk information.", href: "/reports", cta: "Open Risk Reports", Icon: IconReport },
];

export default async function AppHome({ searchParams }: { searchParams: Promise<{ network?: string }> }) {
  const net = parseNetwork((await searchParams).network);
  return (
    <>
      <p className="eyebrow">Home</p>
      <h1>Welcome to EXITRA</h1>
      <p className="muted" style={{ maxWidth: 720 }}>
        On a PREDICT pm-AMM market, pool liquidity shrinks on a fixed schedule, so a position that is cheap to exit today costs more to exit
        tomorrow. EXITRA computes that from the chain: creators plan the liquidity, traders watch their Exit Clock, and a guard program can
        refuse a trade that would leave a position unable to exit.
      </p>

      <div className="grid g3" style={{ marginTop: 22, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))" }}>
        <WalletSummary network={net} />
        <div className="card">
          <h3>Start here</h3>
          <ol className="plain" style={{ paddingLeft: 18, display: "grid", gap: 6, margin: 0 }}>
            <li><a href={`/plan?network=devnet`}>Plan</a>: the seed a market needs.</li>
            <li><a href={`/plan?network=devnet#create`}>Create on devnet</a> with that seed.</li>
            <li><a href={`/trade?network=devnet`}>Trade</a> and watch the clock.</li>
          </ol>
        </div>
      </div>

      <h2>Features</h2>
      <div className="grid g3">
        {FEATURES.map(({ title, text, href, cta, Icon }) => (
          <div className="card feature" key={title}>
            <div className="ico"><Icon /></div>
            <h3 style={{ margin: 0 }}>{title}</h3>
            <p className="muted">{text}</p>
            <a href={`${href}?network=${net}`} className="btn ghost">{cta} →</a>
          </div>
        ))}
      </div>

      <div className="section-head">
        <h2>Demo markets on devnet</h2>
        <a href="/trade?network=devnet" className="step-link">All in Trade →</a>
      </div>
      <Suspense fallback={<div className="card muted">Reading devnet…</div>}>
        <DemoMarkets />
      </Suspense>
    </>
  );
}
