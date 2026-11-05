// Display-only mirror of contracts/forward/src/math.rs (the contract is the
// source of truth). Used to preview the capped payoff for a quote.

import type { Side } from "./api";
import { PRICE_SCALE } from "./format";

export function collateral(notional: bigint, strike: bigint, capBps: number): bigint {
  const num = notional * strike * BigInt(capBps);
  const den = PRICE_SCALE * 10_000n;
  return (num + den - 1n) / den;
}

export interface Payoff {
  collateral: bigint;
  pnl: bigint;
  hedgerOut: bigint;
  vaultOut: bigint;
  capped: boolean;
}

export function payoff(side: Side, notional: bigint, strike: bigint, capBps: number, settle: bigint): Payoff {
  const c = collateral(notional, strike, capBps);
  const diff = side === "BuyEUR" ? settle - strike : strike - settle;
  const raw = (diff * notional) / PRICE_SCALE;
  const pnl = raw > c ? c : raw < -c ? -c : raw;
  const hedgerOut = c + pnl;
  return { collateral: c, pnl, hedgerOut, vaultOut: 2n * c - hedgerOut, capped: pnl !== raw };
}
