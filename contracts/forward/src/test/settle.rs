use soroban_sdk::testutils::Events as _;
use soroban_sdk::Event;

use super::*;
use crate::events::{Refunded, Settled};
use crate::math;
use crate::Error;

struct Opened {
    s: Setup,
    lp: Address,
    lp_shares: i128,
    hedger: Address,
    id: u64,
    maturity: u64,
}

/// An Phat: BuyEUR 100k EUR at 1.10, cap 10% (11,000 USDC each side),
/// vault 100k USDC, hedger 50k USDC, no fee.
fn opened_with(side: Side, edit: impl FnOnce(&mut Config)) -> Opened {
    let s = Setup::with_config(edit);
    let lp = s.funded(100_000);
    let lp_shares = s.contract.lp_deposit(&lp, &(100_000 * UNIT));
    let hedger = s.funded(50_000);
    let q = s.quote(&hedger, side, 100_000, "1.10", 1_000);
    let id = s.open(&q);
    Opened {
        s,
        lp,
        lp_shares,
        hedger,
        id,
        maturity: q.maturity,
    }
}

fn opened(side: Side) -> Opened {
    opened_with(side, |_| {})
}

const C: i128 = 11_000 * UNIT;
const HEDGER_START: i128 = 50_000 * UNIT;

// ------------------------------------------------------------------ settle: payoff

#[test]
fn settle_inside_cap_pays_an_phat() {
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.15");
    o.s.set_time(o.maturity + 120);

    o.s.contract.settle(&o.id);

    // Hedger: started 50k, paid 11k, receives 16k.
    assert_eq!(
        o.s.token.balance(&o.hedger),
        HEDGER_START - C + 16_000 * UNIT
    );
    let v = o.s.contract.get_vault();
    assert_eq!(v.total_assets, 95_000 * UNIT);
    assert_eq!(v.locked, 0);
    assert_eq!(o.s.contract.get_exposure(), 0);
    assert_eq!(o.s.contract.get_position(&o.id).status, Status::Settled);
    // LP share value reflects the 5,000 USDC loss.
    let redeem = o.s.contract.preview_redeem(&o.lp_shares);
    assert!((95_000 * UNIT - 1..=95_000 * UNIT).contains(&redeem));
    o.s.assert_invariant();
}

#[test]
fn settle_emits_settled_event() {
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.15");
    o.s.set_time(o.maturity);
    o.s.contract.settle(&o.id);

    let expected = Settled {
        id: o.id,
        hedger: o.hedger.clone(),
        settlement_price: px("1.15"),
        ticks: 6,
        pnl: 5_000 * UNIT,
        hedger_out: 16_000 * UNIT,
        vault_out: 6_000 * UNIT,
    };
    let events =
        o.s.env
            .events()
            .all()
            .filter_by_contract(&o.s.contract.address);
    assert_eq!(
        events.events().last().unwrap().clone(),
        expected.to_xdr(&o.s.env, &o.s.contract.address)
    );
}

#[test]
fn settle_beyond_cap_is_capped() {
    for (side, price, hedger_out) in [
        (Side::BuyEUR, "1.30", 2 * C),
        (Side::BuyEUR, "0.50", 0),
        (Side::SellEUR, "0.50", 2 * C),
        (Side::SellEUR, "1.30", 0),
    ] {
        let o = opened(side);
        o.s.set_ticks(o.maturity, price);
        o.s.set_time(o.maturity);
        o.s.contract.settle(&o.id);

        assert_eq!(
            o.s.token.balance(&o.hedger),
            HEDGER_START - C + hedger_out,
            "{side:?} {price}"
        );
        let v = o.s.contract.get_vault();
        assert_eq!(v.total_assets, 100_000 * UNIT + C - hedger_out);
        assert_eq!(v.locked, 0);
        o.s.assert_invariant();
    }
}

#[test]
fn settle_exactly_at_cap_and_at_strike() {
    for (side, price, hedger_out) in [
        (Side::BuyEUR, "1.21", 2 * C),
        (Side::SellEUR, "0.99", 2 * C),
        (Side::BuyEUR, "1.10", C),
        (Side::SellEUR, "1.10", C),
    ] {
        let o = opened(side);
        o.s.set_ticks(o.maturity, price);
        o.s.set_time(o.maturity);
        o.s.contract.settle(&o.id);
        assert_eq!(
            o.s.token.balance(&o.hedger),
            HEDGER_START - C + hedger_out,
            "{side:?} {price}"
        );
        o.s.assert_invariant();
    }
}

