//! Contract tests. All tests run against `fxlock-mock-oracle`.

extern crate std;

mod open;
mod settle;
mod vault;

use ed25519_dalek::{Signer, SigningKey};
use fxlock_mock_oracle::{Asset as OracleAsset, MockOracle, MockOracleClient};
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{symbol_short, Address, BytesN, Env};
use std::cell::Cell;

use crate::{Config, ForwardContract, ForwardContractClient, Quote, Side, Status};

/// 1 USDC / 1 EUR at 7 decimals.
pub const UNIT: i128 = 10_000_000;
/// 10^14.
pub const PRICE: i128 = 100_000_000_000_000;
/// Arbitrary start time, aligned to 300s.
pub const T0: u64 = 1_800_000_000;
pub const DAY: u64 = 86_400;
/// Default oracle feed expiry: 60 days after T0.
pub const FEED_EXPIRY: u64 = T0 + 60 * DAY;

/// Parse a decimal string like "1.10" into a 14-decimal price.
pub fn px(s: &str) -> i128 {
    let (int, frac) = s.split_once('.').unwrap_or((s, ""));
    let mut frac = std::string::String::from(frac);
    while frac.len() < 14 {
        frac.push('0');
    }
    int.parse::<i128>().unwrap() * PRICE + frac.parse::<i128>().unwrap()
}

pub struct Setup {
    pub env: Env,
    pub admin: Address,
    pub token: TokenClient<'static>,
    pub token_admin: StellarAssetClient<'static>,
    pub oracle: MockOracleClient<'static>,
    pub contract: ForwardContractClient<'static>,
    pub quoter: SigningKey,
    nonce: Cell<u64>,
}

pub fn default_config(env: &Env, admin: &Address, token: &Address, oracle: &Address) -> Config {
    Config {
        admin: admin.clone(),
        token: token.clone(),
        oracle: oracle.clone(),
        asset: symbol_short!("EUR"),
        quoter_pubkey: BytesN::from_array(env, &[7u8; 32]),
        max_cap_bps: 2_000,
        max_notional: 1_000_000 * UNIT,
        max_net_exposure: 2_000_000 * UNIT,
        max_tenor: 90 * 86_400,
        min_ticks: 4,
        grace: 43_200,
        tick: 300,
        paused: false,
    }
}

impl Setup {
    pub fn new() -> Self {
        Self::with_config(|_| {})
    }

    pub fn with_config(edit: impl FnOnce(&mut Config)) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(T0);

        let admin = Address::generate(&env);
        let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let token = TokenClient::new(&env, &sac.address());
        let token_admin = StellarAssetClient::new(&env, &sac.address());

        let oracle_id = env.register(MockOracle, ());
        let oracle = MockOracleClient::new(&env, &oracle_id);

        oracle.set_expiry(&eur(&env), &FEED_EXPIRY);

        let quoter = SigningKey::from_bytes(&[42u8; 32]);
        let mut config = default_config(&env, &admin, &sac.address(), &oracle_id);
        config.quoter_pubkey = BytesN::from_array(&env, &quoter.verifying_key().to_bytes());
        edit(&mut config);
        let contract_id = env.register(ForwardContract, (config,));
        let contract = ForwardContractClient::new(&env, &contract_id);

        Setup {
            env,
            admin,
            token,
            token_admin,
            oracle,
            contract,
            quoter,
            nonce: Cell::new(0),
        }
    }

    pub fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    pub fn set_time(&self, ts: u64) {
        self.env.ledger().set_timestamp(ts);
    }

    /// New LP that deposits `usdc` whole USDC.
    pub fn lp(&self, usdc: i128) -> Address {
        let lp = self.funded(usdc);
        self.contract.lp_deposit(&lp, &(usdc * UNIT));
        lp
    }

    /// Unsigned quote with sensible defaults: 30-day maturity, 5 min expiry, no fee.
    pub fn quote(
        &self,
        hedger: &Address,
        side: Side,
        notional_eur: i128,
        strike: &str,
        cap_bps: u32,
    ) -> Quote {
        let n = self.nonce.get();
        self.nonce.set(n + 1);
        Quote {
            contract: self.contract.address.clone(),
            hedger: hedger.clone(),
            side,
            notional: notional_eur * UNIT,
            strike: px(strike),
            cap_bps,
            maturity: self.now() + 30 * DAY,
            fee: 0,
            quote_expiry: self.now() + 300,
            nonce: n,
        }
    }

    pub fn sign(&self, q: &Quote) -> BytesN<64> {
        let hash = self.contract.quote_hash(q);
        let sig = self.quoter.sign(&hash.to_array());
        BytesN::from_array(&self.env, &sig.to_bytes())
    }

    pub fn open(&self, q: &Quote) -> u64 {
        self.contract.open(q, &self.sign(q))
    }

    /// Publish the same price at the 6 settlement ticks ending at `maturity`.
    pub fn set_ticks(&self, maturity: u64, price: &str) {
        for k in 0..6u64 {
            self.oracle
                .set_price(&eur(&self.env), &(maturity - k * 300), &px(price));
        }
    }

    pub fn try_open(&self, q: &Quote) -> Result<u64, crate::Error> {
        match self.contract.try_open(q, &self.sign(q)) {
            Ok(Ok(id)) => Ok(id),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result: {other:?}"),
        }
    }

    /// New address funded with `usdc` whole USDC.
    pub fn funded(&self, usdc: i128) -> Address {
        let who = Address::generate(&self.env);
        self.token_admin.mint(&who, &(usdc * UNIT));
        who
    }

    /// `token.balance(contract) == total_assets + sum(hedger collateral of Open positions)`.
    pub fn assert_invariant(&self) {
        let v = self.contract.get_vault();
        let hedger_collateral = self.open_hedger_collateral();
        assert_eq!(
            self.token.balance(&self.contract.address),
            v.total_assets + hedger_collateral,
            "token balance invariant"
        );
        assert!(
            v.locked >= 0 && v.locked <= v.total_assets,
            "locked within assets"
        );
        assert!(v.total_shares >= 0);
    }

    fn open_hedger_collateral(&self) -> i128 {
        (0..self.contract.position_count())
            .map(|id| self.contract.get_position(&id))
            .filter(|p| p.status == Status::Open)
            .map(|p| p.collateral)
            .sum()
    }
}

pub fn eur(_env: &Env) -> OracleAsset {
    OracleAsset::Other(symbol_short!("EUR"))
}
