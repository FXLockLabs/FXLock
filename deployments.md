# Deployments and evidence (Stellar Testnet)

Machine-readable copy: [`deployments/testnet.json`](deployments/testnet.json).
Explorer: <https://stellar.expert/explorer/testnet>

## Contracts

| What | ID |
| --- | --- |
| Forward contract | [`CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS`](https://stellar.expert/explorer/testnet/contract/CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS) |
| Forward wasm hash | `029cbe4a4908e7d894523185d660d7924408506aeacddd8a178019223f0ff8df` |
| Test USDC (SAC) | [`CAYCZJWT3KFC7V3W6RD77SIWLODNEI3AV3MVP7TI655HSDJNBIJCYCMI`](https://stellar.expert/explorer/testnet/contract/CAYCZJWT3KFC7V3W6RD77SIWLODNEI3AV3MVP7TI655HSDJNBIJCYCMI) |
| Test USDC asset | `USDC:GCIQYRKAMFJOQJ2KKUALPE6FOI7BTXHURLCBSKHDBZLJEVILC3CGJTQQ` (FXLock test token, not Circle USDC) |
| Oracle (Reflector FX) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |

Config: `max_cap_bps = 2000`, `max_notional = 1,000,000 EUR`, `max_net_exposure = 500,000 EUR`,
`max_tenor = 90 days`, `min_ticks = 4`, `grace = 12 h`, `tick = 300 s`.

## Evidence

| Deliverable | Evidence | Transaction |
| --- | --- | --- |
| D1 | Contract deployment (constructor validated the Reflector FX oracle) | [`4c571d3c…`](https://stellar.expert/explorer/testnet/tx/4c571d3cf17cb7187b6e1ad66682e3312b7c2c22b3013d267af8b7164d7983a7) |
| D1 | LP deposit, 200,000 USDC | [`0172312e…`](https://stellar.expert/explorer/testnet/tx/0172312e7a8386f15584495649851dea5129ec43e83351410ba27c6de9c376b1) |
| D2 | Hold position #0 opened (used for the missing-tick and refund evidence) | [`4af2d60c…`](https://stellar.expert/explorer/testnet/tx/4af2d60c7893e90222e8046fff60be03afba2fbd8848c5db582d2d53a727ffb3) |
| D1 | Open position #1 (100,000 EUR BuyEUR, quote signed by `GET /quote`) | [`92194d62…`](https://stellar.expert/explorer/testnet/tx/92194d624593e2ffbf01dc0a4f7bbb3b38f6356d051d4c2fbf2b6191a12c4370) |
| D1 | Settle position #1 by the keeper: payoff transfer + `settled` event (price 1.12365147511532, pnl −231.25 USDC) | [`c183f3a8…`](https://stellar.expert/explorer/testnet/tx/c183f3a89815f0ba267dac1b84ed19ad0a9915bb6d6572f383bd17edeb8cf6dc) |
| D1 | Rejected: LP withdraws locked collateral (`InsufficientFreeLiquidity`) | _pending (demo)_ |
| D1 | Rejected: open above exposure limit (`ExposureLimit`) | _pending (demo)_ |
| D2 | Settle at the 6-tick average (`ticks = 6` in the `settled` event) | [`c183f3a8…`](https://stellar.expert/explorer/testnet/tx/c183f3a89815f0ba267dac1b84ed19ad0a9915bb6d6572f383bd17edeb8cf6dc) |
| D2 | Rejected: early settle (`TooEarly`) | _pending (demo)_ |
| D2 | Rejected: maturity beyond the oracle feed expiry (`FeedExpiresBeforeMaturity`) | _pending (demo)_ |
| D2 | Rejected: settle hold position #0 with missing ticks (`InsufficientTicks`) | _pending, after 2026-11-06 11:15 UTC_ |
| D2 | Refund hold position #0 after grace | _pending, after 2026-11-06 11:15 UTC_ |

Cap hits and naturally missing ticks cannot be produced on Testnet on demand; they are
covered by `cargo test` against the mock oracle (see CI).

Keeper log of the first automatic settlement: [`docs/evidence/keeper-log-2026-11-05.txt`](docs/evidence/keeper-log-2026-11-05.txt).