#[test]
fn sell_eur_gains_when_eur_falls() {
    let o = opened(Side::SellEUR);
    o.s.set_ticks(o.maturity, "1.05");
    o.s.set_time(o.maturity);
    o.s.contract.settle(&o.id);
    assert_eq!(
        o.s.token.balance(&o.hedger),
        HEDGER_START - C + 16_000 * UNIT
    );
}

#[test]
fn vault_gain_raises_share_price() {
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.05"); // hedger loses 5,000
    o.s.set_time(o.maturity);
    o.s.contract.settle(&o.id);
    let redeem = o.s.contract.preview_redeem(&o.lp_shares);
    assert!((105_000 * UNIT - 1..=105_000 * UNIT).contains(&redeem));
    // The LP can now withdraw everything, profit included.
    let out = o.s.contract.lp_withdraw(&o.lp, &o.lp_shares);
    assert_eq!(out, redeem);
    o.s.assert_invariant();
}

// ------------------------------------------------------------------ settle: ticks

#[test]
fn settlement_price_is_mean_of_six_ticks() {
    let o = opened(Side::BuyEUR);
    let prices = ["1.10", "1.11", "1.12", "1.13", "1.14", "1.15"];
    for (k, p) in prices.iter().enumerate() {
        o.s.oracle
            .set_price(&eur(&o.s.env), &(o.maturity - k as u64 * 300), &px(p));
    }
    o.s.set_time(o.maturity);
    o.s.contract.settle(&o.id);

    let mean = px("1.125");
    let po = math::payoff(Side::BuyEUR, 100_000 * UNIT, px("1.10"), 1_000, mean).unwrap();
    assert_eq!(po.hedger_out, 13_500 * UNIT);
    assert_eq!(
        o.s.token.balance(&o.hedger),
        HEDGER_START - C + po.hedger_out
    );
}

#[test]
fn missing_ticks_above_min_still_settle() {
    // min_ticks = 4 in the default config.
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.15");
    o.s.oracle
        .set_price(&eur(&o.s.env), &o.maturity, &px("1.25"));
    o.s.oracle.remove_price(&eur(&o.s.env), &(o.maturity - 300));
    o.s.oracle.remove_price(&eur(&o.s.env), &(o.maturity - 600));
    o.s.set_time(o.maturity);
    o.s.contract.settle(&o.id);

    // Mean of 1.25, 1.15, 1.15, 1.15 = 1.175 -> pnl 7,500.
    assert_eq!(
        o.s.token.balance(&o.hedger),
        HEDGER_START - C + 18_500 * UNIT
    );
}

#[test]
fn too_few_ticks_rejected() {
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.15");
    for k in 0..3u64 {
        o.s.oracle
            .remove_price(&eur(&o.s.env), &(o.maturity - k * 300));
    }
    o.s.set_time(o.maturity);
    assert_eq!(
        o.s.contract.try_settle(&o.id),
        Err(Ok(Error::InsufficientTicks))
    );
    assert_eq!(o.s.contract.get_position(&o.id).status, Status::Open);
}

#[test]
fn min_ticks_six_requires_all() {
    let o = opened_with(Side::BuyEUR, |c| c.min_ticks = 6);
    o.s.set_ticks(o.maturity, "1.15");
    o.s.oracle
        .remove_price(&eur(&o.s.env), &(o.maturity - 1_500));
    o.s.set_time(o.maturity);
    assert_eq!(
        o.s.contract.try_settle(&o.id),
        Err(Ok(Error::InsufficientTicks))
    );
}

#[test]
fn ticks_with_mismatched_timestamp_are_ignored() {
    let o = opened_with(Side::BuyEUR, |c| c.min_ticks = 6);
    o.s.set_ticks(o.maturity, "1.15");
    // Overwrite the maturity tick with a record stamped 1s later: the oracle
    // returns it for the maturity query, but the timestamp does not match.
    o.s.oracle
        .set_price(&eur(&o.s.env), &(o.maturity + 1), &px("9.99"));
    o.s.set_time(o.maturity + 1);
    assert_eq!(
        o.s.contract.try_settle(&o.id),
        Err(Ok(Error::InsufficientTicks))
    );
}

#[test]
fn ticks_after_maturity_are_ignored() {
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.15");
    o.s.oracle
        .set_price(&eur(&o.s.env), &(o.maturity + 300), &px("2.00"));
    o.s.set_time(o.maturity + 600);
    o.s.contract.settle(&o.id);
    assert_eq!(
        o.s.token.balance(&o.hedger),
        HEDGER_START - C + 16_000 * UNIT
    );
}

