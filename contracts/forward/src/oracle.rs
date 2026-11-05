//! SEP-40 oracle client (Reflector FX). Only the read functions FXLock uses.
//!
//! Verified against Reflector FX Testnet
//! `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` (interface v7):
//! `price(asset, ts)` rounds `ts` down to the 300s resolution and returns the
//! rounded timestamp, so callers must compare `PriceData.timestamp` with the
//! tick they asked for.

use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol};

/// SEP-40 asset identifier (same XDR shape as Reflector's `Asset`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

/// SEP-40 price record.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[allow(dead_code)]
#[contractclient(name = "OracleClient")]
pub trait Sep40 {
    fn base(env: Env) -> Asset;
    fn decimals(env: Env) -> u32;
    fn resolution(env: Env) -> u32;
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
    /// Unix time at which the asset feed stops being maintained (Reflector extension).
    fn expires(env: Env, asset: Asset) -> Option<u64>;
}

/// Required oracle decimals (prices are 14-decimal fixed point).
pub const ORACLE_DECIMALS: u32 = 14;

pub fn client<'a>(env: &'a Env, oracle: &Address) -> OracleClient<'a> {
    OracleClient::new(env, oracle)
}

pub fn asset(symbol: &Symbol) -> Asset {
    Asset::Other(symbol.clone())
}
