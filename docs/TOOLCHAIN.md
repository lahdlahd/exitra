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

## Upgrade to sBPF v3 (4 Dec 2026, approved by Lahd)

**Why.** The guard could not be deployed to devnet. Every attempt (sBPF v0, v1, v2 builds from Solana 3.1.10 /
platform-tools v1.52) failed in the loader with
`Detected sbpf_version required by the executable which are not enabled` → `invalid account data for instruction`.
Devnet runs Agave 4.5.0-rc.1 and has **SIMD-0500** active, which refuses new deployments of v0/v1/v2 programs.
Solana 3.1.10's tools cannot build v3 (no `core` for the v3 target), so the toolchain had to move.
PREDICT's own program (deployed at slot 511,269,300) predates SIMD-0500 and is unaffected.

Feature status, read on 4 Dec 2026 ~14:25 Lagos with solana-cli 4.4.2 (`solana feature status -u <cluster> <id>`):

| Feature | What it does | devnet | mainnet-beta |
|---|---|---|---|
| `JE86WkYvTrzW8HgNmrHY7dFYpCmSptUpKupbo2AdQ9cG` | SIMD-0166: enable deploy + execution of sBPF v1 | active, epoch 902 | active, epoch 809 |
| `F6UVKh1ujTEFK3en2SyAL3cdVnqko1FVEXWhmdLRu6WP` | SIMD-0173/0174: enable deploy + execution of sBPF v2 | active, epoch 918 | active, epoch 825 |
| `5cC3foj77CWun58pC51ebHFUWavHWKarWyR5UUik7dnC` | SIMD-0178/0189/0377: **enable** deploy + execution of sBPF v3 | active, epoch 1069 (slot 461,808,000) | **active, epoch 993 (slot 428,976,000)** |
| `B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g` | SIMD-0500: **disable** deploy of sBPF v0/v1/v2 | active, epoch 1224 (slot 528,768,000) | inactive (activation needs ≥95% stake) |
| `TestFeature1111…` | SIMD-0161: disable execution of sBPF v0 | inactive | inactive |

**Consequence for mainnet (A1).** Mainnet can already deploy and execute v3 programs, so the single v3 build serves
both clusters; **no second build at an older sBPF version is needed**. Re-check the `5cC3foj7…` row on mainnet on
Mon 7 Dec before the gate decision (`solana feature status -u mainnet-beta 5cC3foj77CWun58pC51ebHFUWavHWKarWyR5UUik7dnC`).
If it were ever inactive there, the mainnet guard would need a v2 build, which today's toolchain can still produce
(`cargo build-sbf --arch v2`), and that binary would have a different hash from the devnet one.

**What changed (versions from real `--version` output, filled after the build):**

| Tool | Before | After |
|---|---|---|
| Solana / Agave CLI | 3.1.10 | 4.4.2 (latest stable ≥ 4.3; 4.5.0 is rc) |
| cargo-build-sbf | 3.1.10 | (see below) |
| platform-tools | v1.52 (rustc 1.89.0) | (see below) |
| Anchor CLI (avm) | 1.1.2 | 1.2.2 |
| `anchor-lang` crate (guard) | 1.1.2 | 1.2.2 |
| `fixed` crate | 1.28.0 (pinned: rustc 1.89) | 1.28.0 (PREDICT's version; kept) |
| JS: `@anchor-lang/core`, `@pm-amm/sdk`, `@solana/web3.js` | unchanged | unchanged (M1 verified with these) |

`Anchor.toml` `[toolchain]` pins `anchor_version = "1.2.2"` and `solana_version = "4.4.2"`: during the upgrade,
`avm install` silently re-selected Solana 3.1.10, and the pin stops either tool undoing the other.
Rollback: `agave-install init v3.1.10 && avm use 1.1.2` (both still installed); not useful for deploys while SIMD-0500 is active.
