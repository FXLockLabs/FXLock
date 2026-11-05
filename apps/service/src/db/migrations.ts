// Idempotent schema (CLAUDE.md 6.2). Applied on startup.
export const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS positions (
     id            bigint PRIMARY KEY,
     hedger        text NOT NULL,
     side          text NOT NULL,
     notional      numeric NOT NULL,
     strike        numeric NOT NULL,
     cap_bps       int NOT NULL,
     maturity      bigint NOT NULL,
     collateral    numeric NOT NULL,
     fee           numeric NOT NULL DEFAULT 0,
     status        text NOT NULL,
     hold          boolean NOT NULL DEFAULT false,
     open_tx       text, settle_tx text, refund_tx text,
     settle_price  numeric, pnl numeric, hedger_out numeric, vault_out numeric,
     updated_at    timestamptz DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS positions_open_maturity ON positions (maturity) WHERE status = 'OPEN'`,
  `CREATE TABLE IF NOT EXISTS indexer_state (
     key   text PRIMARY KEY,
     value text NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS faucet_grants (
     id          bigserial PRIMARY KEY,
     address     text NOT NULL,
     amount      numeric NOT NULL,
     tx          text NOT NULL,
     granted_at  timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS faucet_grants_address ON faucet_grants (address, granted_at)`,
];
