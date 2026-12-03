// Shared devnet setup for scripts. Devnet only: refuses any other cluster.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { createRequire } from "node:module";

// @anchor-lang/core is CommonJS and the SDK's ESM build imports named exports from it, which Node
// refuses; load both through require (the SDK's CJS build), as the brief notes.
const require = createRequire(import.meta.url);
const anchor = require("@anchor-lang/core");
export const sdk = require("@pm-amm/sdk") as typeof import("@pm-amm/sdk");
const { PmAmmClient } = sdk;

/** Public constants from sparkfun-labs/pm-amm DEVNET.md. */
export const PM_AMM_PROGRAM_ID = new PublicKey(process.env.PM_AMM_PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const COLLATERAL_MINT = new PublicKey(process.env.COLLATERAL_MINT || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export async function devnet() {
  const rpc = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
  const connection = new Connection(rpc, "confirmed");
  const genesis = await connection.getGenesisHash();
  if (genesis !== DEVNET_GENESIS) throw new Error(`Refusing to run: ${rpc} is not devnet (genesis ${genesis}).`);

  const keyPath = resolve((process.env.SOLANA_KEYPAIR_PATH || "~/.config/solana/exitra-dev.json").replace(/^~/, homedir()));
  // The key file is read locally and never printed or written anywhere.
  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyPath, "utf8"))));

  const wallet = {
    publicKey: payer.publicKey,
    payer,
    async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
      if (tx instanceof VersionedTransaction) tx.sign([payer]);
      else tx.partialSign(payer);
      return tx;
    },
    async signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]> {
      for (const t of txs) await this.signTransaction(t);
      return txs;
    },
  };
  const provider = new anchor.AnchorProvider(connection, wallet as any, { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PM_AMM_PROGRAM_ID, COLLATERAL_MINT);
  return { connection, payer, client, rpc };
}
