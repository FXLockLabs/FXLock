import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../src/db/db.module";
import { PositionsRepo } from "../src/db/positions.repo";
import { applyParsed } from "../src/indexer/indexer.service";
import { parseEvent } from "../src/indexer/events";
import { openedEvent, settledEvent } from "./fixtures";

// Uses a real Postgres (fxlock_test). Skipped when it is not reachable.
const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/fxlock_test";
const pool = new Pool({ connectionString: url });
let reachable = false;
const repo = new PositionsRepo(pool);
const apply = (e: ReturnType<typeof openedEvent>, hold: number[] = []) => applyParsed(repo, parseEvent(e)!, hold);

describe("indexer writes (Postgres)", () => {
  beforeAll(async () => {
    reachable = await pool.query("SELECT 1").then(
      () => true,
      () => false,
    );
    if (reachable) await migrate(pool);
  });
  beforeEach(async (ctx) => {
    if (!reachable) ctx.skip();
    await pool.query("TRUNCATE positions, indexer_state");
  });
  afterAll(async () => {
    await pool.end();
  });

  it("re-processing the same opened event does not duplicate", async () => {
    await apply(openedEvent(1));
    await apply(openedEvent(1));
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM positions");
    expect(rows[0].n).toBe(1);
    expect((await repo.get(1))?.status).toBe("OPEN");
  });

  it("replaying opened after settled keeps SETTLED", async () => {
    await apply(openedEvent(2));
    await apply(settledEvent(2));
    await apply(openedEvent(2));
    await apply(settledEvent(2));
    const p = await repo.get(2);
    expect(p).toMatchObject({ status: "SETTLED", settle_tx: "tx-settle", pnl: "-50000000000", settle_price: "115000000000000" });
  });

  it("marks hold positions from HOLD_POSITION_IDS", async () => {
    await apply(openedEvent(0), [0]);
    await apply(openedEvent(5), [0]);
    expect((await repo.get(0))?.hold).toBe(true);
    expect((await repo.get(5))?.hold).toBe(false);
    expect((await repo.listOpen()).map((p) => p.id)).toEqual([0, 5]);
  });

  it("stores the indexer cursor", async () => {
    await repo.setState("events_cursor", "abc");
    await repo.setState("events_cursor", "def");
    expect(await repo.getState("events_cursor")).toBe("def");
  });
});
