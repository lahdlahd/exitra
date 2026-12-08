import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { curveState, product } from "@exitra/engine";
import { ReadError, fetchMarket } from "@/lib/chain-read";
import { explorerAddress, networkConfig, parseNetwork } from "@/lib/network";
import { dur, iso, short, usd } from "@/lib/format";
import { marketParam } from "@/lib/market-param";
import { DemoMarkets } from "@/components/DemoMarkets";
import { TradePanel } from "@/components/TradePanel";

export const metadata: Metadata = { title: "Trade" };
export const dynamic = "force-dynamic";

type SP = { network?: string; market?: string; side?: string; limit?: string };

const Basis = ({ b }: { b: "exact" | "scenario" }) => <span className={`badge ${b}`}>{b}</span>;

function HowTo() {
  return (
    <div className="card">
      <h3>How to buy and sell</h3>
      <ol className="plain" style={{ display: "grid", gap: 6, margin: 0 }}>
        <li>Connect a wallet (top right), then open the wallet menu and tap &quot;Get devnet SOL + mUSDC&quot;. Test tokens only.</li>
        <li>Pick a market and a side, YES or NO. Choose <b>Buy</b> (spend mUSDC) or <b>Sell</b> (sell tokens), enter the amount and tap <b>Preview</b>: you see the exact quote and the exit check before signing.</li>
        <li>Optional: tick &quot;Guard this trade on chain&quot;. If your position after the trade could not exit within your limit, the transaction reverts and nothing moves.</li>
        <li>Tap <b>Sign and send</b>. The result and a transaction link appear under the panel.</li>
      </ol>
    </div>
  );
}

export default async function TradePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const cfg = networkConfig(parseNetwork(sp.network));
  const market = marketParam(sp.market);
  const side = sp.side === "no" ? "no" : "yes";
  const limit = Number(sp.limit) > 0.02 && Number(sp.limit) < 0.95 ? Number(sp.limit) : 0.1;

  if (!market) {
    return (
      <>
        <p className="eyebrow">Trade</p>
        <h1>Trade a market</h1>
        <p className="muted" style={{ maxWidth: 680 }}>Buy or sell YES and NO on a PREDICT pm-AMM market, with the exit check shown before you sign.</p>
        {cfg.readOnly && (
          <div className="card alert" style={{ marginTop: 14 }}>Mainnet is read-only in this app: trading is devnet only. The markets below are on devnet.</div>
        )}
        {sp.market && <div className="card err" style={{ marginTop: 14 }}>That does not look like a Solana address.</div>}
        <h2>Demo markets on devnet</h2>
        <Suspense fallback={<div className="card muted">Reading devnet…</div>}>
          <DemoMarkets actions={["trade", "clock", "report"]} />
        </Suspense>
        <h2>Or open any devnet market</h2>
        <form className="card row" method="get" style={{ gridTemplateColumns: "1fr auto" }}>
          <input type="hidden" name="network" value="devnet" />
          <input name="market" placeholder="Market address" aria-label="Market address" spellCheck={false} autoComplete="off" required />
          <button type="submit">Open</button>
        </form>
        <div style={{ marginTop: 22 }}><HowTo /></div>
      </>
    );
  }

  let info: { name: string; price: number | null; pool: number; secsLeft: number; endTs: number; slot: number; open: boolean } | null = null;
  let error: string | null = null;
  try {
    const s = await fetchMarket(networkConfig("devnet"), market);
    const m = s.market;
    const open = !m.resolved && m.endTs - s.now > 0;
    const r = open ? product.report({ state: curveState(m), now: s.now }) : null;
    info = { name: m.name, price: r?.price ?? null, pool: r?.poolValueUsdNow ?? 0, secsLeft: r?.secsLeft ?? 0, endTs: m.endTs, slot: s.slot, open };
  } catch (e) {
    error = e instanceof ReadError ? e.message : "Could not read this market from devnet.";
  }
  const q = (o: Record<string, string>) => `/trade?${new URLSearchParams({ network: "devnet", market, ...o }).toString()}`;

  return (
    <>
      <p className="eyebrow"><Link href="/trade?network=devnet">Trade</Link> / market</p>
      {!info ? (
        <>
          <h1>Trade</h1>
          <div className="card err"><p style={{ margin: 0 }}>{error}</p></div>
          <p style={{ marginTop: 14 }}><Link href="/trade?network=devnet">← Choose another market</Link></p>
        </>
      ) : (
        <>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
            <span className="badge net">Devnet</span>
            <a className="stamp" href={explorerAddress(networkConfig("devnet"), market)} target="_blank" rel="noreferrer">{short(market)} ↗</a>
          </div>
          <h1>{info.name}</h1>
          <p className="stamp">slot {info.slot.toLocaleString("en-US")} · closes {iso(info.endTs)}</p>
          {!info.open ? (
            <div className="card err" style={{ marginTop: 14 }}><p style={{ margin: 0 }}>This market is closed or resolved; swaps are refused.</p></div>
          ) : (
            <>
              <div className="grid g4" style={{ marginTop: 14 }}>
                <div className="card stat"><div className="k">YES price</div><div className="v">{info.price === null ? "none" : info.price.toFixed(4)}</div><Basis b="exact" /></div>
                <div className="card stat"><div className="k">Pool value now</div><div className="v">{usd(info.pool)}</div><Basis b="exact" /></div>
                <div className="card stat"><div className="k">Time to close</div><div className="v">{dur(info.secsLeft)}</div><Basis b="exact" /></div>
              </div>
              {cfg.readOnly && <div className="card alert" style={{ marginTop: 14 }}>You are on mainnet (read-only). This market is on devnet, so the panel below trades on devnet with test tokens.</div>}
              <div className="section-head">
                <h2>Your trade</h2>
                <div className="seg" aria-label="Side">
                  <a href={q({ side: "yes" })} className={side === "yes" ? "on" : ""}>YES</a>
                  <a href={q({ side: "no" })} className={side === "no" ? "on" : ""}>NO</a>
                </div>
              </div>
              <section id="trade">
                <TradePanel network="devnet" market={market} side={side} limit={limit} />
              </section>
              <p className="muted" style={{ fontSize: 14, marginTop: 10 }}>Loss limit for the exit check: {(limit * 100).toFixed(0)}%. Change it on the <a href={`/m/${market}/position?network=devnet&side=${side}#trade`}>Exit Clock</a>.</p>
            </>
          )}
          <div className="grid g2" style={{ marginTop: 22 }}>
            <HowTo />
            <div className="card">
              <h3>This market</h3>
              <ul className="plain" style={{ display: "grid", gap: 6 }}>
                <li><a href={`/m/${market}/position?network=devnet&side=${side}`}>Exit Clock</a>: when a position stops being exitable at your loss limit.</li>
                <li><a href={`/m/${market}?network=devnet`}>Risk report</a>: how large a position can exit, now and as the close approaches.</li>
                <li><Link href="/trade?network=devnet">Choose another market</Link></li>
              </ul>
            </div>
          </div>
        </>
      )}
    </>
  );
}
