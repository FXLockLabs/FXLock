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

## Hosted web app deployment

The web app and the demo video use a second instance of the same contract (same wasm hash,
keys, oracle and test USDC), deployed on 2026-12-07 for a clean demo: seeded with two LPs and a
mix of positions by [`scripts/seed-demo.ts`](scripts/seed-demo.ts). Demo video: <https://drive.google.com/file/d/1SpH020zHItSgDDkbLmCEHFEAgWXv8jfr/view?usp=sharing>.
All SOW 1 evidence below is on the first deployment above. Machine-readable copy:
[`deployments/testnet-v2.json`](deployments/testnet-v2.json).

| What | ID / transaction |
| --- | --- |
| Forward contract (web app) | [`CDLYGHUMI6ZU2WIAJY6UXLFTZOXSX5KMZQ7J7O2K4CKLGLE5NYXQLFBB`](https://stellar.expert/explorer/testnet/contract/CDLYGHUMI6ZU2WIAJY6UXLFTZOXSX5KMZQ7J7O2K4CKLGLE5NYXQLFBB) |
| Deployment | [`1e7b0546…`](https://stellar.expert/explorer/testnet/tx/1e7b054691fe719e2e6c7d6e7fc6afac7f6a8bd8f3c5bbbc9ada1e72daea7fd2) |
| Initial LP deposit, 200,000 USDC | [`1f78e6d5…`](https://stellar.expert/explorer/testnet/tx/1f78e6d5329ae678a074dae0f55858d41491c15d07f23c62611b676c60b12e56) |

## Evidence

| Deliverable | Evidence | Transaction |
| --- | --- | --- |
| D1 | Contract deployment (constructor validated the Reflector FX oracle) | [`4c571d3c…`](https://stellar.expert/explorer/testnet/tx/4c571d3cf17cb7187b6e1ad66682e3312b7c2c22b3013d267af8b7164d7983a7) |
| D1 | LP deposit, 200,000 USDC | [`0172312e…`](https://stellar.expert/explorer/testnet/tx/0172312e7a8386f15584495649851dea5129ec43e83351410ba27c6de9c376b1) |
| D2 | Hold position #0 opened (used for the missing-tick and refund evidence) | [`4af2d60c…`](https://stellar.expert/explorer/testnet/tx/4af2d60c7893e90222e8046fff60be03afba2fbd8848c5db582d2d53a727ffb3) |
| D1 | Open position #1 (100,000 EUR BuyEUR, quote signed by `GET /quote`) | [`92194d62…`](https://stellar.expert/explorer/testnet/tx/92194d624593e2ffbf01dc0a4f7bbb3b38f6356d051d4c2fbf2b6191a12c4370) |
| D1 | Settle position #1 by the keeper: payoff transfer + `settled` event (price 1.12365147511532, pnl −231.25 USDC) | [`c183f3a8…`](https://stellar.expert/explorer/testnet/tx/c183f3a89815f0ba267dac1b84ed19ad0a9915bb6d6572f383bd17edeb8cf6dc) |
| D1 | Rejected: LP withdraws all shares while collateral is locked (`InsufficientFreeLiquidity`) | [`140660e3…`](https://stellar.expert/explorer/testnet/tx/140660e35ba4f6d7522da3bebc9c8a118f423475b41b26e26f357a6f3fa1a382) |
| D1 | Rejected: open 600,000 EUR above the 500,000 EUR net exposure limit (`ExposureLimit`) | [`46241104…`](https://stellar.expert/explorer/testnet/tx/4624110489ef9d40be3edb8aa5ad104bda9278537eba0d339a17aa03fab85a3d) |
| D2 | Settle at the 6-tick average (`ticks = 6` in the `settled` event) | [`c183f3a8…`](https://stellar.expert/explorer/testnet/tx/c183f3a89815f0ba267dac1b84ed19ad0a9915bb6d6572f383bd17edeb8cf6dc) |
| D2 | Rejected: settle #3 before maturity (`TooEarly`) | [`12f4a7b9…`](https://stellar.expert/explorer/testnet/tx/12f4a7b91db8d4637a6c1b84059d79f17dc0fe3bf64c0bff6106ff846153785f) |
| D2 | Rejected: open with maturity 2026-11-09 17:30 UTC, after the EUR feed expiry minus grace (`FeedExpiresBeforeMaturity`) | [`c30afed6…`](https://stellar.expert/explorer/testnet/tx/c30afed67b96a17cc31c8f7f225b7fb1737fa93b27856cb212d8321a76fba71c) |
| D2 | Rejected: settle hold position #0, 113 h after maturity, when the oracle no longer has the maturity ticks (`InsufficientTicks`) | [`efe58a30…`](https://stellar.expert/explorer/testnet/tx/efe58a30555959fbf853c60b20cf02070757bda741f05dd3a5773d54df03462c) |
| D2 | Refund hold position #0 after the grace period (collateral returned to both sides) | [`814c4a24…`](https://stellar.expert/explorer/testnet/tx/814c4a246a630a038f648ef979af500ba9a25672f839f6a52d3410efb8ec5bfc) |

Cap hits and naturally missing ticks cannot be produced on Testnet on demand; they are
covered by `cargo test` against the mock oracle (see CI).

## Full demo run (2026-11-05, `scripts/demo.sh`)

| Step | Transaction |
| --- | --- |
| 1. LP deposit 10,000 USDC | [`75099d44…`](https://stellar.expert/explorer/testnet/tx/75099d44c692601fd5efe7340ca1f39ebe99d96bd8d8861ecedcf5dd57b00486) |
| 2. Open #3: BuyEUR 100,000 EUR, strike 1.125638, cap 10% (quote from `GET /quote`) | [`d6cc807e…`](https://stellar.expert/explorer/testnet/tx/d6cc807e562fbcbf2a40a6578fa2bea8968af0fa82e2d38f4bc692ddf67e4536) |
| 3a. Rejected `TooEarly` | [`12f4a7b9…`](https://stellar.expert/explorer/testnet/tx/12f4a7b91db8d4637a6c1b84059d79f17dc0fe3bf64c0bff6106ff846153785f) |
| 3b. Rejected `InsufficientFreeLiquidity` | [`140660e3…`](https://stellar.expert/explorer/testnet/tx/140660e35ba4f6d7522da3bebc9c8a118f423475b41b26e26f357a6f3fa1a382) |
| 3c. Rejected `ExposureLimit` | [`46241104…`](https://stellar.expert/explorer/testnet/tx/4624110489ef9d40be3edb8aa5ad104bda9278537eba0d339a17aa03fab85a3d) |
| 3d. Rejected `FeedExpiresBeforeMaturity` | [`c30afed6…`](https://stellar.expert/explorer/testnet/tx/c30afed67b96a17cc31c8f7f225b7fb1737fa93b27856cb212d8321a76fba71c) |
| 4. Keeper settles #3 at maturity + 120 s: 6 ticks, price 1.123322, pnl −231.55 USDC, hedger receives 11,024.82 USDC, vault keeps 11,487.92 USDC | [`d738358d…`](https://stellar.expert/explorer/testnet/tx/d738358d9222ea31b53ad0053ab26bd1cb13e0f3ae092006f8c5235615e574fc) |

Terminal output: [`docs/evidence/demo-run-2026-11-05.txt`](docs/evidence/demo-run-2026-11-05.txt).
Machine-readable: [`deployments/demo-2026-11-05T11-49-20-286Z.json`](deployments/demo-2026-11-05T11-49-20-286Z.json).

Rejected transactions are submitted on purpose: simulation of a failing call returns no
footprint, so `invokeExpectingFailure()` borrows it from a succeeding sibling call and the
network records the failure with the contract error in the diagnostic events.

Keeper log of the first automatic settlement: [`docs/evidence/keeper-log-2026-11-05.txt`](docs/evidence/keeper-log-2026-11-05.txt).
