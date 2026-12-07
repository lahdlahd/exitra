import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { Header } from "@/components/Header";
import { WalletProvider } from "@/components/Wallet";

const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "EXITRA — exit liquidity for pm-AMM markets", template: "%s · EXITRA" },
  description: "Creators plan it, traders watch it, the chain enforces it. Exit liquidity for PREDICT pm-AMM prediction markets on Solana.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProvider>
          <Suspense fallback={null}>
            <Header />
          </Suspense>
          <main>{children}</main>
        </WalletProvider>
      </body>
    </html>
  );
}
