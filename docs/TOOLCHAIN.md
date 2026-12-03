# Toolchain record

Versions checked against official sources on 3 Dec 2026 (Lagos).

| Tool | Version | Source checked |
|---|---|---|
| PREDICT pm-AMM pins | Anchor 1.0.1, Solana 3.0.14 | `sparkfun-labs/pm-amm` `anchor/Anchor.toml`, commit `d5b407b6` (2026-10-15) |
| Solana quick installer | Anchor CLI 1.1.2 + Solana CLI 3.1.10 | solana.com/docs/intro/installation/dependencies |
| Anchor latest (npm `@anchor-lang/core`) | 1.2.2 (back-1.0 tag: 1.0.3) | npm registry |
| PREDICT SDK `@pm-amm/sdk` | 0.2.0, depends on `@anchor-lang/core ^1.0.1`, `@solana/web3.js ^1.98.4` | npm registry + repo `packages/sdk/package.json` |
| `@solana/web3.js` | pin 1.x (latest 1.x: 1.99.0) to keep one copy with the PREDICT SDK | npm registry |
| Node (analysis workspace) | 22.23.5 | `node --version` |

Lahd's WSL (fill from real output):

| Tool | Version |
|---|---|
| rustc | 1.95.0 (59807616e 2026-04-14) |
| solana | solana-cli 3.1.10 (src:7bc9c805; feat:1620780344, client:Agave) |
| anchor | anchor-cli 1.1.2 (kept: guard program does not link the pm-amm crate) |
| surfpool | 1.9.0 |
| node | v24.13.0 |
| yarn | 1.22.22 |

Source: output of the official quick installer, 3 Dec 2026 22:28 Lagos.
