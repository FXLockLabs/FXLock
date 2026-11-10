import { Global, Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ScheduleModule } from "@nestjs/schedule";
import { AppConfig } from "./config/app-config";
import { DbModule } from "./db/db.module";
import { HealthController } from "./health.controller";
import { IndexerModule } from "./indexer/indexer.module";
import { KeeperModule } from "./keeper/keeper.service";
import { MarketModule } from "./market/market.module";
import { QuoteModule } from "./quote/quote.module";
import { StellarModule } from "./stellar/stellar-tx.service";
import { WalletModule } from "./wallet/wallet.module";

/** Env files are looked up in the service directory first, then the repo root. */
const ENV_FILES = [".env", "../../.env"];

@Global()
@Module({ providers: [AppConfig], exports: [AppConfig] })
class AppConfigModule {}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ENV_FILES }),
    ScheduleModule.forRoot(),
    AppConfigModule,
    DbModule,
    StellarModule,
    QuoteModule,
    IndexerModule,
    KeeperModule,
    WalletModule,
    MarketModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
