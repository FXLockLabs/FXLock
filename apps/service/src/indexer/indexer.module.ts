import { Controller, Get, Module, NotFoundException, Param, ParseIntPipe, Query } from "@nestjs/common";
import { PositionsRepo } from "../db/positions.repo";
import { StellarTxService } from "../stellar/stellar-tx.service";
import { IndexerService } from "./indexer.service";

const toJson = (v: unknown): unknown =>
  JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

@Controller()
export class PositionsController {
  constructor(
    private readonly repo: PositionsRepo,
    private readonly stellar: StellarTxService,
  ) {}

  /** GET /positions[?hedger=G...] */
  @Get("positions")
  list(@Query("hedger") hedger?: string) {
    return this.repo.list(100, hedger || undefined);
  }

  @Get("positions/:id")
  async get(@Param("id", ParseIntPipe) id: number) {
    const p = await this.repo.get(id);
    if (!p) throw new NotFoundException();
    return p;
  }

  /** Live vault state straight from the contract. */
  @Get("vault")
  async vault() {
    const [vault, exposure] = await Promise.all([
      this.stellar.view(this.stellar.forwardCall("get_vault", [])),
      this.stellar.view(this.stellar.forwardCall("get_exposure", [])),
    ]);
    const config = await this.stellar.view(this.stellar.forwardCall("get_config", []));
    return toJson({ contract: this.stellar.config.forwardContractId, vault, exposure, config });
  }
}

@Module({ controllers: [PositionsController], providers: [IndexerService], exports: [IndexerService] })
export class IndexerModule {}
