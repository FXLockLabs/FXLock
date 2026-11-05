use crate::{ForwardContract, ForwardContractClient};
use soroban_sdk::Env;

#[test]
fn smoke_version() {
    let env = Env::default();
    let id = env.register(ForwardContract, ());
    let client = ForwardContractClient::new(&env, &id);
    assert_eq!(client.version(), 1);
}
