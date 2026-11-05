import { describe, expect, it } from "vitest";
import { AMOUNT_DECIMALS, PRICE_DECIMALS, TICK_SECONDS } from "../src/index.js";

describe("sdk constants", () => {
  it("match the on-chain units", () => {
    expect(AMOUNT_DECIMALS).toBe(7);
    expect(PRICE_DECIMALS).toBe(14);
    expect(TICK_SECONDS).toBe(300);
  });
});
