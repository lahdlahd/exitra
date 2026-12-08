import Link from "next/link";

/** Public landing page: its own navigation. No network switch and no wallet here: those live inside the app. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site">
      <header className="site-top">
        <div className="site-in">
          <Link href="/" className="brand">EXIT<b>RA</b></Link>
          <nav className="site-nav">
            <a href="#how">How It Works</a>
            <Link href="/app?network=devnet" className="btn">Open the App</Link>
          </nav>
        </div>
      </header>
      {children}
      <footer className="site-foot">
        <div className="site-in">
          <span className="brand small">EXIT<b>RA</b></span>
          <span className="muted">Exit liquidity for PREDICT pm-AMM markets on Solana. Devnet for anything that signs; mainnet is read-only. Unaudited, informational, not advice.</span>
        </div>
      </footer>
    </div>
  );
}
