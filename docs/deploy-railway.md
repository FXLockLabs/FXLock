# Deploying to Railway

The hosted demo runs as three Railway services in one project:

| Service | Source | Variables |
| --- | --- | --- |
| `Postgres` | Railway PostgreSQL template | None. Railway creates `DATABASE_URL`. The schema is created when `api` boots. |
| `api` | This repo, [`apps/service/Dockerfile`](../apps/service/Dockerfile) | [`apps/service/railway.env.example`](../apps/service/railway.env.example) |
| `web` | This repo, [`apps/web/Dockerfile`](../apps/web/Dockerfile) | [`apps/web/railway.env.example`](../apps/web/railway.env.example) |

`api` is the NestJS service: quote signer, event indexer, settlement keeper, wallet
endpoints and the test USDC faucet. **Run exactly one replica** (the keeper is a cron in
the process). `web` is the static app served by Caddy.

Both app services build from the **repo root**: the Dockerfiles need the pnpm workspace.
Contracts are already deployed (see [`deployments.md`](../deployments.md)); nothing
on-chain is created by a deploy.

**Keep the service names exactly** `Postgres`, `api` and `web`. The variable files use
reference variables such as `${{Postgres.DATABASE_URL}}`, `${{web.RAILWAY_PUBLIC_DOMAIN}}`
and `${{api.RAILWAY_PUBLIC_DOMAIN}}`, which resolve by service name.

**Settings live in the dashboard.** Config as Code is not applied to services created
after 2026-08-28, so `apps/*/railway.json` is kept only as a reference. The steps below
set the same values by hand, and `RAILWAY_DOCKERFILE_PATH` (in the variable files) makes
Railway use the Dockerfiles.

## 1. Create the project

1. Push the repo to GitHub. If it is private, give Railway access to the `FXLockLabs` organization.
2. Create a Railway project and add **PostgreSQL**. Keep the name `Postgres`.
3. Add two services from the GitHub repo and rename them `api` and `web`.
4. For **both** services, open **Settings → Networking** and generate a public domain
   **before** the first deploy. Until then `RAILWAY_PUBLIC_DOMAIN` resolves to an empty string.

## 2. `api` service

1. **Settings**
   - **Root Directory**: empty (repo root). **Custom Build Command**: empty.
   - **Custom Start Command**: `node /app/apps/service/dist/main.js`
   - **Healthcheck Path**: `/health`, timeout `120`. **Replicas**: `1`. **Restart policy**: on failure.
2. **Variables → Raw Editor**: paste [`apps/service/railway.env.example`](../apps/service/railway.env.example),
   then fill the three secrets from your machine (they are Testnet keys):

   | Variable | Command |
   | --- | --- |
   | `QUOTER_SECRET` | `stellar keys show fxlock-quoter` |
   | `KEEPER_SECRET` | `stellar keys show fxlock-keeper` |
   | `ISSUER_SECRET` | `stellar keys show fxlock-usdc-issuer` (the faucet is disabled without it) |

   `HOLD_POSITION_IDS` lists positions the keeper must not settle. Set it only for a
   position kept open on purpose (on the evidence contract this was `0`, the
   `InsufficientTicks` + refund position). The hosted web app contract has none, so leave it
   unset there, or the keeper would skip the first position a user opens.

   **Switching to another forward contract:** change `FORWARD_CONTRACT_ID` and
   `INDEXER_START_LEDGER` and redeploy. On startup the service notices the new contract and
   clears the positions of the old one (they stay on chain); the log shows
   `forward contract changed from …`.
3. Deploy. The log shows `schema up to date` and `FXLock service listening on :<port>`, then
   one keeper line per minute (`[Keeper] round: …`).

## 3. `web` service

1. **Settings**
   - **Root Directory** and **Custom Build Command**: empty.
   - **Custom Start Command**: `sh /usr/local/bin/start-web.sh`. The runtime image is Caddy
     and has no `pnpm`, so a detected `pnpm start` fails there. The script writes
     `/config.js` from `API_URL` and then runs Caddy.
   - **Healthcheck Path**: `/`.
2. **Variables → Raw Editor**: paste [`apps/web/railway.env.example`](../apps/web/railway.env.example).
   It selects the Dockerfile, sets `PORT=8080` and points `API_URL` at `api`.
3. **Networking**: point the public domain at port `8080`.
4. Deploy. The log shows `fxlock web: API_URL=https://…` and Caddy's `serving initial configuration`.

`API_URL` is read when the container starts, so changing it needs a **restart**, not a
rebuild. `CORS_ORIGINS` on `api` follows the web domain: redeploy `api` if that domain changes.

## 4. Check

```sh
API=https://<api-domain>
curl $API/health                  # {"status":"ok","tickSeconds":300}
curl $API/positions | head -c 300 # the indexer rebuilt the table from INDEXER_START_LEDGER
curl $API/vault | head -c 300     # live vault state from the contract
```

- `https://<web-domain>/#activity` lists the positions (#0 shows "open · hold").
- Connect Freighter on **Testnet**: fund XLM → add the USDC trustline → get test USDC →
  deposit or lock a rate. Every transaction links to Stellar Expert.
- Run the terminal demo against the hosted API: `SERVICE_URL=$API ./scripts/demo.sh`.

## Troubleshooting

- **Build log shows `Railpack …`, `Detected Rust`, `No start command detected`.** Railway used
  its default builder (Railpack), which sees the root `Cargo.toml`. Set
  `RAILWAY_DOCKERFILE_PATH` (`apps/service/Dockerfile` for `api`, `apps/web/Dockerfile` for
  `web`), clear **Root Directory** and **Custom Build Command**, then **Redeploy**: the variable
  must exist before the build starts.
- **Build log shows `Cannot find module '@fxlock/sdk'` or paths outside `/app`.** Railway
  ignored the Dockerfile and used its default builder. Set `RAILWAY_DOCKERFILE_PATH` from the
  variable file and clear any **Custom Build Command** and **Root Directory**. (The service
  build also compiles the SDK first, so a plain `pnpm --filter @fxlock/service build` works.)
- **Web log shows `$ vite` and the domain says "Application failed to respond".** Same cause:
  the Vite dev server is running, bound to localhost. Services auto-created from the monorepo
  (named like `@fxlock/web`) come with a Root Directory and custom commands. Clear them, set
  the start command from step 3, redeploy, and point the domain at port `8080`.
- **`The executable pnpm could not be found` at container start.** The Dockerfile was used but
  the start command is still a `pnpm` command. Set the **Custom Start Command** from step 2 / 3.
- **Web shows data errors / "Failed to fetch".** Usually a CORS mismatch or a wrong `API_URL`:
  check `CORS_ORIGINS` on `api` and the `fxlock web: API_URL=` line in the web log.
- **`database not reachable yet (attempt n/30)`** in the `api` log: Postgres is still starting.
  The service retries for about a minute before failing the deploy.

## Notes

- **One `api` replica.** A second keeper (for example a local `scripts/demo.sh` service) is
  harmless — the loser gets `InvalidStatus` and logs "already closed" — but doubles fees.
- **Fees.** The keeper and the issuer pay Testnet XLM fees; top them up with friendbot if needed.
- **Faucet.** 10,000 USDC per request, at most 50,000 per address per 24 h (`faucet_grants` table).
- **Local runs** use `apps/service/.env.example`, or `./scripts/demo.sh`, which starts the
  same service (`node dist/main.js`) on port 3917 with keys from the Stellar CLI.
