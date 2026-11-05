//! Permissionless settlement and refund at / after maturity.

use soroban_sdk::{token, Env};

use crate::errors::Error;
use crate::events::{Refunded, Settled};
use crate::math;
use crate::oracle;
use crate::position::{exposure_delta, Position, Status};
use crate::storage::{self, Config};
use crate::SETTLE_TICKS;

/// Oracle ticks at `maturity - k * tick` for `k = 0..SETTLE_TICKS`.
pub struct TickRead {
    /// Sum of valid tick prices.
    pub sum: i128,
    /// Number of valid ticks.
    pub count: u32,
}

/// Reads the settlement ticks by timestamp (never "latest N"), so settling
/// late gives the same result as long as the history is still available.
/// A tick counts only if it exists, its returned timestamp equals the
/// requested tick exactly, and its price is within the math bounds.
pub fn read_ticks(env: &Env, config: &Config, maturity: u64) -> TickRead {
    let client = oracle::client(env, &config.oracle);
    let asset = oracle::asset(&config.asset);
    let mut sum: i128 = 0;
    let mut count: u32 = 0;
    for k in 0..SETTLE_TICKS as u64 {
        let Some(ts) = maturity.checked_sub(k * config.tick) else {
            break;
        };
        if let Some(p) = client.price(&asset, &ts) {
            if p.timestamp == ts && p.price > 0 && p.price <= math::MAX_PRICE {
                // <= 6 * MAX_PRICE, cannot overflow.
                sum += p.price;
                count += 1;
            }
        }
    }
    TickRead { sum, count }
}

/// Releases a position from the vault book (locked collateral and exposure).
fn release(env: &Env, p: &Position, vault_out: i128) {
    let mut vault = storage::get_vault(env);
    vault.locked -= p.collateral;
    // The vault's own collateral never left `total_assets`; adjust by its P&L.
    vault.total_assets += vault_out - p.collateral;
    storage::set_vault(env, &vault);
    storage::set_exposure(
        env,
        storage::get_exposure(env) - exposure_delta(p.side, p.notional),
    );
}

pub fn settle(env: &Env, id: u64) -> Result<(), Error> {
    let config = storage::get_config(env)?;
    let mut p = storage::get_position(env, id)?;
    if p.status != Status::Open {
        return Err(Error::InvalidStatus);
    }
    if env.ledger().timestamp() < p.maturity {
        return Err(Error::TooEarly);
    }

    let ticks = read_ticks(env, &config, p.maturity);
    if ticks.count < config.min_ticks {
        return Err(Error::InsufficientTicks);
    }
    let settlement_price = math::mean_price(ticks.sum, ticks.count)?;
    let po = math::payoff(p.side, p.notional, p.strike, p.cap_bps, settlement_price)?;

    p.status = Status::Settled;
    storage::set_position(env, id, &p);
    release(env, &p, po.vault_out);

    if po.hedger_out > 0 {
        token::Client::new(env, &config.token).transfer(
            &env.current_contract_address(),
            &p.hedger,
            &po.hedger_out,
        );
    }

    Settled {
        id,
        hedger: p.hedger.clone(),
        settlement_price,
        ticks: ticks.count,
        pnl: po.pnl,
        hedger_out: po.hedger_out,
        vault_out: po.vault_out,
    }
    .publish(env);
    Ok(())
}

pub fn refund(env: &Env, id: u64) -> Result<(), Error> {
    let config = storage::get_config(env)?;
    let mut p = storage::get_position(env, id)?;
    if p.status != Status::Open {
        return Err(Error::InvalidStatus);
    }
    if env.ledger().timestamp() < p.maturity.saturating_add(config.grace) {
        return Err(Error::GraceNotElapsed);
    }
    // Refund is only a fallback for a missing price: if settle() would work,
    // it must be used instead.
    if read_ticks(env, &config, p.maturity).count >= config.min_ticks {
        return Err(Error::PriceAvailable);
    }

    p.status = Status::Refunded;
    storage::set_position(env, id, &p);
    // Both sides get their collateral back: vault P&L is zero.
    release(env, &p, p.collateral);

    token::Client::new(env, &config.token).transfer(
        &env.current_contract_address(),
        &p.hedger,
        &p.collateral,
    );

    Refunded {
        id,
        hedger: p.hedger.clone(),
        collateral: p.collateral,
    }
    .publish(env);
    Ok(())
}
