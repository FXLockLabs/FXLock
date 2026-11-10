import { Controller, Get, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { AppConfig } from "../config/app-config";
import { StellarTxService } from "../stellar/stellar-tx.service";

const TICK = 300;
const RECENT_TICKS = 20; // Reflector `prices()` returns at most ~20 records
const HOURLY_SAMPLES = 20; // oracle history is ~22h
const REFRESH_MS = 60_000;

export interface MarketPoint {
  t: number;
  price: string;
}

export interface Market {
  pair: "EUR/USD";
  spot: MarketPoint;
  history: MarketPoint[];
  feed_expires: number | null;
  resolution: number;
}

interface PriceData {
  price: bigint;
  timestamp: bigint;
}

/** EUR/USD from Reflector FX for the web app: spot, ~20h history, feed expiry. */
@Injectable()
export class MarketService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("Market");
  private cache?: Market;
  private loading?: Promise<Market>;
  /** Past ticks never change: hourly samples are fetched once and kept. */
  private readonly hourly = new Map<number, string>();
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly config: AppConfig,
    private readonly stellar: StellarTxService,
  ) {}

  private asset(): xdr.ScVal {
    return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("EUR")]);
  }

  private oracle(method: string, args: xdr.ScVal[]) {
    return this.stellar.view({ contract: this.config.reflectorFxId, method, args });
  }

  /** Refreshed in the background every minute; requests never wait on the RPC once warm. */
  onModuleInit() {
    void this.refresh().catch((e) => this.log.warn(`initial load failed: ${(e as Error).message}`));
    this.timer = setInterval(() => void this.refresh().catch(() => undefined), REFRESH_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private refresh(): Promise<Market> {
    this.loading ??= this.load()
      .then((m) => (this.cache = m))
      .finally(() => (this.loading = undefined));
    return this.loading;
  }

  async market(): Promise<Market> {
    return this.cache ?? this.refresh();
  }

  private async load(): Promise<Market> {
    const [recent, expires] = await Promise.all([
      this.oracle("prices", [this.asset(), xdr.ScVal.scvU32(RECENT_TICKS)]) as Promise<PriceData[] | undefined>,
      this.oracle("expires", [this.asset()]).catch(() => undefined) as Promise<bigint | undefined>,
    ]);
    if (!recent?.length) throw new Error("oracle returned no EUR prices");

    const latest = Number(recent[0].timestamp);
    const wanted = Array.from({ length: HOURLY_SAMPLES }, (_, i) => {
      const ts = latest - (i + 2) * 3_600;
      return ts - (ts % 3_600); // on the hour, so samples stay stable across refreshes
    });
    const missing = wanted.filter((ts) => !this.hourly.has(ts));
    const fetched = await Promise.all(
      missing.map((ts) =>
        (this.oracle("price", [this.asset(), nativeToScVal(BigInt(ts), { type: "u64" })]) as Promise<
          PriceData | undefined
        >).catch(() => undefined),
      ),
    );
    missing.forEach((ts, i) => {
      const p = fetched[i];
      // Remember gaps too (empty string) so a missing tick is not re-queried every minute.
      this.hourly.set(ts, p && Number(p.timestamp) === ts ? BigInt(p.price).toString() : "");
    });
    const oldest = wanted[wanted.length - 1];
    for (const ts of this.hourly.keys()) if (ts < oldest) this.hourly.delete(ts);

    const points = new Map<number, string>();
    for (const ts of wanted) {
      const price = this.hourly.get(ts);
      if (price) points.set(ts, price);
    }
    for (const p of recent) points.set(Number(p.timestamp), BigInt(p.price).toString());
    const history = [...points.entries()].sort((a, b) => a[0] - b[0]).map(([t, price]) => ({ t, price }));
    this.log.debug(`market: ${history.length} points (${missing.length} new hourly samples)`);
    return {
      pair: "EUR/USD",
      spot: { t: latest, price: BigInt(recent[0].price).toString() },
      history,
      feed_expires: expires === undefined ? null : Number(expires),
      resolution: TICK,
    };
  }
}

@Controller("market")
export class MarketController {
  constructor(private readonly market: MarketService) {}

  /** GET /market — EUR/USD spot, ~20h history and oracle feed expiry. */
  @Get()
  get() {
    return this.market.market();
  }
}

@Module({ controllers: [MarketController], providers: [MarketService] })
export class MarketModule {}
