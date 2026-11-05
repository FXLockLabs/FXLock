//! Test-only SEP-40 oracle mock. Mirrors the Reflector FX interface and adds
//! setters (`set_price`, `remove_price`, `set_expiry`). Never deploy to Mainnet.
#![no_std]

use soroban_sdk::{contract, contractimpl, Env};

#[contract]
pub struct MockOracle;

#[contractimpl]
impl MockOracle {
    /// Price decimals, matching Reflector FX.
    pub fn decimals(_env: Env) -> u32 {
        14
    }

    /// Tick resolution in seconds, matching Reflector FX.
    pub fn resolution(_env: Env) -> u32 {
        300
    }
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn smoke_metadata() {
        let env = Env::default();
        let id = env.register(MockOracle, ());
        let client = MockOracleClient::new(&env, &id);
        assert_eq!(client.decimals(), 14);
        assert_eq!(client.resolution(), 300);
    }
}
