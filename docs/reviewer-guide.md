# Reviewer guide (SOW 1)

This guide maps each SOW 1 deliverable to the evidence for it and says exactly what to look
for. It has three levels, and each one stands on its own:

| Level | Time | Needs |
| --- | --- | --- |
| [A. Check the on-chain evidence](#a-check-the-on-chain-evidence-10-min) | ~10 min | A browser |
| [B. Run the tests](#b-run-the-tests-10-min) | ~10 min | Rust, Node 24, pnpm |
| [C. Reproduce the full flow on your own deployment](#c-reproduce-the-full-flow-20-min) | ~20 min | B + Stellar CLI, PostgreSQL |

Background reading, if needed: [`docs/architecture.md`](architecture.md) (formulas, position
lifecycle, oracle rules). All transaction hashes are listed in [`deployments.md`](../deployments.md).

---

## The mechanism in one paragraph

A hedger who must pay €100,000 in three months locks a strike of 1.10 USD/EUR with a 10% cap.
Each side locks `100,000 × 1.10 × 10% = 11,000 USDC`: the hedger locks its own, and the LP vault
locks the counterparty's. At maturity the contract reads the Reflector FX oracle, averages six
5-minute ticks, and pays `pnl = (S − K) × notional` to the hedger, clamped to ±collateral.
`hedger_out + vault_out = 2 × collateral` always holds. Both sides pre-fund their maximum loss,
so there are no margin calls and no liquidations.

---

## A. Check the on-chain evidence (10 min)

Open each link from [`deployments.md`](../deployments.md) on Stellar Expert (Testnet).

**Forward contract:** [`CDMBJM7S…U5SS`](https://stellar.expert/explorer/testnet/contract/CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS)

### D1: Forward contract

| # | Check | Transaction | What to look for |
| --- | --- | --- | --- |
| 1 | Deployment | [`4c571d3c…`](https://stellar.expert/explorer/testnet/tx/4c571d3cf17cb7187b6e1ad66682e3312b7c2c22b3013d267af8b7164d7983a7) | The constructor runs in the same transaction as the deploy, so it cannot be front-run. It also calls the oracle to check `decimals = 14`, `resolution = 300` and `base = USD`. |
| 2 | LP deposit | [`0172312e…`](https://stellar.expert/explorer/testnet/tx/0172312e7a8386f15584495649851dea5129ec43e83351410ba27c6de9c376b1) | A `transfer` of 200,000 USDC from the LP to the contract, and an `lp_deposit` event with the minted shares. |
| 3 | Open position | [`92194d62…`](https://stellar.expert/explorer/testnet/tx/92194d624593e2ffbf01dc0a4f7bbb3b38f6356d051d4c2fbf2b6191a12c4370) | A `transfer` of `collateral + fee` from the hedger, and an `opened` event (side, notional, strike, cap, maturity). The quote was signed by the service and submitted by the hedger. |
| 4 | Settle, with the payoff visible | [`c183f3a8…`](https://stellar.expert/explorer/testnet/tx/c183f3a89815f0ba267dac1b84ed19ad0a9915bb6d6572f383bd17edeb8cf6dc) | One `transfer` of `hedger_out` from the contract to the hedger, and a `settled` event with `settlement_price`, `ticks`, `pnl`, `hedger_out` and `vault_out`. Check that `hedger_out + vault_out = 2 × collateral`. |
| 5 | **Rejected:** LP withdraws locked collateral | [`140660e3…`](https://stellar.expert/explorer/testnet/tx/140660e35ba4f6d7522da3bebc9c8a118f423475b41b26e26f357a6f3fa1a382) | Status **Failed**, contract error `#14 InsufficientFreeLiquidity`. |
| 6 | **Rejected:** open above the exposure limit | [`46241104…`](https://stellar.expert/explorer/testnet/tx/4624110489ef9d40be3edb8aa5ad104bda9278537eba0d339a17aa03fab85a3d) | Status **Failed**, contract error `#13 ExposureLimit` (600,000 EUR against a 500,000 EUR net limit). |

About settle (#4): the vault's share (`vault_out`) never leaves the contract. It is credited
back to the LP books (`total_assets`), so a settlement makes one transfer, not two. If the
hedger loses up to the cap, `hedger_out = 0` and the transaction makes no transfer at all.

### D2: Oracle settlement

| # | Check | Transaction | What to look for |
| --- | --- | --- | --- |
| 7 | Settle at the 6-tick average | [`c183f3a8…`](https://stellar.expert/explorer/testnet/tx/c183f3a89815f0ba267dac1b84ed19ad0a9915bb6d6572f383bd17edeb8cf6dc) | `ticks = 6` in the `settled` event. The six `price(EUR, maturity − k·300)` calls to Reflector are visible in the invocation tree. |
| 8 | **Rejected:** early settle | [`12f4a7b9…`](https://stellar.expert/explorer/testnet/tx/12f4a7b91db8d4637a6c1b84059d79f17dc0fe3bf64c0bff6106ff846153785f) | Contract error `#17 TooEarly`. |
| 9 | **Rejected:** maturity after the feed expiry | [`c30afed6…`](https://stellar.expert/explorer/testnet/tx/c30afed67b96a17cc31c8f7f225b7fb1737fa93b27856cb212d8321a76fba71c) | Contract error `#9 FeedExpiresBeforeMaturity`. The contract read `expires(EUR)` from Reflector and required `expiry > maturity + grace`. |
| 10 | **Rejected:** missing ticks | [`efe58a30…`](https://stellar.expert/explorer/testnet/tx/efe58a30555959fbf853c60b20cf02070757bda741f05dd3a5773d54df03462c) | Contract error `#18 InsufficientTicks`. This is hold position #0, settled 113 h after maturity, when the oracle history (~22 h) no longer had its ticks. |
| 11 | Refund after the grace period | [`814c4a24…`](https://stellar.expert/explorer/testnet/tx/814c4a246a630a038f648ef979af500ba9a25672f839f6a52d3410efb8ec5bfc) | A `transfer` of the collateral back to the hedger, and a `refunded` event. The vault's collateral is unlocked. The fee stays with the vault. |

Double settlement: any second `settle` or `refund` on a closed position fails with
`#16 InvalidStatus`. This is covered by `settle_twice_rejected` and
`refund_emits_event_and_blocks_settle` (level B).

Cap hits and naturally missing ticks cannot be produced on Testnet on demand, so they are
proven by tests against the mock oracle (level B).

### D3: Service, keeper, demo

| Check | Where |
| --- | --- |
| Keeper log of an automatic settlement | [`docs/evidence/keeper-log-2026-11-05.txt`](evidence/keeper-log-2026-11-05.txt). The keeper waits until `maturity + 120 s`, calls `settle`, and the indexer records `settled price=… ticks=6`. The keeper skips hold position `#0`. |
| A full scripted demo run | [`docs/evidence/demo-run-2026-11-05.txt`](evidence/demo-run-2026-11-05.txt) and the "Full demo run" table in [`deployments.md`](../deployments.md) |
| Video walkthrough | Linked in [`deployments.md`](../deployments.md) and the README once published |

### How rejected transactions got on chain

A simulation that fails returns no footprint, so normally a failing call is never submitted.
`invokeExpectingFailure()` in [`packages/sdk/src/tx.ts`](../packages/sdk/src/tx.ts) borrows the
footprint from a sibling call that succeeds and then submits the call anyway. The network
records the failure, and the contract error code appears in the diagnostic events.

---

## B. Run the tests (10 min)

```sh
git clone https://github.com/FXLockLabs/FXLock.git && cd FXLock
pnpm install
cargo test --workspace        # 93 tests: 87 forward contract + 6 mock oracle
stellar contract build        # wasm build (soroban-sdk 29 must build through the Stellar CLI)
pnpm build && pnpm test       # SDK, service, web (service DB tests use TEST_DATABASE_URL if set)
```

CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs the same steps, plus
`cargo fmt --check`, `clippy -D warnings` and a check that the test vectors are up to date.

### Tests to look at

| Property | Test (in `contracts/forward/src`) |
| --- | --- |
| An Phát example: collateral 11,000, payoff inside the cap | `math.rs`: `an_phat_*`; `test/settle.rs`: `settle_inside_cap_pays_an_phat` |
| Payoff **beyond the cap** is clamped | `test/settle.rs`: `settle_beyond_cap_is_capped`, `settle_exactly_at_cap_and_at_strike` |
| `hedger_out + vault_out = 2C` for random inputs | `math.rs` property tests (proptest) |
| No overflow at the hard limits | `math.rs`: `no_overflow_at_hard_caps` |
| Settlement price = mean of the valid ticks | `settlement_price_is_mean_of_six_ticks`, `missing_ticks_above_min_still_settle` |
| **Missing ticks** below `min_ticks` (4) are rejected | `too_few_ticks_rejected`, `min_ticks_six_requires_all` |
| Ticks with a wrong timestamp, or after maturity, are ignored | `ticks_with_mismatched_timestamp_are_ignored`, `ticks_after_maturity_are_ignored` |
| A late settle gives the same price | `late_settle_gives_same_price` |
| Refund rules | `refund_before_grace_rejected`, `refund_with_price_available_rejected`, `refund_returns_collateral_to_both_sides` |
| Quote security | `tampered_quote_fails_signature_check`, `signature_from_other_key_rejected`, `reused_quote_rejected`, `wrong_contract_rejected`, `expired_quote_rejected` |
| Exposure netting | `exposure_limit_rejected`, `opposite_positions_net_out` |
| Vault accounting | `test/vault.rs`: `second_lp_gets_proportional_shares`, `share_price_follows_vault_pnl`, `withdraw_locked_liquidity_fails`; `test/settle.rs`: `many_positions_keep_books_balanced` (`balance == total_assets + Σ open collateral`) |
| Pause blocks only `open` | `pause_blocks_open_only` |

The Rust math and its TypeScript copy ([`packages/sdk/src/math.ts`](../packages/sdk/src/math.ts))
run against the same vectors in [`packages/test-vectors`](../packages/test-vectors). The quote
hash computed in TS matches the one computed by the contract.

---

## C. Reproduce the full flow (20 min)

You cannot reuse our LP, hedger or issuer keys, so this level deploys a fresh instance on
Testnet. Everything is funded by friendbot. Full instructions are in the
[README quickstart](../README.md#3-reproduce-the-demo-on-your-own-testnet-deployment).

```sh
# Keys, a test USDC asset + SAC, mints, and the forward contract:
DEPLOYMENTS=deployments/reviewer.json ./scripts/deploy.sh

# Service (quote + indexer + keeper) on :3917, then the scripted demo:
createdb -h localhost -U postgres fxlock_reviewer
DATABASE_URL=postgres://postgres@localhost:5432/fxlock_reviewer \
DEPLOYMENTS=deployments/reviewer.json ./scripts/demo.sh
```

The demo prints a numbered step and a Stellar Expert link for every transaction:

1. LP deposit
2. `GET /quote`, then the hedger opens a position maturing in about 10 minutes
3. Four transactions rejected on chain: `TooEarly`, `InsufficientFreeLiquidity`,
   `ExposureLimit`, `FeedExpiresBeforeMaturity`
4. Wait for maturity; the keeper settles at `maturity + 120 s` (keeper log shown)
5. Vault state after settlement (the locked amount is released)

`SKIP_WAIT=1` stops after step 3. The missing-tick and refund evidence needs more than 24 hours.
See `open-hold-position.ts` and `hold-evidence.ts` in the README.

**Before running, check the oracle feed:** the Reflector EUR feed on Testnet has an expiry
that its sponsor extends. If `expires` returns a value earlier than your planned maturity plus
12 hours, `open` will (correctly) fail with `FeedExpiresBeforeMaturity`.

```sh
stellar contract invoke --id CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W \
  --network testnet --source-account <any-funded-key> --send=no -- expires --asset '{"Other":"EUR"}'
```

### Optional: web app

The README's [web app section](../README.md#4-web-app-optional) runs the hedger and LP UI
locally with Freighter on Testnet. This UI was planned for SOW 3 and was built early for the
demo; it is not part of the SOW 1 evidence.

---

## Known Testnet limitations

- **The Reflector FX Testnet feed sometimes repeats the same EUR price for hours.** Ticks still
  arrive on time with correct timestamps, so a demo P&L can be just the spread.
- **Test USDC** is an FXLock-issued asset wrapped in a SAC, not Circle USDC.
- **Oracle history** is readable for about 22 hours. This is why the missing-tick evidence uses a
  position settled more than a day after maturity.
- **Out of scope for SOW 1:** more currency pairs, rate-differential pricing, a fallback oracle,
  early close, physical delivery, monitoring, audit and Mainnet.
