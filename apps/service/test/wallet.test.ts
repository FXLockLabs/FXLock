import "reflect-metadata";
import { Keypair } from "@stellar/stellar-sdk";
import { quoteHash } from "@fxlock/sdk";
import { describe, expect, it } from "vitest";
import raw from "@fxlock/test-vectors/vectors/quote.json";
import { parseUnits, quoteFromJson, requireAccount } from "../src/wallet/wallet.service";

describe("wallet input parsing", () => {
  it("parses USDC amounts to 7 decimals", () => {
    expect(parseUnits("1000", "amount")).toBe(10_000_000_000n);
    expect(parseUnits("0.0000001", "amount")).toBe(1n);
    expect(() => parseUnits("0", "amount")).toThrow();
    expect(() => parseUnits("1.00000001", "amount")).toThrow();
    expect(() => parseUnits(5 as unknown as string, "amount")).toThrow();
  });

  it("accepts only G... accounts", () => {
    const g = Keypair.random().publicKey();
    expect(requireAccount(g)).toBe(g);
    expect(() => requireAccount("CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS")).toThrow();
    expect(() => requireAccount(undefined)).toThrow();
  });

  it("rebuilds the exact quote returned by GET /quote", () => {
    const v = raw.vectors[0];
    const q = quoteFromJson({ ...v.quote, side: v.quote.side as "BuyEUR" });
    expect(quoteHash(q).toString("hex")).toBe(v.hash);
  });
});
