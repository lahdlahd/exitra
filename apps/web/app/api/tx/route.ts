import { NextResponse, type NextRequest } from "next/server";
import { TxError, balances, buildCreateMarket, buildSwap, fundDevnet, refreshBlockhash, sendSigned } from "@/lib/tx";
import { scrub } from "@/lib/scrub";

export const dynamic = "force-dynamic";

/**
 * POST /api/tx — devnet only (refused in code for any other network, see lib/tx.ts devnetOnly()).
 * Builds UNSIGNED transactions for the browser wallet to sign, and relays signed ones. The server holds no key.
 * body: { action: "swap" | "create-market" | "refresh" | "send" | "balances" | "fund", network: "devnet", ... }
 */
/** Client IP as Vercel's edge reports it. Vercel overwrites x-forwarded-for, so a client cannot spoof it there. */
function clientIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
}

export async function POST(req: NextRequest) {
  let body: Record<string, any>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ message: "Body must be JSON." }, { status: 400 });
  }
  try {
    const a = body.action;
    const res =
      a === "swap" ? await buildSwap(body as any)
      : a === "create-market" ? await buildCreateMarket(body as any)
      : a === "refresh" ? await refreshBlockhash(body as any)
      : a === "send" ? await sendSigned(body as any)
      : a === "balances" ? await balances(body as any)
      : a === "fund" ? await fundDevnet(body as any, clientIp(req))
      : null;
    if (!res) return NextResponse.json({ message: "Unknown action." }, { status: 400 });
    return NextResponse.json(res, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof TxError) return NextResponse.json({ message: e.message, ...(e.failure ? { failure: e.failure } : {}) }, { status: e.status });
    console.error(scrub(`api/tx ${String(body.action)}: ${(e as Error).name}: ${(e as Error).message}`).slice(0, 500));
    return NextResponse.json({ message: "Unexpected server error." }, { status: 500 });
  }
}
