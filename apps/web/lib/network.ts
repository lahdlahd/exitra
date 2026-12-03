/**
 * Network switch (amendment A1): devnet | mainnet.
 * - Mainnet is READ-ONLY: this app never builds or signs a transaction on mainnet.
 * - RPC URLs come from env only. Mainnet has no default; without SOLANA_RPC_URL_MAINNET it reports "not configured".
 * Same program id on both clusters (sparkfun-labs/pm-amm DEVNET.md / MAINNET.md).
 */
export type Network = "devnet" | "mainnet";

export const PM_AMM_PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";

export interface NetworkConfig {
  network: Network;
  label: string;
  readOnly: boolean;
  rpcUrl: string | null;
  /** explorer cluster query suffix */
  explorerSuffix: string;
}

const PUBLIC_DEVNET_RPC = "https://api.devnet.solana.com";

export function parseNetwork(v: string | string[] | undefined | null): Network {
  const s = Array.isArray(v) ? v[0] : v;
  if (s === "mainnet" || s === "mainnet-beta") return "mainnet";
  if (s === "devnet") return "devnet";
  return process.env.NEXT_PUBLIC_DEFAULT_NETWORK === "mainnet" ? "mainnet" : "devnet";
}

export function networkConfig(network: Network): NetworkConfig {
  if (network === "mainnet") {
    return {
      network,
      label: "Mainnet (read-only)",
      readOnly: true,
      rpcUrl: process.env.SOLANA_RPC_URL_MAINNET || null,
      explorerSuffix: "",
    };
  }
  return {
    network,
    label: "Devnet",
    readOnly: false,
    rpcUrl: process.env.SOLANA_RPC_URL_DEVNET || process.env.SOLANA_RPC_URL || PUBLIC_DEVNET_RPC,
    explorerSuffix: "?cluster=devnet",
  };
}

export const explorerAddress = (cfg: NetworkConfig, addr: string) => `https://solscan.io/account/${addr}${cfg.explorerSuffix}`;
