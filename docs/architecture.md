# FXLock architecture

FXLock lets a business lock a future EUR/USD rate on Stellar. A Soroban contract holds
collateral from **both** sides — the hedger and an LP vault acting as counterparty — and
cash-settles the capped difference in USDC at maturity from the Reflector FX oracle
(non-deliverable forward: no euros ever move, only the P&L).

## Components

```mermaid
flowchart LR
  subgraph Off-chain
    W[Web app<br/>Vite + React + Freighter]
    S[Service — NestJS<br/>quote signer · indexer · keeper]
    DB[(Postgres<br/>positions)]
  end
  subgraph Stellar Testnet
    F[Forward contract<br/>LP vault + positions]
    U[USDC SAC]
    R[Reflector FX oracle<br/>SEP-40, EUR/USD]
  end
  H((Hedger)) -- GET /quote --> S
  H -- "open(quote, sig)" --> F
  LP((LP)) -- lp_deposit / lp_withdraw --> F
  S -- "settle(id) at maturity" --> F
  S -- getEvents --> F
  S --- DB
  F -- "price(EUR, ts)" --> R
  F -- transfer --> U
  W -. unsigned XDR / submit .-> S
```

| Part | Path | Role |
| --- | --- | --- |
| Forward contract | `contracts/forward` | LP vault, position lifecycle, capped payoff, limits, pause, oracle settlement, refund |
| Mock oracle | `contracts/mock-oracle` | SEP-40 mock with setters; every contract test runs against it |
| Service | `apps/service` | `GET /quote` (signed quotes), event indexer, settlement keeper, wallet API, faucet |
| SDK | `packages/sdk` | `math.ts` (port of `math.rs`), quote hashing/signing, Soroban tx helper |
| Test vectors | `packages/test-vectors` | JSON vectors from an independent Python implementation, checked by Rust and TS |
| Web app | `apps/web` | Hedger and LP UI, transactions signed in Freighter |

## Worked example (An Phát)

An Phát must pay **€100,000** to a European supplier in three months. It locks a strike of
**1.10 USD/EUR** with a **±10 % cap**.

- Collateral per side = 100,000 × 1.10 × 10 % = **11,000 USDC**. The hedger locks 11,000, the
  vault locks 11,000.
- At maturity the price is 1.15: the hedger (buying EUR) gains (1.15 − 1.10) × 100,000 =
  **+5,000 USDC** → receives 16,000; the vault keeps 6,000.
- At 1.30 the gain would be 20,000 but is capped at 11,000 → the hedger receives 22,000; the
  vault keeps 0.
- The hedger never deposits €100,000, only the margin. Because both sides pre-fund their
  maximum loss, there are **no margin calls and no liquidations**.

## Payoff

Units: USDC and EUR notional have 7 decimals, prices 14 decimals, caps in basis points.

```
collateral = ceil(notional × strike × cap_bps / (1e14 × 1e4))     # each side locks this
raw_pnl    = (S − K) × notional / 1e14                           # BuyEUR  (pays EUR later)
           = (K − S) × notional / 1e14                           # SellEUR (receives EUR later)
pnl        = clamp(raw_pnl, −collateral, +collateral)
hedger_out = collateral + pnl
vault_out  = 2 × collateral − hedger_out
```

- Invariant: `hedger_out + vault_out == 2 × collateral` (vault_out is computed by subtraction).
- Rounding: collateral and fee round **up**; raw P&L rounds **toward zero**; the settlement
  price (mean of ticks) rounds down.
- Hard bounds `MAX_NOTIONAL = MAX_PRICE = 1e17` keep every product below `i128::MAX`.
- All math is pure (`contracts/forward/src/math.rs`), property-tested, and cross-checked
  against `packages/sdk/src/math.ts` with 128 shared vectors.

## Position lifecycle

```mermaid
stateDiagram-v2
  [*] --> Open: open(quote, sig)
  Open --> Settled: settle(id) — now ≥ maturity and ≥ min_ticks valid ticks
  Open --> Refunded: refund(id) — now ≥ maturity + 12 h and ticks still missing
  Settled --> [*]
  Refunded --> [*]
```

### Open

The service signs a quote; the hedger submits it. The contract recomputes
`sha256(XDR(quote))` itself and verifies the quoter's ed25519 signature. Checks, in order:

1. Not paused; `quote.contract` is this contract; quote not expired; valid signature; not used before.
2. Maturity on a 300 s tick and in the future.
3. **Oracle feed expiry > maturity + grace** (`FeedExpiresBeforeMaturity`).
4. Tenor ≤ `max_tenor`, cap ≤ `max_cap_bps`, notional ≤ `max_notional`.
5. Vault net EUR exposure stays within `max_net_exposure` (`ExposureLimit`). BuyEUR adds,
   SellEUR subtracts, so opposite positions net out.
6. Vault free liquidity covers the counterparty collateral (`InsufficientFreeLiquidity`).
7. Pull `collateral + fee` from the hedger, lock the vault's collateral, credit the fee to LPs.

