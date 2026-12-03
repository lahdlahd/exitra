# LIVE_RUNS

Real devnet runs. Each entry links a transaction. Planner and clock outputs are scenarios; what the chain later showed is recorded next to them.

## 1. Planner → seeded market → report (M2 exit test) — 3 Dec 2026

- **Plan (scenario):** a $50 position exitable at ≤10% loss until 6 h before close, 24 h market, seed price 0.5 → **seed $388.57**. Binding: both sides equally at P = 0.5.
- **Transaction** [`skyc6u7p…ugucz`](https://solscan.io/tx/skyc6u7pGB2Y7GWvnsXQ6iTZCPGnGEDUvSrkDXShVdb2S7ShBXb3xn2Md7K2K5QrWbQJAvPAHz9sjhbUYRugucz?cluster=devnet): one transaction created market [`FvSjuH7c…8e8it`](https://solscan.io/account/FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it?cluster=devnet), deposited 388.57 mUSDC, and recorded the plan in a Memo:
  `exitra:plan:v1 market=FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it pos=50 lim=0.1 win=21600 len=86400 p0=0.5 band=0.5 seed=388.57`
- **Report from chain state** (web `/m/FvSjuH7c…?network=devnet&position=50&limit=0.1&window=6`, slot 529,179,428, chain time 2026-12-03T22:50:21Z): price 0.5000, pool value $388, 23 h 59 m to close. Target "$50 at ≤10% until 6 h before close": **Met**, exitable until 2026-12-04T16:49:18Z (6 h 0 m before close).
- **Tier:** this is our own market (a self-test of the planner → deposit → report loop), not a creator user. Tier 1 counts only other creators.
- **To do (tier 5):** at ~6 h before close (≈ 2026-12-04T16:49Z), simulate a $50 sell and record the actual loss next to the 10% prediction.
