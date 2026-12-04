# EXITRA — instructions for Claude Code

Exit liquidity for PREDICT pm-AMM markets: creators plan it, traders watch it, the chain enforces it.
Solana Perps and Prediction Markets Hackathon. **Deadline Tue 8 Dec 2026, 22:00 Lagos (UTC+1); internal target 18:00.**
Owner: Lahd (call him Lahd). His research partner does interviews only and owns no code.

## Source of truth
- Build brief v2: kept OUTSIDE this repo at `~/exitra-private/EXITRA_Build_Brief.md` (it names another team; never commit it). Read it fully before scope work.
- Approved amendments: `docs/BRIEF_AMENDMENTS.md` (A1: read-only mainnet; guard on mainnet only behind gates).
- Scope or architecture changes need Lahd's explicit approval.

## Ground rules (from the brief)
- Devnet for anything that signs. Mainnet is read-only in the app; mainnet trades only per A1 ($1–5, Lahd's wallet, Lahd signs).
- Never read, print, copy or commit a keypair, seed phrase, API key or `.env*` file. The devnet key lives at `~/.config/solana/exitra-dev.json`; scripts load it themselves.
- Ask Lahd first before: spending money, making the repo public, contacting other teams, opening a PR to another org, posting on X, submitting, or deploying a program to mainnet.
- Deterministic code owns every number and safety decision. Label every figure **exact** (chain state) or **scenario** (assumption stated). Never claim what a test or real transaction hasn't shown.
- Evidence tiers (brief §8) are never blended; an integration is not a user.
- Commit as `lahd <joeladeleye5@gmail.com>`. Run `node scripts/secret-scan.mjs && git commit …` (chain with `&&` so a finding blocks the commit).
- After each milestone report: files changed, tests run with real output, unresolved risks, next smallest step. At the start of each session: time left to the deadline and the current milestone.
- If ahead, propose additions; if behind, follow the brief's cut order (guard → widget → burner wallet → scenario polish) and say so at once.

## Status (4 Dec 2026, morning)
- M0 ✅ toolchain (Solana 3.1.10, Anchor 1.1.2, Node 24). M1 ✅ 30/30 sells exact vs devnet (`docs/VERIFY.md`). M2 ✅ planner → seeded market (memo) → report "Met" (`docs/LIVE_RUNS.md` #1).
- **Next: M3** — Exit Clock UI + scenarios (largest LP leaves, X% withdraws, trade of size S first), Phantom + burner wallet, deploy to Vercel, guard program `programs/exitra_guard` (first to cut).
- Pending: Helius free-tier mainnet RPC → `apps/web/.env.local` as `SOLANA_RPC_URL_MAINNET` (Lahd types it; never echo it).
- Timed: ~2026-12-04 17:49 Lagos, 6 h before test market `FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it` closes: simulate a $50 sell, record actual loss vs the 10% prediction in `LIVE_RUNS.md`.

## Layout and commands
- `packages/engine` — maths. `exact.ts` mirrors `reference/exitra_reference.py`; `chain.ts` is a line-by-line port of PREDICT's on-chain maths (accrual uses an approximate erf, so live quotes MUST use `chain.ts`); `report.ts` planner/report. Imports use `.ts` extensions (Turbopack needs it).
- `apps/web` — Next.js 16: `/plan`, `/m/<market>`, `/api/report/<market>`, network switch (mainnet read-only, RPC from env only).
- `scripts/verify-quotes.ts` (M1 gate), `scripts/seed-market.ts` (planner seed + Memo record). PREDICT SDK must be loaded with `require` (see `scripts/lib/devnet.ts`).
- `reference/chain-harness` — compiles PREDICT's Rust maths to produce fixtures (`setup.sh <pm-amm path>`).
- `npm test` (60 tests) · `npm run dev --prefix apps/web` · `npx tsx scripts/verify-quotes.ts` · `npx tsx scripts/seed-market.ts --dry …`
- npm: install into a workspace by PATH (`--workspace=apps/web`); `--workspace=<name>` silently does nothing. If `package-lock.json` shows modified after `npm install`, `git restore package-lock.json` before pulling.

## Facts to rely on (verified)
- Program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet = mainnet). Market account 443 bytes (429 + 14 padding); I80F48 = bits / 2^48; reserves in raw 6-decimal units; z uses L_eff at `last_accrual_ts`.
- Devnet mUSDC mint `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`; faucet `POST https://pm-amm-devnet.vercel.app/api/faucet {"wallet": "<addr>"}` (1,000 per wallet per hour).
- Swap fee 2% on the USDC leg, floored on raw units; output truncated to u64.
