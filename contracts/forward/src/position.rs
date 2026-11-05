//! Opening positions from signed quotes.

use soroban_sdk::{contracttype, token, Address, BytesN, Env};

use crate::errors::Error;
use crate::events::Opened;
use crate::math::{self, Side};
use crate::quote::{self, Quote};
use crate::{oracle, storage};

/// Longest accepted quote validity window, in seconds. Bounds the TTL of the
/// `UsedQuote` replay marker.
pub const MAX_QUOTE_VALIDITY: u64 = 3_600;

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Open,
    Settled,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    pub hedger: Address,
    pub side: Side,
    pub notional: i128,
    pub strike: i128,
    pub cap_bps: u32,
    pub maturity: u64,
    /// Locked by each side.
    pub collateral: i128,
    pub fee: i128,
    pub status: Status,
}

/// Signed exposure delta of a position for the vault book.
pub fn exposure_delta(side: Side, notional: i128) -> i128 {
    match side {
        Side::BuyEUR => notional,
        Side::SellEUR => -notional,
    }
}

pub fn open(env: &Env, q: &Quote, sig: &BytesN<64>) -> Result<u64, Error> {
    q.hedger.require_auth();
    let config = storage::get_config(env)?;
    let now = env.ledger().timestamp();

    // 1. Quote validity.
    if config.paused {
        return Err(Error::Paused);
    }
    if q.contract != env.current_contract_address() {
        return Err(Error::WrongContract);
    }
    if now >= q.quote_expiry {
        return Err(Error::QuoteExpired);
    }
    if q.quote_expiry - now > MAX_QUOTE_VALIDITY || q.fee < 0 {
        return Err(Error::InvalidQuote);
    }
    let hash = quote::hash(env, q);
    quote::verify(env, &config.quoter_pubkey, &hash, sig);
    if storage::is_quote_used(env, &hash) {
        return Err(Error::QuoteUsed);
    }

    // 2. Maturity on a tick, in the future.
    if !q.maturity.is_multiple_of(config.tick) || q.maturity <= now {
        return Err(Error::InvalidMaturity);
    }

    // 3. Oracle feed must outlive maturity + grace (checked before max_tenor so
    //    the rejection is demonstrable on Testnet).
    let feed_expiry = oracle::client(env, &config.oracle).expires(&oracle::asset(&config.asset));
    match feed_expiry {
        Some(expiry) if expiry > q.maturity.saturating_add(config.grace) => {}
        _ => return Err(Error::FeedExpiresBeforeMaturity),
    }

    // 4. Static limits.
    if q.maturity - now > config.max_tenor {
        return Err(Error::TenorTooLong);
    }
    if q.cap_bps > config.max_cap_bps {
        return Err(Error::CapTooHigh);
    }
    if q.notional > config.max_notional {
        return Err(Error::NotionalTooLarge);
    }
    if q.notional <= 0 || q.strike <= 0 || q.cap_bps == 0 {
        return Err(Error::InvalidAmount);
    }

    // 5. Net exposure of the vault book.
    let new_exposure = storage::get_exposure(env)
        .checked_add(exposure_delta(q.side, q.notional))
        .ok_or(Error::MathOverflow)?;
    if new_exposure.abs() > config.max_net_exposure {
        return Err(Error::ExposureLimit);
    }

    // 6. Vault free liquidity covers the counterparty collateral.
    let collateral = math::collateral(q.notional, q.strike, q.cap_bps)?;
    let mut vault = storage::get_vault(env);
    if collateral > vault.free() {
        return Err(Error::InsufficientFreeLiquidity);
    }

    // 7. Effects, then the token pull.
    let total_in = collateral.checked_add(q.fee).ok_or(Error::MathOverflow)?;
    vault.total_assets = vault
        .total_assets
        .checked_add(q.fee)
        .ok_or(Error::MathOverflow)?;
    vault.locked += collateral;
    storage::set_vault(env, &vault);
    storage::set_exposure(env, new_exposure);
    storage::mark_quote_used(env, &hash, q.quote_expiry - now);

    let id = storage::next_position_id(env);
    let position = Position {
        hedger: q.hedger.clone(),
        side: q.side,
        notional: q.notional,
        strike: q.strike,
        cap_bps: q.cap_bps,
        maturity: q.maturity,
        collateral,
        fee: q.fee,
        status: Status::Open,
    };
    storage::set_position(env, id, &position);

    token::Client::new(env, &config.token).transfer(
        &q.hedger,
        env.current_contract_address(),
        &total_in,
    );

    Opened {
        id,
        hedger: q.hedger.clone(),
        side: q.side,
        notional: q.notional,
        strike: q.strike,
        cap_bps: q.cap_bps,
        maturity: q.maturity,
        collateral,
        fee: q.fee,
        quote_hash: hash,
    }
    .publish(env);
    Ok(id)
}
