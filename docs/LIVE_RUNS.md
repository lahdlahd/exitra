# LIVE_RUNS

Real devnet runs. Each entry links a transaction. Planner and clock outputs are scenarios; what the chain later showed is recorded next to them.

## 1. Planner → seeded market → report (M2 exit test) — 3 Dec 2026

- **Plan (scenario):** a $50 position exitable at ≤10% loss until 6 h before close, 24 h market, seed price 0.5 → **seed $388.57**. Binding: both sides equally at P = 0.5.
- **Transaction** [`skyc6u7p…ugucz`](https://solscan.io/tx/skyc6u7pGB2Y7GWvnsXQ6iTZCPGnGEDUvSrkDXShVdb2S7ShBXb3xn2Md7K2K5QrWbQJAvPAHz9sjhbUYRugucz?cluster=devnet): one transaction created market [`FvSjuH7c…8e8it`](https://solscan.io/account/FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it?cluster=devnet), deposited 388.57 mUSDC, and recorded the plan in a Memo:
  `exitra:plan:v1 market=FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it pos=50 lim=0.1 win=21600 len=86400 p0=0.5 band=0.5 seed=388.57`
- **Report from chain state** (web `/m/FvSjuH7c…?network=devnet&position=50&limit=0.1&window=6`, slot 529,179,428, chain time 2026-12-03T22:50:21Z): price 0.5000, pool value $388, 23 h 59 m to close. Target "$50 at ≤10% until 6 h before close": **Met**, exitable until 2026-12-04T16:49:18Z (6 h 0 m before close).
- **Tier:** this is our own market (a self-test of the planner → deposit → report loop), not a creator user. Tier 1 counts only other creators.
- **To do (tier 5):** at ~6 h before close (≈ 2026-12-04T16:49Z), simulate a $50 sell and record the actual loss next to the 10% prediction.

## 2. Browser flow through the app's API, burner wallet (M3 step 2) — 4 Dec 2026

Run with `npx tsx scripts/e2e-flow.ts --base http://localhost:3000 --fund-from-dev`: the script does what the browser does (a throwaway in-memory burner signs; `/api/tx` builds and relays).

- **Mainnet refused** by `/api/tx`: HTTP 403.
- **Funding:** the PREDICT faucet gave 1,000 mUSDC. Devnet's RPC airdrop is **closed** (`410 Gone`), so 0.1 devnet SOL came from the dev wallet ([`5UxXaMzt…`](https://solscan.io/tx/5UxXaMztLYQLnusP9Be5qoVPvUGKjY7tDQCPxiypkt1UyvruL94VdHwoPr5gNs3HZncgibKckQXZYxdvLPDHPY8e?cluster=devnet)).
- **Creator (scenario plan):** $20 at ≤10% until 2 h before close, 24 h market, P0 0.5 → seed $269.21. One transaction created [`9hftn8XJ…`](https://solscan.io/account/9hftn8XJUVmUC6cEGkg3TitqPRcd4wtfLKZZ9itvvi85?cluster=devnet), deposited, and recorded the plan in a Memo: [`4n34FSHA…`](https://solscan.io/tx/4n34FSHAfe53MvBz9FkpZuKTQFGM5vAtYdQmvgHzbePZTfThYvmAJf5G4wi9QYTrPofvnYnuUq4uvX5SwymE6gGC?cluster=devnet). Report: **Met**.
- **Trader:** buy $10 of YES. Quote **19.378012 YES (exact)**, exit check passed (scenario). Transaction [`3derLDCy…`](https://solscan.io/tx/3derLDCyQtbxeDuPo6wwh44HcguCVPqi2X7uU91zosNzThVMeDDQWQtZSALNrEf6qjaFWMxusw95Zo6Y58ctpWDP?cluster=devnet). Received **19.378011 YES**: 1 raw unit under the quote, which was taken a few seconds before the transaction landed (accrual moves with time).
- **Exit Clock page** for that position: "Stops being exitable at ≤10% in 23 h 33 m (27 m before close)" (scenario).

## 3. Same browser flow against the public deployment — 4 Dec 2026

`npx tsx scripts/e2e-flow.ts --base https://exitra-lahds-projects.vercel.app --fund-from-dev` (deployment `dpl_GnQHmvZcd4pCAx89HissGLDSLpGR`, commit `4e8490b`).

- Mainnet refused by the deployed `/api/tx` (HTTP 403).
- Creator: seed $269.21 (scenario plan, same inputs as #2) → [`G6JQJvXZ…`](https://solscan.io/account/G6JQJvXZyV837zvAFDBF4c8j5UmiE8bJjCqri8W7RVDx?cluster=devnet), transaction [`3b1Q7bs2…`](https://solscan.io/tx/3b1Q7bs2hTf7kEGB83LdoWiDxkXTEy2w8No4EXruaQxE7kGhqhUt2wyEd9tfTaJZf1XRsgAw5ZRMs6drksXDYVyA?cluster=devnet). Report: **Met**.
- Trader: buy $10 of YES. Quote 19.378014 YES (exact at quote time), received **19.378012** ([`4LFJhVMY…`](https://solscan.io/tx/4LFJhVMYr84MG6DUQGiEvkKPjggavL71SATfVUB48FeXMv93W36PHMxaPu7bCzCv92ehgyMADciF5a4LZ88QKZYc?cluster=devnet)): 2 raw units under. The quote was taken before the transaction landed; the M1 gate (≤1 raw unit) compares quote and simulation at the same chain state, which this run does not.
- Clock page on the deployment: "Stops being exitable at ≤10% in 23 h 33 m (27 m before close)" (scenario).
