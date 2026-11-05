//! Contract events. The fixed first topic is the snake_case struct name
//! (e.g. `lp_deposit`); `#[topic]` fields follow; the rest is the data map.

use soroban_sdk::{contractevent, Address};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LpDeposit {
    #[topic]
    pub lp: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LpWithdraw {
    #[topic]
    pub lp: Address,
    pub amount: i128,
    pub shares: i128,
}
