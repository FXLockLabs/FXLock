# FXLock

On-chain FX forwards on Stellar. A business locks a future EUR/USD rate today; a Soroban
contract holds collateral from both the hedger and an LP vault (the counterparty) and
cash-settles the capped P&L in USDC at maturity from the Reflector FX oracle (NDF style).
Both sides pre-fund their maximum loss, so there are no margin calls and no liquidations.

**Status:** SOW 1 (Stellar Instaward) complete on **Stellar Testnet**: forward contract,
oracle settlement, quote service and keeper. A hedger / LP web app (planned for SOW 3) is
included early for the demo.

- **Forward contract:** [`CDMBJM7S…U5SS`](https://stellar.expert/explorer/testnet/contract/CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS)
- **Web app (Testnet):** <https://fxlockweb-production.up.railway.app>, on a second instance of the contract, [`CDLYGHUM…LFBB`](https://stellar.expert/explorer/testnet/contract/CDLYGHUMI6ZU2WIAJY6UXLFTZOXSX5KMZQ7J7O2K4CKLGLE5NYXQLFBB)
- **Demo video (narrated, full cycle):** <https://drive.google.com/file/d/1SpH020zHItSgDDkbLmCEHFEAgWXv8jfr/view?usp=sharing>
- **Reviewer guide (no coding needed, browser + Freighter):** [`docs/fxlock-reviewer-guide.md`](docs/fxlock-reviewer-guide.md)
- **Evidence (every transaction hash):** [`deployments.md`](deployments.md)
- **Architecture, formulas, oracle rules:** [`docs/architecture.md`](docs/architecture.md)

## What to check, by deliverable

| Deliverable | Where |
| --- | --- |
| D1 contract: vault, lifecycle, capped payoff, exposure limit, pause, tests | [`contracts/forward`](contracts/forward), `cargo test`, deposit / open / settle hashes in [`deployments.md`](deployments.md) |
| D1 safety: rejected on-chain | `InsufficientFreeLiquidity` and `ExposureLimit` hashes in [`deployments.md`](deployments.md) |
| D2 oracle settlement | 6-tick settle, `TooEarly`, `FeedExpiresBeforeMaturity`, `InsufficientTicks`, refund hashes in [`deployments.md`](deployments.md); cap and missing-tick cases in `cargo test` |
| D3 service, keeper, demo | [`apps/service`](apps/service), keeper log in [`docs/evidence`](docs/evidence), [`scripts/demo.sh`](scripts/demo.sh) |

## Quickstart

### 0. Verify without installing anything

Open [`deployments.md`](deployments.md) and follow the Stellar Expert links: the LP deposit,
an open position, the keeper's settle (one `transfer` of the hedger payout plus a `settled`
event with price, ticks and P&L), the five transactions the contract rejected on-chain, and
the refund of a position whose oracle ticks were missing.

### 1. Requirements

| Tool | Version |
| --- | --- |
| Rust | via [rustup](https://rustup.rs); `rust-toolchain.toml` pins 1.95.0 and the `wasm32v1-none` target |
| Stellar CLI | 28.x (`cargo install --locked stellar-cli` or `brew install stellar-cli`) |
| Node.js | 24.x |
| pnpm | 12.x (`corepack enable`) |
| PostgreSQL | 14+ reachable from `DATABASE_URL` (only for the service / demo) |

```sh
git clone https://github.com/FXLockLabs/FXLockS.git && cd FXLockS
pnpm install
```

### 2. Run the tests

```sh
cargo test --workspace     # 93 contract tests (mock oracle): payoff in / at / beyond cap, missing ticks, refund, …
stellar contract build     # wasm build (soroban-sdk 29 requires the Stellar CLI)
pnpm build && pnpm test    # SDK, service and web tests; service tests use TEST_DATABASE_URL if set
```

### 3. Reproduce the demo on your own Testnet deployment

The deployed contract's LP, hedger and USDC issuer keys are ours, so a reviewer runs the same
flow on a fresh deployment. Everything below is Testnet-only and funded by friendbot.

```sh
# Creates keys (fxlock-admin, -usdc-issuer, -quoter, -keeper, -lp, -hedger) in `stellar keys`,
# a test USDC asset + SAC, mints to the LP and hedger, deploys the forward contract.
DEPLOYMENTS=deployments/reviewer.json ./scripts/deploy.sh

# Starts the service (quote + indexer + keeper) on :3917 and runs the scripted demo:
# LP deposit → GET /quote + open → 4 rejected transactions → keeper settles at maturity.
createdb -h localhost -U postgres fxlock_reviewer   # any empty database
DATABASE_URL=postgres://postgres@localhost:5432/fxlock_reviewer \
DEPLOYMENTS=deployments/reviewer.json ./scripts/demo.sh
```

The demo takes about 15 minutes (it waits for a 10-minute maturity plus the keeper delay).
Every step prints a Stellar Expert link; results are written to `deployments/demo-*.json`.
`SKIP_WAIT=1` stops after the rejected transactions.

Optional, for the missing-tick evidence (needs > 24 h, when the oracle history no longer
covers the maturity):

```sh
DEPLOYMENTS=deployments/reviewer.json node scripts/open-hold-position.ts   # now
DEPLOYMENTS=deployments/reviewer.json node scripts/hold-evidence.ts        # > 24 h later: settle → InsufficientTicks, then refund
```

When running the service yourself, set `HOLD_POSITION_IDS` to the hold position id so the
keeper skips it.

### 4. Web app (optional)

```sh
cp apps/service/.env.example apps/service/.env   # fill the secrets with `stellar keys show <name>`;
                                                 # for your own deployment also set FORWARD_CONTRACT_ID,
                                                 # USDC_SAC_ID and INDEXER_START_LEDGER from deployments/reviewer.json
pnpm --filter @fxlock/service start               # API on :3917
pnpm --filter @fxlock/web dev                     # http://127.0.0.1:5173
```

Install [Freighter](https://www.freighter.app/), switch it to **Testnet**, connect, then
fund XLM → add the USDC trustline → get test USDC → lock a rate or provide liquidity.

## Layout

| Path | What |
| --- | --- |
| `contracts/forward` | Forward contract: LP vault, positions, oracle settlement |
| `contracts/mock-oracle` | SEP-40 mock oracle with setters (tests only) |
| `apps/service` | NestJS: quote signer, indexer, keeper, wallet API, faucet |
| `apps/web` | Hedger / LP web app (Vite, React, Freighter) |
| `packages/sdk` | `math.ts`, quote hashing and signing, Soroban transaction helper |
| `packages/test-vectors` | Vectors shared by the Rust and TS tests |
| `scripts` | `deploy.sh`, `demo.sh`, hold-position scripts |
| `docs` | Architecture, Railway deployment, evidence logs |

## Deploying the service and web app

See [`docs/deploy-railway.md`](docs/deploy-railway.md).

## Scope

SOW 1 covers EUR/USD only. Out of scope until later SOWs: more currency pairs, interest-rate
based pricing, a fallback oracle, early close, physical delivery through anchors, monitoring,
audit and Mainnet.
