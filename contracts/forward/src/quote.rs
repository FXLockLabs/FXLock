//! Signed quotes. The off-chain quote service signs `sha256(quote.to_xdr())`
//! with ed25519; the hedger submits `open(quote, sig)` itself. The contract
//! recomputes the hash and never accepts a hash from outside.

use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{contracttype, Address, BytesN, Env};

use crate::math::Side;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quote {
    /// Forward contract the quote is valid for (prevents cross-contract replay).
    pub contract: Address,
    pub hedger: Address,
    pub side: Side,
    /// EUR notional, 7 decimals.
    pub notional: i128,
    /// USD per EUR, 14 decimals.
    pub strike: i128,
    pub cap_bps: u32,
    /// Unix seconds, multiple of the oracle tick.
    pub maturity: u64,
    /// USDC fee paid to the vault, 7 decimals.
    pub fee: i128,
    /// Quote is valid while `now < quote_expiry`.
    pub quote_expiry: u64,
    pub nonce: u64,
}

/// `sha256(XDR(ScVal(quote)))`. The TS SDK must produce the same bytes.
pub fn hash(env: &Env, quote: &Quote) -> BytesN<32> {
    env.crypto().sha256(&quote.clone().to_xdr(env)).to_bytes()
}

/// Verifies the quoter's ed25519 signature over `hash`.
///
/// NOTE: the host traps on an invalid signature (`Error(Crypto, InvalidInput)`)
/// instead of returning, so a tampered quote is rejected on-chain with that
/// host error rather than `Error::InvalidSignature`. The service maps it back.
pub fn verify(env: &Env, pubkey: &BytesN<32>, hash: &BytesN<32>, sig: &BytesN<64>) {
    env.crypto()
        .ed25519_verify(pubkey, &hash.clone().into(), sig);
}
