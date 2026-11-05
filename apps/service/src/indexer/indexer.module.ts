import { Controller, Get, Module, NotFoundException, Param, ParseIntPipe } from "@nestjs/common";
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

  @Get("positions")
  list() {
    return this.repo.list();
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
    return toJson({ vault, exposure });
  }
}

@Module({ controllers: [PositionsController], providers: [IndexerService], exports: [IndexerService] })
export class IndexerModule {}
