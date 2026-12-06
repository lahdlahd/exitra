import "server-only";
/**
 * Read-only chain access over plain JSON-RPC (no wallet, no signing). Server-side so the RPC key never reaches the browser.
 */
import {
  LP_POSITION_SIZE,
  MARKET_SIZE,
  curveState,
  decodeClockUnixTimestamp,
  decodeLpPosition,
  decodeMarket,
  i80f48,
  type MarketAccount,
  product,
  clock as clockMod,
  chain as chainMod,
  type Scenario,
} from "@exitra/engine";
import { PM_AMM_PROGRAM_ID, type NetworkConfig } from "./network";
import { scrub } from "./scrub";

const CLOCK = "SysvarC1ock11111111111111111111111111111111";
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export class ReadError extends Error {
  constructor(public code: "not-configured" | "bad-address" | "not-found" | "not-a-market" | "resolved" | "expired" | "no-liquidity" | "rpc", message: string) {
    super(scrub(message));
  }
}

async function rpc<T>(cfg: NetworkConfig, method: string, params: unknown[]): Promise<T> {
  if (!cfg.rpcUrl) throw new ReadError("not-configured", `No RPC configured for ${cfg.network}. Set SOLANA_RPC_URL_${cfg.network.toUpperCase()}.`);
  let res: Response;
  try {
    res = await fetch(cfg.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new ReadError("rpc", `RPC request failed: ${(e as Error).message}`);
  }
  if (!res.ok) throw new ReadError("rpc", `RPC returned HTTP ${res.status}`);
  const j = (await res.json()) as { result?: T; error?: { message: string } };
  if (j.error) throw new ReadError("rpc", j.error.message);
  return j.result as T;
}

const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

export interface MarketSnapshot {
  address: string;
  market: MarketAccount;
  now: number; // chain unix time (Clock sysvar)
  slot: number;
  fetchedAt: string;
}

export async function fetchMarket(cfg: NetworkConfig, address: string): Promise<MarketSnapshot> {
  if (!B58.test(address)) throw new ReadError("bad-address", "That does not look like a Solana address.");
  const r = await rpc<{ context: { slot: number }; value: ({ data: [string, string]; owner: string } | null)[] }>(cfg, "getMultipleAccounts", [
    [address, CLOCK],
    { encoding: "base64", commitment: "confirmed" },
  ]);
  const [mi, ci] = r.value;
  if (!mi) throw new ReadError("not-found", `No account at this address on ${cfg.network}.`);
  if (mi.owner !== PM_AMM_PROGRAM_ID) throw new ReadError("not-a-market", "This account is not owned by the PREDICT pm-AMM program.");
  const data = b64(mi.data[0]);
  let market: MarketAccount;
  try {
    market = decodeMarket(data);
  } catch (e) {
    throw new ReadError("not-a-market", `Not a Market account (${(e as Error).message}).`);
  }
  if (!ci) throw new ReadError("rpc", "Clock sysvar unavailable.");
  return { address, market, now: decodeClockUnixTimestamp(b64(ci.data[0])), slot: r.context.slot, fetchedAt: new Date().toISOString() };
}

/** LP shares for a market. Needs getProgramAccounts, which many public RPCs block; returns null when unavailable. */
export async function fetchLpShares(cfg: NetworkConfig, marketAddress: string, totalSharesBits: bigint) {
  try {
    const rows = await rpc<{ pubkey: string; account: { data: [string, string] } }[]>(cfg, "getProgramAccounts", [
      PM_AMM_PROGRAM_ID,
      {
        encoding: "base64",
        commitment: "confirmed",
        filters: [{ dataSize: LP_POSITION_SIZE }, { memcmp: { offset: 40, bytes: marketAddress } }],
      },
    ]);
    const total = i80f48(totalSharesBits);
    if (!(total > 0)) return [];
    return rows
      .map((r) => decodeLpPosition(b64(r.account.data[0])))
      .map((p) => ({ owner: p.owner, share: i80f48(p.sharesBits) / total }))
      .filter((p) => p.share > 0);
  } catch {
    return null;
  }
}

export interface ReportPayload {
  network: string;
  address: string;
  name: string;
  slot: number;
  chainTime: number;
  fetchedAt: string;
  endTs: number;
  authority: string;
  report: ReturnType<typeof product.report>;
  lpAvailable: boolean;
}

export interface Target {
  positionUsd: number;
  limit: number;
  windowSecs: number;
}

/** Optional creator target from the URL: ?position=50&limit=0.1&window=6 (hours). Invalid values are ignored. */
export function targetFromParams(sp: { position?: string; limit?: string; window?: string }): Target | null {
  const positionUsd = Number(sp.position);
  const limit = Number(sp.limit);
  const windowH = Number(sp.window);
  if (!(positionUsd > 0 && positionUsd <= 1e9 && limit > 0.02 && limit < 0.95 && windowH >= 0 && windowH <= 24 * 365)) return null;
  return { positionUsd, limit, windowSecs: Math.round(windowH * 3600) };
}

export async function buildReport(cfg: NetworkConfig, address: string, extraTarget?: Target | null): Promise<ReportPayload> {
  const snap = await fetchMarket(cfg, address);
  const m = snap.market;
  if (m.resolved) throw new ReadError("resolved", "This market is resolved; swaps are closed.");
  if (m.endTs - snap.now <= 0) throw new ReadError("expired", "This market has passed its end time; swaps are refused.");
  const lps = await fetchLpShares(cfg, address, m.totalLpSharesBits);
  const targets = extraTarget ? [extraTarget, ...product.DEFAULT_TARGETS] : undefined;
  const report = product.report({ state: curveState(m), now: snap.now, lps: lps ?? undefined, targets });
  return {
    network: cfg.network,
    address,
    name: m.name,
    slot: snap.slot,
    chainTime: snap.now,
    fetchedAt: snap.fetchedAt,
    endTs: m.endTs,
    authority: m.authority,
    report,
    lpAvailable: lps !== null,
  };
}

export { MARKET_SIZE };

// ---------------- Exit Clock (position view) ----------------

export interface PositionParams {
  side: "yes" | "no";
  /** position size in tokens (UI units); if absent, `usd` is converted at today's price */
  tokens: number | null;
  usd: number | null;
  limit: number;
  windowSecs: number;
  withdrawPct: number; // X% scenario
  tradeUsd: number; // trade-first scenario size (same-side sell), USD at today's price
}

const num = (v: string | undefined, lo: number, hi: number, dflt: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n >= lo && n <= hi ? n : dflt;
};

export function positionFromParams(sp: Record<string, string | undefined>): PositionParams {
  const tokens = num(sp.tokens, 1e-6, 1e12, NaN);
  return {
    side: sp.side === "no" ? "no" : "yes",
    tokens: Number.isNaN(tokens) ? null : tokens,
    usd: Number.isNaN(tokens) ? num(sp.usd, 0.01, 1e9, 100) : null,
    limit: sp.limitPct ? num(sp.limitPct, 2.01, 95, 10) / 100 : num(sp.limit, 0.0201, 0.95, 0.1),
    windowSecs: Math.round(num(sp.window, 0, 24 * 365, 6) * 3600),
    withdrawPct: num(sp.withdraw, 1, 100, 25),
    tradeUsd: num(sp.trade, 0.01, 1e9, 100),
  };
}

export interface PositionPayload {
  network: string;
  address: string;
  name: string;
  slot: number;
  chainTime: number;
  fetchedAt: string;
  endTs: number;
  params: PositionParams;
  tokens: number;
  lpAvailable: boolean;
  largestLp: { owner: string; share: number } | null;
  base: clockMod.ClockResult;
  whatIfs: clockMod.ClockResult[];
  check: { ok: boolean; reason: string; haircutAtWindow: number | null };
}

export async function buildPosition(cfg: NetworkConfig, address: string, p: PositionParams): Promise<PositionPayload> {
  const snap = await fetchMarket(cfg, address);
  const m = snap.market;
  if (m.resolved) throw new ReadError("resolved", "This market is resolved; swaps are closed.");
  if (m.endTs - snap.now <= 0) throw new ReadError("expired", "This market has passed its end time; swaps are refused.");
  const state = curveState(m);
  if (product.isEmptyPool(state))
    throw new ReadError("no-liquidity", `${product.NO_LIQUIDITY_MESSAGE} This market's pool is empty, so any sell returns nothing; it becomes exitable once an LP deposits.`);
  const P = chainMod.spotPrice(state);
  const sidePrice = p.side === "yes" ? P : 1 - P;
  const tokens = p.tokens ?? (p.usd ?? 100) / sidePrice;
  const tokensRaw = BigInt(Math.max(1, Math.round(tokens * 1e6)));
  const base = { state, now: snap.now, side: p.side, tokensRaw, limit: p.limit } as const;

  const lps = await fetchLpShares(cfg, address, m.totalLpSharesBits);
  const top = lps && lps.length ? [...lps].sort((a, b) => b.share - a.share)[0] : null;
  const S = p.side.toUpperCase();
  const scenarios: Scenario[] = [];
  if (top) scenarios.push({ kind: "withdraw", fraction: Math.min(1, top.share), label: `the largest LP (${top.owner.slice(0, 4)}…, ${(top.share * 100).toFixed(1)}% of the pool) withdraws now` });
  scenarios.push({ kind: "withdraw", fraction: p.withdrawPct / 100, label: `${p.withdrawPct}% of liquidity withdraws now` });
  const tradeTokensRaw = BigInt(Math.max(1, Math.round((p.tradeUsd / sidePrice) * 1e6)));
  scenarios.push({
    kind: "trade",
    direction: p.side === "yes" ? "yesToUsdc" : "noToUsdc",
    amountRaw: tradeTokensRaw,
    label: `someone sells $${p.tradeUsd.toLocaleString("en-US")} of ${S} (${(Number(tradeTokensRaw) / 1e6).toFixed(2)} tokens) just before you`,
  });

  const whatIfs: clockMod.ClockResult[] = [];
  for (const sc of scenarios) {
    try {
      whatIfs.push(clockMod.positionClock({ ...base, scenario: sc }));
    } catch (e) {
      // the what-if trade itself would fail on-chain: show that instead of a clock
      whatIfs.push({ ...clockMod.positionClock(base), scenario: sc, basisNow: "scenario", exitNowUsd: null, exitNowError: scrub(`the what-if trade fails on-chain (${(e as Error).message})`), haircutNow: null, crossingSecsBeforeClose: null, crossingTs: null, curve: [] });
    }
  }
  const chk = clockMod.exitSafe(base, p.windowSecs);
  return {
    network: cfg.network,
    address,
    name: m.name,
    slot: snap.slot,
    chainTime: snap.now,
    fetchedAt: snap.fetchedAt,
    endTs: m.endTs,
    params: p,
    tokens: Number(tokensRaw) / 1e6,
    lpAvailable: lps !== null,
    largestLp: top,
    base: chk.clock,
    whatIfs,
    check: { ok: chk.ok, reason: chk.reason, haircutAtWindow: chk.haircutAtWindow },
  };
}
