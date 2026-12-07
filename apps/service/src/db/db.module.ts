import { Global, Inject, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool } from "pg";
import { AppConfig } from "../config/app-config";
import { MIGRATIONS } from "./migrations";
import { PositionsRepo } from "./positions.repo";

export const PG_POOL = Symbol("PG_POOL");

@Injectable()
class DbLifecycle implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("Db");
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly repo: PositionsRepo,
    private readonly config: AppConfig,
  ) {}

  async onModuleInit() {
    await waitForDatabase(this.pool, this.log);
    for (const sql of MIGRATIONS) await this.pool.query(sql);
    this.log.log("schema up to date");
    const previous = await this.repo.bindContract(this.config.forwardContractId);
    if (previous) this.log.warn(`forward contract changed from ${previous}: cleared positions of the old deployment`);
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    { provide: PG_POOL, inject: [AppConfig], useFactory: (c: AppConfig) => new Pool({ connectionString: c.databaseUrl }) },
    { provide: PositionsRepo, inject: [PG_POOL], useFactory: (p: Pool) => new PositionsRepo(p) },
    DbLifecycle,
  ],
  exports: [PG_POOL, PositionsRepo],
})
export class DbModule {}

/** Hosted databases (Railway) may come up after the app: retry for about a minute. */
export async function waitForDatabase(pool: Pool, log: Logger, attempts = 30, delayMs = 2_000): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await pool.query("SELECT 1");
      return;
    } catch (e) {
      if (i >= attempts) throw e;
      log.warn(`database not reachable yet (attempt ${i}/${attempts}): ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

export async function migrate(pool: Pool): Promise<void> {
  for (const sql of MIGRATIONS) await pool.query(sql);
}
