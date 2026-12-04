//! Guard tests.
//! Rounding tests are in tests/math.rs.
//! - one failing test per check: market owner, discriminator/size, mint, token-account owner, token program, signer,
//!   ATA address, instruction order (pm-AMM on this market before, none after), window past expiry, policy bounds;
//!   plus accepted and refused (ExitUnsafe) happy paths.
//! A no-op program (tests/fixtures/noop.so) stands in for PREDICT at its address, so `fake_swap` is "a pm-AMM
//! instruction on this market" for the order checks; the market maths is read from the fabricated account.
use {
    anchor_lang::{
        prelude::{Clock, Pubkey},
        solana_program::{instruction::Instruction, system_program},
        InstructionData, ToAccountMetas,
    },
    exitra_guard::{math, GuardError, MARKET_DISCRIMINATOR, PM_AMM_PROGRAM_ID, TOKEN_PROGRAM_ID},
    litesvm::LiteSVM,
    solana_account::Account,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

// ---------------------------------------------------------------- rounding against the user

mod common;
use common::{cases, curve_of};

// ---------------------------------------------------------------- program tests (LiteSVM)

const NOW: i64 = 1_800_000_000;
const T: i64 = 7 * 86_400;

struct Env {
    svm: LiteSVM,
    user: Keypair,
    market: Pubkey,
    yes_mint: Pubkey,
    no_mint: Pubkey,
    user_yes: Pubkey,
    user_no: Pubkey,
}

fn market_data(yes_mint: &Pubkey, no_mint: &Pubkey, c: &math::Curve) -> Vec<u8> {
    let mut d = vec![0u8; 443];
    d[..8].copy_from_slice(&MARKET_DISCRIMINATOR);
    d[80..112].copy_from_slice(yes_mint.as_ref());
    d[112..144].copy_from_slice(no_mint.as_ref());
    d[184..192].copy_from_slice(&c.end_ts.to_le_bytes());
    d[192..208].copy_from_slice(&c.l_zero_bits.to_le_bytes());
    d[208..224].copy_from_slice(&c.reserve_yes_bits.to_le_bytes());
    d[224..240].copy_from_slice(&c.reserve_no_bits.to_le_bytes());
    d[240..248].copy_from_slice(&c.last_accrual_ts.to_le_bytes());
    d[296..312].copy_from_slice(&c.total_lp_shares_bits.to_le_bytes());
    d
}

fn token_data(mint: &Pubkey, owner: &Pubkey, amount: u64) -> Vec<u8> {
    let mut d = vec![0u8; 165];
    d[0..32].copy_from_slice(mint.as_ref());
    d[32..64].copy_from_slice(owner.as_ref());
    d[64..72].copy_from_slice(&amount.to_le_bytes());
    d[108] = 1; // AccountState::Initialized
    d
}

fn put(svm: &mut LiteSVM, key: Pubkey, owner: Pubkey, data: Vec<u8>) {
    svm.set_account(key, Account { lamports: 10_000_000, data, owner, executable: false, rent_epoch: 0 }).unwrap();
}

/// $1,000 seeded at P = 0.5 over 7 days (Appendix A market: L0 = 3.2231761657 USD units).
fn appendix_curve() -> math::Curve {
    let g = cases();
    let c = g
        .iter()
        .find(|c| c.p == 0.5 && (c.l_zero_bits.parse::<f64>().unwrap() / 2f64.powi(48) - 3_223_176.1657).abs() < 1.0)
        .expect("appendix case in grid");
    curve_of(c)
}

fn setup(yes_amount: u64, no_amount: u64) -> Env {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/exitra_guard.so"));
    svm.add_program(exitra_guard::id(), bytes).unwrap();
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = NOW;
    svm.set_sysvar(&clock);
    svm.add_program(PM_AMM_PROGRAM_ID, include_bytes!("fixtures/noop.so")).unwrap();
    let user = Keypair::new();
    svm.airdrop(&user.pubkey(), 2_000_000_000).unwrap();
    let (market, yes_mint, no_mint) = (Pubkey::new_unique(), Pubkey::new_unique(), Pubkey::new_unique());
    let (user_yes, user_no) = (exitra_guard::ata_of(&user.pubkey(), &yes_mint), exitra_guard::ata_of(&user.pubkey(), &no_mint));
    let mut curve = appendix_curve();
    curve.last_accrual_ts = NOW;
    curve.end_ts = NOW + T;
    put(&mut svm, market, PM_AMM_PROGRAM_ID, market_data(&yes_mint, &no_mint, &curve));
    put(&mut svm, user_yes, TOKEN_PROGRAM_ID, token_data(&yes_mint, &user.pubkey(), yes_amount));
    put(&mut svm, user_no, TOKEN_PROGRAM_ID, token_data(&no_mint, &user.pubkey(), no_amount));
    Env { svm, user, market, yes_mint, no_mint, user_yes, user_no }
}

fn policy_pda(user: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"policy", user.as_ref()], &exitra_guard::id()).0
}

