//! FXLock forward contract: an LP vault acting as counterparty to fully
//! collateralized, capped-payoff, cash-settled FX forwards (NDF), settled
//! permissionlessly at maturity from a SEP-40 oracle.
#![no_std]

pub mod math;

use soroban_sdk::{contract, contractimpl, Env};

#[contract]
pub struct ForwardContract;

#[contractimpl]
impl ForwardContract {
    /// Contract interface version.
    pub fn version(_env: Env) -> u32 {
        1
    }
}

#[cfg(test)]
mod test;
