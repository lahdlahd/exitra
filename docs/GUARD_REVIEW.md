# exitra_guard — security review (A1 gate)

**What this is:** an internal review by the people who wrote the guard (Lahd with Claude Code), done on 4 Dec 2026.
**It is not an independent audit.** The guard and the PREDICT pm-AMM are both unaudited.

**Scope:** `programs/exitra_guard/src/lib.rs`, `src/math.rs`, and how they call the copied `src/pm_math.rs` / `src/lut.rs`.
**Binary reviewed:** the devnet deployment `5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ`, program hash
`7b9de3475121d5206999aef90947d1316fc5621017f454c23673e5452aa61315` (LIVE_RUNS #9). This is the upgrade that fixes F1. The source at commit
`a99fa83` rebuilds to the identical bytes. (The first deploy, `8fbd4b95…`, was reviewed first; its F1 is fixed below.)

## 1. The A1 checks: owner, discriminator, mint, signer

| Check | Code | Failing test (tests/guard.rs) | Live evidence |
|---|---|---|---|
| Market owned by PREDICT `GV1FMGHR…` | `lib.rs:76` | `refuses_market_with_wrong_owner` → `MarketOwnerMismatch` | live market accepted (#7, #9) |
| Market size = 443 | `lib.rs:78` | `refuses_wrong_size` → `NotAMarket` | |
| Market discriminator = sha256("account:Market")[0..8] | `lib.rs:79` | `refuses_wrong_discriminator` → `NotAMarket` | constant re-derived: `[219,190,213,55,0,227,198,154]` ✓ |
| Market not resolved | `lib.rs:80` | (not separately tested) | |
| Token accounts owned by the SPL Token program | `read_token` | `refuses_account_not_owned_by_token_program` → `NotATokenAccount` | |
| Token mint = the market's YES / NO mint | `read_token` | `refuses_token_account_with_wrong_mint` → `MintMismatch` | |
| Token account owner = the signer | `read_token` | `refuses_token_account_owned_by_someone_else` → `TokenOwnerMismatch` | |
| Token accounts are the signer's ATAs for the market's YES / NO mints | `lib.rs:100-101` | `refuses_token_account_that_is_not_the_users_ata` → `NotTheUsersAta` | live runs use the ATAs (#9) |
| A PREDICT instruction on **this** market comes before the check | `check_instruction_order`, `lib.rs:97` | `refuses_without_a_pm_amm_instruction_before`, `refuses_when_the_pm_amm_instruction_is_on_another_market` → `NoPmAmmBeforeCheck` | |
| No PREDICT instruction on this market after the check | same | `refuses_a_pm_amm_instruction_after_the_check` (both orders) → `PmAmmAfterCheck` | |
| User signs | `Signer<'info>` | `refuses_without_user_signature` → Anchor 3010 | |
| Policy belongs to the signer (PDA seeds `["policy", user]`) | account constraint | `refuses_another_users_policy` → Anchor 2006 | |
| Window must end before the close | `math::at_window`, `lib.rs:137` | `refuses_window_past_expiry`, `window_past_expiry_even_with_no_position` | |
| Over the limit → refuse, whole tx reverts | `lib.rs:129-131` | `refuses_exit_unsafe` | refused swap on chain, balances unchanged (#10 at a 10% limit; #7, #9) |
| Policy bounds 201–5000 bps, ≤ 7 days | `set_policy` | `policy_bounds_are_enforced` | |

**Byte offsets.** The program tests build market accounts with the same offsets the guard reads, so they cannot catch
a wrong offset. `scripts/guard-review-checks.ts` reads 4 real devnet markets and checks the guard's offsets against the
engine decoder (verified on live data in M1): **all 10 fields agree on all 4 markets.**

**Maths.** Rounding against the user is tested on 480 cases. The guard is never below what the chain would charge,
nor below the continuous reference, and at most 3.01 bps above the chain (`tests/math.rs`). On the accepted live
transaction, the program's logged numbers (output at window 95,853,339, mark 109,154,086, 1,221 bps) are reproduced
exactly by the app's `clock.guardCheck` from chain state: **0 raw units, 0 bps apart.**

## 2. Other things checked

- **No CPI, no writes during the check.** `assert_exit_safe` only reads accounts and the Clock sysvar. `set_policy`
  writes only the signer's own PDA (`init_if_needed`: only the owner can re-set it, because the seeds bind it to the signer).
- **Instructions exposed:** `set_policy` and `assert_exit_safe` only (IDL), and no Anchor IDL-management handlers in
  the binary.
- **Arithmetic:** the release profile has `overflow-checks = true`. Every overflow or out-of-range conversion
  (`to_num::<u64>`, `u64` fee multiply, `i64` time subtraction) panics, which fails the transaction. So the guard
  **fails closed**: an unexpected value refuses the trade and never passes it. A sell the pm-AMM would refuse counts as
  an output of 0 (no exit).
- **Missing policy:** `Account<Policy>` fails if the PDA does not exist, so a guarded swap without a policy fails (fail-closed).
- **Clock:** `now` comes from the Clock sysvar. The window is `u32` → `i64`, with checked addition.
- **Lints:** `cargo clippy` on the guard's own files raises only cosmetic warnings (2 unused constants, doc indentation).
  The ~450 float-precision warnings come from the copied PREDICT tables.
- **PREDICT version:** the guard copies PREDICT's maths from source (`sparkfun-labs/pm-amm` commit `d5b407b6`). On
  4 Dec, PREDICT's program hash (stripped sha256) was the **same on devnet and mainnet**:
  `dab7aee15bab85789f0dadafb1a477629c81f4af71f58f32080c2ecdbef8b835` (devnet slot 511,269,300; mainnet slot 457,158,853).

## 3. Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| F1 | Medium (design) | In the first deploy, the guard checked only the token accounts and the market **passed to it**: it did not require the ATA addresses, and it did not check that the market was the one the swap traded. A buggy client could check the wrong accounts and pass. | **Fixed** (Lahd's decision, 4 Dec): the program requires the signer's ATAs and the order `[PREDICT instruction on this market, …, assert_exit_safe]` with none after (instructions sysvar). 5 new failing tests; upgraded on devnet (LIVE_RUNS #9). Remaining limit: tokens held outside the ATAs are not counted (README). |
| F2 | Medium (dependency) | PREDICT has a single-key upgrade authority (devnet `ETGKSFc7…`, mainnet `2TBg1fas…`). An upgrade that changes the fee or the maths but not the account size would leave the guard computing a different sell than the chain. | A1 gate (approved by Lahd, 4 Dec): on Monday, confirm PREDICT's mainnet program hash is still `dab7aee1…`; if not, stop. |
| F3 | Low | It measures the loss to **exit at the window vs the current mark**, not profit and loss vs what you paid. A position bought at a bad price passes if it can be exited cheaply. | By design (brief §6.4); README explains the limits. |
| F4 | Low | Reverts when the window reaches the close even if you hold nothing, so a stale policy blocks all guarded swaps in a market's last hours. | By design (the policy cannot be honoured); the error says so. |
| F5 | Info | No instruction to close the policy PDA, so its rent (~0.0013 SOL) stays locked. | Accept for the hackathon. |
| F6 | Info | Dead code: `sqrt_fixed`, `mul_q48`, `xy_from_u_fast`, `Z_CLAMP_*` in `math.rs`. Left in on purpose so the source still rebuilds to the recorded hash. | Remove at the next redeploy. |
| F7 | Info | Frozen-account state is not checked. Irrelevant, because a frozen balance is still exposed. | None needed. |
| F8 | Info | Upgrade authority is a single key: devnet = the dev key; mainnet = Lahd's own wallet (A1), disclosed in the README. | Disclosed. |

No finding lets a third party take funds, pass someone else's check, or make a refused check pass. F1 is fixed; F2 is an A1 gate.

## 4. What this review does not cover

- The PREDICT pm-AMM itself (unaudited, single-key upgradeable, markets resolved manually).
- Transactions that do not include the guard, and anything that happens after a guarded transaction (later withdrawals
  or trades).
- A formal audit, fuzzing, or a review by anyone outside the team.

Re-run the evidence: `cargo +1.98.1 test -p exitra_guard` (23 tests) · `npx tsx scripts/guard-review-checks.ts` · `npx tsx scripts/guard-live.ts --market <devnet market>`.
