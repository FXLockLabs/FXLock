import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { RawEvent } from "../src/indexer/events";
import type { PositionRow } from "../src/db/positions.repo";

export function row(over: Partial<PositionRow>): PositionRow {
  return {
    id: 1,
    hedger: "GDBMBGIMX3P4IIKVRNODEQVZXG22IV7IRARSRLVUHJKHLYIKNVZHMWG6",
    side: "BuyEUR",
    notional: "1000000000000",
    strike: "110000000000000",
    cap_bps: 1000,
    maturity: 1_000_000,
    collateral: "110000000000",
    fee: "0",
    status: "OPEN",
    hold: false,
    open_tx: "aa",
    settle_tx: null,
    refund_tx: null,
    settle_price: null,
    pnl: null,
    hedger_out: null,
    vault_out: null,
    ...over,
  };
}

export const hedger = Keypair.random().publicKey();
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const u64 = (n: number) => nativeToScVal(BigInt(n), { type: "u64" });
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });

function map(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  return xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((k) => new xdr.ScMapEntry({ key: sym(k), val: fields[k] })),
  );
}

export function openedEvent(id: number, tx = "tx-open"): RawEvent {
  return {
    id: `e-${id}-open`,
    ledger: 1,
    txHash: tx,
    topic: [sym("opened"), u64(id), new Address(hedger).toScVal()],
    value: map({
      side: xdr.ScVal.scvVec([sym("SellEUR")]),
      notional: i128(1_000_000_000_000n),
      strike: i128(110_000_000_000_000n),
      cap_bps: xdr.ScVal.scvU32(1000),
      maturity: u64(1_800_000_300),
      collateral: i128(110_000_000_000n),
      fee: i128(1_100_000n),
      quote_hash: xdr.ScVal.scvBytes(Buffer.alloc(32)),
    }),
  };
}

export function settledEvent(id: number, tx = "tx-settle"): RawEvent {
  return {
    id: `e-${id}-settle`,
    ledger: 2,
    txHash: tx,
    topic: [sym("settled"), u64(id), new Address(hedger).toScVal()],
    value: map({
      settlement_price: i128(115_000_000_000_000n),
      ticks: xdr.ScVal.scvU32(6),
      pnl: i128(-50_000_000_000n),
      hedger_out: i128(60_000_000_000n),
      vault_out: i128(160_000_000_000n),
    }),
  };
}

