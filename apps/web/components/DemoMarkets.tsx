import { loadDemoMarkets } from "@/lib/demo-markets";
import { dur, short, usd } from "@/lib/format";

type Action = "trade" | "clock" | "report";
const ACTIONS: Record<Action, { label: string; href: (a: string) => string }> = {
  // plain <a> for #trade: a client-side <Link> drops the # part
  trade: { label: "Trade", href: (a) => `/trade?network=devnet&market=${a}` },
  clock: { label: "Exit Clock", href: (a) => `/m/${a}/position?network=devnet` },
  report: { label: "Risk report", href: (a) => `/m/${a}?network=devnet` },
};

/** Live list of real devnet demo markets (lib/demo-markets.ts). `actions`: which buttons each row gets, first one primary. */
export async function DemoMarkets({ actions = ["trade", "clock", "report"] }: { actions?: Action[] }) {
  const { open, closed, failed } = await loadDemoMarkets();
  return (
    <div className="card">
      {open.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>No recorded demo market is open on devnet right now{failed ? " (or devnet could not be read)" : ""}. Create one with the Liquidity Planner.</p>
      ) : (
        open.map((m) => (
          <div className="market-row" key={m.address}>
            <div style={{ minWidth: 0 }}>
              <div className="name">{m.name}</div>
              <div className="kv">
                <span className="mono">{short(m.address)}</span>
                <span>YES {m.price === null ? "none" : m.price.toFixed(4)}</span>
                <span>pool {usd(m.poolValueUsd)}</span>
                <span>closes in {dur(m.secsLeft)}</span>
                <span className="badge exact">exact</span>
              </div>
              <div className="kv" style={{ marginTop: 2 }}>{m.source}</div>
            </div>
            <div className="acts">
              {actions.map((a, i) => (
                <a key={a} href={ACTIONS[a].href(m.address)} className={`btn ${i === 0 ? "" : "ghost"}`}>{ACTIONS[a].label}</a>
              ))}
            </div>
          </div>
        ))
      )}
      <p className="stamp" style={{ margin: "14px 0 0" }}>
        Devnet, read from the chain on every load{open[0] ? ` (slot ${open[0].slot.toLocaleString("en-US")})` : ""}. Only markets recorded in docs/LIVE_RUNS.md or docs/USERS.md are listed
        {closed ? `; ${closed} of them ${closed === 1 ? "has" : "have"} closed and ${closed === 1 ? "is" : "are"} hidden` : ""}{failed ? `; ${failed} could not be read` : ""}.
      </p>
    </div>
  );
}
