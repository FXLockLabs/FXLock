use soroban_sdk::testutils::{AuthorizedFunction, Events as _};
use soroban_sdk::Event;

use super::*;
use crate::events::LpDeposit;
use crate::math::VIRTUAL_SHARES;
use crate::storage::{self, VaultState};
use crate::Error;

/// Force `locked` to simulate collateral locked by open positions.
fn force_locked(s: &Setup, locked: i128) {
    s.env.as_contract(&s.contract.address, || {
        let mut v = storage::get_vault(&s.env);
        v.locked = locked;
        storage::set_vault(&s.env, &v);
    });
}

#[test]
fn deposit_mints_shares_and_moves_tokens() {
    let s = Setup::new();
    let lp = s.funded(1_000);

    let shares = s.contract.lp_deposit(&lp, &(1_000 * UNIT));

    assert_eq!(shares, 1_000 * UNIT * VIRTUAL_SHARES);
    assert_eq!(s.contract.get_shares(&lp), shares);
    assert_eq!(s.token.balance(&lp), 0);
    assert_eq!(
        s.contract.get_vault(),
        VaultState {
            total_assets: 1_000 * UNIT,
            total_shares: shares,
            locked: 0
        }
    );
    s.assert_invariant();
}

#[test]
fn deposit_requires_lp_auth_and_emits_event() {
    let s = Setup::new();
    let lp = s.funded(10);
    let shares = s.contract.lp_deposit(&lp, &(10 * UNIT));

    let auths = s.env.auths();
    assert_eq!(auths[0].0, lp);
    match &auths[0].1.function {
        AuthorizedFunction::Contract((id, name, _)) => {
            assert_eq!(id, &s.contract.address);
            assert_eq!(name, &soroban_sdk::Symbol::new(&s.env, "lp_deposit"));
        }
        _ => panic!("unexpected auth"),
    }

    let expected = LpDeposit {
        lp: lp.clone(),
        amount: 10 * UNIT,
        shares,
    };
    let events = s.env.events().all().filter_by_contract(&s.contract.address);
    assert_eq!(events.events().len(), 1);
    assert_eq!(
        events.events()[0],
        expected.to_xdr(&s.env, &s.contract.address)
    );
}

#[test]
fn second_lp_gets_proportional_shares() {
    let s = Setup::new();
    let a = s.funded(1_000);
    let b = s.funded(500);

    let sa = s.contract.lp_deposit(&a, &(1_000 * UNIT));
    let sb = s.contract.lp_deposit(&b, &(500 * UNIT));

    // Same share price for both: b gets (almost exactly) half of a's shares.
    let diff = (sa / 2 - sb).abs();
    assert!(diff <= VIRTUAL_SHARES, "sa={sa} sb={sb}");
    assert_eq!(s.contract.preview_redeem(&sa), 1_000 * UNIT);
    assert!(s.contract.preview_redeem(&sb) <= 500 * UNIT);
    assert!(s.contract.preview_redeem(&sb) >= 500 * UNIT - 1);
    s.assert_invariant();
}

#[test]
fn withdraw_all_returns_deposit() {
    let s = Setup::new();
    let lp = s.funded(1_000);
    let shares = s.contract.lp_deposit(&lp, &(1_000 * UNIT));

    let out = s.contract.lp_withdraw(&lp, &shares);

    assert_eq!(out, 1_000 * UNIT);
    assert_eq!(s.token.balance(&lp), 1_000 * UNIT);
    assert_eq!(s.contract.get_shares(&lp), 0);
    assert_eq!(s.contract.get_vault(), VaultState::default());
    s.assert_invariant();
}

#[test]
fn withdraw_partial_then_rest() {
    let s = Setup::new();
    let lp = s.funded(1_000);
    let shares = s.contract.lp_deposit(&lp, &(1_000 * UNIT));

    let first = s.contract.lp_withdraw(&lp, &(shares / 4));
    let second = s.contract.lp_withdraw(&lp, &(shares - shares / 4));

    assert_eq!(first, 250 * UNIT);
    assert_eq!(first + second, 1_000 * UNIT);
    s.assert_invariant();
}

