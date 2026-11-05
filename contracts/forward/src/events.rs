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

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Settled {
    #[topic]
    pub id: u64,
    #[topic]
    pub hedger: Address,
    /// Mean of the valid oracle ticks, 14 decimals.
    pub settlement_price: i128,
    /// Number of valid ticks used (out of 6).
    pub ticks: u32,
    pub pnl: i128,
    pub hedger_out: i128,
    pub vault_out: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refunded {
    #[topic]
    pub id: u64,
    #[topic]
    pub hedger: Address,
    pub collateral: i128,
}

#[contractevent(data_format = "single-value")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paused {
    pub paused: bool,
}
