"use client";
/** Planner hand-off: create a devnet market seeded with the planner's figure, plan recorded in a Memo of the same transaction. */
import { useState } from "react";
import Link from "next/link";
import { useWallet, ConnectChoices } from "./Wallet";
import { PlainTxError, classifyTxFailure } from "@/lib/tx-errors";

export function CreateMarket(p: { network: string; hours: number; positionUsd: number; limit: number; windowHours: number; seedPrice: number; band?: [number, number] }) {
  const w = useWallet();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ kind: "ok" | "err" | "info"; text: string; sig?: string; market?: string } | null>(null);
  if (p.network !== "devnet") return null;
  if (!w.address)
    return (
      <div className="card">
        <p style={{ margin: "0 0 10px" }}><b>Connect a wallet</b> to create this market with the planned seed in one transaction.</p>
        <ConnectChoices network={p.network} />
      </div>
    );
  async function go() {
    setBusy(true);
    setOut({ kind: "info", text: "Building…" });
    let building = true; // build errors are our own plain messages; anything after is classified
    try {
      const r = await fetch("/api/tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "create-market", network: p.network, wallet: w.address, name, hours: p.hours, positionUsd: p.positionUsd, limit: p.limit, windowHours: p.windowHours, seedPrice: p.seedPrice, band: p.band }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message);
      building = false;
      setOut({ kind: "info", text: `Sign to deposit $${b.depositUsd.toFixed(2)} mUSDC into a new market…` });
      const s = await w.signAndSend(b.tx, p.network);
      setOut(s.ok ? { kind: "ok", text: `Created and seeded. Plan recorded on-chain: ${b.memo}`, sig: s.signature, market: b.market } : { kind: "err", text: s.err ?? "The transaction failed on-chain; nothing moved.", sig: s.signature });
    } catch (e) {
      setOut({ kind: "err", text: e instanceof PlainTxError ? e.message : building ? (e as Error).message : classifyTxFailure((e as Error)?.message ?? String(e)).message });
    } finally {
      setBusy(false);
    }
  }
  const q = `network=devnet&position=${p.positionUsd}&limit=${p.limit}&window=${p.windowHours}`;
  return (
    <div className="card">
      <form className="row" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <label style={{ gridColumn: "span 2" }}>Market question (≤64 bytes)<input value={name} onChange={(e) => setName(e.target.value)} placeholder="SOL above $70 on Dec 6?" maxLength={64} required /></label>
        <label>&nbsp;<button type="submit" disabled={busy || !name.trim()}>Create market with this seed</button></label>
      </form>
      {out && (
        <p className={out.kind === "err" ? "unmet" : out.kind === "ok" ? "met" : "muted"} style={{ marginTop: 10, fontSize: 14, wordBreak: "break-word" }}>
          {out.text}{" "}
          {out.sig && <a href={`https://solscan.io/tx/${out.sig}?cluster=devnet`} target="_blank" rel="noreferrer">transaction ↗</a>}
          {out.market && (
            <>
              {" "}· <Link href={`/m/${out.market}/position?network=devnet&usd=${p.positionUsd}&limit=${p.limit}&window=${p.windowHours}#trade`}><b>Trade on it →</b></Link>
              {" "}· <Link href={`/m/${out.market}?${q}`}>its risk report →</Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}