#[test]
fn withdraw_more_than_owned_fails() {
    let s = Setup::new();
    let a = s.funded(100);
    let b = s.funded(100);
    let sa = s.contract.lp_deposit(&a, &(100 * UNIT));
    s.contract.lp_deposit(&b, &(100 * UNIT));

    assert_eq!(
        s.contract.try_lp_withdraw(&a, &(sa + 1)),
        Err(Ok(Error::InsufficientShares))
    );
}

#[test]
fn withdraw_locked_liquidity_fails() {
    let s = Setup::new();
    let lp = s.funded(1_000);
    let shares = s.contract.lp_deposit(&lp, &(1_000 * UNIT));
    force_locked(&s, 400 * UNIT);

    // All shares = 1,000 USDC > 600 free.
    assert_eq!(
        s.contract.try_lp_withdraw(&lp, &shares),
        Err(Ok(Error::InsufficientFreeLiquidity))
    );
    // Exactly the free part is fine.
    let free_shares = shares * 6 / 10;
    assert_eq!(s.contract.lp_withdraw(&lp, &free_shares), 600 * UNIT);
    // Nothing more can leave.
    assert_eq!(
        s.contract.try_lp_withdraw(&lp, &VIRTUAL_SHARES),
        Err(Ok(Error::InsufficientFreeLiquidity))
    );
}

#[test]
fn share_price_follows_vault_pnl() {
    let s = Setup::new();
    let a = s.funded(1_000);
    let sa = s.contract.lp_deposit(&a, &(1_000 * UNIT));

    // Simulate the vault earning 100 USDC from a settled position.
    s.token_admin.mint(&s.contract.address, &(100 * UNIT));
    s.env.as_contract(&s.contract.address, || {
        let mut v = storage::get_vault(&s.env);
        v.total_assets += 100 * UNIT;
        storage::set_vault(&s.env, &v);
    });
    s.assert_invariant();
    // Rounds down by at most one unit (virtual offset), in the vault's favor.
    let redeem = s.contract.preview_redeem(&sa);
    assert!((1_100 * UNIT - 1..=1_100 * UNIT).contains(&redeem));

    // A new LP pays the higher share price and does not dilute `a`.
    let b = s.funded(1_100);
    let sb = s.contract.lp_deposit(&b, &(1_100 * UNIT));
    assert!((sb - sa).abs() <= VIRTUAL_SHARES);
    assert!(s.contract.preview_redeem(&sa) >= 1_100 * UNIT - 1);
    s.assert_invariant();
}

#[test]
fn rejects_non_positive_amounts() {
    let s = Setup::new();
    let lp = s.funded(10);
    assert_eq!(
        s.contract.try_lp_deposit(&lp, &0),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.contract.try_lp_deposit(&lp, &-1),
        Err(Ok(Error::InvalidAmount))
    );
    assert_eq!(
        s.contract.try_lp_withdraw(&lp, &0),
        Err(Ok(Error::InvalidAmount))
    );
}

#[test]
fn withdraw_rounding_to_zero_is_rejected() {
    let s = Setup::new();
    let lp = s.funded(10);
    s.contract.lp_deposit(&lp, &(10 * UNIT));
    // 1 share is worth 1/1000 of a unit -> rounds to 0.
    assert_eq!(
        s.contract.try_lp_withdraw(&lp, &1),
        Err(Ok(Error::InvalidAmount))
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #21)")]
fn constructor_rejects_invalid_config() {
    Setup::with_config(|c| c.min_ticks = 7);
}

#[test]
#[should_panic(expected = "Error(Contract, #21)")]
fn constructor_rejects_tenor_above_hard_cap() {
    Setup::with_config(|c| c.max_tenor = crate::MAX_TENOR_HARD + 1);
}

#[test]
fn constructor_stores_config() {
    let s = Setup::new();
    let c = s.contract.get_config();
    assert_eq!(c.admin, s.admin);
    assert_eq!(c.oracle, s.oracle.address);
    assert_eq!(s.contract.get_exposure(), 0);
}
