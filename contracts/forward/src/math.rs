//! Pure fixed-point math for FXLock. Nothing here touches `Env`, so every
//! function can be unit/property tested directly and mirrored 1:1 in
//! `packages/sdk/src/math.ts`. Both implementations are checked against the
//! shared vectors in `packages/test-vectors/vectors/math.json`.
//!
//! Units:
//! - USDC amounts and EUR notional: 7 decimals (`i128`)
//! - strike and oracle prices (USD per EUR): 14 decimals (`i128`)
//! - basis points: `u32`, 10_000 = 100%
//!
//! Rounding conventions:
//! - `collateral` and `fee` round **up** (the protocol never under-collateralizes
//!   and never under-charges).
//! - `raw_pnl` rounds **toward zero** (neither side gets a fractional unit it
//!   did not earn).
//! - `mean_price` rounds **down** (prices are positive, so this is toward zero).
//! - `vault_out` is derived by subtraction so that
//!   `hedger_out + vault_out == 2 * collateral` holds exactly.

use soroban_sdk::contracttype;

/// 10^14: scale of strike and oracle prices.
pub const PRICE_SCALE: i128 = 100_000_000_000_000;
/// 10^4: basis points denominator.
pub const BPS_SCALE: i128 = 10_000;

/// Hard upper bound on notional (10^10 EUR at 7 decimals). The configurable
/// `max_notional` must not exceed it. Together with `MAX_PRICE` this keeps
/// `notional * price * bps <= 10^38 < i128::MAX (~1.7 * 10^38)`.
pub const MAX_NOTIONAL: i128 = 100_000_000_000_000_000;
/// Hard upper bound on any price (1000 USD per EUR at 14 decimals).
pub const MAX_PRICE: i128 = 100_000_000_000_000_000;
/// Maximum basis points accepted by `collateral` / `fee` (100%).
pub const MAX_BPS: u32 = 10_000;

/// Direction of the hedge, seen from the hedger.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Side {
    /// Hedger must pay EUR later and fears EUR going up. Gains when S > K.
    BuyEUR,
    /// Hedger will receive EUR later and fears EUR going down. Gains when S < K.
    SellEUR,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MathError {
    /// An input is out of its allowed range (non-positive, above the hard caps, ...).
    InvalidInput,
    /// A checked operation overflowed. Unreachable for inputs within the hard caps.
    Overflow,
}

/// Settlement breakdown of a position.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Payoff {
    /// Collateral locked by each side.
    pub collateral: i128,
    /// Uncapped P&L of the hedger.
    pub raw_pnl: i128,
    /// P&L of the hedger clamped to `[-collateral, +collateral]`.
    pub pnl: i128,
    /// Paid to the hedger: `collateral + pnl`.
    pub hedger_out: i128,
    /// Returned to the vault: `2 * collateral - hedger_out`.
    pub vault_out: i128,
}

fn check_notional(notional: i128) -> Result<(), MathError> {
    if notional <= 0 || notional > MAX_NOTIONAL {
        return Err(MathError::InvalidInput);
    }
    Ok(())
}

fn check_price(price: i128) -> Result<(), MathError> {
    if price <= 0 || price > MAX_PRICE {
        return Err(MathError::InvalidInput);
    }
    Ok(())
}

/// `ceil(notional * price * bps / (1e14 * 1e4))`, i.e. `bps` of the USD value
/// of `notional` EUR at `price`, in USDC units, rounded up.
fn usd_bps_ceil(notional: i128, price: i128, bps: u32) -> Result<i128, MathError> {
    check_notional(notional)?;
    check_price(price)?;
    if bps > MAX_BPS {
        return Err(MathError::InvalidInput);
    }
    let num = notional
        .checked_mul(price)
        .and_then(|x| x.checked_mul(bps as i128))
        .ok_or(MathError::Overflow)?;
    let den = PRICE_SCALE * BPS_SCALE;
    // num >= 0 and den > 0, so this is an exact ceiling.
    Ok((num + den - 1) / den)
}

/// Collateral each side locks: `ceil(notional * strike * cap_bps / 1e18)`.
/// `cap_bps` must be in `1..=10_000`.
pub fn collateral(notional: i128, strike: i128, cap_bps: u32) -> Result<i128, MathError> {
    if cap_bps == 0 {
        return Err(MathError::InvalidInput);
    }
    usd_bps_ceil(notional, strike, cap_bps)
}

/// Quote fee: `ceil(notional * strike * fee_bps / 1e18)`. `fee_bps` may be 0.
pub fn fee(notional: i128, strike: i128, fee_bps: u32) -> Result<i128, MathError> {
    usd_bps_ceil(notional, strike, fee_bps)
}

