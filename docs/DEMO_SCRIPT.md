# Demo video script (about 2 min 30 s)

Draft, 5 Dec. Follows brief §9 and uses only runs that happened (`docs/LIVE_RUNS.md`). Every figure on screen keeps its
**exact** / **scenario** label. Record on devnet. Any step that signs a real transaction (marked ⚠) needs Lahd's OK at
recording time; each has a fallback that shows the recorded transaction instead.

App: https://exitra-lahds-projects.vercel.app (devnet)

| Time | Screen | Voice-over (about 150 words a minute) |
|---|---|---|
| 0:00–0:15 | Home page, headline "Can a trader still get out?" | "On PREDICT's pm-AMM, liquidity shrinks on a schedule. A position that's cheap to exit today costs more tomorrow, even if nobody trades. EXITRA tells creators how much to seed, tells traders when they stop being able to exit, and lets the chain refuse a trade that would trap them." |
| 0:15–0:45 | `/plan`: $100, ≤10%, 6 h, 7-day (168 h), P 0.5 → **$2,056.10** (these were the defaults when the video was recorded; since 7 Dec the defaults are $50 and 24 h → $388.57, so set $100 and 168 h first) (scenario badge). Change the length to 24 h → **$777.14**. Tick range 0.3–0.7 at 7 days → **$4,862.85**. Point at "binding side". | "A creator wants a hundred-dollar position to exit at ten percent loss or less until six hours before close. On a seven-day market that takes two thousand and fifty-six dollars. On a one-day market, seven hundred seventy-seven. If the price could drift to thirty or seventy percent, the cheap side binds and the seed more than doubles. It's labelled scenario: no withdrawals, the position is the only exit." |
| 0:45–1:05 | ⚠ Live: "Create market with this seed" for a small plan, sign with the burner. **Fallback:** `LIVE_RUNS` #1: the seed transaction [`skyc6u7p…`](https://solscan.io/tx/skyc6u7pGB2Y7GWvnsXQ6iTZCPGnGEDUvSrkDXShVdb2S7ShBXb3xn2Md7K2K5QrWbQJAvPAHz9sjhbUYRugucz?cluster=devnet) on Solscan, zoom on the memo `exitra:plan:v1 … seed=388.57`; then its report: **target met, exitable until 6.00 h before close**. | "One click seeds the market and records the plan on chain, next to the deposit. That's how we count creators honestly. The report reads the market back from the chain: target met, exitable until six hours before close." |
| 1:05–1:35 | `/m/<market>/position?usd=100&limit=0.1`: Exit Clock chart, crossing time; click "largest LP leaves" → the crossing moves earlier. | "A trader opens a position. The clock shows what selling pays right now, exact from chain state, and when the loss crosses their limit. If the largest LP withdraws, the clock moves earlier. Every what-if is computed from real LP accounts." |
| 1:35–2:05 | Trade panel, "Guard this trade on chain", limit 10%, next 1 h. ⚠ Live: try $300 → refused before sending with ExitUnsafe; try $50 → lands. **Fallback:** `LIVE_RUNS` #10 on Solscan: $300 refused on chain [`2iM6REbo…`](https://solscan.io/tx/2iM6REboU3B7KcMnUuBpoqve2C7i4fi7nruisHb8syucVZbWZMF22jrBycAxEzhmU3cBax2g26xQ6X7HT1Vvy3my?cluster=devnet), log `ExitUnsafe{haircut_bps: 1455, limit_bps: 1000}`, balances 0 → 0; $50 accepted [`4GhzohvX…`](https://solscan.io/tx/4GhzohvXfyYgY4Q6KbTF7d2FvsbffG1zxz5weQQ3Bp353n97cXooaGCPaQizkd1ysNUBQA4wPGjQwQ8qk7Rw4bG4?cluster=devnet), 584 bps. | "Now an oversized trade. The guard program checks, in the same transaction, that the position could still exit at ten percent for the next hour. Three hundred dollars: fourteen and a half percent. The chain refuses it and nothing moves. Fifty dollars: under six percent. It goes through. The app's preview and the program agree to the basis point." |
| 2:05–2:20 | `docs/LIVE_RUNS.md` #6 table: plan **10.000%** vs chain-exact sell **9.99981%** at 6 h before close (computed after the fact from the unchanged market state); #11 table: simulated sells vs the clock's seed-time prediction, **0 raw units**. | "Does the clock hold up? We planned a market for ten percent at six hours before close; the chain's exact sell maths for that moment, computed afterwards from the unchanged market state, gave nine point nine nine nine eight. In a twenty-four-hour live run, all four simulated sells, from a day out to under seven hours before close, matched the clock's prediction to the last raw unit." |
| 2:20–2:30 | `/stats`: tiers, "0" for outside creators and traders, our tests shown separately. ⚠ True when recorded (7 Dec morning); since 7 Dec 19:22 UTC tier 1 shows 2 outside creators and 5 invited testers, so the recorded line "zero outside users" is out of date. | "Usage is counted from the chain, tier by tier, and our own tests never count. EXITRA: plan it, watch it, enforce it." |

**Recorded cut (7 Dec):** the 1:35–2:05 scene is Lahd's Phantom recording of `LIVE_RUNS` #14c, not the #10 fallback.
It shows $45 refused (13.40% vs the 10% limit, plain-language refusal, nothing moved) and $5 landed
([`3qdvoQEs…`](https://solscan.io/tx/3qdvoQEstZfAiGEY53Q4VjVTyPG5GZzLE3r5MfeuMcCYY82NiseRKThXkNez8Zxoeka8gAgkWvuAm9kqUzks8uDj?cluster=devnet), 5.32%; guard log 533 bps).
Voice-over for it: "Now an oversized trade, signed in Phantom on devnet. The guard program checks, in the same transaction,
that the position could still exit at ten percent for the next hour. Forty-five dollars: thirteen point four percent. The
guard refuses it before it lands, and nothing moves. Five dollars: five point three percent. It goes through, and the
program's own check agrees with the preview."

**Before recording**

- Fallback market for the report and clock steps: our demo market `D4wNwC7QXvEgzNnJgmcwYqBRkTGBphqxGRh9e9aiq5bR` ($25 at ≤10% until 6 h before close, open until 17 Dec 22:59 UTC; `LIVE_RUNS` #12).
- Refresh `/stats` (`npx tsx scripts/stats.ts`, commit, redeploy) so the counts on screen are current.
- Show the network switch on devnet; don't show any wallet's secret or the burner's export.
- Say "devnet" once on screen; don't claim users the tiers don't show.
