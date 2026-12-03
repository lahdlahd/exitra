//! Prints chain fixtures (JSON lines) from PREDICT's real pm_math.rs + lut.rs in I80F48.
//! Each case: build reserves at price P with L_eff at last_accrual (as a deposit would), run the
//! accrual exactly as accrual.rs::compute_accrual does, then compute_swap_output exactly as swap.rs.
#[macro_use]
mod shim;
#[allow(dead_code)]
mod lut;
#[allow(dead_code)]
mod pm_math;

use fixed::types::I80F48;
use pm_math::*;

fn dir_name(i: SwapSide, o: SwapSide) -> &'static str {
    match (i, o) {
        (SwapSide::Usdc, SwapSide::Yes) => "usdcToYes",
        (SwapSide::Usdc, SwapSide::No) => "usdcToNo",
        (SwapSide::Yes, SwapSide::Usdc) => "yesToUsdc",
        (SwapSide::No, SwapSide::Usdc) => "noToUsdc",
        (SwapSide::Yes, SwapSide::No) => "yesToNo",
        (SwapSide::No, SwapSide::Yes) => "noToYes",
        _ => unreachable!(),
    }
}

fn main() {
    let dirs = [
        (SwapSide::Yes, SwapSide::Usdc),
        (SwapSide::No, SwapSide::Usdc),
        (SwapSide::Usdc, SwapSide::Yes),
        (SwapSide::Usdc, SwapSide::No),
    ];
    let now: i64 = 2_000_000_000;
    let mut first = true;
    println!("[");
    // seed budgets in raw units, prices, time left, time since accrual, trade sizes
    for &budget in &[200_000_000u64, 1_000_000_000, 25_000_000_000] {
        for &p_bps in &[300u32, 1500, 5000, 6200, 9100] {
            for &secs_left in &[400i64, 3_600, 86_400, 604_800] {
                for &since in &[0i64, 7, 3_000] {
                    for &amt in &[1u64, 1_000_000, 37_000_000, 400_000_000] {
                        for &(si, so) in &dirs {
                            let end_ts = now + secs_left;
                            let last = now - since;
                            let price0 = I80F48::from_num(p_bps) / I80F48::from_num(10_000);
                            let t_old = end_ts - last;
                            // L0 = budget / (c_max(P) * sqrt(tau)) — as suggest_l_zero_for_max_reserve
                            let l_zero = match suggest_l_zero_for_max_reserve(budget, t_old, price0) {
                                Ok(v) => v,
                                Err(_) => continue,
                            };
                            let l_old = l_effective(l_zero, t_old).unwrap();
                            let (x0, y0) = reserves_from_price(price0, l_old).unwrap();
                            // ---- accrual.rs::compute_accrual (copied logic) ----
                            let (x, y) = if since > 0 {
                                let l_new = l_effective(l_zero, end_ts - now).unwrap();
                                let raw = price_from_reserves(x0, y0, l_old).unwrap();
                                let pr = raw.max(PRICE_LOWER_BOUND).min(PRICE_UPPER_BOUND);
                                reserves_from_price(pr, l_new).unwrap()
                            } else {
                                (x0, y0)
                            };
                            // ---- swap.rs handler ----
                            let usdc_in = matches!(si, SwapSide::Usdc);
                            let fee_in = if usdc_in { amt * 200 / 10_000 } else { 0 };
                            let swap_in = amt - fee_in;
                            if swap_in == 0 {
                                continue;
                            }
                            let l_eff = l_effective(l_zero, end_ts - now).unwrap();
                            let res = match compute_swap_output(x, y, l_eff, I80F48::from_num(swap_in), si, so) {
                                Ok(r) => r,
                                Err(_) => continue,
                            };
                            let out = res.output.max(I80F48::ZERO).to_num::<u64>();
                            if !first {
                                println!(",");
                            }
                            first = false;
                            print!(
                                "{{\"dir\":\"{}\",\"amount\":\"{}\",\"now\":{},\"endTs\":{},\"lastAccrualTs\":{},\"lZeroBits\":\"{}\",\"xBits\":\"{}\",\"yBits\":\"{}\",\"output\":\"{}\",\"xNewBits\":\"{}\",\"yNewBits\":\"{}\"}}",
                                dir_name(si, so), amt, now, end_ts, last,
                                l_zero.to_bits(), x0.to_bits(), y0.to_bits(), out,
                                res.x_new.to_bits(), res.y_new.to_bits()
                            );
                        }
                    }
                }
            }
        }
    }
    println!("\n]");
}