/// Uncapped hedger P&L in USDC units, rounded toward zero.
/// BuyEUR: `(S - K) * notional / 1e14`. SellEUR: `(K - S) * notional / 1e14`.
pub fn raw_pnl(side: Side, notional: i128, strike: i128, settle: i128) -> Result<i128, MathError> {
    check_notional(notional)?;
    check_price(strike)?;
    check_price(settle)?;
    let diff = match side {
        Side::BuyEUR => settle - strike,
        Side::SellEUR => strike - settle,
    };
    let num = diff.checked_mul(notional).ok_or(MathError::Overflow)?;
    // Rust integer division truncates toward zero.
    Ok(num / PRICE_SCALE)
}

/// Full settlement breakdown. Guarantees `hedger_out + vault_out == 2 * collateral`
/// and `0 <= hedger_out, vault_out <= 2 * collateral`.
pub fn payoff(
    side: Side,
    notional: i128,
    strike: i128,
    cap_bps: u32,
    settle: i128,
) -> Result<Payoff, MathError> {
    let collateral = collateral(notional, strike, cap_bps)?;
    let raw_pnl = raw_pnl(side, notional, strike, settle)?;
    let pnl = raw_pnl.clamp(-collateral, collateral);
    let hedger_out = collateral + pnl;
    let vault_out = 2 * collateral - hedger_out;
    Ok(Payoff {
        collateral,
        raw_pnl,
        pnl,
        hedger_out,
        vault_out,
    })
}

/// Arithmetic mean of `count` prices summing to `sum`, rounded down.
/// `count` must be > 0 and `sum` must be positive.
pub fn mean_price(sum: i128, count: u32) -> Result<i128, MathError> {
    if count == 0 || sum <= 0 {
        return Err(MathError::InvalidInput);
    }
    Ok(sum / count as i128)
}

#[cfg(test)]
mod test {
    extern crate std;

    use super::*;
    use proptest::prelude::*;
    use std::string::String;
    use std::vec::Vec;

    /// 1 USDC / 1 EUR at 7 decimals.
    const UNIT: i128 = 10_000_000;

    fn px(s: &str) -> i128 {
        // Parse a decimal string like "1.10" into a 14-decimal price.
        let (int, frac) = s.split_once('.').unwrap_or((s, ""));
        let mut frac = String::from(frac);
        while frac.len() < 14 {
            frac.push('0');
        }
        int.parse::<i128>().unwrap() * PRICE_SCALE + frac.parse::<i128>().unwrap()
    }

    // ---- An Phat example (CLAUDE.md 1.1): EUR 100,000 at 1.10, cap 10%

    #[test]
    fn an_phat_collateral_is_11000_usdc() {
        assert_eq!(
            collateral(100_000 * UNIT, px("1.10"), 1_000),
            Ok(11_000 * UNIT)
        );
    }

    #[test]
    fn an_phat_inside_cap() {
        let p = payoff(Side::BuyEUR, 100_000 * UNIT, px("1.10"), 1_000, px("1.15")).unwrap();
        assert_eq!(p.pnl, 5_000 * UNIT);
        assert_eq!(p.hedger_out, 16_000 * UNIT);
        assert_eq!(p.vault_out, 6_000 * UNIT);
    }

    #[test]
    fn an_phat_beyond_cap() {
        let p = payoff(Side::BuyEUR, 100_000 * UNIT, px("1.10"), 1_000, px("1.30")).unwrap();
        assert_eq!(p.raw_pnl, 20_000 * UNIT);
        assert_eq!(p.pnl, 11_000 * UNIT);
        assert_eq!(p.hedger_out, 22_000 * UNIT);
        assert_eq!(p.vault_out, 0);
    }

    // ---- payoff shape for both sides

    #[test]
    fn payoff_cases_both_sides() {
        let n = 100_000 * UNIT;
        let k = px("1.10");
        let c = 11_000 * UNIT;
        // (settle, BuyEUR pnl); SellEUR pnl is the negation.
        let cases = [
            ("1.10", 0),             // S = K
            ("1.15", 5_000 * UNIT),  // inside cap
            ("1.05", -5_000 * UNIT), // inside cap, losing
            ("1.21", c),             // exactly at cap
            ("0.99", -c),            // exactly at -cap
            ("1.30", c),             // beyond cap
            ("0.50", -c),            // beyond -cap
        ];
        for (s, buy_pnl) in cases {
            let buy = payoff(Side::BuyEUR, n, k, 1_000, px(s)).unwrap();
            let sell = payoff(Side::SellEUR, n, k, 1_000, px(s)).unwrap();
            assert_eq!(buy.pnl, buy_pnl, "BuyEUR at {s}");
            assert_eq!(sell.pnl, -buy_pnl, "SellEUR at {s}");
            for p in [buy, sell] {
                assert_eq!(p.collateral, c);
                assert_eq!(p.hedger_out + p.vault_out, 2 * c);
            }
        }
    }