/// ComputeBudget SetComputeUnitLimit(1.4M), as the app sets for pm-AMM transactions.
fn cu_limit() -> Instruction {
    let mut data = vec![2u8];
    data.extend_from_slice(&1_400_000u32.to_le_bytes());
    Instruction::new_with_bytes(Pubkey::from_str_const("ComputeBudget111111111111111111111111111111"), &data, vec![])
}

fn send(svm: &mut LiteSVM, ixs: &[Instruction], payer: &Keypair, signers: &[&Keypair]) -> Result<Vec<String>, (u32, Vec<String>)> {
    let mut all = vec![cu_limit()];
    all.extend_from_slice(ixs);
    let ixs = &all[..];
    let msg = Message::new_with_blockhash(ixs, Some(&payer.pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    match svm.send_transaction(tx) {
        Ok(m) => Ok(m.logs),
        Err(f) => {
            let code = match f.err.clone() {
                solana_transaction_error::TransactionError::InstructionError(_, solana_instruction_error::InstructionError::Custom(c)) => c,
                _ => u32::MAX,
            };
            Err((code, f.meta.logs))
        }
    }
}

fn set_policy_ix(user: &Pubkey, bps: u16, window: u32) -> Instruction {
    Instruction::new_with_bytes(
        exitra_guard::id(),
        &exitra_guard::instruction::SetPolicy { max_exit_haircut_bps: bps, min_exit_window_secs: window }.data(),
        exitra_guard::accounts::SetPolicy { user: *user, policy: policy_pda(user), system_program: system_program::ID }.to_account_metas(None),
    )
}

fn assert_only_ix(e: &Env) -> Instruction {
    Instruction::new_with_bytes(
        exitra_guard::id(),
        &exitra_guard::instruction::AssertExitSafe {}.data(),
        exitra_guard::accounts::AssertExitSafe {
            user: e.user.pubkey(),
            policy: policy_pda(&e.user.pubkey()),
            market: e.market,
            user_yes: e.user_yes,
            user_no: e.user_no,
            instructions: solana_instructions_sysvar::ID,
        }
        .to_account_metas(None),
    )
}

/// An instruction to the program at PREDICT's address that includes `market` (the no-op fixture accepts it).
fn fake_swap(market: &Pubkey) -> Instruction {
    Instruction::new_with_bytes(PM_AMM_PROGRAM_ID, &[0u8; 8], vec![anchor_lang::solana_program::instruction::AccountMeta::new_readonly(*market, false)])
}

/// The guarded shape: [pm-AMM instruction on this market, assert_exit_safe].
fn assert_ix(e: &Env) -> Vec<Instruction> {
    vec![fake_swap(&e.market), assert_only_ix(e)]
}

fn with_policy(mut e: Env, bps: u16, window: u32) -> Env {
    let u = e.user.insecure_clone();
    send(&mut e.svm, &[set_policy_ix(&u.pubkey(), bps, window)], &u, &[&u]).expect("set_policy");
    e
}

const fn code(err: GuardError) -> u32 {
    6000 + err as u32
}

// 200 YES (~$100) in the Appendix A market: 5.1% now, 10.2% at 24 h before close, 18.3% at 6 h.
const POS: u64 = 200_000_000;

#[test]
fn accepts_when_within_limit_and_emits_numbers() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600); // 10% limit, next hour
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    let logs = send(&mut e.svm, &ix, &u, &[&u]).expect("should pass");
    assert!(logs.iter().any(|l| l.contains("exitra: side=yes") && l.contains("limit_bps=1000")), "{logs:?}");
    let cu = logs.iter().find(|l| l.contains(&exitra_guard::id().to_string()) && l.contains("consumed")).cloned().unwrap_or_default();
    println!("compute: {cu}");
}