### Settle (permissionless)

1. Position is Open and `now ≥ maturity` (`TooEarly`); a second call fails with `InvalidStatus`.
2. Read `price(EUR, maturity − k × 300)` for k = 0…5 **by timestamp** (never "latest N"), so
   a late settle yields the same price. A tick counts only if it exists and its returned
   timestamp equals the requested tick.
3. Fewer than `min_ticks` (4) valid ticks → `InsufficientTicks`; the keeper retries later.
4. Settlement price = mean of valid ticks; transfer `hedger_out`; the vault's share stays in
   the contract and is booked to `total_assets`.

### Refund (permissionless)

After `maturity + 12 h`, if the oracle **still** cannot provide enough ticks, both sides get
their collateral back (the fee stays with LPs). If the price is available, refund fails with
`PriceAvailable` — settle must be used.

## LP vault accounting

- `total_assets` is LP-owned USDC, including the part locked as counterparty collateral;
  hedger collateral is not part of it.
- Invariant (checked after every operation in tests):
  `token.balance(contract) == total_assets + Σ hedger collateral of open positions`.
- Shares use a virtual offset (1,000 virtual shares + 1 virtual asset) against donation /
  inflation attacks; conversions round in the vault's favour and use a 256-bit intermediate
  so a vault that lost almost everything can still be withdrawn from.
- `lp_withdraw` can never take locked collateral (`InsufficientFreeLiquidity`).
- `pause` blocks only `open`; settle, refund and LP flows always work.

## Oracle rules (Reflector FX, Testnet)

| Property | Value |
| --- | --- |
| Contract | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` (SEP-40, base USD) |
| Asset | `Other("EUR")`, 14 decimals, 300 s resolution |
| Feed expiry | read with `expires(asset)`; checked on every open |
| History | ~22 h of ticks are readable |

- `price(asset, ts)` rounds `ts` down to the tick, so the contract asks for exact ticks and
  compares the returned timestamp.
- The constructor verifies `decimals() == 14`, `resolution() == tick` and `base() == USD`,
  so a wrong oracle (e.g. a crypto feed) cannot be configured.
- The settlement price is a 6-tick average (30 minutes ending at maturity), which dampens a
  single bad tick.

## Off-chain service

- **Quotes** — `GET /quote?hedger&side&notional&tenor|maturity&cap_bps`: spot from
  Reflector `lastprice`, strike = spot × (1 ± spread), maturity rounded up to a tick,
  collateral and fee from `math.ts`, ed25519-signed, valid for 2 minutes.
- **Indexer** — polls `getEvents` by cursor every 10 s and upserts `opened`, `settled` and
  `refunded` into Postgres; replaying an event never changes a final state.
- **Keeper** — every minute, settles Open positions at `maturity + 120 s` (Reflector publishes
  slightly after the tick), skips `hold` positions, retries on `InsufficientTicks`.
- **Rejected-transaction evidence** — a failing call has no simulation footprint, so the SDK
  borrows the footprint of a succeeding sibling call and submits the transaction anyway; the
  network records the failure and its contract error.
- **Web app** — the browser holds no Stellar SDK: the service returns unsigned XDR, Freighter
  signs it, the service submits it.

## Errors

Stable `#[contracterror]` codes (never renumbered):

| Code | Error | Code | Error |
| --- | --- | --- | --- |
| 1 | NotInitialized | 14 | InsufficientFreeLiquidity |
| 2 | Paused | 15 | PositionNotFound |
| 3 | Unauthorized | 16 | InvalidStatus |
| 4 | InvalidSignature (reserved, see below) | 17 | TooEarly |
| 5 | QuoteExpired | 18 | InsufficientTicks |
| 6 | QuoteUsed | 19 | GraceNotElapsed |
| 7 | WrongContract | 20 | PriceAvailable |
| 8 | InvalidMaturity | 21 | InvalidConfig |
| 9 | FeedExpiresBeforeMaturity | 22 | InvalidAmount |
| 10 | TenorTooLong | 23 | InsufficientShares |
| 11 | CapTooHigh | 24 | MathOverflow |
| 12 | NotionalTooLarge | 25 | InvalidQuote |
| 13 | ExposureLimit | | |

A bad quote signature traps in the host (`Error(Crypto, InvalidInput)`) instead of returning
code 4; the service reports it as `InvalidSignature`.

## Testing

- `cargo test`: 93 tests — math (unit + property), vault, every `open` rejection, settle with
  6 / 4 / < 4 ticks, mismatched timestamps, late settle, refund paths, pause, and a
  multi-position balance invariant. Cap hits and missing ticks, which cannot be produced on
  Testnet on demand, are covered here.
- `pnpm test`: SDK math and quote-hash vectors (shared with Rust), keeper selection and retry,
  indexer idempotency on a real Postgres, quote signing, web payoff mirror.
- `pnpm --filter @fxlock/web e2e`: the web app driven in Chrome on Testnet with a fresh account.
