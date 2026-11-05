import { scValToNative, xdr } from "@stellar/stellar-sdk";

/** Minimal shape of an RPC contract event needed by the indexer. */
export interface RawEvent {
  id: string;
  ledger: number;
  txHash: string;
  topic: xdr.ScVal[];
  value: xdr.ScVal;
}

export type ParsedEvent =
  | {
      kind: "opened";
      id: number;
      hedger: string;
      side: string;
      notional: bigint;
      strike: bigint;
      capBps: number;
      maturity: number;
      collateral: bigint;
      fee: bigint;
      tx: string;
    }
  | {
      kind: "settled";
      id: number;
      settlementPrice: bigint;
      ticks: number;
      pnl: bigint;
      hedgerOut: bigint;
      vaultOut: bigint;
      tx: string;
    }
  | { kind: "refunded"; id: number; collateral: bigint; tx: string };

/** Unit-variant enums decode as `["BuyEUR"]`. */
function enumTag(v: unknown): string {
  return Array.isArray(v) ? String(v[0]) : String(v);
}

/**
 * Decodes a forward-contract event. Topic layout (see events.rs):
 * `[name, id, hedger]`, data is a map of the remaining fields.
 * Returns undefined for events the indexer does not track.
 */
export function parseEvent(e: RawEvent): ParsedEvent | undefined {
  if (e.topic.length === 0) return undefined;
  const name = scValToNative(e.topic[0]) as string;
  if (name !== "opened" && name !== "settled" && name !== "refunded") return undefined;
  const id = Number(scValToNative(e.topic[1]) as bigint);
  const d = scValToNative(e.value) as Record<string, unknown>;
  const big = (k: string) => BigInt(d[k] as bigint);
  switch (name) {
    case "opened":
      return {
        kind: "opened",
        id,
        hedger: scValToNative(e.topic[2]) as string,
        side: enumTag(d.side),
        notional: big("notional"),
        strike: big("strike"),
        capBps: Number(d.cap_bps),
        maturity: Number(d.maturity),
        collateral: big("collateral"),
        fee: big("fee"),
        tx: e.txHash,
      };
    case "settled":
      return {
        kind: "settled",
        id,
        settlementPrice: big("settlement_price"),
        ticks: Number(d.ticks),
        pnl: big("pnl"),
        hedgerOut: big("hedger_out"),
        vaultOut: big("vault_out"),
        tx: e.txHash,
      };
    case "refunded":
      return { kind: "refunded", id, collateral: big("collateral"), tx: e.txHash };
  }
}
