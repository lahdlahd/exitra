//! Exit haircut at a future time, in I80F48, rounded AGAINST the user.
//!
//! `sqrt_fixed`, `mul_q48` and `xy_from_u_fast` are copied from sparkfun-labs/pm-amm
//! (anchor/programs/pm_amm/src/pm_math.rs, MIT License, Copyright (c) 2026 MattDgn), so the guard computes a sell
//! with the same curve, LUT and fixed-point steps as the pm-AMM program's `compute_swap_output` (YES/NO → USDC).
//!
//! What it computes, for a position of `delta` raw tokens, `window` seconds from now:
//!   z      = (y − x) / L_eff(last_accrual_ts)              (price is preserved by accrual)
//!   L_w    = L_0 · √(end_ts − (now + window))               (WindowPastExpiry if ≤ 0)
//!   (x_w, y_w) = xy(z, L_w)                                  (the accrued reserves at that time)
//!   YES:  z1 = clamp(z − δ/L_w), gross = y_w − y(z1)        NO: z1 = clamp(z + δ/L_w), gross = x_w − x(z1)
//!   out    = trunc_u64(gross) − floor(trunc·200/10000)     (swap.rs: fee floored, output truncated)
//!   mark   = δ · Φ(z) (YES) or δ · (1 − Φ(z)) (NO)
//!   haircut_bps = ceil(10000 · (1 − out_safe / mark_safe)) + SAFETY_BPS
//! Rounding against the user (so the guard never passes a position that is in fact over the limit):
//!   out_safe  = out − SAFETY_RAW (absorbs LUT ~1e-11 and fixed-point differences vs the chain), floored at 0
//!   mark_safe = mark rounded UP to a whole raw unit
//!   bps rounded UP.
use fixed::types::I80F48;

use crate::{lut, pm_math};

pub const SWAP_FEE_BPS: u64 = 200;
/// Raw units shaved off the computed output before comparing (rounding against the user).
pub const SAFETY_RAW: u64 = 2;
/// Bps added to the haircut (rounding against the user): PREDICT's erf/Acklam approximations can charge up to
/// ~1.15 bps less than the continuous reference (exitra_reference.py); 2 bps keeps the guard above both.
pub const SAFETY_BPS: u32 = 2;

const ZERO: I80F48 = I80F48::ZERO;
const ONE: I80F48 = I80F48::ONE;
const TWO: I80F48 = I80F48::lit("2");
const NEWTON_EPSILON: I80F48 = I80F48::lit("0.0000000000001");
const Z_CLAMP_LO: I80F48 = I80F48::lit("-5.9");
const Z_CLAMP_HI: I80F48 = I80F48::lit("5.9");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Yes,
    No,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MathError {
    WindowPastExpiry,
    InvalidState,
}

/// Copied from pm_math.rs: fixed-point sqrt via Newton's method.
pub fn sqrt_fixed(x: I80F48) -> Option<I80F48> {
    if x < ZERO {
        return None;
    }
    if x == ZERO {
        return Some(ZERO);
    }
    let bits = x.to_bits();
    let guess_bits = (bits >> 1) + (1i128 << 47);
    let mut guess = I80F48::from_bits(guess_bits);
    if guess <= ZERO {
        guess = ONE;
    }
    for _ in 0..20 {
        let next = (guess + x / guess) / TWO;
        let diff = if next > guess { next - guess } else { guess - next };
        if diff < NEWTON_EPSILON {
            return Some(next);
        }
        guess = next;
    }
    Some(guess)
}

/// Copied from pm_math.rs: Q48 multiply without i128 overflow.
#[inline(always)]
fn mul_q48(a: i128, b: i128) -> i128 {
    let a_hi = a >> 48;
    let a_lo = (a & 0xFFFF_FFFF_FFFF) as u64;
    let b_hi = b >> 48;
    let b_lo = (b & 0xFFFF_FFFF_FFFF) as u64;
    let ll = (a_lo as i128) * (b_lo as i128);
    let lh = (a_lo as i128) * b_hi;
    let hl = a_hi * (b_lo as i128);
    let hh = a_hi * b_hi;
    (ll >> 48) + lh + hl + (hh << 48)
}

/// Copied from pm_math.rs: (x, y) from u and L_eff using the LUT.
#[inline(always)]
pub fn xy_from_u_fast(u: I80F48, l_eff: I80F48) -> (I80F48, I80F48) {
    let phi_u = lut::phi_lut(u);
    let cdf_u = lut::cdf_lut(u);
    let ub = u.to_bits();
    let lb = l_eff.to_bits();
    let base = mul_q48(ub, cdf_u.to_bits()) + phi_u.to_bits();
    let x = mul_q48(lb, base - ub);
    let y = mul_q48(lb, base);
    (I80F48::from_bits(x), I80F48::from_bits(y))
}