#[test]
fn late_settle_gives_same_price() {
    let early = opened(Side::BuyEUR);
    let late = opened(Side::BuyEUR);
    for o in [&early, &late] {
        o.s.set_ticks(o.maturity, "1.1234");
        // Fresh prices keep arriving after maturity.
        for k in 1..50u64 {
            o.s.oracle
                .set_price(&eur(&o.s.env), &(o.maturity + k * 300), &px("1.50"));
        }
    }
    early.s.set_time(early.maturity);
    late.s.set_time(late.maturity + 20 * 3_600);
    early.s.contract.settle(&early.id);
    late.s.contract.settle(&late.id);
    assert_eq!(
        early.s.token.balance(&early.hedger),
        late.s.token.balance(&late.hedger)
    );
}

// ------------------------------------------------------------------ settle: guards

#[test]
fn settle_before_maturity_rejected() {
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.15");
    o.s.set_time(o.maturity - 1);
    assert_eq!(o.s.contract.try_settle(&o.id), Err(Ok(Error::TooEarly)));
}

#[test]
fn settle_twice_rejected() {
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.15");
    o.s.set_time(o.maturity);
    o.s.contract.settle(&o.id);
    assert_eq!(
        o.s.contract.try_settle(&o.id),
        Err(Ok(Error::InvalidStatus))
    );
    o.s.assert_invariant();
}

#[test]
fn unknown_position_rejected() {
    let o = opened(Side::BuyEUR);
    assert_eq!(
        o.s.contract.try_settle(&99),
        Err(Ok(Error::PositionNotFound))
    );
    assert_eq!(
        o.s.contract.try_refund(&99),
        Err(Ok(Error::PositionNotFound))
    );
}

#[test]
fn settle_is_permissionless() {
    let o = opened(Side::BuyEUR);
    o.s.set_ticks(o.maturity, "1.15");
    o.s.set_time(o.maturity);
    o.s.contract.settle(&o.id);
    // No address had to authorize anything.
    assert!(o.s.env.auths().is_empty());
}

// ------------------------------------------------------------------ refund

#[test]
fn refund_before_grace_rejected() {
    let o = opened(Side::BuyEUR);
    let grace = o.s.contract.get_config().grace;
    o.s.set_time(o.maturity + grace - 1);
    assert_eq!(
        o.s.contract.try_refund(&o.id),
        Err(Ok(Error::GraceNotElapsed))
    );
}

#[test]
fn refund_with_price_available_rejected() {
    let o = opened(Side::BuyEUR);
    let grace = o.s.contract.get_config().grace;
    o.s.set_ticks(o.maturity, "1.15");
    o.s.set_time(o.maturity + grace);
    assert_eq!(
        o.s.contract.try_refund(&o.id),
        Err(Ok(Error::PriceAvailable))
    );
    // settle() is still the way out.
    o.s.contract.settle(&o.id);
}

#[test]
fn refund_returns_collateral_to_both_sides() {
    let o = opened(Side::BuyEUR);
    let grace = o.s.contract.get_config().grace;
    // Only 2 ticks published: not enough for min_ticks = 4.
    o.s.oracle
        .set_price(&eur(&o.s.env), &o.maturity, &px("1.30"));
    o.s.oracle
        .set_price(&eur(&o.s.env), &(o.maturity - 300), &px("1.30"));
    o.s.set_time(o.maturity + grace);

    o.s.contract.refund(&o.id);

    assert_eq!(o.s.token.balance(&o.hedger), HEDGER_START);
    let v = o.s.contract.get_vault();
    assert_eq!(v.total_assets, 100_000 * UNIT);
    assert_eq!(v.locked, 0);
    assert_eq!(o.s.contract.get_exposure(), 0);
    assert_eq!(o.s.contract.get_position(&o.id).status, Status::Refunded);
    assert!(o.s.env.auths().is_empty(), "refund is permissionless");
    // LP gets everything back.
    let out = o.s.contract.lp_withdraw(&o.lp, &o.lp_shares);
    assert!((100_000 * UNIT - 1..=100_000 * UNIT).contains(&out));
    o.s.assert_invariant();
}

#[test]
fn refund_emits_event_and_blocks_settle() {
    let o = opened(Side::BuyEUR);
    let grace = o.s.contract.get_config().grace;
    o.s.set_time(o.maturity + grace);
    o.s.contract.refund(&o.id);

    let expected = Refunded {
        id: o.id,
        hedger: o.hedger.clone(),
        collateral: C,
    };
    let events =
        o.s.env
            .events()
            .all()
            .filter_by_contract(&o.s.contract.address);
    assert_eq!(
        events.events().last().unwrap().clone(),
        expected.to_xdr(&o.s.env, &o.s.contract.address)
    );

    // Prices showing up later cannot reopen the position.
    o.s.set_ticks(o.maturity, "1.15");
    assert_eq!(
        o.s.contract.try_settle(&o.id),
        Err(Ok(Error::InvalidStatus))
    );
    assert_eq!(
        o.s.contract.try_refund(&o.id),
        Err(Ok(Error::InvalidStatus))
    );
}

