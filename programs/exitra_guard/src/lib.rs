//! EXITRA guard (devnet). Opt-in self-protection for PREDICT pm-AMM traders.
//!
//! Put `assert_exit_safe` after a pm-AMM swap in the SAME transaction: `[swap, assert_exit_safe]`. The program
//! enforces that shape: an earlier PREDICT instruction must include this market, none may come after the check, and
//! the token accounts must be the signer's associated token accounts (ATAs) for the market's YES and NO mints.
//! If the signer's YES/NO position, as it stands after the swap, would lose more than their policy's limit to exit
//! `min_exit_window_secs` from now, the instruction fails and the whole transaction reverts — no funds move.
//!
//! Limits (also in the README): the check reflects the state at the end of the transaction; later LP withdrawals or
//! trades can change the clock. The haircut assumes no LP withdrawals and an unchanged price until the window.
//! Unaudited.
use anchor_lang::prelude::*;

pub mod lut;
pub mod math;
pub mod pm_math;

declare_id!("5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ");

/// PREDICT pm-AMM program (same id on devnet and mainnet).
pub const PM_AMM_PROGRAM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/// SPL Token program.
pub const TOKEN_PROGRAM_ID: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
/// SPL Associated Token Account program.
pub const ATA_PROGRAM_ID: Pubkey = pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/// The signer's ATA for `mint` (SPL Token program).
pub fn ata_of(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[owner.as_ref(), TOKEN_PROGRAM_ID.as_ref(), mint.as_ref()], &ATA_PROGRAM_ID).0
}
/// sha256("account:Market")[0..8]
pub const MARKET_DISCRIMINATOR: [u8; 8] = [219, 190, 213, 55, 0, 227, 198, 154];
pub const MARKET_SIZE: usize = 443;

pub const MIN_HAIRCUT_BPS: u16 = 201; // the 2% fee alone is 200 bps
pub const MAX_HAIRCUT_BPS: u16 = 5000;
pub const MAX_WINDOW_SECS: u32 = 7 * 24 * 3600;

// Market byte offsets (state.rs field order; 8-byte discriminator first)
mod off {
    pub const YES_MINT: usize = 80;
    pub const NO_MINT: usize = 112;
    pub const END_TS: usize = 184;
    pub const L_ZERO: usize = 192;
    pub const RESERVE_YES: usize = 208;
    pub const RESERVE_NO: usize = 224;
    pub const LAST_ACCRUAL_TS: usize = 240;
    pub const TOTAL_LP_SHARES: usize = 296;
    pub const RESOLVED: usize = 312;
}

#[program]
pub mod exitra_guard {
    use super::*;

    pub fn set_policy(ctx: Context<SetPolicy>, max_exit_haircut_bps: u16, min_exit_window_secs: u32) -> Result<()> {
        require!(
            (MIN_HAIRCUT_BPS..=MAX_HAIRCUT_BPS).contains(&max_exit_haircut_bps),
            GuardError::LimitOutOfRange
        );
        require!(min_exit_window_secs <= MAX_WINDOW_SECS, GuardError::WindowOutOfRange);
        let p = &mut ctx.accounts.policy;
        p.owner = ctx.accounts.user.key();
        p.max_exit_haircut_bps = max_exit_haircut_bps;
        p.min_exit_window_secs = min_exit_window_secs;
        p.bump = ctx.bumps.policy;
        Ok(())
    }

