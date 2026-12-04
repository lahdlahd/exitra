/**
 * Fixtures for the guard's rounding-against-the-user tests (programs/exitra_guard/tests/fixtures/cases.json).
 * For each case: market state as I80F48 bits, a position, a window; and the truth to compare against:
 *   - chainOut: what swap.rs would pay at now+window (chain.ts replica, M1-verified ≤1 raw unit vs devnet), incl. accrual
 *   - chainBps: 10000·(1 − chainOut / (δ·P)) as a float
 *   - refBps:   the continuous reference haircut (exact.ts ≡ exitra_reference.py)
 *   - previewBps: the trade panel's preview of the guard (clock.guardCheck)
 *   npx tsx scripts/guard-fixtures.ts
 */
import { writeFileSync } from "node:fs";
import { chain, clock, exact } from "@exitra/engine";

const Q = 2 ** 48;
const bits = (v: number) => BigInt(Math.round(v * Q)); // v·2^48 is exact in binary; round is a no-op above 2^53
const NOW = 1_800_000_000;
const T = 7 * 86400;
const cases: Record<string, unknown>[] = [];

for (const P of [0.1, 0.3, 0.5, 0.7, 0.9]) {
  for (const l0Usd of [0.5, 3.2231761657, 20]) {
    for (const windowH of [1, 6, 24, 72]) {
      for (const posUsd of [1, 10, 100, 1000]) {
        for (const side of ["yes", "no"] as const) {
          const lZero = l0Usd * 1e6;
          const r = chain.reservesFromPrice(P, chain.lEffective(lZero, T));
          const st: chain.CurveState = {
            lZero: Number(bits(lZero)) / Q,
            reserveYes: Number(bits(r.x)) / Q,
            reserveNo: Number(bits(r.y)) / Q,
            lastAccrualTs: NOW,
            endTs: NOW + T,
            totalLpShares: 1,
            resolved: false,
          };
          const price = chain.spotPrice(st);
          const sidePrice = side === "yes" ? price : 1 - price;
          const deltaRaw = BigInt(Math.max(1, Math.round((posUsd / sidePrice) * 1e6)));
          const delta = Number(deltaRaw);
          const window = windowH * 3600;
          let chainOut: number | null = null;
          try {
            chainOut = Number(chain.quoteSwap(st, side === "yes" ? "yesToUsdc" : "noToUsdc", deltaRaw, NOW + window).userReceives);
          } catch {
            chainOut = 0; // the program would refuse the sell (InsufficientOutput): no exit at all
          }
          const mark = delta * sidePrice;
          const lEffUsd = exact.lEffAt(l0Usd, T - window);
          const refBps = 10_000 * exact.haircut(delta / 1e6, P, lEffUsd, side);
          cases.push({
            p: P,
            side,
            l_zero_bits: bits(lZero).toString(),
            reserve_yes_bits: bits(r.x).toString(),
            reserve_no_bits: bits(r.y).toString(),
            last_accrual_ts: NOW,
            end_ts: NOW + T,
            now: NOW,
            window_secs: window,
            delta_raw: deltaRaw.toString(),
            chain_out: chainOut,
            chain_bps: 10_000 * (1 - chainOut / mark),
            ref_bps: refBps,
            // the app's off-chain preview of the guard (clock.guardCheck); the Rust tests require |program − preview| ≤ 1 bp
            preview_bps: clock.guardCheck(st, NOW, side, deltaRaw, 10_000, window).haircutBps,
          });
        }
      }
    }
  }
}
const out = new URL("../programs/exitra_guard/tests/fixtures/cases.json", import.meta.url).pathname;
writeFileSync(out, JSON.stringify(cases, null, 0) + "\n");
console.log(`${cases.length} cases → ${out}`);
