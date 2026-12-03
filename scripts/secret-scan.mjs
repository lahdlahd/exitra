#!/usr/bin/env node
// Scans every file git tracks or would track for things that look like secrets.
// Exit code 1 if anything is found. Run: npm run secret-scan
import { execSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const files = execSync("git ls-files --cached --others --exclude-standard", { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);

const rules = [
  { name: "env file", test: (f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example") },
  { name: "keypair-like filename", test: (f) => /(keypair|id\.json|-dev\.json)$/i.test(f) },
  { name: "PEM private key", body: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  // Solana CLI keypair: JSON array of exactly 64 bytes
  { name: "Solana keypair byte array", body: /\[\s*(\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/ },
  // base58 secret key (64 bytes -> 87/88 chars)
  // A 64-byte secret key and a transaction signature are both 87/88 base58 chars. Signatures are public,
  // so a match directly after a `signature` key (docs/verify-runs/*.json) or inside an explorer /tx/ link is ignored.
  { name: "base58 secret key", body: /(?<!signatures?["']?\s*[:=]\s*["']?)(?<!\/tx\/)(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{87,88}(?![1-9A-HJ-NP-Za-km-z])/i },
  { name: "seed phrase hint", body: /\b(seed phrase|mnemonic)\s*[:=]\s*["']?\w+(\s+\w+){11,}/i },
  { name: "GitHub token", body: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
];

let hits = 0;
for (const f of files) {
  for (const r of rules) {
    if (r.test && r.test(f)) {
      console.log(`SECRET? ${r.name}: ${f}`);
      hits++;
    }
  }
  let st;
  try { st = statSync(f); } catch { continue; }
  if (!st.isFile() || st.size > 2_000_000) continue;
  const body = readFileSync(f, "utf8");
  for (const r of rules) {
    if (r.body && r.body.test(body)) {
      console.log(`SECRET? ${r.name}: ${f}`);
      hits++;
    }
  }
}
console.log(`secret-scan: ${files.length} files checked, ${hits} finding(s)`);
process.exit(hits ? 1 : 0);
