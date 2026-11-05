#!/bin/sh
# Container start command (also the Railway "Custom Start Command"):
# writes the runtime config from API_URL, then runs Caddy in the foreground.
set -eu
API="${API_URL:-http://localhost:3917}"
API="${API%/}"
cat > /srv/config.js <<JS
window.FXLOCK_CONFIG = {
  apiUrl: "${API}",
  networkPassphrase: "${NETWORK_PASSPHRASE:-Test SDF Network ; September 2015}",
  explorer: "${EXPLORER_URL:-https://stellar.expert/explorer/testnet}"
};
JS
echo "fxlock web: API_URL=${API} PORT=${PORT:-8080}"
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
