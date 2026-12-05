"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { WalletButton } from "./Wallet";

export function Header() {
  const path = usePathname();
  const sp = useSearchParams();
  const net = sp.get("network") === "mainnet" ? "mainnet" : sp.get("network") === "devnet" ? "devnet" : null;
  const active = net ?? (process.env.NEXT_PUBLIC_DEFAULT_NETWORK === "mainnet" ? "mainnet" : "devnet");
  const withNet = (n: string) => {
    const p = new URLSearchParams(sp.toString());
    p.set("network", n);
    return `${path}?${p.toString()}`;
  };
  const q = `?network=${active}`;
  return (
    <header className="top">
      <div className="top-in">
        <Link href={`/${q}`} className="brand">
          EXIT<b>RA</b>
        </Link>
        <nav>
          <Link href={`/plan${q}`}>Plan liquidity</Link>
          <Link href={`/${q}#check`}>Check a market</Link>
          <Link href={`/stats${q}`}>Evidence</Link>
        </nav>
        <div className="net" aria-label="Network">
          <Link href={withNet("devnet")} className={active === "devnet" ? "on" : ""}>devnet</Link>
          <Link href={withNet("mainnet")} className={active === "mainnet" ? "on" : ""}>mainnet</Link>
          {active === "mainnet" && <span className="badge ro">read-only</span>}
        </div>
        <WalletButton />
      </div>
    </header>
  );
}
