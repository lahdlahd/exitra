//! Minimal stand-in for anchor_lang's Result / err! so pm_math.rs compiles unchanged.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PmAmmError {
    InvalidBudget,
    InvalidDuration,
    InvalidPrice,
    MathOverflow,
}
pub type Result<T> = std::result::Result<T, PmAmmError>;
#[macro_export]
macro_rules! err {
    ($e:expr) => {
        Err($e)
    };
}
