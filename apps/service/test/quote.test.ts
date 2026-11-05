import "reflect-metadata";
import { Keypair } from "@stellar/stellar-sdk";
import { collateral, fee, quoteHash, type Quote } from "@fxlock/sdk";
import { describe, expect, it } from "vitest";
import type { AppConfig } from "../src/config/app-config";
import { parseAmount, QuoteService, roundUpToTick, strikeFor } from "../src/quote/quote.service";

const quoter = Keypair.random();
const hedger = Keypair.random().publicKey();
const CONTRACT = "CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS";
const SPOT = 110_000_000_000_000n; // 1.10
const NOW = 1_800_000_123;

const config = {
  forwardContractId: CONTRACT,
  quoterSecret: quoter.secret(),
  spreadBps: 20,
  feeBps: 10,
  quoteTtlSec: 120,
} as AppConfig;
const svc = new QuoteService(config, { spotEur: async () => ({ price: SPOT, timestamp: NOW - 60 }) });

describe("quote helpers", () => {
  it("parses EUR amounts to 7 decimals", () => {
    expect(parseAmount("100000")).toBe(1_000_000_000_000n);
    expect(parseAmount("1.5")).toBe(15_000_000n);
    expect(() => parseAmount("1.12345678")).toThrow();
    expect(() => parseAmount("-1")).toThrow();
  });

  it("rounds maturity up to the 300s tick", () => {
    expect(roundUpToTick(600)).toBe(600);
    expect(roundUpToTick(601)).toBe(900);
  });

  it("applies the spread against the hedger", () => {
    expect(strikeFor("BuyEUR", SPOT, 20)).toBe(110_220_000_000_000n);
    expect(strikeFor("SellEUR", SPOT, 20)).toBe(109_780_000_000_000n);
  });
});

describe("QuoteService", () => {
  it("returns a signed quote the contract will accept", async () => {
    const r = await svc.quote({ hedger, side: "BuyEUR", notional: "100000", tenor: "900", cap_bps: "1000" }, NOW);
    const strike = 110_220_000_000_000n;
    expect(r.quote).toMatchObject({
      contract: CONTRACT,
      hedger,
      side: "BuyEUR",
      notional: "1000000000000",
      strike: strike.toString(),
      cap_bps: 1000,
      maturity: roundUpToTick(NOW + 900),
      quote_expiry: NOW + 120,
    });
    expect(r.collateral).toBe(collateral(1_000_000_000_000n, strike, 1000).toString());
    expect(r.fee).toBe(fee(1_000_000_000_000n, strike, 10).toString());

    const q: Quote = {
      contract: r.quote.contract,
      hedger: r.quote.hedger,
      side: r.quote.side,
      notional: BigInt(r.quote.notional),
      strike: BigInt(r.quote.strike),
      capBps: r.quote.cap_bps,
      maturity: BigInt(r.quote.maturity),
      fee: BigInt(r.quote.fee),
      quoteExpiry: BigInt(r.quote.quote_expiry),
      nonce: BigInt(r.quote.nonce),
    };
    expect(quoteHash(q).toString("hex")).toBe(r.quote_hash);
    expect(quoter.verify(quoteHash(q), Buffer.from(r.sig, "hex"))).toBe(true);
  });

  it("accepts an explicit maturity and rounds it up", async () => {
    const r = await svc.quote({ hedger, side: "SellEUR", notional: "10", maturity: String(NOW + 1000) }, NOW);
    expect(r.quote.maturity % 300).toBe(0);
    expect(r.quote.maturity).toBeGreaterThanOrEqual(NOW + 1000);
  });

  it("rejects bad requests", async () => {
    await expect(svc.quote({ hedger: "nope", side: "BuyEUR", notional: "1", tenor: "900" }, NOW)).rejects.toThrow();
    await expect(svc.quote({ hedger, side: "Long", notional: "1", tenor: "900" }, NOW)).rejects.toThrow();
    await expect(svc.quote({ hedger, side: "BuyEUR", notional: "1" }, NOW)).rejects.toThrow();
    await expect(svc.quote({ hedger, side: "BuyEUR", notional: "1", tenor: "900", cap_bps: "0" }, NOW)).rejects.toThrow();
  });
});
