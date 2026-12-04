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
