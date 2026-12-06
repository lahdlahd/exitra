import { NextResponse, type NextRequest } from "next/server";
import { ReadError, buildReport, targetFromParams } from "@/lib/chain-read";
import { networkConfig, parseNetwork } from "@/lib/network";
import { scrub } from "@/lib/scrub";

export const dynamic = "force-dynamic";

const STATUS: Record<ReadError["code"], number> = {
  "not-configured": 503,
  "bad-address": 400,
  "not-found": 404,
  "not-a-market": 422,
  resolved: 409,
  expired: 409,
  "no-liquidity": 409, // the report itself returns 200 with noLiquidity: true; the position view uses this code
  rpc: 502,
};

/** Public, read-only chain data: any site may embed it (@exitra/widget <RiskBadge/> fetches this from other origins). */
const CORS = { "cache-control": "no-store", "access-control-allow-origin": "*" };

/** GET /api/report/<market>?network=devnet|mainnet — read-only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ market: string }> }) {
  const { market } = await ctx.params;
  const cfg = networkConfig(parseNetwork(req.nextUrl.searchParams.get("network")));
  try {
    const sp = req.nextUrl.searchParams;
    const target = targetFromParams({ position: sp.get("position") ?? undefined, limit: sp.get("limit") ?? undefined, window: sp.get("window") ?? undefined });
    return NextResponse.json(await buildReport(cfg, market, target), { headers: CORS });
  } catch (e) {
    if (e instanceof ReadError) return NextResponse.json({ error: e.code, message: e.message }, { status: STATUS[e.code], headers: CORS });
    console.error(scrub(`api/report: ${(e as Error).name}: ${(e as Error).message}`).slice(0, 500));
    return NextResponse.json({ error: "internal", message: "Unexpected error." }, { status: 500 });
  }
}