#[test]
fn both_sides_fit_the_compute_budget_with_a_swap() {
    let mut e = with_policy(setup(POS, POS), 5000, 3600);
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    let logs = send(&mut e.svm, &ix, &u, &[&u]).expect("should pass");
    let line = logs.iter().find(|l| l.contains(&exitra_guard::id().to_string()) && l.contains("consumed")).unwrap();
    let used: u64 = line.split_whitespace().nth(3).unwrap().parse().unwrap();
    println!("compute (YES + NO held): {used}");
    assert!(used + 540_000 <= 1_400_000, "guard {used} CU + swap ~540k CU exceeds 1.4M");
}

#[test]
fn refuses_exit_unsafe() {
    // window = 7 d − 6 h: the haircut at that moment is 18.3% > 10%
    let mut e = with_policy(setup(POS, 0), 1000, (T - 6 * 3600) as u32);
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    let (c, logs) = send(&mut e.svm, &ix, &u, &[&u]).unwrap_err();
    assert_eq!(c, code(GuardError::ExitUnsafe), "{logs:?}");
    assert!(logs.iter().any(|l| l.contains("ExitUnsafe{haircut_bps: 18")), "{logs:?}");
}

#[test]
fn refuses_market_with_wrong_owner() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let data = e.svm.get_account(&e.market).unwrap().data;
    put(&mut e.svm, e.market, Pubkey::new_unique(), data);
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::MarketOwnerMismatch));
}

#[test]
fn refuses_wrong_discriminator() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let mut data = e.svm.get_account(&e.market).unwrap().data;
    data[0] ^= 0xff;
    put(&mut e.svm, e.market, PM_AMM_PROGRAM_ID, data);
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::NotAMarket));
}

#[test]
fn refuses_wrong_size() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let mut data = e.svm.get_account(&e.market).unwrap().data;
    data.truncate(429);
    put(&mut e.svm, e.market, PM_AMM_PROGRAM_ID, data);
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::NotAMarket));
}

#[test]
fn refuses_token_account_with_wrong_mint() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let owner = e.user.pubkey();
    put(&mut e.svm, e.user_yes, TOKEN_PROGRAM_ID, token_data(&e.no_mint, &owner, POS)); // NO mint in the YES slot
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::MintMismatch));
}

#[test]
fn refuses_token_account_owned_by_someone_else() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let yes_mint = e.yes_mint;
    put(&mut e.svm, e.user_yes, TOKEN_PROGRAM_ID, token_data(&yes_mint, &Pubkey::new_unique(), POS));
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::TokenOwnerMismatch));
}

#[test]
fn refuses_account_not_owned_by_token_program() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let (yes_mint, owner) = (e.yes_mint, e.user.pubkey());
    put(&mut e.svm, e.user_yes, Pubkey::new_unique(), token_data(&yes_mint, &owner, POS));
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::NotATokenAccount));
}

#[test]
fn refuses_without_user_signature() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let mut ix = assert_ix(&e);
    ix[1].accounts[0].is_signer = false; // user listed but not signing; someone else pays
    let payer = Keypair::new();
    e.svm.airdrop(&payer.pubkey(), 1_000_000_000).unwrap();
    let (c, _) = send(&mut e.svm, &ix, &payer, &[&payer]).unwrap_err();
    assert_eq!(c, 3010, "expected Anchor AccountNotSigner (3010)");
}

