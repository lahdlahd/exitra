//! Shared fixture loading for the guard tests.
use exitra_guard::math;

#[derive(serde::Deserialize)]
#[allow(dead_code)]
pub struct Case {
    pub p: f64,
    pub side: String,
    pub l_zero_bits: String,
    pub reserve_yes_bits: String,
    pub reserve_no_bits: String,
    pub last_accrual_ts: i64,
    pub end_ts: i64,
    pub now: i64,
    pub window_secs: i64,
    pub delta_raw: String,
    pub chain_out: f64,
    pub chain_bps: f64,
    pub ref_bps: f64,
    pub preview_bps: u32,
}

pub fn cases() -> Vec<Case> {
    serde_json::from_str(include_str!("../fixtures/cases.json")).unwrap()
}

pub fn curve_of(c: &Case) -> math::Curve {
    math::Curve {
        l_zero_bits: c.l_zero_bits.parse().unwrap(),
        reserve_yes_bits: c.reserve_yes_bits.parse().unwrap(),
        reserve_no_bits: c.reserve_no_bits.parse().unwrap(),
        last_accrual_ts: c.last_accrual_ts,
        end_ts: c.end_ts,
        total_lp_shares_bits: 1u128 << 48,
    }
}
