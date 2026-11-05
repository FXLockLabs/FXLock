import { Pool } from "pg";

export type Status = "OPEN" | "SETTLED" | "REFUNDED";

export interface PositionRow {
  id: number;
  hedger: string;
  side: string;
  notional: string;
  strike: string;
  cap_bps: number;
  maturity: number;
  collateral: string;
  fee: string;
  status: Status;
  hold: boolean;
  open_tx: string | null;
  settle_tx: string | null;
  refund_tx: string | null;
  settle_price: string | null;
  pnl: string | null;
  hedger_out: string | null;
  vault_out: string | null;
}

export interface OpenedRecord {
  id: number;
  hedger: string;
  side: string;
  notional: bigint;
  strike: bigint;
  capBps: number;
  maturity: number;
  collateral: bigint;
  fee: bigint;
  tx: string;
  hold: boolean;
}

export interface SettledRecord {
  id: number;
  tx: string;
  settlementPrice: bigint;
  pnl: bigint;
  hedgerOut: bigint;
  vaultOut: bigint;
}

const COLS = `id::int AS id, hedger, side, notional::text, strike::text, cap_bps, maturity::float8 AS maturity,
  collateral::text, fee::text, status, hold, open_tx, settle_tx, refund_tx,
  settle_price::text, pnl::text, hedger_out::text, vault_out::text`;

/**
 * Every write is idempotent: replaying the same event leaves the row unchanged,
 * and a terminal status (SETTLED / REFUNDED) is never moved back to OPEN.
 */
export class PositionsRepo {
  constructor(private readonly pool: Pool) {}

  async upsertOpened(r: OpenedRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO positions (id, hedger, side, notional, strike, cap_bps, maturity, collateral, fee, status, hold, open_tx)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'OPEN',$10,$11)
       ON CONFLICT (id) DO UPDATE SET open_tx = EXCLUDED.open_tx,
         hold = positions.hold OR EXCLUDED.hold, updated_at = now()`,
      [r.id, r.hedger, r.side, r.notional.toString(), r.strike.toString(), r.capBps, r.maturity,
       r.collateral.toString(), r.fee.toString(), r.hold, r.tx],
    );
  }

  async markSettled(r: SettledRecord): Promise<void> {
    await this.pool.query(
      `UPDATE positions SET status = 'SETTLED', settle_tx = $2, settle_price = $3, pnl = $4,
         hedger_out = $5, vault_out = $6, updated_at = now()
       WHERE id = $1 AND status <> 'REFUNDED'`,
      [r.id, r.tx, r.settlementPrice.toString(), r.pnl.toString(), r.hedgerOut.toString(), r.vaultOut.toString()],
    );
  }

  async markRefunded(id: number, tx: string): Promise<void> {
    await this.pool.query(
      `UPDATE positions SET status = 'REFUNDED', refund_tx = $2, updated_at = now()
       WHERE id = $1 AND status <> 'SETTLED'`,
      [id, tx],
    );
  }

  async setHold(id: number, hold: boolean): Promise<void> {
    await this.pool.query(`UPDATE positions SET hold = $2, updated_at = now() WHERE id = $1`, [id, hold]);
  }

  async listOpen(): Promise<PositionRow[]> {
    const r = await this.pool.query(`SELECT ${COLS} FROM positions WHERE status = 'OPEN' ORDER BY maturity, id`);
    return r.rows;
  }

  async list(limit = 100, hedger?: string): Promise<PositionRow[]> {
    const r = hedger
      ? await this.pool.query(`SELECT ${COLS} FROM positions WHERE hedger = $2 ORDER BY id DESC LIMIT $1`, [limit, hedger])
      : await this.pool.query(`SELECT ${COLS} FROM positions ORDER BY id DESC LIMIT $1`, [limit]);
    return r.rows;
  }

  async get(id: number): Promise<PositionRow | undefined> {
    const r = await this.pool.query(`SELECT ${COLS} FROM positions WHERE id = $1`, [id]);
    return r.rows[0];
  }

  async getState(key: string): Promise<string | undefined> {
    const r = await this.pool.query(`SELECT value FROM indexer_state WHERE key = $1`, [key]);
    return r.rows[0]?.value;
  }

  async setState(key: string, value: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO indexer_state (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, value],
    );
  }
}
