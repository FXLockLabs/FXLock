import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { parseEvent } from "../src/indexer/events";
import { hedger, openedEvent, settledEvent } from "./fixtures";

const sym = (s: string) => xdr.ScVal.scvSymbol(s);

describe("parseEvent", () => {
  it("decodes opened", () => {
    expect(parseEvent(openedEvent(3))).toEqual({
      kind: "opened",
      id: 3,
      hedger,
      side: "SellEUR",
      notional: 1_000_000_000_000n,
      strike: 110_000_000_000_000n,
      capBps: 1000,
      maturity: 1_800_000_300,
      collateral: 110_000_000_000n,
      fee: 1_100_000n,
      tx: "tx-open",
    });
  });

  it("decodes settled", () => {
    expect(parseEvent(settledEvent(3))).toMatchObject({
      kind: "settled",
      id: 3,
      settlementPrice: 115_000_000_000_000n,
      ticks: 6,
      pnl: -50_000_000_000n,
      hedgerOut: 60_000_000_000n,
      vaultOut: 160_000_000_000n,
    });
  });

  it("ignores untracked events", () => {
    const e = { ...openedEvent(1), topic: [sym("lp_deposit")] };
    expect(parseEvent(e)).toBeUndefined();
  });
});
