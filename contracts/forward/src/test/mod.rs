//! Contract tests. All tests run against `fxlock-mock-oracle`.

extern crate std;

mod vault;

use fxlock_mock_oracle::{MockOracle, MockOracleClient};
use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{symbol_short, Address, BytesN, Env};

use crate::{Config, ForwardContract, ForwardContractClient};

/// 1 USDC / 1 EUR at 7 decimals.
pub const UNIT: i128 = 10_000_000;
/// Arbitrary start time, aligned to 300s.
pub const T0: u64 = 1_800_000_000;

pub struct Setup {
    pub env: Env,
    pub admin: Address,
    pub token: TokenClient<'static>,
    pub token_admin: StellarAssetClient<'static>,
    pub oracle: MockOracleClient<'static>,
    pub contract: ForwardContractClient<'static>,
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

        let mut config = default_config(&env, &admin, &sac.address(), &oracle_id);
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

    /// Extended once positions exist (step 5).
    fn open_hedger_collateral(&self) -> i128 {
        0
    }
}
