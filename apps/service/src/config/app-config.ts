import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/** Typed view over the environment (see apps/service/.env.example). */
@Injectable()
export class AppConfig {
  constructor(private readonly env: ConfigService) {}

  private str(key: string, fallback?: string): string {
    const v = this.env.get<string>(key) ?? fallback;
    if (v === undefined || v === "") throw new Error(`missing env ${key}`);
    return v;
  }

  private num(key: string, fallback: number): number {
    const v = this.env.get<string>(key);
    return v === undefined || v === "" ? fallback : Number(v);
  }

  private bool(key: string, fallback: boolean): boolean {
    const v = this.env.get<string>(key);
    return v === undefined || v === "" ? fallback : v === "true" || v === "1";
  }

  get rpcUrl() {
    return this.str("STELLAR_RPC_URL", "https://soroban-testnet.stellar.org");
  }
  get networkPassphrase() {
    return this.str("STELLAR_NETWORK_PASSPHRASE", "Test SDF Network ; September 2015");
  }
  get forwardContractId() {
    return this.str("FORWARD_CONTRACT_ID");
  }
  get reflectorFxId() {
    return this.str("REFLECTOR_FX_ID", "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W");
  }
  get quoterSecret() {
    return this.str("QUOTER_SECRET");
  }
  get keeperSecret() {
    return this.str("KEEPER_SECRET");
  }
  get spreadBps() {
    return this.num("SPREAD_BPS", 20);
  }
  get feeBps() {
    return this.num("FEE_BPS", 10);
  }
  get quoteTtlSec() {
    return this.num("QUOTE_TTL_SEC", 120);
  }
  get keeperDelaySec() {
    return this.num("KEEPER_DELAY_SEC", 120);
  }
  get databaseUrl() {
    return this.str("DATABASE_URL");
  }
  /** First ledger to index when no cursor is stored (deploy ledger). */
  get indexerStartLedger() {
    return this.num("INDEXER_START_LEDGER", 0);
  }
  /** Position ids the keeper must never settle (evidence positions). */
  get holdPositionIds(): number[] {
    return (this.env.get<string>("HOLD_POSITION_IDS") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number);
  }
  /** Test USDC Stellar Asset Contract. */
  get usdcSacId() {
    return this.str("USDC_SAC_ID");
  }
  /** Secret of the test USDC issuer; the faucet is disabled when unset. */
  get issuerSecret(): string | undefined {
    return this.env.get<string>("ISSUER_SECRET") || undefined;
  }
  /** USDC minted per faucet request (whole USDC). */
  get faucetAmountUsdc() {
    return this.num("FAUCET_AMOUNT_USDC", 10_000);
  }
  /** Max USDC per address per 24h (whole USDC). */
  get faucetDailyCapUsdc() {
    return this.num("FAUCET_DAILY_CAP_USDC", 50_000);
  }
  /** Comma-separated allowed browser origins; "*" (default) allows any. */
  get corsOrigins(): string[] | true {
    const v = (this.env.get<string>("CORS_ORIGINS") ?? "*").trim();
    return v === "*" ? true : v.split(",").map((s) => s.trim()).filter(Boolean);
  }
  get keeperEnabled() {
    return this.bool("KEEPER_ENABLED", true);
  }
  get indexerEnabled() {
    return this.bool("INDEXER_ENABLED", true);
  }
}
