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

## Status (4 Dec 2026, night)
- M0 ✅ M1 ✅ (30/30, 3 Dec; post-upgrade recheck 12/12, `docs/VERIFY.md` §1b) M2 ✅ (`LIVE_RUNS` #1, follow-up #6).
- **M3 ✅ on devnet + public app** (https://exitra-lahds-projects.vercel.app, deploys via Vercel API, see memory): Exit Clock + what-ifs, Phantom + burner (devnet only, refused on mainnet in code), sponsor 0.05 SOL once per burner, swaps with 0.5% min_output, errors scrubbed of env values/URLs, trade panel check = the guard's check ("for at least the next N h") + opt-in "Guard this trade on chain" (`LIVE_RUNS` #2–#5, #8). Demo evidence: `LIVE_RUNS` #10 (new trader, 10% / next 1 h: $300 refused 1,455 bps, $50 accepted 584 bps; `scripts/guard-demo-pair.ts`).
- **Guard** `5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ` on devnet (authority = dev key; keypair backed up by Lahd). Deployed hash `7b9de347…` (F1 hardening: ATA + instruction order; 23/23 tests; `LIVE_RUNS` #9; first deploy `8fbd4b95…` in #7).
- Toolchain is now Agave 4.4.2 / Anchor 1.2.2 / platform-tools v1.57 (sBPF v3; devnet refuses v0–v2, SIMD-0500). Build `RUSTUP_TOOLCHAIN=1.98.1 anchor build`; test `cargo +1.98.1 test -p exitra_guard`; `docs/TOOLCHAIN.md`. Program source edits change the hash (line numbers are embedded): redeploy + re-record after any change.
- **A1 decided 6 Dec (Lahd): guard NOT deployed to mainnet; fallback = read-only mainnet + guard on devnet.** All gates passed (PREDICT mainnet hash `dab7aee1…` unchanged, sBPF v3 active, same-binary hash matches), but both live mainnet markets have zero liquidity. Cost quote 2.577 SOL, not spent. Record: `docs/BRIEF_AMENDMENTS.md` (A1 outcome). Empty pools now report "No liquidity: nothing can be exited."
- **M4 (5 Dec):** `/stats` live (tier 2 = guard invokers ∪ app swaps with memo `exitra:v1`; no storage for clock views, Lahd). 24 h live run `LIVE_RUNS` #11 finished: 4 checkpoints before the close, all 0 raw units; T−6/3/1 h missed (GitHub cron hours late, local backup died); workflow deleted. Tier 4: 2 feedback entries in `docs/USERS.md` (6 Dec, Polymarket traders, one anonymous; not users). Outreach: 6 drafts approved, Lahd sends; contact log kept outside the repo.
- **Overnight 5→6 Dec (not deployed):** `@exitra/sdk` + `@exitra/widget` (tests), `docs/INTEGRATE.md` (guide + evidence section that `stats.ts` counts), CORS on `/api/report`, README draft (four judging questions), `docs/DEMO_SCRIPT.md`. Next: Lahd's approvals (deploy, demo market), M5 (fresh-clone check, video).

## Layout and commands
- `packages/engine` — maths. `exact.ts` mirrors `reference/exitra_reference.py`; `chain.ts` is a line-by-line port of PREDICT's on-chain maths (accrual uses an approximate erf, so live quotes MUST use `chain.ts`); `report.ts` planner/report. Imports use `.ts` extensions (Turbopack needs it).
- `apps/web` — Next.js 16: `/plan`, `/m/<market>`, `/stats` (evidence tiers, renders `apps/web/data/stats.json`), `/api/report/<market>`, network switch (mainnet read-only, RPC from env only).
- `scripts/stats.ts` (read-only; rescans devnet into the `/stats` snapshot: commit + redeploy after running it), `scripts/verify-quotes.ts` (M1 gate), `scripts/seed-market.ts` (planner seed + Memo record). PREDICT SDK must be loaded with `require` (see `scripts/lib/devnet.ts`).
- `reference/chain-harness` — compiles PREDICT's Rust maths to produce fixtures (`setup.sh <pm-amm path>`).
- `npm test` (engine 77 + sdk 17 + widget 7 + web 8) · `npm run dev --prefix apps/web` · `npx tsx scripts/verify-quotes.ts` · `npx tsx scripts/seed-market.ts --dry …`
- npm: install into a workspace by PATH (`--workspace=apps/web`); `--workspace=<name>` silently does nothing. If `package-lock.json` shows modified after `npm install`, `git restore package-lock.json` before pulling.

## Facts to rely on (verified)
- Program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet = mainnet). Market account 443 bytes (429 + 14 padding); I80F48 = bits / 2^48; reserves in raw 6-decimal units; z uses L_eff at `last_accrual_ts`.
- Devnet mUSDC mint `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`; faucet `POST https://pm-amm-devnet.vercel.app/api/faucet {"wallet": "<addr>"}` (1,000 per wallet per hour).
- Swap fee 2% on the USDC leg, floored on raw units; output truncated to u64.