    // ---- rounding

    #[test]
    fn collateral_rounds_up() {
        // 1 unit * 1 * 1bp = 1e14 * 1 / 1e18 = 0.0001 -> rounds up to 1.
        assert_eq!(collateral(1, PRICE_SCALE, 1), Ok(1));
        // Exact division stays exact.
        assert_eq!(collateral(10_000, PRICE_SCALE, 1), Ok(1));
        assert_eq!(collateral(10_001, PRICE_SCALE, 1), Ok(2));
    }

    #[test]
    fn raw_pnl_rounds_toward_zero() {
        // diff = 1 (1e-14 USD), notional = 3 units -> 3e-14 units -> 0 both ways.
        assert_eq!(
            raw_pnl(Side::BuyEUR, 3, PRICE_SCALE, PRICE_SCALE + 1),
            Ok(0)
        );
        assert_eq!(
            raw_pnl(Side::BuyEUR, 3, PRICE_SCALE + 1, PRICE_SCALE),
            Ok(0)
        );
        // diff = 0.5 USD, notional = 3 units -> 1.5 units -> +1 / -1 (not -2).
        let half = PRICE_SCALE / 2;
        assert_eq!(
            raw_pnl(Side::BuyEUR, 3, PRICE_SCALE, PRICE_SCALE + half),
            Ok(1)
        );
        assert_eq!(
            raw_pnl(Side::SellEUR, 3, PRICE_SCALE, PRICE_SCALE + half),
            Ok(-1)
        );
    }

    #[test]
    fn fee_rounds_up_and_allows_zero() {
        assert_eq!(fee(100_000 * UNIT, px("1.10"), 0), Ok(0));
        assert_eq!(fee(100_000 * UNIT, px("1.10"), 10), Ok(110 * UNIT));
        assert_eq!(fee(1, PRICE_SCALE, 1), Ok(1));
    }

    #[test]
    fn mean_price_rounds_down() {
        assert_eq!(mean_price(10, 3), Ok(3));
        assert_eq!(mean_price(px("6.6"), 6), Ok(px("1.1")));
        assert_eq!(mean_price(0, 1), Err(MathError::InvalidInput));
        assert_eq!(mean_price(1, 0), Err(MathError::InvalidInput));
    }

    // ---- input validation and overflow bounds

    #[test]
    fn rejects_invalid_inputs() {
        let k = px("1.10");
        assert_eq!(collateral(0, k, 1_000), Err(MathError::InvalidInput));
        assert_eq!(collateral(-1, k, 1_000), Err(MathError::InvalidInput));
        assert_eq!(
            collateral(MAX_NOTIONAL + 1, k, 1_000),
            Err(MathError::InvalidInput)
        );
        assert_eq!(collateral(UNIT, 0, 1_000), Err(MathError::InvalidInput));
        assert_eq!(
            collateral(UNIT, MAX_PRICE + 1, 1_000),
            Err(MathError::InvalidInput)
        );
        assert_eq!(collateral(UNIT, k, 0), Err(MathError::InvalidInput));
        assert_eq!(
            collateral(UNIT, k, MAX_BPS + 1),
            Err(MathError::InvalidInput)
        );
        assert_eq!(fee(UNIT, k, MAX_BPS + 1), Err(MathError::InvalidInput));
        assert_eq!(
            raw_pnl(Side::BuyEUR, UNIT, k, 0),
            Err(MathError::InvalidInput)
        );
    }

    #[test]
    fn no_overflow_at_hard_caps() {
        let c = collateral(MAX_NOTIONAL, MAX_PRICE, MAX_BPS).unwrap();
        assert_eq!(c, MAX_NOTIONAL * MAX_PRICE / PRICE_SCALE);
        for side in [Side::BuyEUR, Side::SellEUR] {
            for (k, s) in [(1, MAX_PRICE), (MAX_PRICE, 1)] {
                let p = payoff(side, MAX_NOTIONAL, k, MAX_BPS, s).unwrap();
                assert_eq!(p.hedger_out + p.vault_out, 2 * p.collateral);
            }
        }
    }

