# Demo video script, v4 (new UI, under 3 min)

8 Dec 2026 (narration approved by Lahd, with his two additions), for the redesigned app on PRODUCTION (`40d78f4`): https://exitra-lahds-projects.vercel.app.
Recorded in the v1 style: every scene fills the 1920×1080 frame, no zooms or pans, bold labels, TTS voice-over.
Real devnet transactions only; every figure on screen keeps its **exact** / **scenario** label.

Figures in {braces} are read from the recording itself (the live quote, the guard's result, the clock's crossing time,
the `/stats` snapshot at recording time) and written into the voice-over after recording, so the voice matches the screen.

| Time (target) | Screen | Voice-over |
|---|---|---|
| 0:00–0:14 | Landing page `/`: headline "Can a trader still get out?" and the explanation paragraph | "On PREDICT's pm-AMM, pool liquidity shrinks on a fixed schedule. A position that's cheap to exit today costs more tomorrow, even if nobody else trades. So: can a trader still get out?" |
| 0:14–0:26 | Click "How It Works": the three step cards | "EXITRA answers that from the chain, in three steps: plan the liquidity, create the market on devnet, then trade and watch the clock." |
| 0:26–0:38 | Click "Open the App": Home with the sidebar, Devnet and the wallet top right, demo markets (exact) | "Inside the app, every feature is in the sidebar. Home lists real demo markets, read live from devnet." |
| 0:38–1:00 | Liquidity Planner, defaults: $50, ≤10%, 6 h, 24 h, seed price 0.5 → **$388.57** (scenario); point at the recommendation card | "A creator wants a fifty-dollar position to exit at ten percent loss or less until six hours before close, on a twenty-four-hour market. The planner's answer: seed three hundred eighty-eight dollars fifty-seven. It's a scenario, with its assumptions stated: no withdrawals, that position the only exit, the two percent fee included." |
| 1:00–1:15 | Devnet burner already connected (funded before recording); "Create market with this seed" → "Created and seeded" with the transaction link and the plan memo | "With a devnet test wallet, one click creates the market, deposits that seed and records the plan on chain, next to the deposit." |
| 1:15–1:50 | "Trade on it →" lands on the Trade panel; "Guard this trade on chain" on, limit 10%, next 1 h. Buy $200 → preview fails → **Refused by the guard**, balances unchanged. Buy $40 → preview passes → **Confirmed on devnet** | "Trade on it opens the Trade panel. With the guard on, a program checks in the same transaction that the position could still exit at ten percent for the next hour. Two hundred dollars: {X} percent. The guard refuses it, and nothing moves. Forty dollars: {Y} percent. It lands on devnet." |
| 1:50–2:10 | Exit Clock of that position: value now and sell-now (exact), the crossing line (scenario), chart and what-ifs | "The Exit Clock reads that position from the chain: what it's worth and what selling pays right now, exact. And when its exit loss crosses ten percent, as a scenario: {crossing}. What-ifs show what happens if liquidity leaves first." |
| 2:10–2:25 | Check a Market: "How to read the numbers", EXACT and SCENARIO cards; paste the new market's address → Risk report | "Check a Market takes any market address. Exact means computed from chain state with the program's own maths. Scenario means a projection, with its assumption always stated. Exact quotes were verified against live devnet sells: thirty out of thirty, to the raw unit." |
| 2:25–2:42 | Risk report of the new market: price, pool, time to close (exact); targets met or not; largest exitable position table | "The risk report shows whether common targets hold, and the largest position that can exit at five, ten or twenty percent loss, now and as the close approaches. Any app can fetch the same report from our API." |
| 2:42–2:58 | Evidence `/stats`: the five tiles | "Usage is counted from the chain, tier by tier. {Evidence line, from /stats at recording time.} Our own tests never count. EXITRA: plan it, watch it, enforce it." |

Evidence line as of the 8 Dec 12:05 UTC snapshot (replace with the live figures at recording time): "Zero outside
creators and traders so far. Eight invited testers created markets, and two of them traded. Three wallets of unknown
origin are shown apart, and not counted."

**Before recording**

- Refresh `/stats` (`npx tsx scripts/stats.ts`, commit, redeploy) so the tiles match the evidence line.
- Recording burner `89pjAGTo…` (ours, listed in `scripts/stats.ts`): 0.08 SOL and its mUSDC account from the dev wallet
  ([`5vyPT6Rd…`](https://solscan.io/tx/5vyPT6RdfK121BQPxSUm76LESoyNxwFZUKT33M1KAk5V2o7AAS51m6RJ3tjsTMCCsyvp5Wg7XCgt7PAB7cWGgPXz?cluster=devnet)), 434 mUSDC from Lahd's Phantom (seed $388.57 + the $40 buy). The funding is not shown.
- Don't show a wallet's secret or the burner export, or any browser chrome (tabs, bookmarks).

**Earlier cuts:** v1/v3 (7 Dec) used the old UI; their script is in this file's git history (commit `4d35f55` and before).
