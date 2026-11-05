//! Test-only SEP-40 oracle mock.
//!
//! Mirrors the read interface of Reflector FX on Testnet
//! (`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`, interface v7):
//! `base`, `decimals`, `resolution`, `price`, `lastprice`, `expires`,
//! `last_timestamp`. Adds unauthenticated setters for tests:
//! `set_price`, `remove_price`, `set_expiry`.
//!
//! Lookup semantics match Reflector: `price(asset, ts)` rounds `ts` down to
//! the resolution and returns the record stored for that tick, whose
//! `timestamp` is whatever was stored. Storing a price at a non-aligned
//! timestamp therefore lets tests simulate a tick whose returned timestamp
//! differs from the requested one.
//!
//! Anyone can call the setters. Never deploy this outside tests.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Address, Env, Symbol};

/// Reflector decimals for FX prices.
pub const DECIMALS: u32 = 14;
/// Reflector tick resolution in seconds.
pub const RESOLUTION: u32 = 300;

/// SEP-40 asset identifier (same XDR shape as Reflector's `Asset`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

/// SEP-40 price record (same XDR shape as Reflector's `PriceData`).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    /// Price record stored for an asset at an aligned tick.
    Price(Asset, u64),
    /// Most recently set record for an asset.
    Last(Asset),
    /// Feed expiry for an asset.
    Expiry(Asset),
    /// Highest tick timestamp ever set (any asset).
    LastTimestamp,
}

/// Keep entries alive across large ledger jumps in tests.
const TTL: u32 = 3_000_000;

fn align(ts: u64) -> u64 {
    ts - ts % RESOLUTION as u64
}

#[contract]
pub struct MockOracle;

#[contractimpl]
impl MockOracle {
    // ---------------------------------------------------------------- SEP-40 reads

    /// Quote asset of all prices: USD.
    pub fn base(_env: Env) -> Asset {
        Asset::Other(symbol_short!("USD"))
    }

    pub fn decimals(_env: Env) -> u32 {
        DECIMALS
    }

    pub fn resolution(_env: Env) -> u32 {
        RESOLUTION
    }

    /// Record stored for the tick containing `timestamp`, if any.
    pub fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData> {
        env.storage()
            .persistent()
            .get(&DataKey::Price(asset, align(timestamp)))
    }

    /// Most recently set record for `asset`.
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().persistent().get(&DataKey::Last(asset))
    }

    /// Unix time at which the feed for `asset` stops being maintained.
    pub fn expires(env: Env, asset: Asset) -> Option<u64> {
        env.storage().persistent().get(&DataKey::Expiry(asset))
    }

    pub fn last_timestamp(env: Env) -> u64 {
        env.storage()
            .persistent()
            .get(&DataKey::LastTimestamp)
            .unwrap_or(0)
    }

    // ---------------------------------------------------------------- test setters

    /// Store `price` for the tick containing `timestamp`. The returned record
    /// keeps the exact `timestamp` given here (see module docs).
    pub fn set_price(env: Env, asset: Asset, timestamp: u64, price: i128) {
        let record = PriceData { price, timestamp };
        let store = env.storage().persistent();

        let key = DataKey::Price(asset.clone(), align(timestamp));
        store.set(&key, &record);
        store.extend_ttl(&key, TTL, TTL);

        let last_key = DataKey::Last(asset);
        let newer = store
            .get::<_, PriceData>(&last_key)
            .is_none_or(|last| last.timestamp <= timestamp);
        if newer {
            store.set(&last_key, &record);
            store.extend_ttl(&last_key, TTL, TTL);
        }

        if timestamp > Self::last_timestamp(env.clone()) {
            store.set(&DataKey::LastTimestamp, &timestamp);
            store.extend_ttl(&DataKey::LastTimestamp, TTL, TTL);
        }
    }

    /// Drop the record for the tick containing `timestamp` (simulates a
    /// missing tick or history that has rolled off).
    pub fn remove_price(env: Env, asset: Asset, timestamp: u64) {
        env.storage()
            .persistent()
            .remove(&DataKey::Price(asset, align(timestamp)));
    }

    pub fn set_expiry(env: Env, asset: Asset, timestamp: u64) {
        let key = DataKey::Expiry(asset);
        env.storage().persistent().set(&key, &timestamp);
        env.storage().persistent().extend_ttl(&key, TTL, TTL);
    }
}

#[cfg(test)]
mod test {
    use super::*;

    fn setup() -> (Env, MockOracleClient<'static>, Asset) {
        let env = Env::default();
        let id = env.register(MockOracle, ());
        let client = MockOracleClient::new(&env, &id);
        let eur = Asset::Other(symbol_short!("EUR"));
        (env, client, eur)
    }

    #[test]
    fn metadata_matches_reflector() {
        let (_env, c, _) = setup();
        assert_eq!(c.decimals(), 14);
        assert_eq!(c.resolution(), 300);
        assert_eq!(c.base(), Asset::Other(symbol_short!("USD")));
    }

    #[test]
    fn price_lookup_rounds_down_to_tick() {
        let (_env, c, eur) = setup();
        c.set_price(&eur, &3_000, &110);
        let want = Some(PriceData {
            price: 110,
            timestamp: 3_000,
        });
        assert_eq!(c.price(&eur, &3_000), want);
        assert_eq!(c.price(&eur, &3_299), want);
        assert_eq!(c.price(&eur, &3_300), None);
        assert_eq!(c.price(&eur, &2_999), None);
    }

    #[test]
    fn unaligned_set_returns_stored_timestamp() {
        let (_env, c, eur) = setup();
        c.set_price(&eur, &3_001, &110);
        assert_eq!(
            c.price(&eur, &3_000),
            Some(PriceData {
                price: 110,
                timestamp: 3_001
            })
        );
    }

    #[test]
    fn remove_price_creates_a_gap() {
        let (_env, c, eur) = setup();
        c.set_price(&eur, &3_000, &110);
        c.set_price(&eur, &3_300, &111);
        c.remove_price(&eur, &3_000);
        assert_eq!(c.price(&eur, &3_000), None);
        assert!(c.price(&eur, &3_300).is_some());
    }

    #[test]
    fn lastprice_tracks_newest_tick() {
        let (_env, c, eur) = setup();
        assert_eq!(c.lastprice(&eur), None);
        c.set_price(&eur, &3_300, &111);
        c.set_price(&eur, &3_000, &110); // older tick does not replace it
        assert_eq!(
            c.lastprice(&eur),
            Some(PriceData {
                price: 111,
                timestamp: 3_300
            })
        );
        assert_eq!(c.last_timestamp(), 3_300);
    }

    #[test]
    fn assets_are_independent() {
        let (_env, c, eur) = setup();
        let gbp = Asset::Other(symbol_short!("GBP"));
        c.set_price(&eur, &3_000, &110);
        c.set_expiry(&eur, &9_999);
        assert_eq!(c.price(&gbp, &3_000), None);
        assert_eq!(c.expires(&gbp), None);
        assert_eq!(c.expires(&eur), Some(9_999));
    }
}
