import { describe, expect, it } from "vitest";
import raw from "../../../packages/test-vectors/vectors/math.json";
import { payoff } from "./payoff";

describe("display payoff mirrors math.rs", () => {
  it.each(raw.payoff.map((v) => [v.name, v] as const))("%s", (_n, v) => {
    const p = payoff(v.side as "BuyEUR", BigInt(v.notional), BigInt(v.strike), v.cap_bps, BigInt(v.settle_price));
    expect([p.collateral, p.pnl, p.hedgerOut, p.vaultOut]).toEqual(
      [v.collateral, v.pnl, v.hedger_out, v.vault_out].map(BigInt),
    );
  });
});