/// The market fields the check needs (I80F48 bits as stored on-chain).
#[derive(Debug, Clone, Copy)]
pub struct Curve {
    pub l_zero_bits: u128,
    pub reserve_yes_bits: u128,
    pub reserve_no_bits: u128,
    pub last_accrual_ts: i64,
    pub end_ts: i64,
    /// total_lp_shares bits; 0 means accrual is a no-op (accrual.rs)
    pub total_lp_shares_bits: u128,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Exit {
    /// what the sell would pay at the window, after fee, before the safety shave (raw units)
    pub out_raw: u64,
    /// mark value at today's price, rounded up (raw units)
    pub mark_raw: u64,
    /// haircut in bps, rounded against the user
    pub haircut_bps: u32,
}

/// accrual.rs `compute_accrual` reserves (unchanged maths): reserves at time `t` from the stored state.
fn accrued_reserves(c: &Curve, t: i64) -> Result<(I80F48, I80F48), MathError> {
    let x = I80F48::from_bits(c.reserve_yes_bits as i128);
    let y = I80F48::from_bits(c.reserve_no_bits as i128);
    let l0 = I80F48::from_bits(c.l_zero_bits as i128);
    if c.total_lp_shares_bits == 0 || l0 == ZERO {
        return Ok((x, y));
    }
    let clamped = t.min(c.end_ts);
    if clamped - c.last_accrual_ts <= 0 {
        return Ok((x, y));
    }
    let t_old = c.end_ts - c.last_accrual_ts;
    let t_new = c.end_ts - clamped;
    if t_new <= 0 {
        return Ok((ZERO, ZERO));
    }
    let bad = |_| MathError::InvalidState;
    let l_old = pm_math::l_effective(l0, t_old).map_err(bad)?;
    let l_new = pm_math::l_effective(l0, t_new).map_err(bad)?;
    let raw = pm_math::price_from_reserves(x, y, l_old).map_err(bad)?;
    let price = raw.max(pm_math::PRICE_LOWER_BOUND).min(pm_math::PRICE_UPPER_BOUND);
    pm_math::reserves_from_price(price, l_new).map_err(bad)
}

/// State at `now + window` (accrued once), shared by both sides.
#[derive(Debug, Clone, Copy)]
pub struct AtWindow {
    x: I80F48,
    y: I80F48,
    l_t: I80F48,
    p_yes: I80F48,
}

/// Accrue to `now + window` exactly as accrue_first would, and read today's price (z at L_eff(last_accrual_ts)).
pub fn at_window(c: &Curve, now: i64, window_secs: i64) -> Result<AtWindow, MathError> {
    let t = now.checked_add(window_secs).ok_or(MathError::InvalidState)?;
    if c.end_ts.checked_sub(t).ok_or(MathError::InvalidState)? <= 0 {
        return Err(MathError::WindowPastExpiry);
    }
    let l0 = I80F48::from_bits(c.l_zero_bits as i128);
    if l0 <= ZERO || c.end_ts - c.last_accrual_ts <= 0 {
        return Err(MathError::InvalidState);
    }
    let bad = |_| MathError::InvalidState;
    let l_last = pm_math::l_effective(l0, c.end_ts - c.last_accrual_ts).map_err(bad)?;
    let x0 = I80F48::from_bits(c.reserve_yes_bits as i128);
    let y0 = I80F48::from_bits(c.reserve_no_bits as i128);
    let p_yes = pm_math::price_from_reserves(x0, y0, l_last).map_err(bad)?;
    let (x, y) = accrued_reserves(c, t)?;
    let l_t = pm_math::l_effective(l0, c.end_ts - t).map_err(bad)?;
    Ok(AtWindow { x, y, l_t, p_yes })
}

/// Haircut of selling `delta_raw` tokens of `side` at the window, as swap.rs would execute it then
/// (compute_swap_output, output truncated to u64, fee floored), vs the mark at today's price; rounded against the user.
pub fn exit_from(w: &AtWindow, side: Side, delta_raw: u64) -> Exit {
    let d = I80F48::from_num(delta_raw);
    let side_in = match side {
        Side::Yes => pm_math::SwapSide::Yes,
        Side::No => pm_math::SwapSide::No,
    };
    let gross_u64: u64 = match pm_math::compute_swap_output(w.x, w.y, w.l_t, d, side_in, pm_math::SwapSide::Usdc) {
        Ok(r) if r.output > ZERO => r.output.to_num::<u64>(),
        _ => 0, // the program would refuse the sell: no exit
    };
    let fee = gross_u64 * SWAP_FEE_BPS / 10_000;
    let out_raw = gross_u64 - fee;
    let price = match side {
        Side::Yes => w.p_yes,
        Side::No => ONE - w.p_yes,
    };
    let mark_raw: u64 = (d * price).ceil().to_num::<u64>().max(1);
    let out_safe = out_raw.saturating_sub(SAFETY_RAW);
    let haircut_bps = if out_safe >= mark_raw {
        0
    } else {
        let num = (mark_raw - out_safe) as u128 * 10_000;
        num.div_ceil(mark_raw as u128) as u32
    } + SAFETY_BPS;
    Exit { out_raw, mark_raw, haircut_bps }
}

/// Convenience: one side, one call.
pub fn exit_at(c: &Curve, side: Side, delta_raw: u64, now: i64, window_secs: i64) -> Result<Exit, MathError> {
    Ok(exit_from(&at_window(c, now, window_secs)?, side, delta_raw))
}
