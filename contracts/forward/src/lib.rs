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
pub mod storage;
mod vault;

use soroban_sdk::{contract, contractimpl, Address, Env};

pub use errors::Error;
pub use math::Side;
pub use storage::{Config, VaultState};

/// Number of oracle ticks averaged for the settlement price.
pub const SETTLE_TICKS: u32 = 6;

#[contract]
pub struct ForwardContract;

#[contractimpl]
impl ForwardContract {
    /// Runs once, atomically with deployment, so initialization cannot be
    /// front-run. `config.admin` must authorize.
    pub fn __constructor(env: Env, config: Config) -> Result<(), Error> {
        config.admin.require_auth();
        validate_config(&config)?;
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

#[cfg(test)]
mod test;
