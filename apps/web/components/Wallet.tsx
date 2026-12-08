"use client";
/**
 * Browser wallets: Phantom (injected provider) or a devnet burner.
 * - Burner: a keypair generated and kept in THIS browser's localStorage. Devnet only, not secure.
 * - Signing is REFUSED IN CODE for any network other than devnet (amendment A1: mainnet is read-only),
 *   for both wallet kinds, and the server's /api/tx refuses non-devnet as well.
 */
import { PlainTxError, classifyTxFailure, type TxFailure } from "@/lib/tx-errors";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import { useSearchParams } from "next/navigation";

const BURNER_KEY = "exitra:burner:devnet:v1";

type Kind = "phantom" | "burner";
interface PhantomProvider {
  isPhantom?: boolean;
  publicKey?: { toBase58(): string } | null;
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  disconnect(): Promise<void>;
  signTransaction(tx: VersionedTransaction): Promise<VersionedTransaction>;
}

interface WalletCtx {
  kind: Kind | null;
  address: string | null;
  connectPhantom(): Promise<void>;
  startBurner(network: string): void;
  disconnect(): void;
  /** sign a base64 unsigned transaction; throws unless network === "devnet" */
  sign(txB64: string, network: string): Promise<string>;
  /** build → sign → send via /api/tx; returns the signature */
  signAndSend(txB64: string, network: string): Promise<{ signature: string; ok: boolean; err: string | null; failure?: TxFailure }>;
  error: string | null;
}

const Ctx = createContext<WalletCtx | null>(null);
export const useWallet = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useWallet outside WalletProvider");
  return c;
};

const b64ToBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bytesToB64 = (b: Uint8Array) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};

export function assertDevnet(network: string) {
  if (network !== "devnet") throw new Error("Signing is devnet only. Mainnet is read-only in EXITRA.");
}

function phantom(): PhantomProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { phantom?: { solana?: PhantomProvider }; solana?: PhantomProvider };
  const p = w.phantom?.solana ?? w.solana;
  return p?.isPhantom ? p : null;
}

