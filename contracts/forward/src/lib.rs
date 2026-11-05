//! FXLock forward contract: an LP vault acting as counterparty to fully
//! collateralized, capped-payoff, cash-settled FX forwards (NDF), settled
//! permissionlessly at maturity from a SEP-40 oracle.
//!
//! Accounting invariant (checked in tests after every operation):
//! `token.balance(contract) == vault.total_assets + sum(collateral of Open positions)`
//! where the sum counts only the hedger side; the vault side is inside
//! `total_assets` (and tracked in `vault.locked`).
#![no_std]

pub mod errors;
pub mod events;
pub mod math;
pub mod oracle;
pub mod position;
pub mod quote;
mod settlement;
pub mod storage;
mod vault;

use soroban_sdk::{contract, contractimpl, Address, BytesN, Env};

pub use errors::Error;
pub use math::Side;
pub use position::{Position, Status};
pub use quote::Quote;
pub use storage::{Config, VaultState};

/// Number of oracle ticks averaged for the settlement price.
pub const SETTLE_TICKS: u32 = 6;

/// Upper bound for `config.max_tenor` (100 days), below the position TTL.
pub const MAX_TENOR_HARD: u64 = 100 * 86_400;

#[contract]
pub struct ForwardContract;

#[contractimpl]
impl ForwardContract {
    /// Runs once, atomically with deployment, so initialization cannot be
    /// front-run. `config.admin` must authorize.
    pub fn __constructor(env: Env, config: Config) -> Result<(), Error> {
        config.admin.require_auth();
        validate_config(&config)?;
        validate_oracle(&env, &config)?;
        storage::set_config(&env, &config);
        storage::set_vault(&env, &VaultState::default());
        storage::set_exposure(&env, 0);
        storage::bump_instance(&env);
        Ok(())
    }

    // ------------------------------------------------------------------ LP vault

    /// Deposit `amount` USDC and mint vault shares. Returns minted shares.
    pub fn lp_deposit(env: Env, lp: Address, amount: i128) -> Result<i128, Error> {
        storage::bump_instance(&env);
        vault::deposit(&env, &lp, amount)
    }

    /// Burn `shares` and withdraw the corresponding USDC. Fails with
    /// `InsufficientFreeLiquidity` if that would dip into locked collateral.
    /// Returns the withdrawn amount.
    pub fn lp_withdraw(env: Env, lp: Address, shares: i128) -> Result<i128, Error> {
        storage::bump_instance(&env);
        vault::withdraw(&env, &lp, shares)
    }

    // ------------------------------------------------------------------ positions

    /// Open a position from a quote signed by the quoter. Pulls
    /// `collateral + fee` from the hedger and locks the same collateral from
    /// the vault. Returns the position id.
    pub fn open(env: Env, quote: Quote, sig: BytesN<64>) -> Result<u64, Error> {
        storage::bump_instance(&env);
        position::open(&env, &quote, &sig)
    }

    /// Settle a matured position at the mean of up to 6 oracle ticks ending at
    /// maturity. Callable by anyone (the keeper in practice).
    pub fn settle(env: Env, id: u64) -> Result<(), Error> {
        storage::bump_instance(&env);
        settlement::settle(&env, id)
    }

    /// Return collateral to both sides when no valid price exists for the
    /// maturity `grace` seconds after it. Callable by anyone.
    pub fn refund(env: Env, id: u64) -> Result<(), Error> {
        storage::bump_instance(&env);
        settlement::refund(&env, id)
    }

    // ------------------------------------------------------------------ admin

    /// Pause / unpause `open`. Never blocks `settle`, `refund` or LP flows,
    /// so nobody's funds can get stuck.
    pub fn pause(env: Env, paused: bool) -> Result<(), Error> {
        let mut config = storage::get_config(&env)?;
        config.admin.require_auth();
        config.paused = paused;
        storage::set_config(&env, &config);
        storage::bump_instance(&env);
        events::Paused { paused }.publish(&env);
        Ok(())
    }

    // ------------------------------------------------------------------ views

    pub fn get_config(env: Env) -> Result<Config, Error> {
        storage::get_config(&env)
    }

    pub fn get_vault(env: Env) -> VaultState {
        storage::get_vault(&env)
    }

    /// Net EUR notional the vault is exposed to (BuyEUR adds, SellEUR subtracts).
    pub fn get_exposure(env: Env) -> i128 {
        storage::get_exposure(&env)
    }

    pub fn get_shares(env: Env, lp: Address) -> i128 {
        storage::get_shares(&env, &lp)
    }

    /// USDC value of `shares` at the current share price (rounded down).
    pub fn preview_redeem(env: Env, shares: i128) -> Result<i128, Error> {
        let v = storage::get_vault(&env);
        Ok(math::assets_for_shares(
            shares,
            v.total_shares,
            v.total_assets,
        )?)
    }

    pub fn get_position(env: Env, id: u64) -> Result<Position, Error> {
        storage::get_position(&env, id)
    }

    /// Number of positions ever opened (ids are `0..count`).
    pub fn position_count(env: Env) -> u64 {
        storage::position_count(&env)
    }

    /// Collateral each side would lock for these terms.
    pub fn preview_collateral(notional: i128, strike: i128, cap_bps: u32) -> Result<i128, Error> {
        Ok(math::collateral(notional, strike, cap_bps)?)
    }

    /// `sha256(XDR(quote))`: the message the quoter signs.
    pub fn quote_hash(env: Env, quote: Quote) -> BytesN<32> {
        quote::hash(&env, &quote)
    }

    /// Contract interface version.
    pub fn version(_env: Env) -> u32 {
        1
    }
}

fn validate_config(c: &Config) -> Result<(), Error> {
    let ok = c.max_cap_bps >= 1
        && c.max_cap_bps <= math::MAX_BPS
        && c.max_notional > 0
        && c.max_notional <= math::MAX_NOTIONAL
        && c.max_net_exposure > 0
        && c.max_tenor > 0
        && c.max_tenor <= MAX_TENOR_HARD
        && c.grace <= 7 * 86_400
        && c.min_ticks >= 1
        && c.min_ticks <= SETTLE_TICKS
        && c.grace > 0
        && c.tick > 0;
    if ok {
        Ok(())
    } else {
        Err(Error::InvalidConfig)
    }
}

/// Guards against wiring the wrong oracle (e.g. a crypto feed instead of FX).
fn validate_oracle(env: &Env, c: &Config) -> Result<(), Error> {
    let o = oracle::client(env, &c.oracle);
    let usd = oracle::Asset::Other(soroban_sdk::Symbol::new(env, "USD"));
    if o.decimals() != oracle::ORACLE_DECIMALS || o.resolution() as u64 != c.tick || o.base() != usd
    {
        return Err(Error::InvalidConfig);
    }
    Ok(())
}

#[cfg(test)]
mod test;
