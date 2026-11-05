import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import raw from "@fxlock/test-vectors/quote.json";
import { quoteHash, signQuote, type Quote } from "../src/quote.js";
import type { Side } from "../src/math.js";

type V = (typeof raw)["vectors"][number];

function toQuote(v: V["quote"]): Quote {
  return {
    contract: v.contract,
    hedger: v.hedger,
    side: v.side as Side,
    notional: BigInt(v.notional),
    strike: BigInt(v.strike),
    capBps: v.cap_bps,
    maturity: BigInt(v.maturity),
    fee: BigInt(v.fee),
    quoteExpiry: BigInt(v.quote_expiry),
    nonce: BigInt(v.nonce),
  };
}

describe("quote hash (same vectors as quote.rs)", () => {
  it.each(raw.vectors.map((v) => [v.name, v] as const))("%s", (_n, v) => {
    expect(quoteHash(toQuote(v.quote)).toString("hex")).toBe(v.hash);
  });

  it("changes when any field changes", () => {
    const base = toQuote(raw.vectors[0].quote);
    const h = quoteHash(base).toString("hex");
    const variants: Quote[] = [
      { ...base, strike: base.strike + 1n },
      { ...base, side: "SellEUR" },
      { ...base, nonce: base.nonce + 1n },
      { ...base, capBps: base.capBps + 1 },
    ];
    for (const q of variants) expect(quoteHash(q).toString("hex")).not.toBe(h);
  });

  it("signature verifies with the quoter public key", () => {
    const kp = Keypair.random();
    const q = toQuote(raw.vectors[0].quote);
    const sig = signQuote(q, kp.secret());
    expect(sig.length).toBe(64);
    expect(kp.verify(quoteHash(q), sig)).toBe(true);
  });
});
