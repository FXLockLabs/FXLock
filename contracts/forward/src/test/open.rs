use ed25519_dalek::Signer;
use soroban_sdk::testutils::{Address as _, Events as _};
use soroban_sdk::{symbol_short, BytesN, Event};

use super::*;
use crate::events::Opened;
use crate::position::{Position, MAX_QUOTE_VALIDITY};
use crate::Error;

/// Vault with 100k USDC and a hedger with 50k USDC.
fn ready() -> (Setup, Address, Address) {
    let s = Setup::new();
    let lp = s.lp(100_000);
    let hedger = s.funded(50_000);
    (s, lp, hedger)
}

// ------------------------------------------------------------------ success

#[test]
fn open_an_phat_locks_both_sides() {
    let (s, _lp, hedger) = ready();
    let mut q = s.quote(&hedger, Side::BuyEUR, 100_000, "1.10", 1_000);
    q.fee = 50 * UNIT;

    let id = s.open(&q);

    assert_eq!(id, 0);
    let c = 11_000 * UNIT;
    assert_eq!(s.token.balance(&hedger), 50_000 * UNIT - c - 50 * UNIT);
    let v = s.contract.get_vault();
    assert_eq!(v.total_assets, 100_050 * UNIT, "fee accrues to LPs");
    assert_eq!(v.locked, c);
    assert_eq!(s.contract.get_exposure(), 100_000 * UNIT);
    assert_eq!(
        s.contract.get_position(&id),
        Position {
            hedger: hedger.clone(),
            side: Side::BuyEUR,
            notional: 100_000 * UNIT,
            strike: px("1.10"),
            cap_bps: 1_000,
            maturity: q.maturity,
            collateral: c,
            fee: 50 * UNIT,
            status: Status::Open,
        }
    );
    s.assert_invariant();
}

#[test]
fn open_emits_opened_event() {
    let (s, _lp, hedger) = ready();
    let q = s.quote(&hedger, Side::SellEUR, 10_000, "1.10", 500);
    let sig = s.sign(&q);
    let quote_hash = s.contract.quote_hash(&q);
    // events().all() only holds the last invocation's events: open last.
    let id = s.contract.open(&q, &sig);

    let expected = Opened {
        id,
        hedger: hedger.clone(),
        side: Side::SellEUR,
        notional: q.notional,
        strike: q.strike,
        cap_bps: 500,
        maturity: q.maturity,
        collateral: 550 * UNIT,
        fee: 0,
        quote_hash,
    };
    let events = s.env.events().all().filter_by_contract(&s.contract.address);
    let last = events.events().last().unwrap().clone();
    assert_eq!(last, expected.to_xdr(&s.env, &s.contract.address));
}

#[test]
fn open_requires_hedger_auth() {
    let (s, _lp, hedger) = ready();
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    s.open(&q);
    let auths = s.env.auths();
    assert!(auths.iter().any(|(who, _)| who == &hedger));
}

#[test]
fn ids_increment() {
    let (s, _lp, hedger) = ready();
    for want in 0..3u64 {
        let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
        assert_eq!(s.open(&q), want);
    }
    assert_eq!(s.contract.position_count(), 3);
    s.assert_invariant();
}

// ------------------------------------------------------------------ step 1: quote validity

#[test]
fn paused_rejects_open() {
    let s = Setup::with_config(|c| c.paused = true);
    s.lp(100_000);
    let hedger = s.funded(10_000);
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    assert_eq!(s.try_open(&q), Err(Error::Paused));
}

#[test]
fn wrong_contract_rejected() {
    let (s, _lp, hedger) = ready();
    let mut q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    q.contract = Address::generate(&s.env);
    assert_eq!(s.try_open(&q), Err(Error::WrongContract));
}

#[test]
fn expired_quote_rejected() {
    let (s, _lp, hedger) = ready();
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    s.set_time(q.quote_expiry);
    assert_eq!(s.try_open(&q), Err(Error::QuoteExpired));
}

#[test]
fn overlong_quote_validity_rejected() {
    let (s, _lp, hedger) = ready();
    let mut q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    q.quote_expiry = s.now() + MAX_QUOTE_VALIDITY + 1;
    assert_eq!(s.try_open(&q), Err(Error::InvalidQuote));
}

#[test]
fn negative_fee_rejected() {
    let (s, _lp, hedger) = ready();
    let mut q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    q.fee = -1;
    assert_eq!(s.try_open(&q), Err(Error::InvalidQuote));
}

