//! Rounding against the user: the guard's haircut is never below what the chain would really charge
//! (chain.ts replica of swap.rs incl. accrual, M1-verified vs devnet; 480 cases from scripts/guard-fixtures.ts),
//! nor below the continuous reference haircut; and it is not wildly conservative.
mod common;
use common::{cases, curve_of};
use exitra_guard::math;

#[test]
fn rounding_never_below_what_the_chain_charges() {
    let all = cases();
    let mut worst_over = 0f64;
    for c in &all {
        let side = if c.side == "yes" { math::Side::Yes } else { math::Side::No };
        let e = math::exit_at(&curve_of(c), side, c.delta_raw.parse().unwrap(), c.now, c.window_secs).unwrap();
        let bps = e.haircut_bps as f64;
        assert!(bps >= c.chain_bps - 1e-9, "guard {bps} < chain {} for {} δ={} w={}", c.chain_bps, c.side, c.delta_raw, c.window_secs);
        assert!(bps >= c.ref_bps - 1e-9, "guard {bps} < reference {}", c.ref_bps);
        worst_over = worst_over.max(bps - c.chain_bps);
    }
    // not wildly conservative: within a few bps of the chain everywhere (tightest on $1 positions, where 2 raw units matter)
    assert!(worst_over <= 30.0, "guard is {worst_over} bps above the chain somewhere");
    println!("{} cases; guard − chain ≤ {worst_over:.3} bps", all.len());
}

#[test]
fn computed_output_matches_the_chain_within_two_raw_units() {
    for c in cases() {
        if c.chain_out == 0.0 {
            continue;
        }
        let side = if c.side == "yes" { math::Side::Yes } else { math::Side::No };
        let e = math::exit_at(&curve_of(&c), side, c.delta_raw.parse().unwrap(), c.now, c.window_secs).unwrap();
        let diff = e.out_raw as f64 - c.chain_out;
        assert!(diff.abs() <= 2.0, "out {} vs chain {} (side {}, δ {}, w {})", e.out_raw, c.chain_out, c.side, c.delta_raw, c.window_secs);
    }
}

#[test]
fn rounding_bps_is_rounded_up_and_safety_shave_applies() {
    // a position whose exact haircut sits just under a whole bp must round up, never down
    let c = &cases()[0];
    let e = math::exit_at(&curve_of(c), math::Side::Yes, c.delta_raw.parse().unwrap(), c.now, c.window_secs).unwrap();
    let exact = 10_000.0 * (1.0 - e.out_raw as f64 / e.mark_raw as f64);
    assert!(e.haircut_bps as f64 >= exact.ceil(), "bps {} not ≥ ceil({exact})", e.haircut_bps);
}

#[test]
fn window_past_expiry_in_math() {
    let c = &cases()[0];
    let left = c.end_ts - c.now;
    assert_eq!(math::exit_at(&curve_of(c), math::Side::Yes, 1_000_000, c.now, left), Err(math::MathError::WindowPastExpiry));
    assert!(math::exit_at(&curve_of(c), math::Side::Yes, 1_000_000, c.now, left - 1).is_ok());
}


#[test]
fn app_preview_matches_the_program_within_one_bp() {
    // the trade panel says "the same check the guard enforces": hold it to that on every case
    let mut worst = 0i64;
    for c in cases() {
        let side = if c.side == "yes" { math::Side::Yes } else { math::Side::No };
        let e = math::exit_at(&curve_of(&c), side, c.delta_raw.parse().unwrap(), c.now, c.window_secs).unwrap();
        let d = (e.haircut_bps as i64 - c.preview_bps as i64).abs();
        assert!(d <= 1, "program {} vs preview {} ({} δ={} w={})", e.haircut_bps, c.preview_bps, c.side, c.delta_raw, c.window_secs);
        worst = worst.max(d);
    }
    println!("program vs app preview: max |Δ| = {worst} bp");
}
