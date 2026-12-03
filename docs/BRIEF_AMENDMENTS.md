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
3. **On mainnet:** only tiny trades ($1–5 USDC) from Lahd's own wallet. Keep the upgrade key and disclose it. README states that EXITRA and the pm-AMM are unaudited.
4. **Fallback:** if any gate fails by Monday noon, submit with read-only mainnet plus the guard working on devnet.