#[test]
fn refuses_another_users_policy() {
    // victim has a lax policy; attacker passes it with their own signature → seeds mismatch
    let mut e = with_policy(setup(POS, 0), 5000, 0);
    let victim_policy = policy_pda(&e.user.pubkey());
    let attacker = Keypair::new();
    e.svm.airdrop(&attacker.pubkey(), 1_000_000_000).unwrap();
    let mut ix = assert_ix(&e);
    ix[1].accounts[0].pubkey = attacker.pubkey();
    ix[1].accounts[1].pubkey = victim_policy;
    let (c, _) = send(&mut e.svm, &ix, &attacker, &[&attacker]).unwrap_err();
    assert_eq!(c, 2006, "expected Anchor ConstraintSeeds (2006)");
}

#[test]
fn refuses_window_past_expiry() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    // move the clock to 30 min before close: a 1 h window reaches past end_ts
    let mut clock: Clock = e.svm.get_sysvar();
    clock.unix_timestamp = NOW + T - 1800;
    e.svm.set_sysvar(&clock);
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::WindowPastExpiry));
}

#[test]
fn window_past_expiry_even_with_no_position() {
    let mut e = with_policy(setup(0, 0), 1000, 3600);
    let mut clock: Clock = e.svm.get_sysvar();
    clock.unix_timestamp = NOW + T - 1800;
    e.svm.set_sysvar(&clock);
    let (ix, u) = (assert_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::WindowPastExpiry));
}

#[test]
fn policy_bounds_are_enforced() {
    let mut e = setup(0, 0);
    let u = e.user.insecure_clone();
    assert_eq!(send(&mut e.svm, &[set_policy_ix(&u.pubkey(), 200, 3600)], &u, &[&u]).unwrap_err().0, code(GuardError::LimitOutOfRange));
    assert_eq!(send(&mut e.svm, &[set_policy_ix(&u.pubkey(), 5001, 3600)], &u, &[&u]).unwrap_err().0, code(GuardError::LimitOutOfRange));
    assert_eq!(send(&mut e.svm, &[set_policy_ix(&u.pubkey(), 1000, 7 * 86_400 + 1)], &u, &[&u]).unwrap_err().0, code(GuardError::WindowOutOfRange));
    assert!(send(&mut e.svm, &[set_policy_ix(&u.pubkey(), 201, 7 * 86_400)], &u, &[&u]).is_ok());
}

#[test]
fn refuses_token_account_that_is_not_the_users_ata() {
    // right mint, right owner, but not the ATA: the check would see this account, not the real position
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let (yes_mint, owner, other) = (e.yes_mint, e.user.pubkey(), Pubkey::new_unique());
    put(&mut e.svm, other, TOKEN_PROGRAM_ID, token_data(&yes_mint, &owner, 0));
    let mut ix = assert_ix(&e);
    ix[1].accounts[3].pubkey = other;
    let u = e.user.insecure_clone();
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::NotTheUsersAta));
}

#[test]
fn refuses_without_a_pm_amm_instruction_before() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let (ix, u) = (assert_only_ix(&e), e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &[ix], &u, &[&u]).unwrap_err().0, code(GuardError::NoPmAmmBeforeCheck));
}

#[test]
fn refuses_when_the_pm_amm_instruction_is_on_another_market() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let (ix, u) = (vec![fake_swap(&Pubkey::new_unique()), assert_only_ix(&e)], e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::NoPmAmmBeforeCheck));
}

#[test]
fn refuses_a_pm_amm_instruction_after_the_check() {
    let mut e = with_policy(setup(POS, 0), 1000, 3600);
    let m = e.market;
    let (ix, u) = (vec![fake_swap(&m), assert_only_ix(&e), fake_swap(&m)], e.user.insecure_clone());
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::PmAmmAfterCheck));
    // and the reverse order [assert, swap] is refused too
    let ix = vec![assert_only_ix(&e), fake_swap(&m)];
    assert_eq!(send(&mut e.svm, &ix, &u, &[&u]).unwrap_err().0, code(GuardError::PmAmmAfterCheck));
}
