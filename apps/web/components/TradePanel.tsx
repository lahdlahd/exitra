"use client";
/**
 * Devnet trade panel for the Exit Clock page: buy or sell, see the exact quote and the exit check BEFORE signing,
 * then sign in the browser wallet. Mainnet: never rendered (and signing is refused in code anyway).
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet, BurnerWarning } from "./Wallet";

type Quote = { amountIn: string; userReceives: string; minOutput: string; slippage: number; priceNew: number; basis: "exact" };
type Check = { ok: boolean; reason: string; haircutAtWindow: number | null; side: string; tokensAfter: string } | null;

const raw = (x: number) => BigInt(Math.round(x * 1e6)).toString();
const ui = (r: string | null | undefined) => (r ? Number(r) / 1e6 : 0);

export function TradePanel({ network, market, side, limit, windowSecs }: { network: string; market: string; side: "yes" | "no"; limit: number; windowSecs: number }) {
  const w = useWallet();
  const router = useRouter();
  const [bal, setBal] = useState<{ sol: number; usdcRaw: string; yesRaw: string | null; noRaw: string | null } | null>(null);
  const [mode, setMode] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("10");
  const [built, setBuilt] = useState<{ tx: string; quote: Quote; check: Check } | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "info"; text: string; sig?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const S = side.toUpperCase();

  async function api(body: object) {
    const r = await fetch("/api/tx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ network, ...body }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.message);
    return j;
  }
  async function refresh() {
    if (!w.address) return setBal(null);
    try {
      setBal(await api({ action: "balances", wallet: w.address, market }));
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    }
  }
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.address]);
  useEffect(() => setBuilt(null), [mode, amount, side]);

  if (network !== "devnet") return null;
  if (!w.address) {
    return (
      <div className="card">
        <p style={{ margin: 0 }}>Connect a devnet wallet (top right) to trade this market and watch your own position&apos;s clock.</p>
        <div style={{ marginTop: 8 }}><BurnerWarning /></div>
      </div>
    );
  }

  const held = side === "yes" ? bal?.yesRaw : bal?.noRaw;
  const direction = mode === "buy" ? (side === "yes" ? "usdcToYes" : "usdcToNo") : side === "yes" ? "yesToUsdc" : "noToUsdc";

  async function preview() {
    setBusy(true);
    setStatus(null);
    try {
      const n = Number(amount);
      if (!(n > 0)) throw new Error("Enter an amount above 0.");
      setBuilt(await api({ action: "swap", wallet: w.address, market, direction, amountRaw: raw(n), limit, windowSecs }));
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!built) return;
    setBusy(true);
    setStatus({ kind: "info", text: "Waiting for signature…" });
    try {
      const r = await w.signAndSend(built.tx, network);
      setStatus(r.ok ? { kind: "ok", text: "Confirmed on devnet.", sig: r.signature } : { kind: "err", text: `Failed on-chain: ${r.err}`, sig: r.signature });
      setBuilt(null);
      await refresh();
      // show the clock for the position now held
      const after = await api({ action: "balances", wallet: w.address, market });
      const t = ui(side === "yes" ? after.yesRaw : after.noRaw);
      if (t > 0) {
        const u = new URL(window.location.href);
        u.searchParams.set("tokens", String(t));
        u.searchParams.delete("usd");
        router.push(u.pathname + u.search);
      }
      router.refresh();
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        {w.kind} {w.address.slice(0, 4)}…{w.address.slice(-4)} · {bal ? `${bal.sol.toFixed(3)} SOL · ${ui(bal.usdcRaw).toFixed(2)} mUSDC · ${ui(held).toFixed(2)} ${S}` : "loading balances…"}
        {held && held !== "0" && (
          <>
            {" · "}
            <a href="#" onClick={(e) => { e.preventDefault(); const u = new URL(window.location.href); u.searchParams.set("tokens", String(ui(held))); u.searchParams.delete("usd"); router.push(u.pathname + u.search); }}>
              show the clock for my {S}
            </a>
          </>
        )}
      </p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); preview(); }}>
        <label>Action<select value={mode} onChange={(e) => setMode(e.target.value as "buy" | "sell")}><option value="buy">Buy {S} with mUSDC</option><option value="sell">Sell {S} for mUSDC</option></select></label>
        <label>{mode === "buy" ? "mUSDC to spend" : `${S} tokens to sell`}<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></label>
        <label>&nbsp;<button type="submit" disabled={busy}>Preview</button></label>
      </form>
      {built && (
        <div style={{ marginTop: 14 }}>
          <p style={{ margin: 0 }}>
            You receive <b>{ui(built.quote.userReceives).toFixed(6)} {mode === "buy" ? S : "mUSDC"}</b> <span className="badge exact">exact</span>{" "}
            <br />
            <span className="muted">
              Price tolerance {(built.quote.slippage * 100).toFixed(1)}%: if you would receive less than {ui(built.quote.minOutput).toFixed(6)} {mode === "buy" ? S : "mUSDC"} when the transaction
              lands, the program refuses the trade and nothing moves.
            </span>
          </p>
          {built.check && (
            <p className={built.check.ok ? "met" : "unmet"} style={{ margin: "8px 0 0" }}>
              {built.check.ok
                ? `Exit check passes: the ${ui(built.check.tokensAfter).toFixed(2)} ${S} you would hold stays exitable at ≤${(limit * 100).toFixed(0)}% until ${windowSecs / 3600} h before close.`
                : built.check.reason === "window-past-expiry"
                  ? `Exit check: the ${windowSecs / 3600} h window reaches past the close.`
                  : `Warning: after this trade your ${ui(built.check.tokensAfter).toFixed(2)} ${S} would lose ${((built.check.haircutAtWindow ?? 0) * 100).toFixed(1)}% to exit ${windowSecs / 3600} h before close (limit ${(limit * 100).toFixed(0)}%).`}{" "}
              <span className="badge scenario">scenario</span>
            </p>
          )}
          <button style={{ marginTop: 10 }} disabled={busy} onClick={confirm}>{built.check && !built.check.ok ? "Sign anyway" : "Sign and send"} ({w.kind})</button>
        </div>
      )}
      {status && (
        <p className={status.kind === "err" ? "unmet" : status.kind === "ok" ? "met" : "muted"} style={{ marginTop: 10, whiteSpace: "pre-wrap", fontSize: 14 }}>
          {status.text}{" "}
          {status.sig && <a href={`https://solscan.io/tx/${status.sig}?cluster=devnet`} target="_blank" rel="noreferrer">view transaction ↗</a>}
        </p>
      )}
    </div>
  );
}
