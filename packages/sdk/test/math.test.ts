import { describe, expect, it } from "vitest";
import {
  MAX_BPS,
  MAX_NOTIONAL,
  MAX_PRICE,
  MathError,
  PRICE_SCALE,
  collateral,
  fee,
  meanPrice,
  payoff,
  rawPnl,
  type Side,
} from "../src/math.js";
import rawVectors from "@fxlock/test-vectors/math.json";


const vectors = rawVectors as unknown as {
  payoff: Array<{
    name: string;
    side: Side;
    notional: string;
    strike: string;
    cap_bps: number;
    settle_price: string;
    collateral: string;
    raw_pnl: string;
    pnl: string;
    hedger_out: string;
    vault_out: string;
  }>;
  fee: Array<{ notional: string; strike: string; fee_bps: number; fee: string }>;
  mean_price: Array<{ prices: string[]; mean: string }>;
};

const UNIT = 10_000_000n;
const px = (s: string): bigint => {
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * PRICE_SCALE + BigInt((frac + "0".repeat(14)).slice(0, 14));
};

describe("An Phat example", () => {
  const n = 100_000n * UNIT;
  const k = px("1.10");

  it("locks 11,000 USDC per side", () => {
    expect(collateral(n, k, 1_000)).toBe(11_000n * UNIT);
  });

  it("pays 16,000 / 6,000 at 1.15", () => {
    const p = payoff("BuyEUR", n, k, 1_000, px("1.15"));
    expect([p.pnl, p.hedgerOut, p.vaultOut]).toEqual([5_000n * UNIT, 16_000n * UNIT, 6_000n * UNIT]);
  });

  it("caps at 22,000 / 0 at 1.30", () => {
    const p = payoff("BuyEUR", n, k, 1_000, px("1.30"));
    expect([p.rawPnl, p.pnl, p.hedgerOut, p.vaultOut]).toEqual([
      20_000n * UNIT,
      11_000n * UNIT,
      22_000n * UNIT,
      0n,
    ]);
  });
});

describe("rounding and validation", () => {
  it("rounds collateral up and raw P&L toward zero", () => {
    expect(collateral(1n, PRICE_SCALE, 1)).toBe(1n);
    expect(rawPnl("BuyEUR", 3n, PRICE_SCALE, PRICE_SCALE + PRICE_SCALE / 2n)).toBe(1n);
    expect(rawPnl("SellEUR", 3n, PRICE_SCALE, PRICE_SCALE + PRICE_SCALE / 2n)).toBe(-1n);
  });

  it("rejects out-of-range inputs", () => {
    expect(() => collateral(0n, PRICE_SCALE, 1)).toThrow(MathError);
    expect(() => collateral(MAX_NOTIONAL + 1n, PRICE_SCALE, 1)).toThrow(MathError);
    expect(() => collateral(UNIT, MAX_PRICE + 1n, 1)).toThrow(MathError);
    expect(() => collateral(UNIT, PRICE_SCALE, 0)).toThrow(MathError);
    expect(() => fee(UNIT, PRICE_SCALE, MAX_BPS + 1)).toThrow(MathError);
    expect(() => fee(UNIT, PRICE_SCALE, 1.5)).toThrow(MathError);
    expect(() => meanPrice([])).toThrow(MathError);
  });
});

describe("shared vectors (same file as the Rust tests)", () => {
  it("has enough vectors", () => {
    expect(vectors.payoff.length).toBeGreaterThanOrEqual(50);
  });

  it.each(vectors.payoff.map((v) => [v.name, v] as const))("payoff %s", (_name, v) => {
    const p = payoff(v.side, BigInt(v.notional), BigInt(v.strike), v.cap_bps, BigInt(v.settle_price));
    expect(p).toEqual({
      collateral: BigInt(v.collateral),
      rawPnl: BigInt(v.raw_pnl),
      pnl: BigInt(v.pnl),
      hedgerOut: BigInt(v.hedger_out),
      vaultOut: BigInt(v.vault_out),
    });
  });

  it("fee vectors", () => {
    for (const v of vectors.fee) {
      expect(fee(BigInt(v.notional), BigInt(v.strike), v.fee_bps)).toBe(BigInt(v.fee));
    }
  });

  it("mean price vectors", () => {
    for (const v of vectors.mean_price) {
      expect(meanPrice(v.prices.map(BigInt))).toBe(BigInt(v.mean));
    }
  });
});
