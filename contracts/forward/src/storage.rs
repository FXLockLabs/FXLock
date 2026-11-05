//! Storage layout and typed accessors.
//!
//! | Kind       | Key            | Value        |
//! |------------|----------------|--------------|
//! | instance   | Config         | `Config`     |
//! | instance   | Vault          | `VaultState` |
//! | instance   | Exposure       | `i128`       |
//! | instance   | NextId         | `u64`        |
//! | persistent | Shares(lp)     | `i128`       |
//! | persistent | Position(id)   | `Position`   |
//! | temporary  | UsedQuote(h)   | `()`         |

use soroban_sdk::{contracttype, Address, BytesN, Env, Symbol};

use crate::errors::Error;

/// ~5s per ledger.
pub const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_THRESHOLD: u32 = INSTANCE_BUMP - DAY_IN_LEDGERS;
const PERSISTENT_BUMP: u32 = 60 * DAY_IN_LEDGERS;
const PERSISTENT_THRESHOLD: u32 = PERSISTENT_BUMP - 7 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    /// Collateral token (USDC Stellar Asset Contract), 7 decimals.
    pub token: Address,
    /// SEP-40 oracle (Reflector FX), prices in USD with 14 decimals.
    pub oracle: Address,
    /// Oracle asset symbol, e.g. "EUR" (looked up as `Asset::Other`).
    pub asset: Symbol,
    /// ed25519 public key of the quote signer.
    pub quoter_pubkey: BytesN<32>,
    pub max_cap_bps: u32,
    pub max_notional: i128,
    pub max_net_exposure: i128,
    /// Maximum `maturity - now`, in seconds.
    pub max_tenor: u64,
    /// Minimum valid ticks (out of 6) required to settle.
    pub min_ticks: u32,
    /// Seconds after maturity before `refund` is allowed.
    pub grace: u64,
    /// Oracle tick size in seconds (must equal the oracle resolution).
    pub tick: u64,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct VaultState {
    /// LP-owned assets, including the part locked as counterparty collateral.
    /// Hedger collateral is NOT included.
    pub total_assets: i128,
    pub total_shares: i128,
    /// LP assets currently locked against open positions.
    pub locked: i128,
}

impl VaultState {
    pub fn free(&self) -> i128 {
        self.total_assets - self.locked
    }
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Config,
    Vault,
    Exposure,
    NextId,
    Shares(Address),
    Position(u64),
    UsedQuote(BytesN<32>),
}

pub fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_THRESHOLD, INSTANCE_BUMP);
}

// ---- config

pub fn has_config(env: &Env) -> bool {
    env.storage().instance().has(&DataKey::Config)
}

pub fn get_config(env: &Env) -> Result<Config, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(Error::NotInitialized)
}

pub fn set_config(env: &Env, config: &Config) {
    env.storage().instance().set(&DataKey::Config, config);
}

// ---- vault

pub fn get_vault(env: &Env) -> VaultState {
    env.storage()
        .instance()
        .get(&DataKey::Vault)
        .unwrap_or_default()
}

pub fn set_vault(env: &Env, vault: &VaultState) {
    env.storage().instance().set(&DataKey::Vault, vault);
}

// ---- exposure

pub fn get_exposure(env: &Env) -> i128 {
    env.storage()
        .instance()
        .get(&DataKey::Exposure)
        .unwrap_or(0)
}

pub fn set_exposure(env: &Env, net_notional: i128) {
    env.storage()
        .instance()
        .set(&DataKey::Exposure, &net_notional);
}

// ---- shares

pub fn get_shares(env: &Env, lp: &Address) -> i128 {
    let key = DataKey::Shares(lp.clone());
    let shares = env.storage().persistent().get(&key).unwrap_or(0);
    if shares > 0 {
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_THRESHOLD, PERSISTENT_BUMP);
    }
    shares
}

pub fn set_shares(env: &Env, lp: &Address, shares: i128) {
    let key = DataKey::Shares(lp.clone());
    if shares == 0 {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &shares);
        env.storage()
            .persistent()
            .extend_ttl(&key, PERSISTENT_THRESHOLD, PERSISTENT_BUMP);
    }
}
