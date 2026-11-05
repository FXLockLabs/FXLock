#!/bin/sh
# Writes the runtime config read by index.html, so one image works for any API.
set -eu
cat > /usr/share/nginx/html/config.js <<JS
window.FXLOCK_CONFIG = {
  apiUrl: "${API_URL:-http://localhost:3917}",
  networkPassphrase: "${NETWORK_PASSPHRASE:-Test SDF Network ; September 2015}",
  explorer: "${EXPLORER_URL:-https://stellar.expert/explorer/testnet}"
};
JS
echo "fxlock web: API_URL=${API_URL:-http://localhost:3917}"
