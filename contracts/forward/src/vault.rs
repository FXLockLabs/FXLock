//! LP vault: share accounting and free-liquidity checks.

use soroban_sdk::{token, Address, Env};

use crate::errors::Error;
use crate::events::{LpDeposit, LpWithdraw};
use crate::math;
use crate::storage;

pub fn deposit(env: &Env, lp: &Address, amount: i128) -> Result<i128, Error> {
    lp.require_auth();
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    let config = storage::get_config(env)?;
    let mut vault = storage::get_vault(env);

    let shares = math::shares_for_assets(amount, vault.total_shares, vault.total_assets)?;
    if shares <= 0 {
        return Err(Error::InvalidAmount);
    }

    token::Client::new(env, &config.token).transfer(lp, env.current_contract_address(), &amount);

    vault.total_assets = vault
        .total_assets
        .checked_add(amount)
        .ok_or(Error::MathOverflow)?;
    vault.total_shares = vault
        .total_shares
        .checked_add(shares)
        .ok_or(Error::MathOverflow)?;
    storage::set_vault(env, &vault);
    storage::set_shares(env, lp, storage::get_shares(env, lp) + shares);

    LpDeposit {
        lp: lp.clone(),
        amount,
        shares,
    }
    .publish(env);
    Ok(shares)
}

pub fn withdraw(env: &Env, lp: &Address, shares: i128) -> Result<i128, Error> {
    lp.require_auth();
    if shares <= 0 {
        return Err(Error::InvalidAmount);
    }
    let config = storage::get_config(env)?;
    let balance = storage::get_shares(env, lp);
    if shares > balance {
        return Err(Error::InsufficientShares);
    }
    let mut vault = storage::get_vault(env);

    let amount = math::assets_for_shares(shares, vault.total_shares, vault.total_assets)?;
    if amount <= 0 {
        return Err(Error::InvalidAmount);
    }
    if amount > vault.free() {
        return Err(Error::InsufficientFreeLiquidity);
    }

    vault.total_assets -= amount;
    vault.total_shares -= shares;
    storage::set_vault(env, &vault);
    storage::set_shares(env, lp, balance - shares);

    token::Client::new(env, &config.token).transfer(&env.current_contract_address(), lp, &amount);

    LpWithdraw {
        lp: lp.clone(),
        amount,
        shares,
    }
    .publish(env);
    Ok(amount)
}