function loadBurner(): Keypair | null {
  try {
    const s = localStorage.getItem(BURNER_KEY);
    return s ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(s))) : null;
  } catch {
    return null;
  }
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const k = localStorage.getItem("exitra:wallet");
    if (k === "burner") {
      const kp = loadBurner();
      if (kp) {
        setKind("burner");
        setAddress(kp.publicKey.toBase58());
      }
    } else if (k === "phantom") {
      phantom()
        ?.connect()
        .then((r) => {
          setKind("phantom");
          setAddress(r.publicKey.toBase58());
        })
        .catch(() => localStorage.removeItem("exitra:wallet"));
    }
  }, []);

  const connectPhantom = useCallback(async () => {
    setError(null);
    const p = phantom();
    if (!p) {
      setError("Phantom is not installed in this browser. Use the devnet burner, or install Phantom and set it to devnet.");
      return;
    }
    const r = await p.connect();
    setKind("phantom");
    setAddress(r.publicKey.toBase58());
    localStorage.setItem("exitra:wallet", "phantom");
  }, []);

  const startBurner = useCallback((network: string) => {
    setError(null);
    try {
      assertDevnet(network);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    let kp = loadBurner();
    if (!kp) {
      kp = Keypair.generate();
      localStorage.setItem(BURNER_KEY, JSON.stringify(Array.from(kp.secretKey)));
    }
    setKind("burner");
    setAddress(kp.publicKey.toBase58());
    localStorage.setItem("exitra:wallet", "burner");
  }, []);

  const disconnect = useCallback(() => {
    if (kind === "phantom") phantom()?.disconnect().catch(() => {});
    setKind(null);
    setAddress(null);
    localStorage.removeItem("exitra:wallet");
  }, [kind]);

  const sign = useCallback(
    async (txB64: string, network: string) => {
      assertDevnet(network);
      const tx = VersionedTransaction.deserialize(b64ToBytes(txB64));
      if (kind === "burner") {
        const kp = loadBurner();
        if (!kp) throw new Error("Burner key missing from this browser.");
        tx.sign([kp]);
        return bytesToB64(tx.serialize());
      }
      if (kind === "phantom") {
        const p = phantom();
        if (!p) throw new Error("Phantom not available.");
        return bytesToB64((await p.signTransaction(tx)).serialize());
      }
      throw new Error("Connect a wallet first.");
    },
    [kind],
  );

  const signAndSend = useCallback(
    async (txB64: string, network: string) => {
      const post = async (body: object) => {
        const r = await fetch("/api/tx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ network, ...body }) });
        const j = await r.json().catch(() => ({}));
        // the server already wrote a plain-language message (lib/tx-errors.ts); never show raw text
        if (!r.ok) throw j.failure ? new PlainTxError(j.failure) : new Error(String(j.message ?? "Send failed."));
        return j;
      };
      // fresh blockhash at the moment of signing, so a slow signer never hits "Blockhash not found"
      const fresh = await post({ action: "refresh", tx: txB64 });
      let signed: string;
      try {
        signed = await sign(fresh.tx, network);
      } catch (e) {
        throw new PlainTxError(classifyTxFailure((e as Error)?.message ?? String(e)));
      }
      return post({ action: "send", tx: signed });
    },
    [sign],
  );

  return <Ctx.Provider value={{ kind, address, connectPhantom, startBurner, disconnect, sign, signAndSend, error }}>{children}</Ctx.Provider>;
}

export function WalletButton() {
  const w = useWallet();
  const sp = useSearchParams();
  const network = sp.get("network") === "mainnet" ? "mainnet" : sp.get("network") === "devnet" ? "devnet" : process.env.NEXT_PUBLIC_DEFAULT_NETWORK === "mainnet" ? "mainnet" : "devnet";
  const [open, setOpen] = useState(false);
  // The header hydrates inside a Suspense boundary, after WalletProvider may already have restored a wallet from
  // localStorage; render the server's "Connect wallet" until mounted so hydration matches (React error #418).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // close the pop-up when a wallet connects (Phantom approval arrives asynchronously)
  const [seen, setSeen] = useState<string | null>(w.address);
  useEffect(() => {
    if (w.address && w.address !== seen) setOpen(false);
    setSeen(w.address);
  }, [w.address, seen]);
  if (network !== "devnet") return null; // mainnet is read-only: no wallet UI at all
  const address = mounted ? w.address : null;
  return (
    <div className="wallet">
      {address ? (
        <button className="ghost small" onClick={() => setOpen(!open)}>
          {w.kind === "burner" ? "burner " : "phantom "}
          {address.slice(0, 4)}…{address.slice(-4)}
        </button>
      ) : (
        <button className="small" onClick={() => setOpen(!open)}>Connect wallet</button>
      )}
      {open && (
        <div className="wallet-pop card">
          {w.address ? (
            <>
              <p className="mono" style={{ fontSize: 12, wordBreak: "break-all" }}>{w.address}</p>
              {w.kind === "burner" && <BurnerWarning />}
              <FundButton address={w.address} />
              <button className="ghost small" onClick={() => { w.disconnect(); setOpen(false); }}>Disconnect</button>
            </>
          ) : (
            <ConnectChoices network={network} onDone={() => setOpen(false)} />
          )}
          {w.error && <p className="unmet" style={{ fontSize: 13 }}>{w.error}</p>}
        </div>
      )}
    </div>
  );
}

export function BurnerWarning() {
  return (
    <p className="muted" style={{ fontSize: 12, margin: 0 }}>
      <span className="badge scenario">burner</span> Burner = test wallet kept in this browser. Devnet only.
    </p>
  );
}

/** Shown next to every Connect choice: Phantom flags sites it does not know. */
export function PhantomNote() {
  return (
    <p className="muted" style={{ fontSize: 12, margin: 0 }}>
      Phantom may warn that this site is unknown. It&apos;s a devnet hackathon app, and test tokens only.
    </p>
  );
}

/** The two ways to connect (Phantom or a devnet burner), with both notes. Used in the header pop-up and in-page panels. */
export function ConnectChoices({ network, onDone }: { network: string; onDone?: () => void }) {
  const w = useWallet();
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {/* no onDone here: connectPhantom also resolves when Phantom is missing (it sets w.error), and closing the pop-up
          would hide that message. The header pop-up closes itself once a wallet is connected. */}
      <button onClick={() => w.connectPhantom()}>Phantom</button>
      <PhantomNote />
      <button className="ghost" onClick={() => { w.startBurner(network); onDone?.(); }}>Devnet burner wallet</button>
      <BurnerWarning />
      {w.error && !onDone && <p className="unmet" style={{ fontSize: 13, margin: 0 }}>{w.error}</p>}
    </div>
  );
}

function FundButton({ address }: { address: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        className="ghost small"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          const r = await fetch("/api/tx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "fund", network: "devnet", wallet: address }) });
          const j = await r.json();
          setMsg(r.ok ? `${j.sol} · ${j.usdc}` : j.message);
          setBusy(false);
        }}
      >
        {busy ? "Requesting…" : "Get devnet SOL + mUSDC"}
      </button>
      {msg && <p className="muted" style={{ fontSize: 12, margin: 0 }}>{msg}</p>}
    </>
  );
}
