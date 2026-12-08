"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { WalletButton } from "./Wallet";
import { IconCheck, IconClock, IconEvidence, IconHome, IconMenu, IconPlanner, IconReport, IconTrade } from "./Icons";

type Item = { key: string; label: string; href: string; Icon: () => React.ReactElement };
const ITEMS: Item[] = [
  { key: "home", label: "Home", href: "/app", Icon: IconHome },
  { key: "plan", label: "Liquidity Planner", href: "/plan", Icon: IconPlanner },
  { key: "trade", label: "Trade", href: "/trade", Icon: IconTrade },
  { key: "clock", label: "Exit Clock", href: "/clock", Icon: IconClock },
  { key: "check", label: "Check a Market", href: "/check", Icon: IconCheck },
  { key: "reports", label: "Risk Reports", href: "/reports", Icon: IconReport },
  { key: "stats", label: "Evidence", href: "/stats", Icon: IconEvidence },
];

/** Which sidebar item a path belongs to: a market's Exit Clock is under "Exit Clock", its report under "Risk Reports". */
export function sectionOf(path: string): string {
  if (path === "/app") return "home";
  if (path.startsWith("/plan")) return "plan";
  if (path.startsWith("/trade")) return "trade";
  if (path.startsWith("/clock") || /^\/m\/[^/]+\/position/.test(path)) return "clock";
  if (path.startsWith("/check")) return "check";
  if (path.startsWith("/reports") || path.startsWith("/m/")) return "reports";
  if (path.startsWith("/stats")) return "stats";
  return "";
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const sp = useSearchParams();
  const net = sp.get("network") === "mainnet" ? "mainnet" : sp.get("network") === "devnet" ? "devnet" : null;
  const active = net ?? (process.env.NEXT_PUBLIC_DEFAULT_NETWORK === "mainnet" ? "mainnet" : "devnet");
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path, sp]);
  // Deep links such as /m/<market>/position#trade: the page is streamed, so the browser's own jump to the # target can
  // run before that element exists. Scroll to it once it is in the page (up to 4 s).
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    let n = 0;
    const t = setInterval(() => {
      const el = document.getElementById(id);
      if (el) {
        clearInterval(t);
        if (Math.abs(el.getBoundingClientRect().top) > 120) el.scrollIntoView();
      } else if (++n > 40) clearInterval(t);
    }, 100);
    return () => clearInterval(t);
  }, [path]);
  const withNet = (n: string) => {
    const p = new URLSearchParams(sp.toString());
    p.set("network", n);
    return `${path}?${p.toString()}`;
  };
  const here = sectionOf(path);
  const q = `?network=${active}`;
  return (
    <div className={`shell ${open ? "open" : ""}`}>
      <aside className="side" aria-label="EXITRA app">
        <Link href="/" className="brand">EXIT<b>RA</b></Link>
        <nav>
          {ITEMS.map(({ key, label, href, Icon }) => (
            <Link key={key} href={`${href}${q}`} className={here === key ? "on" : ""} aria-current={here === key ? "page" : undefined}>
              <Icon />
              {label}
            </Link>
          ))}
        </nav>
        <div className="side-foot">
          <p style={{ margin: "0 0 6px" }}>{active === "devnet" ? "Devnet: test tokens only." : "Mainnet: read-only."}</p>
          <Link href="/">About EXITRA</Link>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />
      <div style={{ minWidth: 0 }}>
        <header className="app-top">
          <button className="menu" aria-label="Open the menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            <IconMenu />
          </button>
          <Link href={`/app${q}`} className="brand">EXIT<b>RA</b></Link>
          <span className="spacer" />
          <div className="net" aria-label="Network">
            <Link href={withNet("devnet")} className={active === "devnet" ? "on" : ""}>Devnet</Link>
            <Link href={withNet("mainnet")} className={active === "mainnet" ? "on" : ""}>Mainnet</Link>
            {active === "mainnet" && <span className="badge ro">read-only</span>}
          </div>
          <WalletButton />
        </header>
        <main className="app-main">{children}</main>
      </div>
    </div>
  );
}
