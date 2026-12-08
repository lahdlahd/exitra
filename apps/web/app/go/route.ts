import { NextResponse, type NextRequest } from "next/server";
import { parseNetwork } from "@/lib/network";

/** GET /go?market=<address>&network=… → /m/<address>?network=… (keeps the Check a Market form a plain HTML form). */
export function GET(req: NextRequest) {
  const market = (req.nextUrl.searchParams.get("market") ?? "").trim();
  const net = parseNetwork(req.nextUrl.searchParams.get("network"));
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(market)) return NextResponse.redirect(new URL(`/check?network=${net}&bad=1`, req.url));
  return NextResponse.redirect(new URL(`/m/${market}?network=${net}`, req.url));
}
