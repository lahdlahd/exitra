# EXITRA

**Exit liquidity for PREDICT pm-AMM markets: creators plan it, traders watch it, the chain enforces it.**

Live app (devnet; mainnet read-only): **https://exitra-lahds-projects.vercel.app** · Solana Perps and Prediction Markets Hackathon, Dec 2026 · all work built during the hackathon.

## 1. The real user and the problem

On PREDICT's pm-AMM, pool liquidity shrinks on a fixed schedule, `L_eff = L₀·√(T−t)`. A position that is cheap to exit
today costs more to exit tomorrow, even if nobody else trades, and an LP can withdraw at any time.

- **Market creators** (the most active pm-AMM users right now) don't know how much to seed so their traders can still
  get out near the close. Too little traps traders; too much leaves capital idle.
  EXITRA's **planner** answers: "With $2,056 seeded, a $100 position can exit at ≤10% loss until 6 h before close."
- **Traders** have nothing telling them *when* a position stops being exitable. EXITRA's **Exit Clock** shows the exit
  value now, the loss over the time left, and the crossing time, with "largest LP leaves" and "trade lands first" what-ifs.
- **Apps** on the pm-AMM can embed the same numbers (`@exitra/sdk`, `<ExitClock/>`, `<RiskBadge/>`).

What we found on real markets (**sample of 6 live devnet markets, 5 Dec**: the busiest live market of six active
creators, read-only reports): none could take a $100 position at ≤10% loss even at the time of reading. The most each
could take at ≤10% was $2.28 to $76.26 (**exact**). For five of them, the planner's top-up to keep $100 exitable at ≤10%
until 6 h before close was $1,442 to $6,337 (**scenario**); the sixth closed within 6 h. These are devnet markets and
may be thin on purpose; the point is that nobody could see it.

## 2. Judge path (60 seconds)

