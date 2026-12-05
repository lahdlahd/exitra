# INTEGRATE

Add EXITRA to an app on PREDICT pm-AMM markets (devnet; mainnet reads work, the guard is devnet-only):

1. **Badge, no code:** link `https://exitra-lahds-projects.vercel.app/m/<market>?network=devnet`, or render `<RiskBadge market="<market>"/>` from `@exitra/widget` (one line: the most that can exit at ≤10% now, and whether $100 holds until 6 h before close).
2. **Position clock:** `<ExitClock market="<market>" side="yes" tokensRaw="94355982" limit={0.1}/>` reads the chain and shows when the position stops being exitable.
3. **Numbers in your own UI:** `const s = await fetchMarket(connection, market)` then `quoteSell(s, "yes", tokensRaw)` (exact, raw units), `exitClock(s, {...})`, `riskReport(s)`, `planSeed({...})` / `planTopUp(s, {...})` (scenario).
4. **Guarded trade:** `buildGuardedSwap({ user, market: s, swapIx, limitBps: 1000, windowSecs: 3600 })` wraps your PREDICT swap as `[set_policy, swap, assert_exit_safe, memo]`. Send them in one transaction with ~1.4M compute units; if the position would lose more than the limit to exit within the window, the transaction reverts (`ExitUnsafe`, 6010). Check first with `previewGuard(...)`.
5. **Rules that keep the numbers honest:** use the chain clock from `fetchMarket` (not `Date.now()`); show **exact** figures as exact and the clock's curve as **scenario** (no LP withdrawals, no other trades, same price).
6. Source and tests: `packages/sdk`, `packages/widget` (`npm test`). Questions or a free report for your market: ask Lahd.

## Live integrations (evidence)

Each entry needs a public link to another team's live app showing EXITRA, and a screenshot. An integration is not a user.

None yet.
