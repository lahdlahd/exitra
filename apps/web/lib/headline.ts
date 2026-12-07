import { product } from "@exitra/engine";
import type { ReportPayload } from "./chain-read";
import { pct, usd } from "./format";

/** The report's one-line verdict for its first target (scenario), used in link previews and the OG image. */
export function headline(data: ReportPayload): string {
  const r = data.report;
  const t = r.targets[0];
  if (r.noLiquidity) return `${product.NO_LIQUIDITY_MESSAGE} This market's pool is empty.`;
  const h = t.windowSecs / 3600;
  if (t.met) return `A ${usd(t.positionUsd)} position can exit at ≤${pct(t.limit, 0)} loss until ${h} h before close.`;
  if (t.windowPastClose) return `The ${h} h window reaches past this market's close.`;
  return `Needs ${product.usdUp(t.topUpUsd ?? 0)} more for a ${usd(t.positionUsd)} position to exit at ≤${pct(t.limit, 0)} loss until ${h} h before close.`;
}

/** Query string that reproduces the page's network and target, for the OG image URL. */
export function ogQuery(sp: { network?: string; position?: string; limit?: string; window?: string }): string {
  const q = new URLSearchParams();
  for (const k of ["network", "position", "limit", "window"] as const) if (sp[k]) q.set(k, sp[k]!);
  return q.toString();
}
