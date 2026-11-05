import { BadRequestException, Injectable } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  MAX_BPS,
  collateral as collateralOf,
  fee as feeOf,
  quoteHash,
  quoteToCliJson,
  signQuote,
  type Quote,
  type Side,
} from "@fxlock/sdk";
import { AppConfig } from "../config/app-config";

const UNIT_DECIMALS = 7;
const TICK = 300;

export interface QuoteRequest {
  hedger?: string;
  side?: string;
  notional?: string;
  maturity?: string;
  tenor?: string;
  cap_bps?: string;
}

export interface SpotSource {
  spotEur(): Promise<{ price: bigint; timestamp: number }>;
}

/** Parses a decimal EUR amount ("100000", "1234.5") into 7-decimal units. */
export function parseAmount(s: string): bigint {
  if (!/^\d+(\.\d{1,7})?$/.test(s)) throw new BadRequestException(`invalid amount: ${s}`);
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * 10n ** BigInt(UNIT_DECIMALS) + BigInt(frac.padEnd(UNIT_DECIMALS, "0"));
}

export function roundUpToTick(ts: number): number {
  return Math.ceil(ts / TICK) * TICK;
}

/** strike = spot * (1 + spread) for BuyEUR, spot * (1 - spread) for SellEUR. */
export function strikeFor(side: Side, spot: bigint, spreadBps: number): bigint {
  const s = BigInt(spreadBps);
  return side === "BuyEUR" ? (spot * (10_000n + s)) / 10_000n : (spot * (10_000n - s)) / 10_000n;
}

@Injectable()
export class QuoteService {
  private readonly quoter: Keypair;

  constructor(
    private readonly config: AppConfig,
    private readonly spot: SpotSource,
  ) {
    this.quoter = Keypair.fromSecret(config.quoterSecret);
  }

  async quote(req: QuoteRequest, now = Math.floor(Date.now() / 1000)) {
    const hedger = req.hedger ?? "";
    if (!StrKey.isValidEd25519PublicKey(hedger) && !StrKey.isValidContract(hedger)) {
      throw new BadRequestException("hedger must be a G... or C... address");
    }
    if (req.side !== "BuyEUR" && req.side !== "SellEUR") {
      throw new BadRequestException("side must be BuyEUR or SellEUR");
    }
    const side: Side = req.side;
    const notional = parseAmount(req.notional ?? "");
    const capBps = Number(req.cap_bps ?? "1000");
    if (!Number.isInteger(capBps) || capBps < 1 || capBps > MAX_BPS) {
      throw new BadRequestException("cap_bps must be an integer in 1..10000");
    }

    let maturity: number;
    if (req.maturity) maturity = roundUpToTick(Number(req.maturity));
    else if (req.tenor) maturity = roundUpToTick(now + Number(req.tenor));
    else throw new BadRequestException("maturity or tenor is required");
    if (!Number.isFinite(maturity) || maturity <= now) throw new BadRequestException("maturity must be in the future");

    const spot = await this.spot.spotEur();
    const strike = strikeFor(side, spot.price, this.config.spreadBps);
    const fee = feeOf(notional, strike, this.config.feeBps);
    const q: Quote = {
      contract: this.config.forwardContractId,
      hedger,
      side,
      notional,
      strike,
      capBps,
      maturity: BigInt(maturity),
      fee,
      quoteExpiry: BigInt(now + this.config.quoteTtlSec),
      nonce: BigInt(now) * 1_000_000n + BigInt(randomInt(1_000_000)),
    };
    const sig = signQuote(q, this.quoter.secret());
    return {
      quote: JSON.parse(quoteToCliJson(q)),
      quote_hash: quoteHash(q).toString("hex"),
      sig: sig.toString("hex"),
      collateral: collateralOf(notional, strike, capBps).toString(),
      fee: fee.toString(),
      spot: { price: spot.price.toString(), timestamp: spot.timestamp },
      quoter: this.quoter.publicKey(),
    };
  }
}
