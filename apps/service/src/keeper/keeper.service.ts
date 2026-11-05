import { Injectable, Logger, Module } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { AppConfig } from "../config/app-config";
import { PositionsRepo } from "../db/positions.repo";
import { errorName, StellarTxService } from "../stellar/stellar-tx.service";
import { selectDue } from "./select";

export type Outcome =
  | { id: number; outcome: "settled"; tx: string }
  | { id: number; outcome: "retry"; reason: string }
  | { id: number; outcome: "closed"; reason: string }
  | { id: number; outcome: "error"; reason: string };

const EXPLORER = "https://stellar.expert/explorer/testnet/tx";

/** Errors meaning "try again next round". */
const RETRYABLE = new Set(["InsufficientTicks", "TooEarly"]);
/** Errors meaning "someone already closed it". */
const CLOSED = new Set(["InvalidStatus"]);

@Injectable()
export class KeeperService {
  private readonly log = new Logger("Keeper");
  private running = false;

  constructor(
    private readonly config: AppConfig,
    private readonly repo: PositionsRepo,
    private readonly stellar: StellarTxService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async cron(): Promise<void> {
    if (!this.config.keeperEnabled || this.running) return;
    this.running = true;
    try {
      await this.round();
    } catch (e) {
      this.log.error(`round failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** One keeper round. Returns what happened to each due position. */
  async round(nowSec = Math.floor(Date.now() / 1000)): Promise<Outcome[]> {
    const open = await this.repo.listOpen();
    const due = selectDue(open, nowSec, this.config.keeperDelaySec);
    const held = open.filter((p) => p.hold).map((p) => `#${p.id}`);
    this.log.log(
      `round: ${open.length} open, ${due.length} due` + (held.length ? `, on hold: ${held.join(" ")}` : ""),
    );
    const out: Outcome[] = [];
    for (const p of due) out.push(await this.settleOne(Number(p.id), Number(p.maturity), nowSec));
    return out;
  }

  private async settleOne(id: number, maturity: number, nowSec: number): Promise<Outcome> {
    const late = nowSec - maturity;
    this.log.log(`#${id} due (maturity ${new Date(maturity * 1000).toISOString()}, +${late}s): calling settle`);
    try {
      const call = this.stellar.forwardCall("settle", [StellarTxService.u64(id)]);
      const r = await this.stellar.invoke(this.stellar.keeper, call);
      if (r.status === "SUCCESS") {
        this.log.log(`#${id} SETTLED tx=${r.hash} ${EXPLORER}/${r.hash}`);
        return { id, outcome: "settled", tx: r.hash };
      }
      const reason = r.error?.name ?? "unknown";
      this.log.error(`#${id} settle tx failed on-chain: ${reason} tx=${r.hash}`);
      return { id, outcome: "error", reason };
    } catch (e) {
      const name = errorName(e) ?? (e as Error).message;
      if (RETRYABLE.has(name)) {
        this.log.warn(`#${id} ${name}: oracle ticks not available yet, retrying next round`);
        return { id, outcome: "retry", reason: name };
      }
      if (CLOSED.has(name)) {
        this.log.log(`#${id} already closed (${name}), waiting for the indexer to sync`);
        return { id, outcome: "closed", reason: name };
      }
      this.log.error(`#${id} settle failed: ${name}`);
      return { id, outcome: "error", reason: name };
    }
  }
}

@Module({ providers: [KeeperService], exports: [KeeperService] })
export class KeeperModule {}