    pub fn assert_exit_safe(ctx: Context<AssertExitSafe>) -> Result<()> {
        let user = ctx.accounts.user.key();
        let policy = &ctx.accounts.policy;

        // ---- market: owner, size, discriminator ----
        let market = &ctx.accounts.market;
        require_keys_eq!(*market.owner, PM_AMM_PROGRAM_ID, GuardError::MarketOwnerMismatch);
        let data = market.try_borrow_data()?;
        require!(data.len() == MARKET_SIZE, GuardError::NotAMarket);
        require!(data[..8] == MARKET_DISCRIMINATOR, GuardError::NotAMarket);
        require!(data[off::RESOLVED] == 0, GuardError::MarketResolved);
        let pk = |o: usize| Pubkey::new_from_array(data[o..o + 32].try_into().unwrap());
        let u128_at = |o: usize| u128::from_le_bytes(data[o..o + 16].try_into().unwrap());
        let i64_at = |o: usize| i64::from_le_bytes(data[o..o + 8].try_into().unwrap());
        let yes_mint = pk(off::YES_MINT);
        let no_mint = pk(off::NO_MINT);
        let curve = math::Curve {
            l_zero_bits: u128_at(off::L_ZERO),
            reserve_yes_bits: u128_at(off::RESERVE_YES),
            reserve_no_bits: u128_at(off::RESERVE_NO),
            last_accrual_ts: i64_at(off::LAST_ACCRUAL_TS),
            end_ts: i64_at(off::END_TS),
            total_lp_shares_bits: u128_at(off::TOTAL_LP_SHARES),
        };
        drop(data);

        // ---- the transaction's shape: a PREDICT instruction on this market before this one, none after ----
        check_instruction_order(&ctx.accounts.instructions, &market.key())?;

        // ---- the user's YES / NO token accounts: the signer's ATAs; token program, mint, owner ----
        require_keys_eq!(ctx.accounts.user_yes.key(), ata_of(&user, &yes_mint), GuardError::NotTheUsersAta);
        require_keys_eq!(ctx.accounts.user_no.key(), ata_of(&user, &no_mint), GuardError::NotTheUsersAta);
        let yes = read_token(&ctx.accounts.user_yes, &yes_mint, &user)?;
        let no = read_token(&ctx.accounts.user_no, &no_mint, &user)?;

        let now = Clock::get()?.unix_timestamp;
        let window = policy.min_exit_window_secs as i64;
        let limit = policy.max_exit_haircut_bps as u32;
        let mut worst = 0u32;
        if yes > 0 || no > 0 {
            // accrue once (the expensive part), then price each side held
            let w = math::at_window(&curve, now, window).map_err(|e| match e {
                math::MathError::WindowPastExpiry => error!(GuardError::WindowPastExpiry),
                math::MathError::InvalidState => error!(GuardError::InvalidMarketState),
            })?;
            for (side, amount) in [(math::Side::Yes, yes), (math::Side::No, no)] {
                if amount == 0 {
                    continue;
                }
                let e = math::exit_from(&w, side, amount);
                msg!(
                    "exitra: side={} amount={} out_at_window={} mark={} haircut_bps={} limit_bps={}",
                    if side == math::Side::Yes { "yes" } else { "no" },
                    amount,
                    e.out_raw,
                    e.mark_raw,
                    e.haircut_bps,
                    limit
                );
                if e.haircut_bps > limit {
                    msg!("ExitUnsafe{{haircut_bps: {}, limit_bps: {}}}", e.haircut_bps, limit);
                    return err!(GuardError::ExitUnsafe);
                }
                worst = worst.max(e.haircut_bps);
            }
        }
        // window past expiry also applies when the user holds nothing: the policy itself cannot be honoured
        require!(now.saturating_add(window) < curve.end_ts, GuardError::WindowPastExpiry);
        emit!(ExitChecked {
            user,
            market: ctx.accounts.market.key(),
            yes_amount: yes,
            no_amount: no,
            worst_haircut_bps: worst,
            limit_bps: limit,
            window_secs: policy.min_exit_window_secs,
            checked_at: now,
        });
        Ok(())
    }
}

/// Requires an earlier instruction to the PREDICT program that includes `market`, and no later one that does:
/// the check must see the position after the last pm-AMM instruction on this market in the transaction.
fn check_instruction_order(ix_sysvar: &UncheckedAccount, market: &Pubkey) -> Result<()> {
    use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};
    let info = ix_sysvar.to_account_info();
    let current = load_current_index_checked(&info)? as usize;
    let mut before = false;
    let mut i = 0usize;
    while let Ok(ix) = load_instruction_at_checked(i, &info) {
        if ix.program_id == PM_AMM_PROGRAM_ID && ix.accounts.iter().any(|a| a.pubkey == *market) {
            if i < current {
                before = true;
            } else if i > current {
                return err!(GuardError::PmAmmAfterCheck);
            }
        }
        i += 1;
    }
    require!(before, GuardError::NoPmAmmBeforeCheck);
    Ok(())
}

