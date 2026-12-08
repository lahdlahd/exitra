import "server-only";
/**
 * Demo markets: real devnet markets already recorded in docs/LIVE_RUNS.md or docs/USERS.md, read live from the chain on
 * every request (read-only). Markets that have closed or resolved are left out of the list; nothing here is made up.
 */
import { curveState, product } from "@exitra/engine";
import { fetchMarket } from "./chain-read";
import { networkConfig } from "./network";

export const DEMO_MARKETS: { address: string; source: string }[] = [
  { address: "D4wNwC7QXvEgzNnJgmcwYqBRkTGBphqxGRh9e9aiq5bR", source: "EXITRA demo market (LIVE_RUNS #12)" },
  { address: "78aCX5f72AWvKroGjxpZvx8csiKNmdERYeeu4BJzUCZm", source: "created by an invited tester, @_iamfaramade (USERS.md)" },
  { address: "E5rdt8yrCgyp2eH7UdRtYsu8Hp6TDSkExNkJV3JtkRe3", source: "created by an invited tester (USERS.md)" },
  { address: "AqKS1K3oVaZ4axGR6EefY1puEXTQUea7xL8bzximoepC", source: "EXITRA browser test market (LIVE_RUNS #16)" },
];

export interface DemoMarket {
  address: string;
  source: string;
  name: string;
  price: number | null; // YES price; null when the pool is empty
  poolValueUsd: number;
  secsLeft: number;
  endTs: number;
  slot: number;
}

/** Live devnet read of the demo markets that are still open. `closed` counts recorded markets that are past their end or resolved. */
export async function loadDemoMarkets(): Promise<{ open: DemoMarket[]; closed: number; failed: number }> {
  const cfg = networkConfig("devnet");
  const rows = await Promise.all(
    DEMO_MARKETS.map(async (d) => {
      try {
        const s = await fetchMarket(cfg, d.address);
        const m = s.market;
        if (m.resolved || m.endTs - s.now <= 0) return { kind: "closed" as const };
        const r = product.report({ state: curveState(m), now: s.now });
        return {
          kind: "open" as const,
          row: { address: d.address, source: d.source, name: m.name, price: r.price, poolValueUsd: r.poolValueUsdNow, secsLeft: r.secsLeft, endTs: m.endTs, slot: s.slot },
        };
      } catch {
        return { kind: "failed" as const };
      }
    }),
  );
  return {
    open: rows.flatMap((r) => (r.kind === "open" ? [r.row] : [])).sort((a, b) => b.secsLeft - a.secsLeft),
    closed: rows.filter((r) => r.kind === "closed").length,
    failed: rows.filter((r) => r.kind === "failed").length,
  };
}
