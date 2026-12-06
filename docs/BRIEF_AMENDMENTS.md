# Brief amendments (approved by Lahd)

The build brief v2 stays the source of truth; these amendments override it where they conflict.

## A1 — Mainnet plan (approved 3 Dec 2026, 22:52 Lagos)

Supersedes brief §2 "Devnet only" for the items below. Milestone order is unchanged: M1 first, then this is folded in.

1. **Read-only on mainnet (no gate).** Planner, Exit Clock and Risk Report support mainnet pm-AMM markets (program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) as soon as they work on devnet.
   - Network is a config switch: `devnet` | `mainnet`.
   - Mainnet runs in read-only mode (no transaction building or signing).
   - Mainnet RPC comes from env, never hard-coded.
2. **Guard on mainnet only if ALL gates pass by Mon 7 Dec, 12:00 Lagos:**
   - M1 passed (sell quote matches live devnet `simulateTransaction`).
   - All guard tests green, including rounding-against-the-user tests.
   - Clean devnet live runs: guarded trades accepted and refused as predicted.
   - Security review of the guard: owner, discriminator, mint and signer checks.
   - Lahd approves the deploy cost; exact SOL quoted before deploying.
   - *(added 4 Dec, Lahd)* Mainnet still executes sBPF v3: re-check feature `5cC3foj77CWun58pC51ebHFUWavHWKarWyR5UUik7dnC`
     is active on mainnet-beta (it was on 4 Dec, since epoch 993). If not, a v2 build is needed and the hash rule below
     cannot hold; stop and ask Lahd. See `docs/TOOLCHAIN.md`.
   - *(added 4 Dec, Lahd)* **Same binary as devnet.** Mainnet gets exactly the `.so` deployed and tested on devnet,
     same sha256 (recorded in `docs/LIVE_RUNS.md`, devnet guard deploy). Take the bytes from
     `solana program dump -u devnet <program id>` and check `sha256sum` against the record before deploying; never
     a fresh rebuild. Because `declare_id!` is compiled in, this also means the same program ID, so the program keypair
     (`target/deploy/exitra_guard-keypair.json`, gitignored, never read or printed) must be kept until then.
   - *(added 4 Dec; updated after the F1 upgrade)* **Devnet record to match** (LIVE_RUNS #9): program `5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ`,
     program hash (sha256, trailing zeros stripped) `7b9de3475121d5206999aef90947d1316fc5621017f454c23673e5452aa61315`,
     devnet upgrade authority `5YjxftdoL62ZqK3DgdwNZizgDeGkY3WacQQxdtCJYZBY` (dev wallet), toolchain solana-cli 4.4.2 /
     cargo-build-sbf 4.5.0 / platform-tools v1.57 / anchor 1.2.2. Monday: dump from devnet, compute the stripped hash
     with the command in `docs/TOOLCHAIN.md`, and deploy only if it equals this value. Status on 4 Dec: guard tests
     green (23/23), devnet live runs clean (accepted + refused as predicted), security review done
     (internal, `docs/GUARD_REVIEW.md`: no finding lets a third party take funds or pass a check; F1/F2 open for
     Lahd); Lahd's cost approval still open.
   - *(added 4 Dec, Lahd; review F2)* PREDICT unchanged: its mainnet program hash (stripped sha256) is
     still `dab7aee15bab85789f0dadafb1a477629c81f4af71f58f32080c2ecdbef8b835` (same as devnet on 4 Dec). If PREDICT
     was upgraded, stop: the guard's copied maths may no longer match.
   - *(added 4 Dec, Lahd)* **Upgrade authority = Lahd's own wallet** on mainnet (not the devnet dev key), stated in
     the README with the program ID and the hash.
3. **On mainnet:** only tiny trades ($1–5 USDC) from Lahd's own wallet. Keep the upgrade key and disclose it. README states that EXITRA and the pm-AMM are unaudited.
4. **Fallback:** if any gate fails by Monday noon, submit with read-only mainnet plus the guard working on devnet.

## A1 outcome — guard not deployed to mainnet; fallback taken (decided by Lahd, 6 Dec 2026, ~22:30 Lagos)

**Decision.** Skip the mainnet guard deploy and take A1 item 4's fallback: read-only mainnet, plus the guard working
on devnet. **Reason:** no funded mainnet market exists, so no guarded trade ($1–5, item 3) could run on mainnet.
Every gate passed, so this is a choice, not a failed gate. README wording: "Guard verified on devnet; not deployed to
mainnet because no funded mainnet markets exist yet (checked 6 Dec)."

**Read-only dry run, 6 Dec 2026, ~22:15 Lagos** (public mainnet RPC, slot 478,329,380, epoch 1107; no transactions):

| Gate | Result |
|---|---|
| Live mainnet PREDICT markets | 19 market accounts: 15 resolved, 2 past their end time and unresolved, **2 live, both with zero liquidity** (L0 = 0, no LP shares, both reserves 0; real USDC collateral; 2 different creators). `6yi6kU8T…` "SOL -5% by Dec 11 16:00 UTC" (vault 10 USDC) and `DozPPyVJ…` "Wagenn private canary market" (vault 0.000005 USDC). |
| F2: PREDICT unchanged | Mainnet program hash (stripped sha256) `dab7aee15bab85789f0dadafb1a477629c81f4af71f58f32080c2ecdbef8b835`, same as devnet; last deployed at slot 457,158,853. **Pass** |
| sBPF v3 on mainnet | `5cC3foj77CWun58pC51ebHFUWavHWKarWyR5UUik7dnC` active since epoch 993 (slot 428,976,000). SIMD-0500 (`B8JJXCy5…`) still inactive on mainnet. **Pass** |
| Same binary | `solana program dump -u devnet` of the guard → stripped hash `7b9de3475121d5206999aef90947d1316fc5621017f454c23673e5452aa61315`, equal to the record and to the local build (506,368 bytes, e_flags 3). **Pass** |
| Program ID free on mainnet | `5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ`: account not found on mainnet. **Pass** |
| Tests, live runs, review | 23/23; `LIVE_RUNS` #9–#10; `docs/GUARD_REVIEW.md`. **Pass** |
| Cost approval | Quoted below; not needed after the decision. |

**Cost quote (not spent).** Rent from mainnet `getMinimumBalanceForRentExemption`, 6 Dec:

| Item | SOL | |
|---|---|---|
| Program data account (45 + 506,368 bytes) | 2.573228280 (exact) | locked while the program exists; recoverable only by `solana program close`, which retires the ID |
| Program account (36 bytes) | 0.000833120 (exact) | locked, as above |
| Upload buffer (37 + 506,368 bytes) | 2.573187640 (exact) | refunded within the deploy (drained to the payer, who then funds the program data) |
| Transaction fees | ≈ 0.003 (scenario: ≈ 510 write transactions at 5,000 lamports; median loader priority fee 0 over the last 150 slots) | spent |
| **Total** | **≈ 2.577 SOL** (2.574061400 locked + ≈ 0.003 fees); the wallet would need ≈ 2.6 SOL at the peak | |

**Also found and fixed in the dry run:** the report API returned `{"error":"internal"}` for both empty mainnet markets
(no price in an empty pool). It now returns a report saying "No liquidity: nothing can be exited." (engine and widget
tests added).

**To reverse this decision:** a funded mainnet market and Lahd's approval of a fresh cost quote. Before deploying,
repeat the dry run, since PREDICT's hash and the rent can change.
