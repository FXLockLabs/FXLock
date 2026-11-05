#!/usr/bin/env bash
# FXLock demo: LP deposit, quote + open, rejected transactions, keeper settle.
#
#   ./scripts/demo.sh                 # full run (~12 minutes, waits for maturity)
#   SKIP_WAIT=1 ./scripts/demo.sh     # stop after the rejected transactions
#
# Uses the deployment in $DEPLOYMENTS (default deployments/testnet.json) and the
# keys in `stellar keys` (see scripts/deploy.sh). If the service is not running
# at $SERVICE_URL it is started in the background with the quoter / keeper keys
# and stopped again at the end. Postgres: DATABASE_URL must be set in the shell
# or in the service's own env file.
set -euo pipefail
cd "$(dirname "$0")/.."

export DEPLOYMENTS=${DEPLOYMENTS:-deployments/testnet.json}
[[ $DEPLOYMENTS == /* ]] || DEPLOYMENTS="$(pwd)/$DEPLOYMENTS"
# Not 3000, which is commonly taken by other local dev servers.
PORT=${PORT:-3917}
export SERVICE_URL=${SERVICE_URL:-http://localhost:$PORT}
export SERVICE_LOG=${SERVICE_LOG:-$(mktemp -t fxlock-service).log}

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
dim() { printf '\033[2m%s\033[0m\n' "$*"; }
json() { node -e "const j=JSON.parse(require('fs').readFileSync(process.argv[1]));const v=process.argv[2].split('.').reduce((o,k)=>o?.[k],j);process.stdout.write(Array.isArray(v)?v.map(x=>x.id??x).join(','):String(v??''))" "$DEPLOYMENTS" "$1"; }

bold "Building SDK and service"
pnpm --filter @fxlock/sdk --filter @fxlock/service build >/dev/null

STARTED=0
if curl -sf "$SERVICE_URL/health" >/dev/null 2>&1; then
  dim "service already running at $SERVICE_URL (keeper log will not be tailed unless SERVICE_LOG points at it)"
else
  bold "Starting service on :$PORT (log: $SERVICE_LOG)"
  (
    cd apps/service
    PORT=$PORT \
      FORWARD_CONTRACT_ID="$(json forward_contract)" \
      REFLECTOR_FX_ID="$(json reflector_fx)" \
      QUOTER_SECRET="$(stellar keys show fxlock-quoter)" \
      KEEPER_SECRET="$(stellar keys show fxlock-keeper)" \
      HOLD_POSITION_IDS="$(json hold_positions)" \
      INDEXER_START_LEDGER="$(json deploy_ledger)" \
      node dist/main.js >"$SERVICE_LOG" 2>&1 &
    echo $! >"$SERVICE_LOG.pid"
  )
  STARTED=1
  for _ in $(seq 1 60); do
    curl -sf "$SERVICE_URL/health" >/dev/null 2>&1 && break
    sleep 0.5
  done
  curl -sf "$SERVICE_URL/health" >/dev/null || { cat "$SERVICE_LOG"; exit 1; }
fi

cleanup() {
  if [[ $STARTED == 1 && -f "$SERVICE_LOG.pid" ]]; then
    kill "$(cat "$SERVICE_LOG.pid")" 2>/dev/null || true
    rm -f "$SERVICE_LOG.pid"
    dim "service stopped (log kept at $SERVICE_LOG)"
  fi
}
trap cleanup EXIT

node --no-warnings scripts/demo.ts