    // ---- property tests

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(2_000))]

        #[test]
        fn prop_conservation_and_bounds(
            buy in any::<bool>(),
            notional in 1..=MAX_NOTIONAL,
            strike in 1..=MAX_PRICE,
            settle in 1..=MAX_PRICE,
            cap_bps in 1..=MAX_BPS,
        ) {
            let side = if buy { Side::BuyEUR } else { Side::SellEUR };
            let p = payoff(side, notional, strike, cap_bps, settle).unwrap();
            prop_assert!(p.collateral > 0);
            prop_assert_eq!(p.hedger_out + p.vault_out, 2 * p.collateral);
            prop_assert!(p.hedger_out >= 0 && p.vault_out >= 0);
            prop_assert!(p.pnl.abs() <= p.collateral);
            prop_assert!(p.pnl.abs() <= p.raw_pnl.abs());
            if p.raw_pnl.abs() <= p.collateral {
                prop_assert_eq!(p.pnl, p.raw_pnl);
            }
        }

        #[test]
        fn prop_sides_are_mirror_images(
            notional in 1..=MAX_NOTIONAL,
            strike in 1..=MAX_PRICE,
            settle in 1..=MAX_PRICE,
            cap_bps in 1..=MAX_BPS,
        ) {
            let b = payoff(Side::BuyEUR, notional, strike, cap_bps, settle).unwrap();
            let s = payoff(Side::SellEUR, notional, strike, cap_bps, settle).unwrap();
            prop_assert_eq!(b.pnl, -s.pnl);
            prop_assert_eq!(b.hedger_out, s.vault_out);
        }

        #[test]
        fn prop_collateral_is_tight_ceiling(
            notional in 1..=MAX_NOTIONAL,
            strike in 1..=MAX_PRICE,
            cap_bps in 1..=MAX_BPS,
        ) {
            let c = collateral(notional, strike, cap_bps).unwrap();
            let exact = notional * strike * cap_bps as i128;
            let den = PRICE_SCALE * BPS_SCALE;
            prop_assert!(c * den >= exact);
            prop_assert!((c - 1) * den < exact);
        }
    }

    // ---- shared vectors (packages/test-vectors)

    #[derive(serde::Deserialize)]
    struct Vectors {
        payoff: Vec<PayoffVector>,
        fee: Vec<FeeVector>,
        mean_price: Vec<MeanVector>,
    }

    #[derive(serde::Deserialize)]
    struct PayoffVector {
        name: String,
        side: String,
        notional: String,
        strike: String,
        cap_bps: u32,
        settle_price: String,
        collateral: String,
        raw_pnl: String,
        pnl: String,
        hedger_out: String,
        vault_out: String,
    }

    #[derive(serde::Deserialize)]
    struct FeeVector {
        notional: String,
        strike: String,
        fee_bps: u32,
        fee: String,
    }

    #[derive(serde::Deserialize)]
    struct MeanVector {
        prices: Vec<String>,
        mean: String,
    }

    fn int(s: &str) -> i128 {
        s.parse().unwrap()
    }

    #[test]
    fn shared_vectors() {
        let v: Vectors = serde_json::from_str(include_str!(
            "../../../packages/test-vectors/vectors/math.json"
        ))
        .unwrap();
        assert!(v.payoff.len() >= 50, "vector file looks truncated");

        for t in &v.payoff {
            let side = match t.side.as_str() {
                "BuyEUR" => Side::BuyEUR,
                "SellEUR" => Side::SellEUR,
                other => panic!("unknown side {other}"),
            };
            let got = payoff(
                side,
                int(&t.notional),
                int(&t.strike),
                t.cap_bps,
                int(&t.settle_price),
            )
            .unwrap_or_else(|e| panic!("{}: {:?}", t.name, e));
            let want = Payoff {
                collateral: int(&t.collateral),
                raw_pnl: int(&t.raw_pnl),
                pnl: int(&t.pnl),
                hedger_out: int(&t.hedger_out),
                vault_out: int(&t.vault_out),
            };
            assert_eq!(got, want, "vector {}", t.name);
        }
        for t in &v.fee {
            assert_eq!(
                fee(int(&t.notional), int(&t.strike), t.fee_bps),
                Ok(int(&t.fee))
            );
        }
        for t in &v.mean_price {
            let sum: i128 = t.prices.iter().map(|p| int(p)).sum();
            assert_eq!(mean_price(sum, t.prices.len() as u32), Ok(int(&t.mean)));
        }
    }
}