1. **Plan a market** (https://exitra-lahds-projects.vercel.app/plan?network=devnet): the defaults ($50, ≤10%, 6 h before close, 24 h market, price 0.5)
   give **$388.57**, which one devnet faucet claim (1,000 mUSDC) covers. Set the position to $100 and the length to 168 h → **$2,056.10**.
   Tick the price range 0.3–0.7 (at $100, 168 h): $4,862.85. The page explains the binding side.
2. **Risk report for our demo market** (https://exitra-lahds-projects.vercel.app/m/D4wNwC7QXvEgzNnJgmcwYqBRkTGBphqxGRh9e9aiq5bR?network=devnet&position=25&limit=0.1&window=6):
   seeded with the planner's $673.02 so $25 exits at ≤10% until 6 h before close (`LIVE_RUNS` #12; open until 17 Dec). Position sizes exitable at ≤5/10/20% now and at
   24 h / 6 h / 1 h before close, stamped with the slot. Paste any market address on the home page for the same report; mainnet markets work too,
   read-only (`?network=mainnet`).
3. **Exit Clock for a position** (https://exitra-lahds-projects.vercel.app/m/D4wNwC7QXvEgzNnJgmcwYqBRkTGBphqxGRh9e9aiq5bR/position?network=devnet&usd=25&limit=0.1): $25 stops being
   exitable at ≤10% 6 h before close, as planned; "largest LP leaves" shows how fast that moves.
4. **The chain refuses an unsafe trade**: a new trader at a 10% limit, next 1 h. The $300 buy was refused on chain with
   `ExitUnsafe` (1,455 bps > 1,000) and nothing moved:
   [`2iM6REbo…`](https://solscan.io/tx/2iM6REboU3B7KcMnUuBpoqve2C7i4fi7nruisHb8syucVZbWZMF22jrBycAxEzhmU3cBax2g26xQ6X7HT1Vvy3my?cluster=devnet);
   the $50 buy passed (584 bps):
   [`4GhzohvX…`](https://solscan.io/tx/4GhzohvXfyYgY4Q6KbTF7d2FvsbffG1zxz5weQQ3Bp353n97cXooaGCPaQizkd1ysNUBQA4wPGjQwQ8qk7Rw4bG4?cluster=devnet)
   (`docs/LIVE_RUNS.md` #10).
5. **A prediction checked against the chain**: the planner sized a market so $50 exits at 10% at 6 h before close; the
   chain-exact sell at 6 h before close lost **9.99981%**, computed after the fact from the unchanged market state (no
   trades in between) (`LIVE_RUNS` #6). In the 24 h live run, all 4 simulated sells taken
   (24 h to 6.8 h before close) matched the clock's seed-time prediction to **0 raw units** (`LIVE_RUNS` #11).
6. **Evidence** (https://exitra-lahds-projects.vercel.app/stats): usage from the chain, in tiers, never added together.

## 3. Why Solana

- The pm-AMM is Solana-native and its state is readable: EXITRA decodes the market and LP accounts directly and runs
  PREDICT's own maths on them, so "exact" means exact (`docs/VERIFY.md`).
- Atomic transactions make **trade + guard one unit**: `[swap, assert_exit_safe]` either lands safe or reverts whole.
- `simulateTransaction` lets anyone check a quote against the real program without signing: the live run's checkpoints
  (`scripts/live-run-24h.ts check`) use only a public key and ran unattended in CI during the 24 h live run.

## 4. Quality of execution

| Check | Result |
|---|---|
| Engine sell quote vs devnet `simulateTransaction` (M1 gate) | **30/30 exact**, 0 raw units, 5 live markets (`docs/VERIFY.md` §1); recheck after the toolchain upgrade 12/12 (§1b) |
| Engine vs PREDICT's Rust maths, compiled | 2,880 cases: 2,376 exact (0 raw units), 504 refused by both (`packages/engine/test/chain-harness.test.ts`) |
| Engine vs the reference oracle and PREDICT's test vectors | `npm run reference`; `packages/engine/test` |
| JS tests | `npm test`: engine 77, sdk 17, widget 7, web 8 (all passing, 7 Dec) |
| Guard program tests | `RUSTUP_TOOLCHAIN=1.98.1 anchor build` then `cargo +1.98.1 test -p exitra_guard`: 23 (one failing test per check; rounding against the user on 480 cases) |
| App preview vs guard program | 0 bp apart on 480 test cases and on every live guarded transaction compared (`LIVE_RUNS` #8–#10) |
| "X% of liquidity withdraws" what-if vs a real LP withdrawal (50%) | resulting pool state matches; the sell afterwards 0 raw units apart (`LIVE_RUNS` #13) |
| Real-browser E2E on the deployed app (Playwright, burner): plan → create → guarded buy refused → guarded buy lands → Exit Clock | pass (`LIVE_RUNS` #14; `scripts/e2e-browser.ts`) |
| Live runs on devnet, each with transaction links | `docs/LIVE_RUNS.md` (17 entries) |
| Secrets | `scripts/secret-scan.mjs` runs before every commit |

### Evidence tiers (honest counts, devnet snapshot 8 Dec 12:05 UTC)

| Tier | Counts as | Others | Invited testers (shown apart) | Unattributed (shown apart) | Our own tests (not counted) |
|---|---|---|---|---|---|
| 1. Creator usage (main metric) | seeded a market with the planner's suggestion (memo + matching deposit, found on chain) | **0** | 8 wallets | 3 wallets | 7 wallets |
| 2. Trader usage | wallets that invoked the guard or swapped through the app (memo `exitra:v1`) | **0** | 2 wallets | 1 wallet | 8 wallets |
| 3. Integrations | another team's live app shows EXITRA (public link) | **0** | — | — | — |
| 4. Feedback | quotes, with permission, named or anonymous (`docs/USERS.md`) | **2** | 2 comments (not counted) | — | — |
| 5. Simulations | predictions checked against real devnet transactions | — | — | — | 17 runs |

**0 outside creators, 0 outside traders.** Eight invited testers each created a devnet market with the planner's exact
seed, and two of them also traded through the guarded Trade panel; they are labelled "invited tester", listed in
`docs/USERS.md`, and kept out of the headline. Three more wallets are not ours and not invited, but their origin is unknown
(perhaps shared by a tester, or from Lahd's X post): 3 created markets and 1 of them also traded; they are shown apart as
"unattributed". "Ours" includes the team (Lahd and his research partner) and our test burners.
The two tier-4 entries are feedback from Polymarket traders, not usage.
Outreach: we messaged PREDICT's maintainer and prediction-market traders privately; two traders replied with
permissioned feedback (tier 4); no hackathon team has replied yet. Exit Clock views are not counted (the app stores
nothing about visitors). Live counts: https://exitra-lahds-projects.vercel.app/stats (regenerate with `npx tsx scripts/stats.ts`).

## 5. Use it from your app

`@exitra/sdk`: `fetchMarket`, `planSeed` / `planTopUp`, `quoteSell` (exact), `exitClock`, `riskReport`,
`buildGuardedSwap`, `previewGuard`. `@exitra/widget`: `<ExitClock/>`, `<RiskBadge/>`. Ten lines: `docs/INTEGRATE.md`.

## 6. Layout and running it

```
packages/engine/      maths: decode Market/LpPosition, chain-exact quotes, haircut, exit clock, planner
packages/sdk/         @exitra/sdk (wraps the engine for apps)
packages/widget/      <ExitClock/>, <RiskBadge/>
programs/exitra_guard Anchor guard program (devnet)
apps/web/             Next.js app: /plan, /m/<market>, /m/<market>/position, /stats, /api/report/<market>
scripts/              verify-quotes, seed-market, live-run-24h, stats, secret-scan
reference/            exitra_reference.py (test oracle), chain-harness
docs/                 VERIFY, LIVE_RUNS, INTEGRATE, USERS, TOOLCHAIN, GUARD_REVIEW, BRIEF_AMENDMENTS, DEMO_SCRIPT
```

```sh
npm ci
npm test                                  # engine, sdk, widget, web
npm run dev --prefix apps/web             # http://localhost:3000 (devnet by default)
pip install scipy && npm run reference    # reference oracle: expect "0 failure(s)"
```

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
- **Unaudited.** So is the PREDICT pm-AMM it reads.

**Mainnet: not deployed.** Guard verified on devnet; not deployed to mainnet because no funded mainnet markets exist yet (checked 6 Dec). Every A1 gate passed, but neither live mainnet market held any
liquidity, so there was nothing a guarded trade could run on. Decision, gate results and the 2.577 SOL cost quote:
`docs/BRIEF_AMENDMENTS.md` (A1 outcome).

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

Tests: `RUSTUP_TOOLCHAIN=1.98.1 anchor build`, then `cargo +1.98.1 test -p exitra_guard` (the tests load the built `.so`; 23: one failing test per check, policy bounds, accept/refuse,
compute budget, and rounding against the user on 480 cases from the chain-exact engine).

## Disclosed limits

- **Every "until X before close" is a scenario**: no LP withdrawals, no other trades, price unchanged. Each page lists
  the assumptions; only "now" figures are exact, and only for the slot they are stamped with.
- **Devnet.** Mainnet is read-only in the app. Guard verified on devnet; not deployed to mainnet because no funded mainnet markets exist yet (checked 6 Dec).
  A mainnet market with an empty pool gets a report that says "No liquidity: nothing can be exited."
- **Unaudited**: the guard (internal review only, `docs/GUARD_REVIEW.md`) and the PREDICT pm-AMM it reads.
- The burner wallet is for devnet only and is refused on mainnet in code; its 0.05 SOL sponsor grant is once per burner.
- PREDICT itself: unaudited, a single-key upgrade authority, and markets resolved manually by their creator.

## Open-source components

- `reference/predict_test_vectors.json` is copied from [sparkfun-labs/pm-amm](https://github.com/sparkfun-labs/pm-amm) (`oracle/test_vectors.json`), MIT License, Copyright (c) 2026 MattDgn.
- `programs/exitra_guard/src/pm_math.rs` and `src/lut.rs` are copied from the same repository
  (`anchor/programs/pm_amm/src/`), MIT License, Copyright (c) 2026 MattDgn, so the guard runs the pm-AMM's own maths.
  Only the error type is changed and the test module is left out.
- The PREDICT SDK (`@pm-amm/sdk`, MIT) is used as a dependency.

## Built with Claude

EXITRA is built by Lahd with [Claude Code](https://claude.com/claude-code) (Anthropic) as the coding assistant; commits
it helped write carry a `Co-Authored-By: Claude` line. Claude helps write the code and the docs; it decides nothing at
runtime. Every number and every safety check comes from deterministic code, checked by tests and by real devnet
transactions (`docs/LIVE_RUNS.md`).
