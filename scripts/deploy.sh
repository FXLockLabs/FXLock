#!/usr/bin/env bash
# Deploy FXLock to Stellar Testnet.
#
#   1. Issue a test USDC (classic asset, 7 decimals) and wrap it in a SAC
#   2. Trustlines + mint for the LP and hedger demo accounts
#   3. Build and deploy the forward contract (constructor = config)
#   4. Record everything in deployments/testnet.json
#
# Idempotent: steps already done are skipped. Keys come from `stellar keys`
# (fxlock-admin, fxlock-usdc-issuer, fxlock-quoter, fxlock-keeper, fxlock-lp,
# fxlock-hedger) and are generated + funded by friendbot when missing.
#
#   DEPLOYMENTS=deployments/mine.json ./scripts/deploy.sh   # separate deployment file
#   REDEPLOY=1 ./scripts/deploy.sh                          # replace the forward contract
set -euo pipefail

cd "$(dirname "$0")/.."
NET=testnet
OUT=${DEPLOYMENTS:-deployments/testnet.json}
REFLECTOR_FX=CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W
UNIT=10000000 # 7 decimals

# Contract limits (see CLAUDE.md 4.3 / 9).
MAX_CAP_BPS=2000
MAX_NOTIONAL=$((1000000 * UNIT))      # 1,000,000 EUR
MAX_NET_EXPOSURE=$((500000 * UNIT))   # 500,000 EUR (< max_notional on purpose)
MAX_TENOR=$((90 * 86400))             # 90 days
MIN_TICKS=4
GRACE=43200
TICK=300

LP_MINT=$((1000000 * UNIT))
HEDGER_MINT=$((1000000 * UNIT))

c_step() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
c_ok() { printf '\033[32m    %s\033[0m\n' "$*"; }

addr() { stellar keys address "$1"; }

c_step "0. Keys"
for k in fxlock-admin fxlock-usdc-issuer fxlock-quoter fxlock-keeper fxlock-lp fxlock-hedger; do
  if stellar keys address "$k" >/dev/null 2>&1; then
    c_ok "$k $(addr $k)"
  else
    stellar keys generate "$k" --fund --network $NET >/dev/null 2>&1
    c_ok "$k $(addr $k) (generated + funded)"
  fi
done
ADMIN=$(addr fxlock-admin)
ISSUER=$(addr fxlock-usdc-issuer)
QUOTER=$(addr fxlock-quoter)
KEEPER=$(addr fxlock-keeper)
LP=$(addr fxlock-lp)
HEDGER=$(addr fxlock-hedger)
ASSET="USDC:$ISSUER"

mkdir -p deployments
[[ -f $OUT ]] || echo '{}' >"$OUT"
get() { node -e "const j=JSON.parse(require('fs').readFileSync('$OUT'));const v=j[process.argv[1]];process.stdout.write(v==null?'':String(v))" "$1"; }
put() { node -e "const fs=require('fs');const j=JSON.parse(fs.readFileSync('$OUT'));j[process.argv[1]]=process.argv[2];fs.writeFileSync('$OUT',JSON.stringify(j,null,2)+'\n')" "$1" "$2"; }

# ---------------------------------------------------------------- 1. token
c_step "1. Test USDC ($ASSET) wrapped in a Stellar Asset Contract"
SAC=$(stellar contract id asset --asset "$ASSET" --network $NET)
if stellar contract info interface --id "$SAC" --network $NET >/dev/null 2>&1; then
  c_ok "SAC already deployed: $SAC"
else
  stellar contract asset deploy --asset "$ASSET" --source fxlock-admin --network $NET --alias fxlock-usdc >/dev/null
  c_ok "SAC deployed: $SAC"
fi
put usdc_sac "$SAC"
put usdc_asset "$ASSET"

# ---------------------------------------------------------------- 2. trustlines + mint
c_step "2. Trustlines and mint for LP / hedger"
balance() {
  stellar contract invoke --id "$SAC" --network $NET --source fxlock-admin --send=no -- balance --id "$1" 2>/dev/null | tr -d '"'
}
for who in fxlock-lp fxlock-hedger; do
  a=$(addr $who)
  if ! b=$(balance "$a") || [[ -z $b ]]; then
    stellar tx new change-trust --source $who --line "$ASSET" --network $NET >/dev/null
    c_ok "trustline created for $who"
    b=0
  fi
  if [[ $b == 0 ]]; then
    amt=$([[ $who == fxlock-lp ]] && echo $LP_MINT || echo $HEDGER_MINT)
    stellar contract invoke --id "$SAC" --source fxlock-usdc-issuer --network $NET -- mint --to "$a" --amount "$amt" >/dev/null
    b=$amt
  fi
  c_ok "$who $a balance: $((b / UNIT)) USDC"
done

# ---------------------------------------------------------------- 3. forward contract
c_step "3. Forward contract"
FORWARD=$(get forward_contract)
if [[ -n $FORWARD && ${REDEPLOY:-0} != 1 ]]; then
  c_ok "already deployed: $FORWARD (REDEPLOY=1 to replace)"
else
  stellar contract build >/dev/null 2>&1
  WASM=target/wasm32v1-none/release/fxlock_forward.wasm
  QUOTER_PUBKEY=$(cd packages/sdk && node -e "process.stdout.write(Buffer.from(require('@stellar/stellar-sdk').StrKey.decodeEd25519PublicKey(process.argv[1])).toString('hex'))" "$QUOTER")
  CONFIG=$(cat <<JSON
{"admin":"$ADMIN","token":"$SAC","oracle":"$REFLECTOR_FX","asset":"EUR",
 "quoter_pubkey":"$QUOTER_PUBKEY","max_cap_bps":$MAX_CAP_BPS,
 "max_notional":"$MAX_NOTIONAL","max_net_exposure":"$MAX_NET_EXPOSURE",
 "max_tenor":$MAX_TENOR,"min_ticks":$MIN_TICKS,"grace":$GRACE,"tick":$TICK,"paused":false}
JSON
)
  FORWARD=$(stellar contract deploy --wasm "$WASM" --source fxlock-admin --network $NET --alias fxlock-forward -- --config "$CONFIG" | tail -1)
  WASM_HASH=$(stellar contract upload --wasm "$WASM" --source fxlock-admin --network $NET 2>/dev/null | tail -1)
  put forward_contract "$FORWARD"
  put forward_wasm_hash "$WASM_HASH"
  put deployed_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  DEPLOY_LEDGER=$(curl -s -X POST https://soroban-testnet.stellar.org -H 'content-type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}' | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(String(JSON.parse(s).result.sequence-10)))")
  put deploy_ledger "$DEPLOY_LEDGER"
  c_ok "deployed: $FORWARD"
fi

# ---------------------------------------------------------------- 4. record
put network "$NET"
put reflector_fx "$REFLECTOR_FX"
put admin "$ADMIN"
put usdc_issuer "$ISSUER"
put quoter "$QUOTER"
put keeper "$KEEPER"
put lp "$LP"
put hedger "$HEDGER"

c_step "Done"
c_ok "Forward:  https://stellar.expert/explorer/testnet/contract/$FORWARD"
c_ok "USDC SAC: https://stellar.expert/explorer/testnet/contract/$SAC"
c_ok "Feed EUR expires: $(stellar contract invoke --id $REFLECTOR_FX --network $NET --source fxlock-admin --send=no -- expires --asset '{"Other":"EUR"}' 2>/dev/null)"
