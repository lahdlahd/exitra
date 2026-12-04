# EXITRA

**Exit liquidity for PREDICT pm-AMM markets: creators plan it, traders watch it, the chain enforces it.**

Entry for the Solana Perps and Prediction Markets Hackathon (Dec 2026). Devnet only.

> Work in progress. This README will answer the four judging questions (real user and problem, end-to-end demo, why Solana, quality of execution) once the demo exists. Nothing below is claimed until a test or a real transaction shows it.

## Layout

```
packages/engine/      pure TS maths: decode Market/LpPosition, sell/buy quotes, haircut, exit clock, planner
packages/sdk/         @exitra/sdk
packages/widget/      <ExitClock/>, <RiskBadge/>
programs/exitra_guard Anchor guard program (devnet)
apps/web/             Next.js app
scripts/              verify-quotes, seed-market, stats, secret-scan
reference/            exitra_reference.py: the engine's test oracle
docs/                 LIVE_RUNS, VERIFY, INTEGRATE, USERS, TOOLCHAIN
```

## Reference engine

```
pip install scipy
npm run reference
```

Expected: `0 failure(s)` and exit code 0.

## Guard program (devnet)

`exitra_guard` is opt-in self-protection for a trader, or for a bot or agent acting for one. Put its
`assert_exit_safe` instruction after a pm-AMM swap **in the same transaction**: `[swap, assert_exit_safe]`.
If the position you hold after the swap would lose more than your limit to exit `N` seconds from now,
the instruction fails and the whole transaction reverts, swap included. Nothing moves.

- `set_policy(max_exit_haircut_bps, min_exit_window_secs)` stores your limit in a PDA `["policy", you]`:
  201–5000 bps (the 2% fee alone is 200), window 0–7 days.
- `assert_exit_safe` checks the market (owner = PREDICT program, size, discriminator, not resolved) and your YES/NO
  token accounts (they must be your associated token accounts; SPL Token program, mint = the market's, owner = you,
  signer = you), and the transaction's shape (a PREDICT instruction on this market before it, none after). For each side you hold, it
  computes the sell at `now + window` with PREDICT's own accrual and swap maths. It rounds against you: the output
  is shaved by 2 raw units, the mark rounded up, the haircut rounded up plus 2 bps. It fails with
  `WindowPastExpiry` if the window reaches the close, or `ExitUnsafe{haircut_bps, limit_bps}` if over the limit,
  and logs the numbers either way.
- The app's trade panel runs the same check before you sign ("the same check the guard enforces"). On 480 test
  cases the app and the program agree to the basis point.

**Limits. Read these before relying on it.**

- The check reflects the market **at the end of your transaction**. A later LP withdrawal or trade can change
  your exit clock, and the guard cannot see the future.
- The haircut assumes no LP withdrawals, no other trades and an unchanged price until the window.
- It only protects transactions that include it. It is opt-in.
- It requires your associated token accounts (ATAs) for the market's YES and NO mints. Tokens you keep in any other
  account are not counted.
- It can't be used on its own: the same transaction must contain a PREDICT instruction on this market before it,
  and none after.
- **Unaudited.** So is the PREDICT pm-AMM it reads. Devnet only today. Mainnet only if every gate in
  `docs/BRIEF_AMENDMENTS.md` (A1) passes, and then only for tiny trades.

**Deployment (devnet)**

| | |
|---|---|
| Program ID | `5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ` |
| Program hash | `7b9de3475121d5206999aef90947d1316fc5621017f454c23673e5452aa61315` (sha256 of the program bytes with trailing zeros removed, same as `solana-verify get-program-hash`) |
| Upgrade authority | `5YjxftdoL62ZqK3DgdwNZizgDeGkY3WacQQxdtCJYZBY` (the project's devnet key, a single key) |
| Built with | solana-cli 4.4.2, cargo-build-sbf 4.5.0, platform-tools v1.57, Anchor 1.2.2; sBPF v3 (`docs/TOOLCHAIN.md`) |
| Evidence | a new trader at a 10% limit, next 1 h: a $300 buy refused (1,455 bps, on chain and in the app), a $50 buy accepted (584 bps): `docs/LIVE_RUNS.md` #10. Mechanism test at 2.01% / 50%: #9 (first deploy: #7, #8) |
| Review | internal (not an audit): `docs/GUARD_REVIEW.md` |

Check the deployed bytes yourself:

```sh
solana program dump -u devnet 5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ guard.so
python3 -c "import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],'rb').read().rstrip(b'\0')).hexdigest())" guard.so
```

Tests: `cargo +1.98.1 test -p exitra_guard` (23: one failing test per check, policy bounds, accept/refuse,
compute budget, and rounding against the user on 480 cases from the chain-exact engine).

## Open-source components

- `reference/predict_test_vectors.json` is copied from [sparkfun-labs/pm-amm](https://github.com/sparkfun-labs/pm-amm) (`oracle/test_vectors.json`), MIT License, Copyright (c) 2026 MattDgn.
- `programs/exitra_guard/src/pm_math.rs` and `src/lut.rs` are copied from the same repository
  (`anchor/programs/pm_amm/src/`), MIT License, Copyright (c) 2026 MattDgn, so the guard runs the pm-AMM's own maths.
  Only the error type is changed and the test module is left out.
- The PREDICT SDK (`@pm-amm/sdk`, MIT) is used as a dependency.

## Built with Claude

EXITRA is built by Lahd with [Claude Code](https://claude.com/claude-code) (Anthropic) as the coding assistant. Commits it helped write carry a `Co-Authored-By: Claude` line. Claude helps write the code; it decides nothing at runtime. Every number and safety check in the app comes from deterministic code, checked by tests and by real devnet transactions (`docs/LIVE_RUNS.md`).

## Disclosed limits of the underlying protocol

The PREDICT pm-AMM program is unaudited, has a single-key upgrade authority, and markets are resolved manually by their creator.
