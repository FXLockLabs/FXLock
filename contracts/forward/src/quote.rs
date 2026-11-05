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

#[cfg(test)]
mod test {
    extern crate std;

    use super::*;
    use soroban_sdk::{Env, String};

    #[derive(serde::Deserialize)]
    struct File {
        vectors: std::vec::Vec<Vector>,
    }

    #[derive(serde::Deserialize)]
    struct Vector {
        name: std::string::String,
        quote: Q,
        hash: std::string::String,
    }

    #[derive(serde::Deserialize)]
    struct Q {
        contract: std::string::String,
        hedger: std::string::String,
        side: std::string::String,
        notional: std::string::String,
        strike: std::string::String,
        cap_bps: u32,
        maturity: u64,
        fee: std::string::String,
        quote_expiry: u64,
        nonce: u64,
    }

    /// Same vectors as packages/sdk/test/quote.test.ts.
    #[test]
    fn quote_hash_matches_shared_vectors() {
        let env = Env::default();
        let file: File = serde_json::from_str(include_str!(
            "../../../packages/test-vectors/vectors/quote.json"
        ))
        .unwrap();
        for v in file.vectors {
            let addr = |s: &str| Address::from_string(&String::from_str(&env, s));
            let q = Quote {
                contract: addr(&v.quote.contract),
                hedger: addr(&v.quote.hedger),
                side: match v.quote.side.as_str() {
                    "BuyEUR" => Side::BuyEUR,
                    _ => Side::SellEUR,
                },
                notional: v.quote.notional.parse().unwrap(),
                strike: v.quote.strike.parse().unwrap(),
                cap_bps: v.quote.cap_bps,
                maturity: v.quote.maturity,
                fee: v.quote.fee.parse().unwrap(),
                quote_expiry: v.quote.quote_expiry,
                nonce: v.quote.nonce,
            };
            let got = hash(&env, &q).to_array();
            let hex: std::string::String = got.iter().map(|b| std::format!("{b:02x}")).collect();
            assert_eq!(hex, v.hash, "vector {}", v.name);
        }
    }
}
