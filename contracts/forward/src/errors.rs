use soroban_sdk::contracterror;

use crate::math::MathError;

/// Contract errors. Codes are part of the public interface (the service
/// decodes them from failed transactions): never renumber, only append.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotInitialized = 1,
    Paused = 2,
    Unauthorized = 3,
    /// Reserved. A bad signature traps in the host (`Error(Crypto, InvalidInput)`),
    /// see `quote::verify`.
    InvalidSignature = 4,
    QuoteExpired = 5,
    QuoteUsed = 6,
    WrongContract = 7,
    InvalidMaturity = 8,
    FeedExpiresBeforeMaturity = 9,
    TenorTooLong = 10,
    CapTooHigh = 11,
    NotionalTooLarge = 12,
    ExposureLimit = 13,
    InsufficientFreeLiquidity = 14,
    PositionNotFound = 15,
    InvalidStatus = 16,
    TooEarly = 17,
    InsufficientTicks = 18,
    GraceNotElapsed = 19,
    PriceAvailable = 20,
    // ---- added beyond the original list
    /// Constructor config is out of range.
    InvalidConfig = 21,
    /// Amount / shares / notional is non-positive or rounds to zero.
    InvalidAmount = 22,
    /// LP tries to burn more shares than it owns.
    InsufficientShares = 23,
    /// Checked arithmetic overflowed (unreachable within configured limits).
    MathOverflow = 24,
    /// Quote validity window exceeds `MAX_QUOTE_VALIDITY`, or fee is negative.
    InvalidQuote = 25,
}

impl From<MathError> for Error {
    fn from(e: MathError) -> Self {
        match e {
            MathError::InvalidInput => Error::InvalidAmount,
            MathError::Overflow => Error::MathOverflow,
        }
    }
}