fn read_token(acc: &UncheckedAccount, mint: &Pubkey, owner: &Pubkey) -> Result<u64> {
    require_keys_eq!(*acc.owner, TOKEN_PROGRAM_ID, GuardError::NotATokenAccount);
    let d = acc.try_borrow_data()?;
    require!(d.len() >= 165, GuardError::NotATokenAccount);
    require!(&d[0..32] == mint.as_ref(), GuardError::MintMismatch);
    require!(&d[32..64] == owner.as_ref(), GuardError::TokenOwnerMismatch);
    Ok(u64::from_le_bytes(d[64..72].try_into().unwrap()))
}

#[derive(Accounts)]
pub struct SetPolicy<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(init_if_needed, payer = user, space = 8 + Policy::INIT_SPACE, seeds = [b"policy", user.key().as_ref()], bump)]
    pub policy: Account<'info, Policy>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AssertExitSafe<'info> {
    pub user: Signer<'info>,
    /// Bound to the signer by its seeds: another user's policy has a different address and fails the seeds check.
    #[account(seeds = [b"policy", user.key().as_ref()], bump = policy.bump)]
    pub policy: Account<'info, Policy>,
    /// CHECK: owner (PREDICT program), size and discriminator are checked in the handler.
    pub market: UncheckedAccount<'info>,
    /// CHECK: must be the user's ATA for market.yes_mint; token program owner, mint and owner checked in the handler.
    pub user_yes: UncheckedAccount<'info>,
    /// CHECK: must be the user's ATA for market.no_mint; token program owner, mint and owner checked in the handler.
    pub user_no: UncheckedAccount<'info>,
    /// CHECK: the instructions sysvar (address-checked), read to enforce `[pm-AMM swap, assert_exit_safe]`.
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
}

#[account]
#[derive(InitSpace)]
pub struct Policy {
    pub owner: Pubkey,
    pub max_exit_haircut_bps: u16,
    pub min_exit_window_secs: u32,
    pub bump: u8,
}

#[event]
pub struct ExitChecked {
    pub user: Pubkey,
    pub market: Pubkey,
    pub yes_amount: u64,
    pub no_amount: u64,
    pub worst_haircut_bps: u32,
    pub limit_bps: u32,
    pub window_secs: u32,
    pub checked_at: i64,
}

#[error_code]
pub enum GuardError {
    #[msg("Max exit haircut must be within 201..=5000 bps (the 2% fee alone is 200)")]
    LimitOutOfRange,
    #[msg("Exit window must be at most 7 days")]
    WindowOutOfRange,
    #[msg("Market account is not owned by the PREDICT pm-AMM program")]
    MarketOwnerMismatch,
    #[msg("Account is not a pm-AMM Market (size or discriminator)")]
    NotAMarket,
    #[msg("Market is resolved")]
    MarketResolved,
    #[msg("Market state cannot be priced")]
    InvalidMarketState,
    #[msg("Not an SPL token account")]
    NotATokenAccount,
    #[msg("Token account mint does not match the market's YES/NO mint")]
    MintMismatch,
    #[msg("Token account is not owned by the signer")]
    TokenOwnerMismatch,
    #[msg("The exit window reaches past the market's close")]
    WindowPastExpiry,
    #[msg("Position would lose more than the limit to exit at the window")]
    ExitUnsafe,
    // appended after the first devnet deploy; earlier codes keep their numbers
    #[msg("Token account is not the signer's associated token account for this market's mint")]
    NotTheUsersAta,
    #[msg("No pm-AMM instruction on this market before the check in this transaction")]
    NoPmAmmBeforeCheck,
    #[msg("A pm-AMM instruction on this market comes after the check in this transaction")]
    PmAmmAfterCheck,
}