#[test]
fn tampered_quote_fails_signature_check() {
    let (s, _lp, hedger) = ready();
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    let sig = s.sign(&q);
    let mut tampered = q.clone();
    tampered.strike += 1;
    // The host traps on a bad ed25519 signature: Error(Crypto, InvalidInput).
    let res = s.contract.try_open(&tampered, &sig);
    let err = res
        .expect_err("must fail")
        .expect_err("host error, not contract error");
    assert_eq!(
        err,
        soroban_sdk::Error::from_type_and_code(
            soroban_sdk::xdr::ScErrorType::Crypto,
            soroban_sdk::xdr::ScErrorCode::InvalidInput
        )
        .into()
    );
    // Garbage signature on an untampered quote fails the same way.
    let bad = BytesN::from_array(&s.env, &[0u8; 64]);
    assert!(matches!(s.contract.try_open(&q, &bad), Err(Err(_))));
    s.assert_invariant();
}

#[test]
fn signature_from_other_key_rejected() {
    let (s, _lp, hedger) = ready();
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    let other = ed25519_dalek::SigningKey::from_bytes(&[9u8; 32]);
    let sig = other.sign(&s.contract.quote_hash(&q).to_array());
    let sig = BytesN::from_array(&s.env, &sig.to_bytes());
    assert!(matches!(s.contract.try_open(&q, &sig), Err(Err(_))));
}

#[test]
fn reused_quote_rejected() {
    let (s, _lp, hedger) = ready();
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    s.open(&q);
    assert_eq!(s.try_open(&q), Err(Error::QuoteUsed));
    s.assert_invariant();
}

// ------------------------------------------------------------------ step 2-4: maturity, feed, limits

#[test]
fn maturity_must_be_on_tick_and_in_future() {
    let (s, _lp, hedger) = ready();
    let mut q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    q.maturity += 1;
    assert_eq!(s.try_open(&q), Err(Error::InvalidMaturity));

    let mut q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    q.maturity = s.now();
    assert_eq!(s.try_open(&q), Err(Error::InvalidMaturity));
}

#[test]
fn feed_must_outlive_maturity_plus_grace() {
    let (s, _lp, hedger) = ready();
    let grace = s.contract.get_config().grace;
    let mut q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);

    // expiry == maturity + grace is not enough.
    s.oracle.set_expiry(&eur(&s.env), &(q.maturity + grace));
    assert_eq!(s.try_open(&q), Err(Error::FeedExpiresBeforeMaturity));

    // One second more is.
    s.oracle.set_expiry(&eur(&s.env), &(q.maturity + grace + 1));
    q.nonce += 1000;
    assert!(s.try_open(&q).is_ok());
}

#[test]
fn missing_feed_expiry_rejected() {
    // Contract configured for GBP, but the mock only has an expiry for EUR.
    let s = Setup::with_config(|c| c.asset = symbol_short!("GBP"));
    s.lp(100_000);
    let hedger = s.funded(10_000);
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    assert_eq!(s.try_open(&q), Err(Error::FeedExpiresBeforeMaturity));
}

#[test]
fn feed_check_runs_before_tenor_check() {
    // Maturity beyond both the feed expiry and max_tenor must report the feed,
    // so the Testnet evidence tx shows FeedExpiresBeforeMaturity.
    let (s, _lp, hedger) = ready();
    let mut q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    q.maturity = s.now() + 365 * DAY;
    assert_eq!(s.try_open(&q), Err(Error::FeedExpiresBeforeMaturity));
}

#[test]
fn tenor_too_long_rejected() {
    let s = Setup::with_config(|c| c.max_tenor = 7 * DAY);
    s.lp(100_000);
    let hedger = s.funded(10_000);
    let mut q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 1_000);
    q.maturity = s.now() + 7 * DAY + 300;
    assert_eq!(s.try_open(&q), Err(Error::TenorTooLong));
    q.maturity = s.now() + 7 * DAY;
    assert!(s.try_open(&q).is_ok());
}

#[test]
fn cap_too_high_rejected() {
    let (s, _lp, hedger) = ready();
    let max = s.contract.get_config().max_cap_bps;
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", max + 1);
    assert_eq!(s.try_open(&q), Err(Error::CapTooHigh));
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", max);
    assert!(s.try_open(&q).is_ok());
}

#[test]
fn notional_too_large_rejected() {
    let (s, _lp, hedger) = ready();
    let max = s.contract.get_config().max_notional;
    let mut q = s.quote(&hedger, Side::BuyEUR, 0, "1.10", 100);
    q.notional = max + 1;
    assert_eq!(s.try_open(&q), Err(Error::NotionalTooLarge));
}

