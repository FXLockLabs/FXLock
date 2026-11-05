import { Controller, Get, Module, Query } from "@nestjs/common";
import { AppConfig } from "../config/app-config";
import { StellarTxService } from "../stellar/stellar-tx.service";
import { QuoteService, type QuoteRequest } from "./quote.service";

@Controller("quote")
export class QuoteController {
  constructor(private readonly quotes: QuoteService) {}

  /** GET /quote?hedger&side&notional&maturity|tenor&cap_bps */
  @Get()
  get(@Query() q: QuoteRequest) {
    return this.quotes.quote(q);
  }
}

@Module({
  controllers: [QuoteController],
  providers: [
    { provide: QuoteService, inject: [AppConfig, StellarTxService], useFactory: (c: AppConfig, s: StellarTxService) => new QuoteService(c, s) },
  ],
})
export class QuoteModule {}
