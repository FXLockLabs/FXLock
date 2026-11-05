//! Contract events. The fixed first topic is the snake_case struct name
//! (e.g. `lp_deposit`); `#[topic]` fields follow; the rest is the data map.

use soroban_sdk::{contractevent, Address, BytesN};

use crate::math::Side;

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

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Opened {
    #[topic]
    pub id: u64,
    #[topic]
    pub hedger: Address,
    pub side: Side,
    pub notional: i128,
    pub strike: i128,
    pub cap_bps: u32,
    pub maturity: u64,
    pub collateral: i128,
    pub fee: i128,
    pub quote_hash: BytesN<32>,
}