#[test]
fn non_positive_terms_rejected() {
    let (s, _lp, hedger) = ready();
    let q = s.quote(&hedger, Side::BuyEUR, 0, "1.10", 1_000);
    assert_eq!(s.try_open(&q), Err(Error::InvalidAmount));
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "0", 1_000);
    assert_eq!(s.try_open(&q), Err(Error::InvalidAmount));
    let q = s.quote(&hedger, Side::BuyEUR, 1_000, "1.10", 0);
    assert_eq!(s.try_open(&q), Err(Error::InvalidAmount));
}

// ------------------------------------------------------------------ step 5: exposure

#[test]
fn exposure_limit_rejected() {
    let s = Setup::with_config(|c| c.max_net_exposure = 150_000 * UNIT);
    s.lp(100_000);
    let hedger = s.funded(50_000);
    s.open(&s.quote(&hedger, Side::BuyEUR, 100_000, "1.10", 1_000));
    let q = s.quote(&hedger, Side::BuyEUR, 50_001, "1.10", 1_000);
    assert_eq!(s.try_open(&q), Err(Error::ExposureLimit));
    // Exactly at the limit is fine.
    let q = s.quote(&hedger, Side::BuyEUR, 50_000, "1.10", 1_000);
    assert!(s.try_open(&q).is_ok());
    assert_eq!(s.contract.get_exposure(), 150_000 * UNIT);
    s.assert_invariant();
}

#[test]
fn opposite_positions_net_out() {
    let s = Setup::with_config(|c| c.max_net_exposure = 100_000 * UNIT);
    s.lp(100_000);
    let a = s.funded(50_000);
    let b = s.funded(50_000);

    s.open(&s.quote(&a, Side::BuyEUR, 100_000, "1.10", 1_000));
    // Same direction again would breach the limit...
    let q = s.quote(&a, Side::BuyEUR, 1, "1.10", 1_000);
    assert_eq!(s.try_open(&q), Err(Error::ExposureLimit));
    // ...but the opposite side brings net exposure back to zero...
    s.open(&s.quote(&b, Side::SellEUR, 100_000, "1.10", 1_000));
    assert_eq!(s.contract.get_exposure(), 0);
    // ...so a third position opens.
    s.open(&s.quote(&a, Side::BuyEUR, 100_000, "1.10", 1_000));
    assert_eq!(s.contract.get_exposure(), 100_000 * UNIT);
    s.assert_invariant();
}

// ------------------------------------------------------------------ step 6: free liquidity

#[test]
fn insufficient_vault_liquidity_rejected() {
    let s = Setup::new();
    s.lp(10_000);
    let hedger = s.funded(50_000);
    // Needs 11,000 USDC from the vault, only 10,000 available.
    let q = s.quote(&hedger, Side::BuyEUR, 100_000, "1.10", 1_000);
    assert_eq!(s.try_open(&q), Err(Error::InsufficientFreeLiquidity));
}

#[test]
fn lp_cannot_withdraw_collateral_locked_by_position() {
    let s = Setup::new();
    let lp = s.funded(20_000);
    let shares = s.contract.lp_deposit(&lp, &(20_000 * UNIT));
    let hedger = s.funded(50_000);
    s.open(&s.quote(&hedger, Side::BuyEUR, 100_000, "1.10", 1_000));

    assert_eq!(
        s.contract.try_lp_withdraw(&lp, &shares),
        Err(Ok(Error::InsufficientFreeLiquidity))
    );
    // The unlocked 9,000 USDC can still leave.
    let free_shares = shares * 9 / 20;
    assert_eq!(s.contract.lp_withdraw(&lp, &free_shares), 9_000 * UNIT);
    s.assert_invariant();
}

#[test]
fn hedger_without_funds_cannot_open() {
    let s = Setup::new();
    s.lp(100_000);
    let hedger = s.funded(10_000); // needs 11,000
    let q = s.quote(&hedger, Side::BuyEUR, 100_000, "1.10", 1_000);
    assert!(s.contract.try_open(&q, &s.sign(&q)).is_err());
    assert_eq!(s.contract.get_vault().locked, 0);
    assert_eq!(s.contract.position_count(), 0);
}

// ------------------------------------------------------------------ constructor oracle guard

#[test]
#[should_panic(expected = "Error(Contract, #21)")]
fn constructor_rejects_oracle_with_other_resolution() {
    Setup::with_config(|c| c.tick = 60);
}
