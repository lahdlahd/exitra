# VERIFY — how EXITRA's numbers are checked

Every number EXITRA shows is either **exact** (computed from on-chain state with the program's own maths) or a **scenario** (stated assumption). This file lists the checks behind "exact".

## 1. Engine vs live devnet (M1 gate) — PASSED, 3 Dec 2026

`scripts/verify-quotes.ts` simulates real sells from a devnet wallet and compares EXITRA's quote with what the program pays.

- The simulation returns the post-state of the wallet's USDC account, the market, and the **Clock sysvar**, so the quote is computed at the validator's own unix time.
- A case is discarded if the market or the USDC account changed while it was being checked.
- Pass criterion: |quote − paid| ≤ 1 raw unit (1e-6 USDC) in every case, on ≥ 3 markets.

**Result: 30/30 cases exact (difference 0 raw units in every case), 5 markets.** Post-trade reserves matched to ≤ 2.8e-5 raw units.

| Market | Price at test | Closes | Cases |
|---|---|---|---|
| `Zrr5ib2r…` SOL > $70 on Dec 4 20:00 UTC | 0.505 | ~22 h | 6/6 exact |
| `HZrsbLLa…` Solana Up or Down on December 4? | 0.693 | ~19 h | 6/6 exact |
| `AuT6zELZ…` Ethereum Up or Down on December 4? | 0.658 | ~19 h | 6/6 exact |
| `8F2HkUvx…` BTC > $56,000 on Dec 14 20:00 UTC | 0.382 | ~262 h | 6/6 exact |
| `Earj3ksE…` Gold > $3,650 on Dec 14 20:00 UTC | 0.635 | ~262 h | 6/6 exact |

Each market: YES→USDC and NO→USDC at 1%, 25% and 100% of the wallet's position. Slots 529172579–529172847.
Raw evidence (every quote, simulated payout, slot, clock time, and the 10 buy transaction signatures): `docs/verify-runs/verify-quotes-2026-12-03T22-24-01-011Z.json`.

Reproduce (devnet wallet with a little SOL and mUSDC):

```
npm install
npx tsx scripts/verify-quotes.ts --buy 5
```

### 1b. Post-upgrade recheck — 4 Dec 2026, 20:23 Lagos (not a new M1 pass)

After the toolchain upgrade (`docs/TOOLCHAIN.md`: Agave 4.4.2, Anchor 1.2.2; the JS side and `chain.ts` unchanged),
`verify-quotes.ts` was rerun with **no buys** on the two M1 markets that are still open and where the dev wallet
already holds tokens:

`npx tsx scripts/verify-quotes.ts --market 8F2HkUvxz9QVxKTvmFoRAok4hid1g5CEo2GCkTHo5TVj --market Earj3ksEXidnoehR3mNQwXGpUfCgJdanZznt3uhJHjJ8 --min-markets 2`

- 12 sell cases (3 sizes × YES/NO × 2 markets), **all 0 raw units** from `simulateTransaction`, slots 529,487,385–529,487,431.
- Evidence: `docs/verify-runs/verify-quotes-2026-12-04T19-23-00-182Z.json`.
- The script prints "M1 gate (≥2 markets, no failures): PASSED" because `--min-markets 2` was passed. This is a
  recheck that the quote path still matches the chain after the upgrade; the M1 gate (≥3 markets) is the 3 Dec run above.
- An earlier rerun without `--market` (evidence `…T19-10-31-022Z.json`, `…T19-10-51-073Z.json`) picked today's most
  liquid markets, where the wallet holds tokens in only one; 6/6 cases at 0 raw units, the rest skipped.

## 2. Engine vs PREDICT's Rust code (offline)

`reference/chain-harness` compiles PREDICT's own `pm_math.rs` and `lut.rs` with the real I80F48 `fixed` crate and emits 2,880 swap cases (3 seed sizes × 5 prices × 4 times-left × 3 accrual gaps × 4 sizes × 4 directions). `packages/engine/src/chain.ts` reproduces **2,376/2,376 executable cases exactly** (0 raw units); the other 504 are refused by both (output 0).

## 3. Exact maths vs the reference engine (offline)

`packages/engine/src/exact.ts` (planner, exit clock, scenarios) reproduces `reference/exitra_reference.py`:
- PREDICT's `oracle/test_vectors.json`: 36/36 checks.
- Appendix A of the build brief to 1e-6 (e.g. $2,056 seed, 25.37 h clock, 10.000000% forward check).
- A 300-point grid of sells, haircuts, k* and planner cases to 1e-9.

Run: `npm test` (52 tests).

## 4. Fresh clone (M5), 7 Dec 2026

The private GitHub repo was cloned at `310d99f` into an empty directory and the README's steps were followed, with
no env file:
- `npm ci` → `npm test`: engine 77, sdk 17, widget 7, web 8, all passed.
- `npm run reference` (scipy in a fresh venv): 0 failure(s).
- Web: `tsc --noEmit` clean; `next build` compiled.
- `npm run dev`, no env: `/`, `/plan`, `/stats`, the risk report and Exit Clock of devnet market `5PHyp7Ey…`, and
  `/api/report/<market>`: all HTTP 200, with live devnet data.
- **Rust:** `RUSTUP_TOOLCHAIN=1.98.1 anchor build` → `cargo +1.98.1 test -p exitra_guard`: 18 + 5 = 23 passed.
  The tests load the built `.so`, so they fail with "couldn't read … exitra_guard.so" if run before the build; the
  README now says so.
- **Same binary:** the clone's `.so` stripped hash is `7b9de3475121d5206999aef90947d1316fc5621017f454c23673e5452aa61315`
  (506,353 bytes). That is equal to a `solana program dump` of the devnet guard taken the same hour.

## Why two maths modes

On-chain accrual re-derives reserves through an approximate `erf` (Abramowitz–Stegun 7.1.26, error ≈ 1.5e-7). With reserves around 1e9–1e13 raw units, exact-Φ maths would be off by many raw units, so **live quotes use `chain.ts`**, a line-by-line port of the program's maths. The planner and clock use exact maths; the difference there is ~1e-7 relative and they are labelled scenarios anyway.

## What these checks do not prove

- A quote is exact for the chain state and time it was computed at. A later trade or LP withdrawal changes it.
- Exit-clock and planner outputs are scenarios: they assume no LP withdrawals, the stated price band, and that the position is the only exit at that moment.
