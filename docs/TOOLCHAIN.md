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
| cargo-build-sbf | 3.1.10 | 4.5.0 (ships with Agave 4.4.2) |
| platform-tools | v1.52 (rustc 1.89.0) | v1.57 (rustc 1.95.0-dev `ae660768a`); archive sha256 `b0f7af10…0e0c2b00` = GitHub release digest |
| Anchor CLI (avm) | 1.1.2 | 1.2.2 |
| `anchor-lang` crate (guard) | 1.1.2 | 1.2.2 |
| `fixed` crate | 1.28.0 (pinned: rustc 1.89) | 1.28.0 (PREDICT's version; kept, re-pinned after a `cargo update` bumped it) |
| Host Rust for the guard's tests | 1.95.0 (default stable) | **1.98.1** as an extra toolchain; default stays 1.95.0 |
| LiteSVM (test-only) | 0.10.0 | 0.18.3 (0.10 cannot load sBPF v3 programs; 0.18 needs rustc ≥ 1.97.1) |
| solana-* test crates | message 3.0, transaction 3.0, account 3 | message 4.2.4, transaction 4.1.5, account 4.3.0, keypair 3.1.2, signer 3.0.1, transaction-error 3.4.0 |
| JS: `@anchor-lang/core`, `@pm-amm/sdk`, `@solana/web3.js` | unchanged | unchanged (M1 verified with these) |

`Anchor.toml` `[toolchain]` pins `anchor_version = "1.2.2"` and `solana_version = "4.4.2"`: during the upgrade,
`avm install` silently re-selected Solana 3.1.10, and the pin stops either tool undoing the other.
Rollback: `agave-install init v3.1.10 && avm use 1.1.2` (both still installed); not useful for deploys while SIMD-0500 is active.

**Commands after the upgrade.** The program is built by platform-tools' own rustc; only the host side (Anchor's IDL
step and the LiteSVM tests) needs Rust 1.98.1:

```sh
RUSTUP_TOOLCHAIN=1.98.1 anchor build      # .so (sBPF v3, e_flags 3) + IDL
cargo +1.98.1 test -p exitra_guard        # 23 tests; needs the .so above (also: anchor test → this command)
```

Plain `anchor build` still produces the same `.so` (checked: identical sha256) but its IDL step fails on rustc 1.95.

**platform-tools v1.57 install.** cargo-build-sbf's own download failed twice on this connection (timeout, truncated
body). Lahd downloaded `https://github.com/anza-xyz/platform-tools/releases/download/v1.57/platform-tools-linux-x86_64.tar.bz2`
in a browser (531,380,716 bytes); its sha256 `b0f7af104adf726fff2a6a09ea2eb2f2d2965c92295f4d7388c08d140e0c2b00`
equals the digest GitHub publishes for that asset. Extracted to `~/.cache/solana/v1.57/platform-tools/`.

**After the upgrade (4 Dec, 20:10 Lagos):** guard 19/19 tests pass against the v3 build; JS 71/71;
`verify-quotes.ts` 6/6 cases at 0 raw units on the one market the dev wallet holds tokens in (the ≥3-market M1 gate
needs `--buy 5` on today's markets, i.e. signed devnet buys, not run); `seed-market.ts --dry` gives the same $388.57
seed as LIVE_RUNS #1.

**Program hash method (for the devnet record and Monday's mainnet check).** sha256 of the program bytes with trailing
zero bytes removed, the same as `solana-verify get-program-hash`:

```sh
python3 -c "import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],'rb').read().rstrip(b'\0')).hexdigest())" <file.so>
```

The local build already ends in 15 zero bytes, so its raw and stripped hashes differ; the stripped one is recorded.
