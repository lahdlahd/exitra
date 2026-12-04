"use client";
/**
 * Devnet trade panel for the Exit Clock page: buy or sell, see the exact quote and the exit check BEFORE signing,
 * then sign in the browser wallet. Mainnet: never rendered (and signing is refused in code anyway).
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet, BurnerWarning } from "./Wallet";

type Quote = { amountIn: string; userReceives: string; minOutput: string; slippage: number; priceNew: number; basis: "exact" };
type Check = { ok: boolean; reason: string; haircutBps: number | null; side: string; tokensAfter: string; windowSecs: number } | null;

const raw = (x: number) => BigInt(Math.round(x * 1e6)).toString();
const ui = (r: string | null | undefined) => (r ? Number(r) / 1e6 : 0);

/** `limit` is the page's loss limit. The exit check uses the GUARD's window ("for at least the next N h"), not the page's
 *  "N h before close": it is the check `exitra_guard::assert_exit_safe` enforces (engine `clock.guardCheck`). */
export function TradePanel({ network, market, side, limit }: { network: string; market: string; side: "yes" | "no"; limit: number }) {
  const w = useWallet();
  const router = useRouter();
  const [bal, setBal] = useState<{ sol: number; usdcRaw: string; yesRaw: string | null; noRaw: string | null } | null>(null);
  const [mode, setMode] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("10");
  const [nextH, setNextH] = useState("1");
  const [guarded, setGuarded] = useState(false);
  const [built, setBuilt] = useState<{ tx: string; quote: Quote; check: Check; guard: { limitBps: number; windowSecs: number; program: string } | null } | null>(null);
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
  useEffect(() => setBuilt(null), [mode, amount, side, nextH, guarded]);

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
      const h = Number(nextH);
      if (!(h >= 0 && h <= 168)) throw new Error("Hours must be within 0–168 (the guard allows up to 7 days).");
      setBuilt(await api({ action: "swap", wallet: w.address, market, direction, amountRaw: raw(n), limit, windowSecs: Math.round(h * 3600), guard: guarded }));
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
      const m = (e as Error).message;
      const refused = /ExitUnsafe\{haircut_bps: (\d+), limit_bps: (\d+)\}/.exec(m);
      const past = /WindowPastExpiry/.test(m);
      setStatus(
        refused
          ? { kind: "err", text: `Refused by the guard: after this trade your position would lose ${(Number(refused[1]) / 100).toFixed(2)}% to exit within the window (limit ${(Number(refused[2]) / 100).toFixed(2)}%). The transaction was rejected before it landed; nothing moved.` }
          : past
            ? { kind: "err", text: "Refused by the guard: the window reaches past the market's close. Nothing moved." }
            : { kind: "err", text: m },
      );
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
        <label>Exitable for at least the next (h)<input value={nextH} onChange={(e) => setNextH(e.target.value)} inputMode="decimal" /></label>
        <label>&nbsp;<button type="submit" disabled={busy}>Preview</button></label>
      </form>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8, fontSize: 14 }}>
        <input type="checkbox" checked={guarded} onChange={(e) => setGuarded(e.target.checked)} style={{ width: "auto", marginTop: 3 }} />
        <span>
          Guard this trade on chain: add <code>exitra_guard</code> to the same transaction, so it reverts if your position after the trade would lose more than {(limit * 100).toFixed(0)}% to exit within the next {nextH || "?"} h.{" "}
          <span className="muted">Opt-in, unaudited, devnet. It sets your guard policy to these numbers in the same transaction.</span>
        </span>
      </label>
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
              {(() => {
                const c = built.check;
                const X = `${(limit * 100).toFixed(0)}%`;
                const N = `${+(c.windowSecs / 3600).toFixed(2)} h`;
                const rule = `Exitable at ≤${X} for at least the next ${N} (the same check the guard enforces)`;
                if (c.ok) return `${rule}: passes. Your ${ui(c.tokensAfter).toFixed(2)} ${S} after this trade would lose ${((c.haircutBps ?? 0) / 100).toFixed(2)}% to exit ${N} from now.`;
                if (c.reason === "window-past-expiry") return `${rule}: fails. The next ${N} reach past the close.`;
                return `${rule}: fails. Your ${ui(c.tokensAfter).toFixed(2)} ${S} after this trade would lose ${((c.haircutBps ?? 0) / 100).toFixed(2)}% to exit ${N} from now.`;
              })()}{" "}
              <span className="badge scenario">scenario</span>
            </p>
          )}
          {built.guard && (
            <p className="muted" style={{ margin: "8px 0 0", fontSize: 14 }}>
              Guarded: the program checks ≤{(built.guard.limitBps / 100).toFixed(2)}% within the next {+(built.guard.windowSecs / 3600).toFixed(2)} h on the position you hold after the trade.
              {built.check && !built.check.ok && " The check above fails, so the guard will refuse this transaction and nothing will move."}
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
