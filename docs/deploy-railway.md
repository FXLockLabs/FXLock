# Deploying the service to Railway

Two Railway services are built from this repo (both with the **repo root** as build context):

| Service | Config file (Settings → Config-as-code) | Image |
| --- | --- | --- |
| `fxlock-service` (quote, indexer, keeper, wallet API, faucet) | `apps/service/railway.json` | `apps/service/Dockerfile` |
| `fxlock-web` (hedger / LP web app, Freighter) | `apps/web/railway.json` | `apps/web/Dockerfile` (nginx) |

`fxlock-service` must run **one replica** (the keeper is a cron inside the process).

## 1. Project

1. New project → *Deploy from GitHub repo* → `FXLockLabs/fxlock` (root directory: repo root).
2. Add a **PostgreSQL** database to the same project.

## 2. Variables

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (reference to the Railway Postgres) |
| `FORWARD_CONTRACT_ID` | `CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS` |
| `REFLECTOR_FX_ID` | `CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W` |
| `STELLAR_RPC_URL` | `https://soroban-testnet.stellar.org` |
| `STELLAR_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` |
| `QUOTER_SECRET` | output of `stellar keys show fxlock-quoter` |
| `KEEPER_SECRET` | output of `stellar keys show fxlock-keeper` |
| `HOLD_POSITION_IDS` | `0` — **required**, see below |
| `INDEXER_START_LEDGER` | `5570458` (forward contract deploy ledger) |
| `USDC_SAC_ID` | `CAYCZJWT3KFC7V3W6RD77SIWLODNEI3AV3MVP7TI655HSDJNBIJCYCMI` |
| `ISSUER_SECRET` | output of `stellar keys show fxlock-usdc-issuer` (enables the faucet) |
| `CORS_ORIGINS` | URL of the web app, e.g. `https://fxlock-web.up.railway.app` |
| `SPREAD_BPS` / `FEE_BPS` | `20` / `10` |
| `QUOTE_TTL_SEC` / `KEEPER_DELAY_SEC` | `120` / `120` |

`PORT` is injected by Railway. Mark the two secrets as sealed variables.

### Web app variables

| Variable | Value |
| --- | --- |
| `API_URL` | public URL of `fxlock-service`, e.g. `https://fxlock-service.up.railway.app` |

`API_URL` is written into `/config.js` when the container starts, so changing it needs a
restart, not a rebuild. Set the service's `CORS_ORIGINS` to the web app URL.

## 3. Checks after deploy

```sh
SERVICE=https://<your-app>.up.railway.app
curl $SERVICE/health          # {"status":"ok","tickSeconds":300}
curl $SERVICE/positions       # indexer rebuilt the table from INDEXER_START_LEDGER
curl $SERVICE/vault           # live vault state from the contract
```

In the deploy logs the keeper prints one line per minute, e.g.
`[Keeper] round: 1 open, 0 due, on hold: #0`.

Run the demo against the hosted service (the local script still signs with the
local LP / hedger keys):

```sh
SERVICE_URL=$SERVICE ./scripts/demo.sh
```

## Notes

- **`HOLD_POSITION_IDS=0` must be set before the first start.** Position #0 is the
  evidence position for `InsufficientTicks` + refund; while its maturity ticks are
  still in the oracle history a keeper without this variable would settle it.
- Keep `numReplicas = 1`: the keeper is a cron inside the process. A second keeper
  (for example a local `demo.sh` service) is harmless — the loser gets
  `InvalidStatus` and logs "already closed" — but it doubles fees.
- The keeper account pays transaction fees in XLM; top it up with friendbot if needed.
- If the RPC no longer retains `INDEXER_START_LEDGER`, the indexer starts from the
  oldest retained ledger instead.
