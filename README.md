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

## Open-source components

- `reference/predict_test_vectors.json` is copied from [sparkfun-labs/pm-amm](https://github.com/sparkfun-labs/pm-amm) (`oracle/test_vectors.json`), MIT License, Copyright (c) 2026 MattDgn.
- The PREDICT SDK (`@pm-amm/sdk`, MIT) is used as a dependency.

## Built with Claude

EXITRA is built by Lahd with [Claude Code](https://claude.com/claude-code) (Anthropic) as the coding assistant. Commits it helped write carry a `Co-Authored-By: Claude` line. Claude helps write the code; it decides nothing at runtime. Every number and safety check in the app comes from deterministic code, checked by tests and by real devnet transactions (`docs/LIVE_RUNS.md`).

## Disclosed limits of the underlying protocol

The PREDICT pm-AMM program is unaudited, has a single-key upgrade authority, and markets are resolved manually by their creator.
