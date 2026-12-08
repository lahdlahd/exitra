"use client";
import { useEffect, useState } from "react";
import { useWallet, ConnectChoices } from "./Wallet";

/** Home: the connected wallet and network, or how to connect. Balances come from /api/tx (the same read the Trade panel uses). */
export function WalletSummary({ network }: { network: string }) {
  const w = useWallet();
  const [mounted, setMounted] = useState(false);
  const [bal, setBal] = useState<{ sol: number; usdc: number } | null>(null);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    setBal(null);
    if (!w.address || network !== "devnet") return;
    fetch("/api/tx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "balances", network, wallet: w.address }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setBal({ sol: Number(j.sol), usdc: Number(j.usdcRaw) / 1e6 }))
      .catch(() => {});
  }, [w.address, network]);

  if (network !== "devnet") {
    return (
      <div className="card">
        <h3>Mainnet · read-only</h3>
        <p className="muted" style={{ margin: 0 }}>EXITRA never builds or signs a transaction on mainnet, so there is no wallet here. Reports and the planner work read-only.</p>
      </div>
    );
  }
  if (!mounted || !w.address) {
    return (
      <div className="card">
        <h3>Devnet · no wallet connected</h3>
        <p className="muted">Connect to create markets and trade with test tokens.</p>
        <ConnectChoices network={network} />
      </div>
    );
  }
  return (
    <div className="card">
      <h3>Devnet · {w.kind === "burner" ? "burner wallet" : "Phantom"}</h3>
      <p className="mono" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{w.address}</p>
      <div className="facts" style={{ margin: "10px 0 0" }}>
        <div><div className="k">SOL</div><div className="v">{bal ? bal.sol.toLocaleString("en-US", { maximumFractionDigits: 4 }) : "…"}</div></div>
        <div><div className="k">mUSDC</div><div className="v">{bal ? bal.usdc.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "…"}</div></div>
      </div>
      <p className="muted" style={{ fontSize: 13, margin: "10px 0 0" }}>Need test tokens? Open the wallet menu (top right) and tap &quot;Get devnet SOL + mUSDC&quot;.</p>
    </div>
  );
}