#[test]
fn refund_keeps_fee_with_vault() {
    let s = Setup::new();
    s.lp(100_000);
    let hedger = s.funded(50_000);
    let mut q = s.quote(&hedger, Side::BuyEUR, 100_000, "1.10", 1_000);
    q.fee = 30 * UNIT;
    let id = s.open(&q);
    s.set_time(q.maturity + s.contract.get_config().grace);
    s.contract.refund(&id);
    assert_eq!(s.token.balance(&hedger), HEDGER_START - 30 * UNIT);
    assert_eq!(s.contract.get_vault().total_assets, 100_030 * UNIT);
    s.assert_invariant();
}

// ------------------------------------------------------------------ pause

#[test]
fn pause_blocks_open_only() {
    let s = Setup::new();
    let lp = s.lp(100_000);
    let hedger = s.funded(50_000);
    let q = s.quote(&hedger, Side::BuyEUR, 100_000, "1.10", 1_000);
    let settled = s.open(&q);
    let q2 = s.quote(&hedger, Side::BuyEUR, 10_000, "1.10", 1_000);
    let refunded = s.open(&q2);

    s.contract.pause(&true);
    // auths() only covers the last invocation: check before any other call.
    let auths = s.env.auths();
    assert_eq!(auths[0].0, s.admin, "pause requires admin auth");
    assert!(s.contract.get_config().paused);

    let q3 = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    assert_eq!(s.try_open(&q3), Err(Error::Paused));

    // Settle, refund and LP flows keep working while paused.
    s.set_ticks(q.maturity, "1.15");
    s.set_time(q.maturity + s.contract.get_config().grace);
    s.contract.settle(&settled);
    s.oracle.remove_price(&eur(&s.env), &q2.maturity); // q2 shares the maturity
    for k in 1..6u64 {
        s.oracle
            .remove_price(&eur(&s.env), &(q2.maturity - k * 300));
    }
    s.contract.refund(&refunded);
    let out = s
        .contract
        .lp_withdraw(&lp, &(s.contract.get_shares(&lp) / 10));
    assert!(out > 0);
    s.assert_invariant();

    // Unpause restores open.
    s.contract.pause(&false);
    // 30 days have passed: extend the mock feed so the new maturity fits.
    s.oracle.set_expiry(&eur(&s.env), &(s.now() + 60 * DAY));
    let q4 = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    assert!(s.try_open(&q4).is_ok());
}

// ------------------------------------------------------------------ end-to-end invariant

#[test]
fn many_positions_keep_books_balanced() {
    let s = Setup::new();
    let a = s.lp(200_000);
    let _b = s.lp(50_000);
    let hedgers: std::vec::Vec<Address> = (0..4).map(|_| s.funded(100_000)).collect();
    let terms = [
        (Side::BuyEUR, 80_000, "1.08", 1_500),
        (Side::SellEUR, 120_000, "1.12", 1_000),
        (Side::BuyEUR, 50_000, "1.10", 500),
        (Side::SellEUR, 30_000, "1.09", 2_000),
    ];
    let mut ids = std::vec::Vec::new();
    for (h, (side, n, k, cap)) in hedgers.iter().zip(terms) {
        let mut q = s.quote(h, side, n, k, cap);
        q.fee = 10 * UNIT;
        ids.push((s.open(&q), q.maturity));
        s.assert_invariant();
    }
    let maturity = ids[0].1;
    let prices = ["1.131", "1.129", "1.133", "1.127", "1.130", "1.132"];
    for (k, p) in prices.iter().enumerate() {
        s.oracle
            .set_price(&eur(&s.env), &(maturity - k as u64 * 300), &px(p));
    }
    s.set_time(maturity + 120);
    for (id, _) in &ids {
        s.contract.settle(id);
        s.assert_invariant();
    }
    let v = s.contract.get_vault();
    assert_eq!(v.locked, 0);
    assert_eq!(s.contract.get_exposure(), 0);
    // Everything left in the contract belongs to the LPs.
    assert_eq!(s.token.balance(&s.contract.address), v.total_assets);
    let a_shares = s.contract.get_shares(&a);
    s.contract.lp_withdraw(&a, &a_shares);
    s.assert_invariant();
}
