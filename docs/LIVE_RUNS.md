# LIVE_RUNS

Real devnet runs. Each entry links a transaction. Planner and clock outputs are scenarios; what the chain later showed is recorded next to them.

**Guard, start here: #10**, the realistic pair (a new trader, 10% limit, next 1 h: oversized refused, smaller accepted).
#9 is the mechanism test on the current binary (2.01% / 50% limits).

## 1. Planner → seeded market → report (M2 exit test) — 3 Dec 2026

- **Plan (scenario):** a $50 position exitable at ≤10% loss until 6 h before close, 24 h market, seed price 0.5 → **seed $388.57**. Binding: both sides equally at P = 0.5.
- **Transaction** [`skyc6u7p…ugucz`](https://solscan.io/tx/skyc6u7pGB2Y7GWvnsXQ6iTZCPGnGEDUvSrkDXShVdb2S7ShBXb3xn2Md7K2K5QrWbQJAvPAHz9sjhbUYRugucz?cluster=devnet): one transaction created market [`FvSjuH7c…8e8it`](https://solscan.io/account/FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it?cluster=devnet), deposited 388.57 mUSDC, and recorded the plan in a Memo:
  `exitra:plan:v1 market=FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it pos=50 lim=0.1 win=21600 len=86400 p0=0.5 band=0.5 seed=388.57`
- **Report from chain state** (web `/m/FvSjuH7c…?network=devnet&position=50&limit=0.1&window=6`, slot 529,179,428, chain time 2026-12-03T22:50:21Z): price 0.5000, pool value $388, 23 h 59 m to close. Target "$50 at ≤10% until 6 h before close": **Met**, exitable until 2026-12-04T16:49:18Z (6 h 0 m before close).
- **Tier:** this is our own market (a self-test of the planner → deposit → report loop), not a creator user. Tier 1 counts only other creators.
- **To do (tier 5):** at ~6 h before close (≈ 2026-12-04T16:49Z), simulate a $50 sell and record the actual loss next to the 10% prediction. **Missed live; done after the fact and at T−4 h instead: see #6.**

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

## 4. Price tolerance: a drifted swap is refused, not filled — 4 Dec 2026

`npx tsx scripts/test-slippage.ts --market G6JQJvXZ…` (our own e2e market). Browser swaps set `min_output = quote × (1 − 0.5%)`, rounded down.

- Built a $5 YES buy at state s0: quote 9.527826 YES (exact), min_output 9.480186. Simulated as-is: **fills**.
- Another buyer took 100 mUSDC of YES first: [`63qQneYj…`](https://solscan.io/tx/63qQneYjM2nfBzhVknwLCf28DAS9Wf8eiWbvkK3kixLoD7wv4RPo6FBrXEuYUpSi6KG8WFX8Ft5cHpybQ3vaRK7m?cluster=devnet), price → 0.6133.
- The stale buy simulated again: **refused**, `SlippageExceeded` (6007) at `swap.rs:171`. Nothing would move.

Sponsor rules were proven the same afternoon with `scripts/test-sponsor.ts` (throwaway sponsor key, local production server): mainnet refused (403); first grant exactly 0.05 SOL; a second request from the same burner refused after a server restart by the on-chain history check; 3 grants per IP then refusal; a malformed key returns a fixed message; the key appeared in none of 8 responses or the server log. 6/6 passed.

## 5. Deployed smoke test with production env (mainnet RPC + sponsor key) — 4 Dec 2026, 13:20 Lagos

Deployment `dpl_DqPGgsQXfVSSuYi2mEfnYHhDYexb` (commit `122685f`).

- **Mainnet report (read-only, exact):** market [`1hT4RUt8…`](https://solscan.io/account/1hT4RUt8n2sawvHii5oKb1w2CuiYghenc5saioTFpHo) "SOL +5% by Dec 4 16:00 UTC", slot 477,371,677: price 0.3503, pool value $1.75, LP data available, largest LP 100%. The Exit Clock for a $5 YES position: "Not exitable at ≤10% even now" (a $1.75 pool). A mainnet swap build was refused (HTTP 403); no trade panel is rendered on mainnet.
- **Burner grant (devnet):** a fresh address received exactly **0.05 SOL** from the sponsor (on-chain balance checked); a repeat request was refused.
- **No secrets in errors:** four bad requests (bad address, wrong-size key, unknown market, mainnet page) returned errors with no URL, host or key; the deployment's runtime logs held no line containing `http` or `api-key`.

## 6. Follow-up to #1: the planned $50 exit, checked — 4 Dec 2026, 19:47 Lagos

`npx tsx scripts/live-check.ts --market FvSjuH7c3FG8Hi7Pa1crnRrpQnF5Gv8GFnT7fsA8e8it`. Signs nothing, sends nothing.
The planned position is 100 YES ($50 at P 0.5). The market close is 2026-12-04T22:49:17Z (23:49 Lagos).

**The live check at 17:49 Lagos (16:49Z, 6 h before close) was missed.** It depended on a session-only reminder,
scheduled for 17:30 Lagos, that was delivered at 19:41 Lagos, 2 h 11 m late; nothing else was watching the time.
No simulation was run at the 6 h point. Lahd chose the two checks below instead (no real trade).

**(1) Computed after the fact from unchanged state.** The market has had exactly one transaction ever (the seed,
[`skyc6u7p…`](https://solscan.io/tx/skyc6u7pGB2Y7GWvnsXQ6iTZCPGnGEDUvSrkDXShVdb2S7ShBXb3xn2Md7K2K5QrWbQJAvPAHz9sjhbUYRugucz?cluster=devnet)),
so its state at 16:49:17Z is the stored state, and the chain-exact replica (`chain.ts`, swap.rs incl. accrual; M1:
30/30 within 1 raw unit of devnet simulations) gives what the sell would have paid then. This is a computation, not a
simulation run at that moment.

| | Loss to sell 100 YES at 16:49:17Z |
|---|---|
| Plan (scenario): seed sized so the loss reaches the limit 6 h before close | 10.000% |
| Haircut curve (scenario, continuous model) | 10.000% |
| Chain-exact replica: receives 45.000094 mUSDC vs mark $50.000000 | **9.99981%** (999.98 bps) |

(The report in #1 printed the crossing as 16:49:18Z; the 6 h point is end_ts − 21,600 s = 16:49:17Z.)

**(2a) Live simulation at T−4 h, price shifted by the simulated buy.** One unsigned transaction
`[buy 56.40625 mUSDC of YES, sell 100 YES]` through `simulateTransaction` (sig verify off) on the real program:
simulation clock 2026-12-04T18:48:01Z (T−4.02 h), slot 529,478,691, 618,609 CU. The buy moves the price
0.500000 → 0.599512 before the sell, so the comparison is against EXITRA's prediction at the **post-buy** state and the
simulation's own clock time.

| | Value |
|---|---|
| Simulated buy | 100.502253 YES; EXITRA predicted 100.502253 (**0 raw units** apart) |
| Simulated sell of 100 YES | **53.926334 mUSDC** |
| EXITRA chain-exact quote, post-buy state, same time (exact) | 53.926334 mUSDC (**0 raw units** apart) |
| Loss vs mark at the post-buy price ($59.951162): simulated | **10.050%** |
| Loss from the haircut curve (scenario, continuous model) | 10.050% |

How the sell's proceeds were isolated: the wallet's USDC changed by −1.365584 = −56.406250 (buy) + 53.926334 (sell)
+ 1.114332 (creator fee cuts). The dev wallet created this market, and `swap.rs:241-244` gives the creator
`fee − ⌊fee/2⌋` of each swap's 2% fee, which lands back in the same account; the script subtracts both cuts.
A first run that did not subtract them showed a false 1.114 mUSDC "gap".

**Tier:** our own market, our own wallet, a simulation, not a user (tier 5 evidence only). It shows that the
quoted exit and the loss curve match the program to the raw unit at T−4 h; it does not show the T−6 h exit live.

## 7. Guard deployed to devnet; one guarded trade accepted, one refused — 4 Dec 2026, 20:20 Lagos

> Superseded by the upgrade in #9 (review finding F1). This entry records the first binary, `8fbd4b95…`.

**Deploy record**

| | |
|---|---|
| Program ID | [`5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ`](https://solscan.io/account/5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ?cluster=devnet) |
| Deploy transaction | [`3mNLQueU…`](https://solscan.io/tx/3mNLQueUsL4XNCnWwWvdhw372vrAwzxF8BYdXrZyhgQSh6dDk5sqowcbKuevL55VXdSZsVKCT1CGUQDvHZRzjAxq?cluster=devnet), slot 529,487,120 |
| ProgramData | `5mQEbmVMSaLgzNBKzkXHjSYGwge56BKWhRzqbYLY8121`, data length 496,504 bytes, rent 1.278943 SOL |
| Upgrade authority (devnet) | dev wallet `5YjxftdoL62ZqK3DgdwNZizgDeGkY3WacQQxdtCJYZBY` |
| **Program hash** (sha256, trailing zero bytes stripped; = `solana-verify get-program-hash`) | **`8fbd4b95e25513efeb195d1e345c30518aa8ec6c0c420575ab41d41f89c1b955`** (496,489 bytes) |
| Raw sha256 of the `.so` (496,504 bytes; it ends in 15 zero bytes) | `e03aa76fa7ad07335e4efb1d5c2656e493cca4855a6d21191807f7dc4f74aa19` |
| Dump check | `solana program dump -u devnet 5TipuxpN…` is **byte-identical** to `target/deploy/exitra_guard.so`: same raw and stripped hash, no extra padding (the program account is sized exactly to the binary) |
| sBPF | v3 (ELF e_flags = 3); devnet refuses v0–v2 deploys (SIMD-0500) |
| Source | commit `425237d` (`programs/exitra_guard`, `Cargo.lock`) |

Toolchain (real `--version` output): solana-cli 4.4.2 (src:1def29ed; feat:9fd5a0b5, client:Agave) · cargo-build-sbf
4.5.0 · platform-tools v1.57 (rustc 1.95.0-dev `ae660768a`) · anchor-cli 1.2.2 · `anchor-lang` 1.2.2 · `fixed`
1.28.0 · host rustc 1.98.1 for the IDL step and tests (`RUSTUP_TOOLCHAIN=1.98.1 anchor build`; the `.so` is the same
with 1.95). Tests on this exact binary: 19/19 (14 LiteSVM 0.18.3 program tests, 5 rounding/preview tests).

**Live guarded trades** — `npx tsx scripts/guard-live.ts --market G6JQJvXZyV837zvAFDBF4c8j5UmiE8bJjCqri8W7RVDx --usd 2`
(our own e2e market; the dev wallet already held 174.15 YES there). Each is one transaction
`[compute limit, ATAs, pm-AMM swap (buy 2 mUSDC of YES), exitra_guard::assert_exit_safe]`.

| | Policy | Guard's numbers (program log) | Result |
|---|---|---|---|
| set_policy | 5000 bps / 3600 s | — | [`262tuQLa…`](https://solscan.io/tx/262tuQLaS7C3mHcDPsqeL3z37TJur5JAp5PccA3gNZvvKvffUvh66PVuGda7911A2pCBdRohVGoS3fZeuD3KK8XQ?cluster=devnet) |
| **Accepted** | 50% within 1 h | 177.336404 YES; out at window 95.853339 vs mark 109.154086 → **1,221 bps** ≤ 5,000 | [`5Tb32FRt…`](https://solscan.io/tx/5Tb32FRtkoCaGbNj4QJz1ncv4Nc2CCaqsgmwdbYjSZvbZDxyETupNVURVSxY8UCna6DNoun8jfXZfRz3DW8jrBjx?cluster=devnet): YES 174.146472 → 177.336404, mUSDC 461.43 → 459.43 |
| set_policy | 201 bps / 3600 s | — | [`3aDgFtiD…`](https://solscan.io/tx/3aDgFtiDsCp3ZK54EYdprg1nXAAjFF73EWpmzALQMMksvDLoJbh6rLeHUAceDr4PKUsgyoChAHmq5UP3iKr2GTL5?cluster=devnet) |
| **Refused** (sent without preflight so it lands) | 2.01% within 1 h | 180.515080 YES after the swap; out 97.761350 vs mark 111.502334 → **1,235 bps** > 201: `ExitUnsafe{haircut_bps: 1235, limit_bps: 201}` | [`5EUFgcQS…`](https://solscan.io/tx/5EUFgcQS3RzBDBrdGv3LcftbKnEMgHqjaxhuN2224ZyY7gLMhh9p93RRZ3GbEjkwXnTLzorZvoffjcVwRDQN54dY?cluster=devnet): failed on chain, error 6010 in instruction 7; **YES and mUSDC unchanged**: the swap reverted with it |
| Policy restored | 5000 bps / 3600 s | — | [`4waRhD51…`](https://solscan.io/tx/4waRhD51qckmJm8cyhTQnUBogRxPYSx6j7uPVRb6xLyc3Pu4bTnbzMadZDZWAwVf2e4TkYBzqUM11vTp3u8gAyG?cluster=devnet) |

Compute in the real transactions: swap ~596k CU + guard ~530k CU = ~1.13M of the 1.4M limit (LiteSVM measured 455k
for the guard on a fabricated market; the live market's accrual path costs more). The haircuts are **scenario**
(no LP withdrawals, no other trades, same price until the window); the refusal itself is **exact** (chain state).

**Tier:** our own wallet on our own market; integration evidence, not a user.

## 8. Guarded swaps from the app's own API (trade panel "Guard this trade on chain") — 4 Dec 2026, ~21:15 Lagos

`npx tsx scripts/test-guarded-swap.ts --base <app> --market G6JQJvXZyV837zvAFDBF4c8j5UmiE8bJjCqri8W7RVDx`: the server
builds `[compute limit, ATAs, set_policy(limit, 1 h), swap (buy 1 mUSDC of YES), assert_exit_safe]` with the wallet's
own ATAs; the dev wallet signs as the browser would; `/api/tx` sends. Our own market and wallet (integration, not a user).

| Run | Accepted (limit 50%, next 1 h) | Refused (limit 2.01%, next 1 h) |
|---|---|---|
| Local `next dev` (commit `6ea6d8e`) | landed [`5rb4SrxB…`](https://solscan.io/tx/5rb4SrxBUeMoUeVAHqVDdGZEf7cKXPV59nxJCAWBdZwArvove3yZtB3e7PbNaTGiKRydcM33Lx7kC2qhhZYvUB4D?cluster=devnet); YES 177.336404 → 178.927125 | rejected at preflight: program `ExitUnsafe{haircut_bps: 1240, limit_bps: 201}`; app preview **1240** bps; YES unchanged |
| Public deployment `dpl_1K5cHAynVWuoDHrVtwxKqCHqudfF` | landed [`wabHrRLL…`](https://solscan.io/tx/wabHrRLL3F7d1bejtyQEep7hJ6iySxd1uFjfFuQpRrCtDZc8ahzprEDa7K9Db5iLFs7dnMEMMnF1Ve6sZ9dnej5?cluster=devnet); YES 178.927125 → 180.515037 | rejected at preflight: program **1247** bps; app preview **1247** bps; YES unchanged |

In both refusals the program's haircut equals the panel's preview to the basis point (the preview is **scenario**
as a forecast, but computed with the guard's own arithmetic). A refused guarded swap is rejected at preflight, so it
never lands and costs nothing; the error the panel shows carries no URL (checked). Compare #7, where the refused swap
was sent without preflight on purpose to show an on-chain revert.

## 9. Guard upgraded on devnet (review F1: ATAs + instruction order); both live runs redone — 4 Dec 2026, ~22:40 Lagos

**Deploy record (current)**

| | |
|---|---|
| Program ID | [`5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ`](https://solscan.io/account/5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ?cluster=devnet) (unchanged) |
| Upgrade transaction | [`4M7MGa9Y…`](https://solscan.io/tx/4M7MGa9YYr3Zn7TV58jfj7XXGDGb7TZnM2Md276agSneiszM9GGgFgtJSgTixenA8BLbR2N4oWPE7wqL9YLUwqGg?cluster=devnet), slot 529,494,234; program account extended to 506,368 bytes (rent now 1.304343 SOL) |
| Upgrade authority (devnet) | dev wallet `5YjxftdoL62ZqK3DgdwNZizgDeGkY3WacQQxdtCJYZBY` |
| **Program hash** (sha256, trailing zero bytes stripped) | **`7b9de3475121d5206999aef90947d1316fc5621017f454c23673e5452aa61315`** (506,353 bytes) |
| Raw sha256 of the `.so` (506,368 bytes) | `774f163537169a912041c64dadd4bc97a4e58b280c48caf1ef0812ea293905a0` |
| Dump check | `solana program dump` **byte-identical** to the local build |
| Source | commit `a99fa83`; rebuilt from the committed tree before deploying (same bytes as the tested build) |
| Toolchain | unchanged from #7: solana-cli 4.4.2, cargo-build-sbf 4.5.0, platform-tools v1.57, anchor-cli / `anchor-lang` 1.2.2, `fixed` 1.28.0, host rustc 1.98.1 |
| Tests on this binary | 23/23 (18 program incl. 5 new failing tests for ATA and instruction order, 5 rounding/preview) |

What changed (review F1): `assert_exit_safe` requires the signer's associated token accounts for the market's YES and NO
mints, and reads the instructions sysvar: an earlier PREDICT instruction must include this market, and none may come
after the check. New error codes are appended (`ExitUnsafe` is still 6010).

**Live run 1: `scripts/guard-live.ts`** (one transaction each: `[compute limit, ATAs, swap (buy 2 mUSDC of YES), assert_exit_safe]`)

| | Policy | Guard's numbers | Result |
|---|---|---|---|
| set_policy | 5000 bps / 1 h | — | [`47AbPbWJ…`](https://solscan.io/tx/47AbPbWJakXECVk6rbGQzQLZqQ6ZCAJ6re8GaoiH5AGfBmXWu6TBmxVk94UnwXTEvdmg42b4zCSptYdnrUGnhiM9?cluster=devnet) |
| **Accepted** | 50% | 183.682464 YES; out 99.487804 vs mark 113.862905 → **1,265 bps** | [`2CxwoEz3…`](https://solscan.io/tx/2CxwoEz3Nf18WFtvH6Gx1qVvvp1YCozRSVKkMxvzoVzm8JTJWtqu6m8NGDud3QBGkUyKUKLNZ7f9fnzeGDpcAz7q?cluster=devnet): YES 180.515037 → 183.682464 |
| set_policy | 201 bps / 1 h | — | [`3ai6piez…`](https://solscan.io/tx/3ai6piezYtJpuMoxTuf9ubXbUaa2BNJB2h3Fbu26jbPverD8uTyLZBpYqHRbTpM4q1T1jppeDchaUT5UQfJXRhmi?cluster=devnet) |
| **Refused** (no preflight, lands) | 2.01% | 186.838748 YES after the swap → **1,279 bps**: `ExitUnsafe{haircut_bps: 1279, limit_bps: 201}` | [`4esWHJ8z…`](https://solscan.io/tx/4esWHJ8zzdUZ7PjkrRX52LhmantjwcU5FmUXPitG6ij4NYvRTeyxpKjX6RztSk8XmgS8a4QJqptsrGqWog1qFXg7?cluster=devnet): failed with 6010; **YES and mUSDC unchanged** |
| Policy restored | 5000 bps / 1 h | — | [`uxFepNda…`](https://solscan.io/tx/uxFepNdaYHjv1SSCr5KBVEW7SoNNgU7DAXXyh5zwptQfTkSiAsTRSDDdKGQBiaJLf1XZLVRyEBiwubR16MybNRM?cluster=devnet) |

Compute: swap ~596k CU + guard ~540–555k CU ≈ 1.15M of 1.4M.

**Live run 2: the app's guarded swap** (`scripts/test-guarded-swap.ts`; `[compute limit, ATAs, set_policy, swap, assert_exit_safe]` built by `/api/tx`)

| Run | Accepted (50%, next 1 h) | Refused (2.01%, next 1 h) |
|---|---|---|
| Local `next dev` | landed [`227Cy8XJ…`](https://solscan.io/tx/227Cy8XJN2vUfP6BqPZ7ZcSWrXKig7NY5z4MBMrFCvxxgDmSZ2cjJBvpA9DVSYfWpYNhyPMAxWp3SRzgHHWEQ3Yz?cluster=devnet); YES 183.682464 → 185.261980 | rejected at preflight: program **1279** bps, preview **1279**; nothing moved |
| Public `dpl_BMovZn3jtezMU8PJMiamv3GGd9U5` (commit `ea6cc4a`) | landed [`4HjrpZx1…`](https://solscan.io/tx/4HjrpZx15ZmduKpQx4buBDB5QbFqQX4P5Kxn8AfSG3C2UKFByLcQTy2uXiSw6FgvejHdgY3zHVLa3Vb6RgqXv7FW?cluster=devnet); YES 185.261980 → 186.838726 | rejected at preflight: program **1286** bps, preview **1286**; nothing moved; no URL in the error |

Haircuts are **scenario** forecasts (no withdrawals, no other trades, same price); refusals and balances are **exact**.
**Tier:** our own wallet on our own market; integration evidence, not a user.

## 10. Guard, realistic pair: a new trader at a 10% limit, next 1 h — oversized refused, smaller accepted — 4 Dec 2026, ~23:10 Lagos

The demo case. A **new trader** (a throwaway key generated in memory for this run, never saved; funded with 0.03 devnet SOL
from the dev wallet and 1,000 mUSDC from the PREDICT devnet faucet) buys YES on our market
[`G6JQJvXZ…`](https://solscan.io/account/G6JQJvXZyV837zvAFDBF4c8j5UmiE8bJjCqri8W7RVDx?cluster=devnet) (~15.9 h to close)
through the **public app's** `/api/tx` (`dpl_BMovZn3j…`, commit `ea6cc4a`) with "Guard this trade on chain" on:
policy **≤10% loss to exit, for at least the next 1 h**. Guard binary `7b9de347…` (#9).
Run: `npx tsx scripts/guard-demo-pair.ts --base https://exitra-lahds-projects.vercel.app --market G6JQJvXZyV837zvAFDBF4c8j5UmiE8bJjCqri8W7RVDx --big 300 --small 50`

| Trade | Position after | App preview | Guard program | Result |
|---|---|---|---|---|
| **$300 of YES** (oversized) | 394.972882 YES | **1,455 bps → fails** | **1,455 bps > 1,000**: `ExitUnsafe{haircut_bps: 1455, limit_bps: 1000}` | App: refused at preflight, plain-language error, no URL. Same signed tx sent without preflight: [`2iM6REbo…`](https://solscan.io/tx/2iM6REboU3B7KcMnUuBpoqve2C7i4fi7nruisHb8syucVZbWZMF22jrBycAxEzhmU3cBax2g26xQ6X7HT1Vvy3my?cluster=devnet) **failed on chain with 6010**; YES 0 → 0, mUSDC 1,000 → 1,000 |
| **$50 of YES** | 75.632268 YES | **584 bps → passes** | **584 bps ≤ 1,000**: out at window 47.956604 vs mark 50.917659 mUSDC | **Landed** [`4GhzohvX…`](https://solscan.io/tx/4GhzohvXfyYgY4Q6KbTF7d2FvsbffG1zxz5weQQ3Bp353n97cXooaGCPaQizkd1ysNUBQA4wPGjQwQ8qk7Rw4bG4?cluster=devnet); YES 0 → 75.632268, mUSDC 1,000 → 950 |

- Program and preview agree to the bp on both trades. (The $50 preview's YES count, 75.632393, was quoted before the
  $300 attempt; the rebuilt quote and the landed trade got 75.632268, still 584 bps.)
- A fresh holder on this market passes 10% up to a buy of about $130 (engine, at the run's state): $50 is well inside,
  $300 well outside.
- Funding [`2TjUL67u…`](https://solscan.io/tx/2TjUL67uU1Sk5h6JuYmYyHio1dUpuUFY1X4F967iccViKkiG7egHeRjyKS7EguDiakavLckSaBLznnhiiE2kYmyy?cluster=devnet);
  leftover 0.028 SOL returned [`3MEwNE2B…`](https://solscan.io/tx/3MEwNE2BF8DFujob8crXHeN79jpLiW87LcE73HkjU5jfYCT71fNLfHj2dzmfxwRJAD1kSk153uQwCBgWRf5rZQ8d?cluster=devnet).
  The 75.63 YES and 950 mUSDC stay with the discarded key.

Haircuts are **scenario** forecasts (no withdrawals, no other trades, same price for the next hour); the refusal, the
landing and the balances are **exact**. **Tier:** a wallet we generated, on our own market: integration evidence, not a user.

## 11. 24 h live run: Exit Clock prediction vs simulated sells — 5–6 Dec 2026 (finished; 4 checkpoints, T−3 h and T−1 h missed)

- **Plan (scenario):** a $50 position exitable at ≤10% loss until 6 h before close, 24 h market, P0 = 0.5 → **seed $388.57**.
  Seeded [`V5dQScmQ…`](https://solscan.io/tx/V5dQScmQTNPPJVyu2FyXCUUZWxoXjt1UZYk3mPgtjDhg9tJ8XXBsiHNUCKreg6zWWcT5re3XPHpnkYwDxjpRUeg?cluster=devnet)
  (plan memo) → market [`4sQGkjst…`](https://solscan.io/account/4sQGkjsty13fVBFopRYDFRrJvCej1MkRC1mr9vHoKfjT?cluster=devnet), closes 2026-12-06T09:07:42Z.
- **Holder:** a throwaway key (memory only; only its public key `87H86FZC…` is kept) funded
  [`3qBBNUMp…`](https://solscan.io/tx/3qBBNUMpoq1mrkUx9Jr5obZ5KNpgyY2dRBEzZw5tnVpGuAquL395fCrPUndtq8xjnFAHjBNcwKSGFSEjTXcJ2WiE?cluster=devnet)
  and bought $50 of YES [`48txXtwa…`](https://solscan.io/tx/48txXtwaVcWd89Nkwbk8nHguuZEEaAhaZGSLc47dpX7FZ8sASStQQmN97UmTzCcs1Zz2VccwuhGXEEqbn71EfePS?cluster=devnet):
  **94.355982 YES** at P 0.538590.
- **Prediction recorded at 2026-12-05T09:07:56Z** from the post-buy state (`docs/live-run-24h/prediction.json`, every 30 min
  to the close), loss to sell all 94.355982 YES: T−23.5 h 5.545% · T−18 h 6.052% · T−12 h 6.964% · **T−6 h 9.023%** ·
  T−3 h 11.931% · T−1 h 19.119% (chain-exact and continuous curve agree to 0.001%). Scenario: no other trades, no withdrawals.
  The plan's 10% at T−6 h assumed $50 at P 0.5; the actual position is 94.36 YES at P 0.5386.
- **Checkpoints** (`scripts/live-run-24h.ts check`: keyless `simulateTransaction`, sigVerify off, holder's public key;
  compared at the simulation's own Clock; any other market transaction is flagged). Scheduled by
  `.github/workflows/live-run-24h.yml` at T−18/12/6/3/1 h.

| Simulation clock (UTC) | Hours left | Simulated proceeds | Predicted (chain-exact) | Diff | Loss: simulated · curve | Other txs | Where |
|---|---|---|---|---|---|---|---|
| 2026-12-05 09:08:09 | 23.99 | 48.019850 | 48.019850 | **0 raw** | 5.508% · 5.508% | none | local |
| 2026-12-05 09:09:19 | 23.97 | — | — | **0 raw** | 5.510% · 5.510% | none | GitHub Actions (manual run) |
| — (T−18 h, due 15:08 UTC) | — | — | — | — | — | — | **missed: GitHub never started the scheduled run** |
| 2026-12-05 22:17:02 | 10.84 | 47.149278 | 47.149278 | **0 raw** | 7.221% · 7.221% | none | GitHub Actions (the 21:08 UTC T−12 h run, started 68 min late) |
| 2026-12-06 02:17:57 | 6.83 | 46.458342 | 46.458342 | **0 raw** | 8.581% · 8.581% | none | GitHub Actions (scheduled run that started at 02:17 UTC; none was due then, and GitHub doesn't record which entry it was) |
| — (T−6 h, T−3 h, T−1 h; due 03:08, 06:08, 08:08 UTC) | — | — | — | — | — | — | **missed: GitHub started them only after the close; the local backup never ran** |
| 2026-12-06 11:44, 15:33, 17:00 (after the close) | — | — | — | — | — | none | GitHub Actions: the swap is refused with `MarketExpired` (6002), as expected after 09:07:42 UTC |

- **Result (exact):** all 4 checkpoints taken before the close matched the clock's seed-time prediction to **0 raw units**,
  from 23.99 h to 6.83 h before close (loss 5.508% → 8.581%). No other transaction touched the market for the whole run, so
  the prediction's no-other-trades assumption held.
- **Not measured:** T−6 h, T−3 h and T−1 h. Scheduled runs on GitHub are best-effort here: one never started, the others ran
  between 68 min and 8 h late, so the last three ran after the close. The local backup (keyless checks at 03:09, 06:09 and
  08:09 UTC) left an empty log; it did not survive the end of the working session. The predicted losses for those points
  (9.023%, 11.931%, 19.119%) stay **untested by this run**. The closest test of the 6 h point is `LIVE_RUNS` #6
  (10.000% planned vs 9.99981% chain-exact). The checkpoint JSONs are in `docs/live-run-24h/`.
- The workflow `.github/workflows/live-run-24h.yml` was deleted after the run.

**Tier 5** (simulation, our own market and holder).

## 12. Judge-path demo market: planner seed, target met — 6 Dec 2026, ~00:05 Lagos

- **Plan (scenario):** a $25 position exitable at ≤10% loss until 6 h before close, 12-day (288 h) market, P0 = 0.5 →
  **seed $673.02**. Funded from the PREDICT devnet faucet (1,000 mUSDC to the dev wallet,
  [`4a1EiHYj…`](https://solscan.io/tx/4a1EiHYjv4HioYjtGisnCMb5M73uJhbb1gov6R6tKK9jhAdTQYGnYTXRfNSyK7htFZazbzbydsJiSrfmgtvFLC6Z?cluster=devnet)).
- **Transaction** [`5HScsPRC…`](https://solscan.io/tx/5HScsPRCNiS2WviZa6ort1kPnG3puAyJNUtVW7BFFb3JN2doGB2XnDB6YViMVhbFxb7EaRr3fqMKiFRnJCxzirs?cluster=devnet)
  created market [`D4wNwC7Q…`](https://solscan.io/account/D4wNwC7QXvEgzNnJgmcwYqBRkTGBphqxGRh9e9aiq5bR?cluster=devnet) (closes 2026-12-17T22:59:07Z), deposited
  673.02 mUSDC and recorded the plan: `exitra:plan:v1 market=D4wNwC7QXvEgzNnJgmcwYqBRkTGBphqxGRh9e9aiq5bR pos=25 lim=0.1 win=21600 len=1036800 p0=0.5 band=0.5 seed=673.02`
- **Report from chain state:** target "$25 at ≤10% until 6 h before close" **met**, exitable until 2026-12-17T16:59:07Z
  (6.00 h before close). The public Exit Clock page shows the same crossing (6 h 0 m before close).
- **Purpose:** the README's judge path and the demo's fallback, open through judging (ends 15 Dec).
- **Tier:** our own market, not a creator user.


## 13. LP withdrawal vs the Exit Clock's withdrawal what-if — 7 Dec 2026, ~10:25 Lagos

`npx tsx scripts/lp-withdraw-check.ts --market CEfGWmq13jYfiJWcdWmYLGooG4st9scz5nTv3FTURkZH --fraction 0.5` (then `--recheck`).
Our own market, the dev wallet its only LP. Output: `docs/lp-withdraw/CEfGWmq13jYfiJWcdWmYLGooG4st9scz5nTv3FTURkZH.json`.

- **Market:** planner seed $155.43 ($20 at ≤10% until 6 h before close, 24 h, P 0.5), plan memo in the same transaction
  [`4epm4Xzo…`](https://solscan.io/tx/4epm4XzoVCnxHXthaYcMkc8WYGAEZUNkDwgdgsXH8X55pzysZsX2TCpNdAXHbFDvA1KrxGpgPDEwKhhKM3hGdzXm?cluster=devnet) → market
  [`CEfGWmq1…`](https://solscan.io/account/CEfGWmq13jYfiJWcdWmYLGooG4st9scz5nTv3FTURkZH?cluster=devnet).
- **Position:** $5 of YES bought [`5wByELRC…`](https://solscan.io/tx/5wByELRCbB5N3pRudnM8ZTT3h6qCRrL9aue1FomCAFLeZkU35o6bPWtiyTFvM6UWt78sytPF45SiQ1ByxVZ3SGiS?cluster=devnet): **9.703583 YES**.
- **What-if before (scenario, the app's own computation, chain time 09:25:10Z):** "50.00% of liquidity withdraws now":
  selling the 9.703583 YES pays $4.802000 as the pool is → $4.754756 after the withdrawal; the ≤10% crossing moves from
  0.340 h to 1.361 h before close.
- **Real withdrawal:** 50% of the LP shares (77,715,000 of 155,430,000)
  [`5vD5jmHt…`](https://solscan.io/tx/5vD5jmHtBVU9h4SZaosfUkLbhvh6AvuorvoSE7AqNdNC9ighFtxZPm51MFyMLSCfvAoPkDWJbdad6GMPjomJrVs5?cluster=devnet).

| After the withdrawal (exact) | What-if, replayed at the withdrawal's clock | Chain | Diff |
|---|---|---|---|
| L₀ (I80F48) | 662,728.1229717 | 662,728.1229717 | **0** |
| YES reserve (raw) | 75,307,403.27298 | 75,307,403.27298 | 1.7e-6 raw (float rounding) |
| NO reserve (raw) | 80,159,110.92326 | 80,159,110.92326 | 7.6e-7 raw |
| LP shares | 77,715,000 | 77,715,000 | **0** |
| Sell 9.703583 YES, simulated at 09:26:17Z (slot 530,416,772) | 4.754718 mUSDC | 4.754718 mUSDC | **0 raw units** |

- The sell was a keyless `simulateTransaction` (sigVerify off): inside the simulation the YES moved to a fresh public
  key, which then sold. No market transaction happened between the withdrawal and the simulation.
- **First attempt, kept for the record:** simulating the sell from the dev wallet itself showed 4.803271, 48,518 raw
  units more. The dev wallet is also the market's creator, and PREDICT pays the creator half of the 2% swap fee
  (97,035 / 2, rounded up = 48,518). The extra was the creator's fee, not the sale, so the measurement was moved to a
  non-creator holder.
- **Conclusion:** the "X% of liquidity withdraws" what-if is now verified on chain for one real withdrawal (50%), to
  0 raw units on the sell. Not tested: several LPs, or a withdrawal with residuals owed (`excessYes/No`).

**Tier 5** (simulation; our own market, LP and holder).

## 14. Real-browser E2E on the deployed app: planner → create market → guarded buy refused → guarded buy lands → Exit Clock — 7 Dec 2026, ~10:45 Lagos

`npx tsx scripts/e2e-browser.ts --fund-from-dev 145 --plan-position 10 --plan-hours 24 --refuse-usd 60 --accept-usd 5 --profile <dir>`.
Playwright (Chromium 1.65.2, headless) clicked through https://exitra-lahds-projects.vercel.app (deployment
`dpl_HRadEz6stLEP3TDxwM6UH5KCnLv6`, commit `ca651da`) with the app's own **devnet burner wallet**. The burner was
generated and kept in the browser; the script never read its secret key.

- **Burner** `gpyX1Fdtuv6NaQt9Sn51Zx7e5fAaFgmEb8MKVVojxEF`. "Get devnet SOL + mUSDC" gave 0.05 SOL from the sponsor;
  PREDICT's faucet answered HTTP 429 (it had hit its daily cap: "try again in 9 h"), so the dev wallet sent the
  burner 145 mUSDC [`E6noDxRD…`](https://solscan.io/tx/E6noDxRDgVUoMGf8K5yG3hnBVW9X1fAZYkrg1Dd3UAQ77qtndR9BYk1cp67bNnpHPveEZsLH8RQT9KDqXX3H2qY?cluster=devnet).
- **Planner** (/plan): $10 at ≤10% until 6 h before close, 24 h market, P 0.5 → **$77.72** (scenario).
  "Create market with this seed", signed by the burner in the page:
  [`4YxodQ5i…`](https://solscan.io/tx/4YxodQ5i5WShAKCQJWCEq4hibESSTY4BJMZyqsMxgP5LZC2sBe3rcCoBqeiFDKxMqwAWzsfJ9251dDpmv8XSVNU7?cluster=devnet) → market
  [`5PHyp7Ey…`](https://solscan.io/account/5PHyp7EyZb43do4QAVSKTVEMGA2ek2nB4qbVXHPSBam1?cluster=devnet), memo
  `exitra:plan:v1 … pos=10 lim=0.1 win=21600 len=86400 p0=0.5 band=0.5 seed=77.72`.
- **Trade panel** on the Exit Clock page, "Guard this trade on chain" ticked, 10% for the next 1 h. Amounts chosen from
  the engine before the run so the outcome is clear-cut ($60 → 15.68%, $5 → 3.92%; $30 would have been 10.82%):

| Guarded buy | Preview in the app (scenario) | Result | Burner balances |
|---|---|---|---|
| $60 of YES | fails: 98.24 YES would lose **15.68%** to exit 1 h from now | **Refused by the guard** at preflight: "after this trade your position would lose 15.68% … (limit 10.00%). The transaction was rejected before it landed; nothing moved." No signature exists. | 67.28 mUSDC → 67.28 · 0 YES → 0 |
| $5 of YES | passes: 9.61 YES would lose **3.92%** to exit 1 h from now | **Landed** [`2wc5igB8…`](https://solscan.io/tx/2wc5igB87adUtK2jnDBN7Ec9hxuUSGeNnxb5YE4r1wbbUAgrgDU7vsKZJQLpKXH82TbZbVBKSuHR645f3pwqd1Xb?cluster=devnet) | 67.28 → 62.33 mUSDC · 0 → 9.610842 YES |

- The $5 buy cost 4.95 mUSDC, not 5.00: the burner created this market, and PREDICT pays the creator half of the 2% fee
  (the same effect as in #13).
- **Exit Clock** then re-rendered for the position held (`?tokens=9.610842`): "Stops being exitable at ≤10% in
  22 h 42 m (2026-12-08T08:28:23Z, 1 h 17 m before close)" (scenario). The chart rendered. The largest-LP what-if
  (the burner holds 100% of the pool) read "pool would be empty: nothing can be exited".
- **Unlike #10**, the refusal happened at preflight: the app sends with preflight on, so the guard's `ExitUnsafe`
  stops the transaction before it reaches the chain. #10 recorded the on-chain refusal.
- **Found and fixed during the run:** React hydration error #418 on every page once a burner was stored. The header's
  wallet button hydrated after the wallet was restored, so it rendered "burner …" where the server had rendered
  "Connect wallet". The button now waits until mounted (`components/Wallet.tsx`); recheck: no errors. Fixed after this run, in a later commit.
- **Earlier attempts, for the record:**
  1. 09:05Z: stopped when the faucet refused (HTTP 429); the burner held only the sponsor's 0.05 SOL.
  2. 09:39Z: the dev wallet sent a burner 145 mUSDC
     [`ufWUcw9U…`](https://solscan.io/tx/ufWUcw9UJGg6BA2qCpKuP8Nk574wpYaDv9R4D2S96XnrhoY1p37FC4fjeL4pHDLBPF8fZbTpawgXiGhKp9WPhQz?cluster=devnet). The script then
     timed out finding the Create button (Playwright's role lookup misses buttons inside a `<label>`; fixed with a
     text locator). That burner (`7GwCBbZa…`) lived in a throwaway browser profile, so its 145 mUSDC is unrecoverable.
     The script now keeps a profile (`--profile`). To fund the third run, the dev wallet withdrew its remaining LP
     from #13's market [`3UqvPBPS…`](https://solscan.io/tx/3UqvPBPSy1fx8UDj6awYjXKij5pxPqk8pgDxvB1ZVsiEddWMtshrwhrQ8GWd9Lsebv5jCkawRd1a5jod2bfAAiaP?cluster=devnet)
     and redeemed 160.33 YES+NO pairs [`AwAAvFE8…`](https://solscan.io/tx/AwAAvFE8fvdSRmZrYB3T86yAbmKrnvK9uirD5csK1ABZnUREYg6b3ZhfmShLjNzy4hCuADXtx6gWwntSCwJHYhH?cluster=devnet).

**Tier 5** (our own burner, market and trades).

### 14b. Manual Phantom check on the same market — 7 Dec 2026, ~11:40 Lagos

Lahd, by hand, with **our own Phantom wallet** `HhC2d7tVP3mQLMM5XXv8Wod9UXveFoEYgBKJSgFSVVDE` (tier 5: our own wallet, not
a user). Production was `38a5fce`, before the #15 fixes. Funding: 50 mUSDC from the dev wallet
[`2iBWTb4W…`](https://solscan.io/tx/2iBWTb4WLex2veDZF4P1BmK1U2jrpe6rZWNxcR74TaF73C64LQW1eiRGf5rMQFzC4uEdZzH3mG3hUvNBogL7oeRq?cluster=devnet);
0.05 SOL from the app's sponsor [`2Tc88FrT…`](https://solscan.io/tx/2Tc88FrT6ZJ5xmUYQHAfuuNFhMt7MnSC3k13bvZSQsAbCSUzVujNgGoysY7xrzusW9YXc33QZ8fFGLJagESHdmpt?cluster=devnet).
Guarded buys, 10% for the next 1 h:

| Guarded buy | Preview (scenario) | Result |
|---|---|---|
| $40 YES | fails, 12.09% | **Refused by the guard**; nothing landed (no transaction in Phantom's history); 50 mUSDC unchanged |
| $5 YES | passes | **Landed** [`3Kqh8b8k…`](https://solscan.io/tx/3Kqh8b8kDdAEDbGrTWXhrh24rCZTxqpoLAydjBFFNJaPTafo5MXchpwNAPPzYkQnrPU3JFQNodZZuduzmjjdCkrr?cluster=devnet) (10:40:12Z, memo `exitra:v1`). The guard's log: `haircut_bps=379 limit_bps=1000`; mUSDC 50 → 45, YES 0 → 9.190831 |

- **Exit Clock afterwards:** 9.190831 YES, exit loss now 3.73% (exact). "Stops being exitable … 1 h 5 m before close"
  (scenario).
- **Two bugs found.** The first attempt was signed more than 60 s after Preview and failed with "Blockhash not found".
  The app showed raw developer text ("Simulation failed… call `getLogs()`"). Both are fixed in #15.

### 14c. Manual Phantom check, repeated on the fixed build — 7 Dec 2026, 12:32 Lagos

Lahd, with the same wallet (our own; tier 5), on production after #15 (`574eed2`), recorded on screen for the demo
video. Guarded buys, 10% for the next 1 h, holding 9.190831 YES from #14b:

| Guarded buy | Preview (scenario) | Result |
|---|---|---|
| $45 YES (70.443236 YES quoted) | fails: 79.63 YES would lose **13.40%** | "Refused by the guard: … would lose 13.40% … (limit 10.00%) … nothing moved", in plain language; no transaction |
| $5 YES (8.703340 YES quoted) | passes: 17.89 YES would lose **5.32%** | **Landed** [`3qdvoQEs…`](https://solscan.io/tx/3qdvoQEstZfAiGEY53Q4VjVTyPG5GZzLE3r5MfeuMcCYY82NiseRKThXkNez8Zxoeka8gAgkWvuAm9kqUzks8uDj?cluster=devnet) (11:32:45Z): guard log `haircut_bps=533 limit_bps=1000`; mUSDC 45 → 40, YES 9.190831 → 17.894165 |

The preview (5.32%) and the program (533 bps) differ by 1 bp; the program rounds against the user (+2 bps).

Correction (7 Dec): this record first said $40 for the refused buy. The screen recording shows 45 in the amount field, the
70.443236 YES quote is the quote for $45, and the wallet held 45 mUSDC before the $5 buy. The refused buy was $45. (#14b's refused buy was $40, at 12.09%.)

## 15. Slow signer and plain-language errors: fix after Lahd's Phantom test — 7 Dec 2026, ~11:30 Lagos

**What Lahd's Phantom test found** (production, `38a5fce`):
1. The transaction was built at Preview. A user who waited about 60 s before signing got "Blockhash not found".
2. The app showed the raw SDK text: "Simulation failed… Catch the `SendTransactionError` and call `getLogs()`".

**Fix:**
- At Sign, the app asks `/api/tx` (`action: "refresh"`) for a fresh blockhash, then the wallet signs. This covers the
  trade panel and the planner's create-market step.
- Only the blockhash changes: checked byte for byte, the rest of the message is identical. So the previewed
  `min_output` still holds. Signed transactions are refused; the server signs nothing.
- Every failure is mapped to plain language (`apps/web/lib/tx-errors.ts`, 8 tests). Examples: an expired blockhash
  shows "This quote expired, please preview again"; a guard refusal shows "Refused by the guard … nothing moved".
  Slippage, a closed market, a size the pool can't fill, a trade too small, insufficient balance and a cancelled
  signature are covered too. Raw RPC/SDK text never reaches the page.

**Checks** (local production build of the fix, devnet, market `5PHyp7Ey…` from #14):
- **Real RPC error through the app's send path:** the dev key signed a memo transaction with an unknown blockhash
  (it cannot land) → HTTP 422, "This quote expired, please preview again. Nothing was sent."
- **Browser E2E, 100 s between Preview and Sign on both buys:**
  - command: `scripts/e2e-browser.ts --market … --limit 0.03 --sign-delay 100`;
  - burner `BRG5Swzp…`, funded by the dev wallet: 1.2 mUSDC [`2ysqHRQ2…`](https://solscan.io/tx/2ysqHRQ2ag5atCCPXvBWJPWDj9ZRFkCyPWpy7XZQdvAVURuebkbpWtCewdrg4wPDi9iCCgJPKW2kLsETjX32Lv4R?cluster=devnet), 0.03 SOL [`2rkhEmxL…`](https://solscan.io/tx/2rkhEmxLX15iBwkRxjkoeWgLrdfXe8pm5Fi8ySmJvkpWUYig7rQAgFjhuH62saBiC2hKD6UTJcZ7T6gyXRWRKeD?cluster=devnet).
  - Amounts were chosen from the engine; the dev wallet had only 1.29 mUSDC left.

| Guarded buy, limit 3% | Preview (scenario) | Result after 100 s | Balances |
|---|---|---|---|
| $1, next 22.5 h | fails, 3.80% | **Refused by the guard** (3.83% vs 3.00%), plain text, no signature | 1.2 → 1.2 mUSDC, 0 → 0 YES |
| $1, next 1 h | passes, 2.40% | **Landed** [`4kLkzxhD…`](https://solscan.io/tx/4kLkzxhDKhbKQyF59Bjhk4FWzHbUiDc3WqegN4GgsLfxNkw3dSXk6fqLpW9ERQ8qiNtJeo3bb5TwEYttuUyU5BVt?cluster=devnet) | 1.2 → 0.2 mUSDC, 0 → 1.878742 YES |

- **The figures differ slightly** between preview and refusal (3.80% vs 3.83%) because the blockhash refresh does not re-quote. The guard
  checks the chain state when the transaction runs.
- **Timing, measured on one more refused attempt** ($0.20, next 22.8 h, 100 s wait):
  - **App:** the refusal appeared 1.3 s after the click (refresh 0.8 s, send 0.2 s).
  - **Script:** the first run's refused step took ~7 min, all inside the E2E script. It waited for a transaction link, and a refusal has none. Fixed.
- **On production** (deployed `574eed2`, `dpl_8B2JL6A7K3wpnuF5nBke1weTSrgL`): the same delayed-sign E2E, 100 s between
  Preview and Sign, with #14's burner `gpyX1Fdt…` (it already held 9.610842 YES). Amounts were chosen from the engine;
  10% for the next 1 h:

| Guarded buy | Preview (scenario) | Result after 100 s | Balances |
|---|---|---|---|
| $40 | fails, 12.98% | **Refused by the guard** (12.99% vs 10.00%), plain text, no signature | 62.39 → 62.39 mUSDC, YES 9.610842 unchanged |
| $3 | passes, 4.84% | **Landed** [`4r6ggK87…`](https://solscan.io/tx/4r6ggK876AGvhFn7FBEVhRsnkoEXDQy9VoQw6AptiyWomrj7g6JiULLhpQuM1Uj5nMGrL7bWHo3XYHTfz3HoMYHE?cluster=devnet) | 62.39 → 59.42 mUSDC, YES 9.610842 → 14.973137 |

  The Exit Clock then showed "Stops being exitable at ≤10% in 20 h 11 m (2 h 45 m before close)" (scenario). The
  burner held 62.39 mUSDC, not #14's 62.33: it created this market, so it received 0.05 in creator fees from Lahd's
  $5 buy (#14b).

## 16. Browser E2E after the navigation and help release — 7 Dec 2026, ~21:20 Lagos

**What changed:** testers found the app hard to navigate. This release adds "Trade on it →" after create, "Trade" buttons to the
Exit Clock's `#trade` panel (which now shows "Connect a wallet to trade" with the connect choices instead of hiding),
"?" help on `/plan`, the market pages and `/stats`, a Phantom "unknown site" note, and three numbered steps on the home page.
No maths changed.

**Run 1** (deployment of `9979d8f`): burner `5vsg6P…` (ours, listed in `scripts/stats.ts`), funded by the app's sponsor and the faucet.
It created market `ASXmh3W6…` ([`5XNsFrzz…`](https://solscan.io/tx/5XNsFrzzFm7rEKq2avUYWbHtzM1HanTcxUFd4EjeNQBkqf8yFNYNYDtW4PoB3cb4EPyyecDgcjLMN29st64vR3Y9?cluster=devnet)),
then **failed**: clicking "Trade on it →" opened the Exit Clock **without** `#trade`, because a client-side `<Link>` dropped the hash.
Fixed in `cc8717b` (plain `<a>` for cross-page hash links) and redeployed.

**Run 2** (deployment of `cc8717b`), the same burner, with 0.05 SOL for fees from the dev wallet
([`5FdvwBae…`](https://solscan.io/tx/5FdvwBaeXL38p6Cxzv7zniGx2sLxTpDfFcSM4sixi9msKGX1Tg1MMEP58MGvEWwQF3YyniaRNgNxRekSuaDkE1ok?cluster=devnet))
because the faucet answered 429:
- **Create** (planner defaults $50 / 10% / 6 h / 24 h → seed $388.57): market `AqKS1K3o…`
  ([`2zDJ4oW3…`](https://solscan.io/tx/2zDJ4oW3iCMpfViUgNfv5S9ZjLXHjWwBjNSff7n8iUiUfr69Lopce1gn34D5xCKCgeB8MXWUqe69b52BgZXTAsHL?cluster=devnet)).
- **"Trade on it →"** went to `/m/AqKS1K3o…/position?network=devnet&usd=50&limit=0.1&window=6#trade`.

| Guarded buy, limit 10%, next 1 h | Preview (scenario) | Result | Balances (exact) |
|---|---|---|---|
| $200 | fails, 12.75% | **Refused by the guard** (12.75% vs 10.00%), nothing moved | 222.86 → 222.86 mUSDC, 0 → 0 YES |
| $50 | passes, 5.61% | **Landed** [`2NriAoex…`](https://solscan.io/tx/2NriAoexfh1f8ADTeirRXxUtXUmhKHaANyuAn7stnGyeG7YNDfJZbY1WptcgzPHEJX1WN5u4vU9SEhtTziCKoSaV?cluster=devnet) | 222.86 → 173.36 mUSDC, 0 → 94.356041 YES |

The Exit Clock then showed "Stops being exitable at ≤10% in 19 h 23 m (4 h 37 m before close)" (scenario).

**390 px check (production, iPhone 13 profile):** home, `/plan`, risk report, Exit Clock and `/stats` have no horizontal
overflow and no page errors; each "?" opens its panel; "Trade ↓" scrolls `#trade` into view below the header; a `#trade`
link with no wallet shows "Connect a wallet to trade"; `/stats` shows 5 "invited tester" badges.

## 17. Browser E2E on the redesign PREVIEW (branch `redesign`) — 8 Dec 2026, ~12:20 Lagos

Preview `https://exitra-git-redesign-lahds-projects.vercel.app` (commit `e596dae`, not production). Burner `14Nhgmf7…` (ours:
first SOL 0.05 from the dev wallet [`5sBnoTm3…`](https://solscan.io/tx/5sBnoTm3vqwy3miRVJDZuKW3qKt4cnunR7wpuaRrRzyfdtSGT3UsNxZXwysUgwQbzqqWpzKCrrTasCYQMb5wkNP7?cluster=devnet);
its mUSDC account created by the dev wallet [`2BRvoski…`](https://solscan.io/tx/2BRvoskiTNAB6b5iFu3Dt698jQJKYKtDVkFh7mQDZuoguGJapA6tFiPhV7v8y4XDGirEoJSngKjLMRVztcddr6xq?cluster=devnet);
100 mUSDC sent by Lahd from his Phantom, because the PREDICT faucet hit its daily cap and preview deployments have no SOL sponsor).

**Run 1** (`--plan-position 10 --plan-hours 24 --refuse-usd 40 --accept-usd 10`): planner $10 / 10% / 6 h / 24 h → seed $77.72;
created market `JCU3hd8D…` ([`3TZsYeSt…`](https://solscan.io/tx/3TZsYeStfykdyHo6BXNBx5Z8x45baSmknBMjhEWwroTAqMMpaeLbMm6pjsHFiA633EiFTYkCXivY2vPh6DFLmQR7?cluster=devnet));
"Trade on it →" opened `/m/JCU3hd8D…/position?network=devnet&usd=10&limit=0.1&window=6#trade`. The $40 buy was **rejected for
insufficient balance** (22.28 mUSDC left after the seed: our sizing error, not the guard), nothing moved; the $10 guarded buy (next 1 h,
5.61% vs 10%) **landed** [`3Z91xv5j…`](https://solscan.io/tx/3Z91xv5j4cFufhcPaz33WNXcao73KgEcigiu7KUjcnzVzo64UsCnym2mpepKvHQPevvKSg1ioQqxiSd5yZLJD3zC?cluster=devnet).
The script reported FAIL because the first buy was not a guard refusal.

**Run 2** (same market and burner, `--market JCU3hd8D… --refuse-usd 2 --refuse-hours 22 --accept-usd 2 --accept-hours 1`), E2E PASS:

| Guarded buy, limit 10% | Preview (scenario) | Result | Balances (exact) |
|---|---|---|---|
| $2, next 22 h | fails, 16.31% | **Refused by the guard** (16.31% vs 10.00%), nothing moved | 12.38 → 12.38 mUSDC, 18.87126 → 18.87126 YES |
| $2, next 1 h | passes, 6.23% | **Landed** [`54vMv6F1…`](https://solscan.io/tx/54vMv6F1iiyM8abRDmvDNz4dsTSaEx1wJPD53S6XkpYg9WndRf3g8eLXxq6EZhcmtTeUaPgPyS58UjS6j8b7xBou?cluster=devnet) | 12.38 → 10.40 mUSDC, 18.87126 → 22.485707 YES |

Exit Clock afterwards: "Stops being exitable at ≤10% in 17 h 37 m (6 h 23 m before close)" (scenario).

## 18. Demo video v4 recording on PRODUCTION — 8 Dec 2026, ~13:38 Lagos

Production `https://exitra-lahds-projects.vercel.app` (commit `6e54018`), recorded in one browser take at 1920×1080
(`docs/DEMO_SCRIPT.md`). Burner `89pjAGTo…` (ours: 0.08 SOL and its mUSDC account from the dev wallet
[`5vyPT6Rd…`](https://solscan.io/tx/5vyPT6RdfK121BQPxSUm76LESoyNxwFZUKT33M1KAk5V2o7AAS51m6RJ3tjsTMCCsyvp5Wg7XCgt7PAB7cWGgPXz?cluster=devnet);
430 mUSDC from Lahd's Phantom `51zKYMp1…` [`4E57dqKZ…`](https://solscan.io/tx/4E57dqKZD91TpotFHxZ9FyDcm7fZYiQGQoqvCTKbHmUkC3MNCmgH2Jk3s7gq7oKPnf7Tmtauw5YnjXLcmXXM2CJ2?cluster=devnet),
sent from a one-off local page because Phantom's Send screen failed).

Planner defaults $50 / 10% / 6 h before close / 24 h / 0.5 → seed **$388.57** (scenario). "Create market with this seed" created
market `bEyhb6tj…` ([`4vV12vFL…`](https://solscan.io/tx/4vV12vFLwvLi7g4TPDW9qmYHV3x3PWud1tgLzLvMAgsRX2iz4b8gKrmts9kbmarmry41U13WHyzkXvp92KMeYMRe?cluster=devnet),
memo `exitra:plan:v1 … seed=388.57`; burner mUSDC 430 → 41.43). "Trade on it →" opened the Trade panel; guard on, limit 10%.

| Guarded buy | Preview (scenario) | Result | Burner balances (exact) |
|---|---|---|---|
| $40, exitable for the next 23 h | fails: 76.03 YES would lose 16.06% | **Refused by the guard** (16.07% vs 10.00%), rejected before landing, no signature | 41.43 mUSDC, 0 YES (unchanged) |
| $40, exitable for the next 1 h | passes: 4.96% | **Landed** [`5sBFrVj1…`](https://solscan.io/tx/5sBFrVj1MtYwJ18MpyCyAoNdcLwzEeWAnh2zvQVePWBctxbWDUwDQWopdKQGyYc5Eb3QX2Cg9LXywaidVEEXBrnW?cluster=devnet); guard log `haircut_bps=496 limit_bps=1000` | 41.43 → 1.83 mUSDC, 0 → 76.032823 YES |

The preview and the program agree to the basis point (4.96% = 496 bps). The Exit Clock then read the position from the chain:
value $40.38, sell now $38.42, exit loss now 4.87% (exact); stops being exitable at ≤10% in 20 h 54 m, 3 h 5 m before close
(scenario). The same $40 is refused over 23 h and accepted over 1 h: the window, not the size, decides. PASS.
