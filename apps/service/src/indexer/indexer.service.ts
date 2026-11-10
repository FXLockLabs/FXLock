import { Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { AppConfig } from "../config/app-config";
import { PositionsRepo } from "../db/positions.repo";
import { StellarTxService } from "../stellar/stellar-tx.service";
import { parseEvent, type ParsedEvent, type RawEvent } from "./events";

/** One cursor per forward contract, so a database never mixes two deployments' cursors. */
const cursorKey = (contract: string) => `events_cursor:${contract}`;
const PAGE = 100;

@Injectable()
export class IndexerService {
  private readonly log = new Logger("Indexer");
  private running = false;

  constructor(
    private readonly config: AppConfig,
    private readonly repo: PositionsRepo,
    private readonly stellar: StellarTxService,
  ) {}

  @Interval(10_000)
  async tick(): Promise<void> {
    if (!this.config.indexerEnabled || this.running) return;
    this.running = true;
    try {
      await this.sync();
    } catch (e) {
      this.log.error(`sync failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** Pulls all new events (paged by RPC cursor) and applies them. */
  async sync(): Promise<number> {
    const server = this.stellar.tx.server;
    const filters = [{ type: "contract" as const, contractIds: [this.config.forwardContractId] }];
    let applied = 0;
    for (;;) {
      const cursor = await this.repo.getState(cursorKey(this.config.forwardContractId));
      const resp = cursor
        ? await server.getEvents({ filters, cursor, limit: PAGE })
        : await server.getEvents({ filters, startLedger: await this.startLedger(), limit: PAGE });
      for (const e of resp.events) {
        if (await this.apply(e as RawEvent)) applied++;
      }
      await this.repo.setState(cursorKey(this.config.forwardContractId), resp.cursor);
      if (resp.events.length < PAGE) break;
    }
    if (applied) this.log.log(`applied ${applied} event(s)`);
    return applied;
  }

  private async startLedger(): Promise<number> {
    const health = await this.stellar.tx.server.getHealth();
    return Math.max(this.config.indexerStartLedger, health.oldestLedger ?? 0);
  }

  /** Idempotent: re-applying the same event leaves the database unchanged. */
  async apply(raw: RawEvent): Promise<boolean> {
    const ev = parseEvent(raw);
    if (!ev) return false;
    await applyParsed(this.repo, ev, this.config.holdPositionIds);
    this.log.log(describe(ev));
    return true;
  }
}

export async function applyParsed(repo: PositionsRepo, ev: ParsedEvent, holdIds: number[]): Promise<void> {
  switch (ev.kind) {
    case "opened":
      return repo.upsertOpened({ ...ev, hold: holdIds.includes(ev.id) });
    case "settled":
      return repo.markSettled(ev);
    case "refunded":
      return repo.markRefunded(ev.id, ev.tx);
  }
}

function describe(ev: ParsedEvent): string {
  switch (ev.kind) {
    case "opened":
      return `#${ev.id} opened ${ev.side} notional=${ev.notional} strike=${ev.strike} maturity=${ev.maturity} tx=${ev.tx}`;
    case "settled":
      return `#${ev.id} settled price=${ev.settlementPrice} ticks=${ev.ticks} pnl=${ev.pnl} tx=${ev.tx}`;
    case "refunded":
      return `#${ev.id} refunded collateral=${ev.collateral} tx=${ev.tx}`;
  }
}
