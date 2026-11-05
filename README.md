# FXLock

On-chain FX forwards on Stellar. A hedger locks a future EUR/USD rate today; a Soroban
contract holds collateral from both the hedger and an LP vault (the counterparty) and
cash-settles the capped P&L in USDC at maturity using the Reflector FX oracle (NDF style).

> Status: SOW 1 in progress (repo skeleton). Quickstart for reviewers will land here.

## Layout

| Path                     | What                                                        |
| ------------------------ | ----------------------------------------------------------- |
| `contracts/forward`      | Forward contract: LP vault, positions, oracle settlement    |
| `contracts/mock-oracle`  | SEP-40 mock oracle with setters (tests only)                |
| `apps/service`           | NestJS service: quote signer, indexer, settlement keeper    |
| `packages/sdk`           | TS bindings, `math.ts` (port of `math.rs`), quote helpers   |
| `packages/test-vectors`  | JSON vectors shared by Rust and TS tests                    |
| `scripts`                | Deploy and demo scripts                                     |

## Requirements

- Rust (pinned by `rust-toolchain.toml`, installed automatically by rustup)
- Stellar CLI
- Node.js >= 22 and pnpm

## Develop

```sh
pnpm install
cargo test --workspace        # contract tests
stellar contract build        # build wasm
pnpm build && pnpm test       # TS packages and service
```
