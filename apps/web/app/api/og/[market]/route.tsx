import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { ReadError, buildReport, targetFromParams } from "@/lib/chain-read";
import { headline } from "@/lib/headline";
import { networkConfig, parseNetwork } from "@/lib/network";
import { iso, short, usd } from "@/lib/format";

export const dynamic = "force-dynamic";

const W = 1200;
const H = 630;

/** GET /api/og/<market>?network=&position=&limit=&window= — the report's link-preview image (brief §6.3), read-only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ market: string }> }) {
  const { market } = await ctx.params;
  const sp = req.nextUrl.searchParams;
  const cfg = networkConfig(parseNetwork(sp.get("network")));
  let name = short(market);
  let line = "Exit risk report";
  let stamp = "";
  let nowLine = "";
  let ok = false;
  try {
    const target = targetFromParams({ position: sp.get("position") ?? undefined, limit: sp.get("limit") ?? undefined, window: sp.get("window") ?? undefined });
    const data = await buildReport(cfg, market, target);
    name = data.name;
    line = headline(data);
    const c = data.report.cells.find((x) => x.point === "now" && x.limit === 0.1);
    nowLine = data.report.noLiquidity ? "" : `Exitable at ≤10% loss right now: ${usd(c?.minUsd ?? 0)}`;
    stamp = `${cfg.label} chain state · slot ${data.slot.toLocaleString("en-US")} · ${iso(data.chainTime)}`;
    ok = true;
  } catch (e) {
    line = e instanceof ReadError ? e.message : "Could not read this market.";
  }
  const img = new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, background: "#0d1117", color: "#e6edf3", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 28, color: "#8b949e" }}>
          <span style={{ color: "#e6edf3", fontWeight: 700, letterSpacing: 2 }}>EXITRA</span>
          <span>{`exit risk report · ${cfg.label}`}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div style={{ fontSize: 56, fontWeight: 700, lineHeight: 1.15 }}>{name}</div>
          <div style={{ fontSize: 38, lineHeight: 1.3, color: ok ? "#e6edf3" : "#f0883e" }}>{line}</div>
          {nowLine ? <div style={{ fontSize: 30, color: "#8b949e" }}>{`${nowLine} (exact)`}</div> : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 24, color: "#8b949e" }}>
          <span>{stamp || " "}</span>
          <span>{ok ? "Target line is a scenario: no LP withdrawals, price unchanged." : " "}</span>
        </div>
      </div>
    ),
    { width: W, height: H },
  );
  img.headers.set("cache-control", "public, max-age=300, s-maxage=300");
  return img;
}
