// TypeScript port of contracts/forward/src/math.rs. Keep the two files in
// lockstep: both are checked against packages/test-vectors/vectors/math.json.
//
// Units: USDC and EUR notional use 7 decimals, prices use 14 decimals,
// basis points use 10_000 = 100%. All amounts are bigint.
//
// Rounding: collateral and fee round up, raw P&L rounds toward zero,
// mean price rounds down, vault_out is derived by subtraction.

export const PRICE_SCALE = 10n ** 14n;
export const BPS_SCALE = 10_000n;
export const MAX_NOTIONAL = 10n ** 17n;
export const MAX_PRICE = 10n ** 17n;
export const MAX_BPS = 10_000;

export type Side = "BuyEUR" | "SellEUR";

export interface Payoff {
  collateral: bigint;
  rawPnl: bigint;
  pnl: bigint;
  hedgerOut: bigint;
  vaultOut: bigint;
}

export class MathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MathError";
  }
}

function checkNotional(notional: bigint): void {
  if (notional <= 0n || notional > MAX_NOTIONAL) {
    throw new MathError(`notional out of range: ${notional}`);
  }
}

function checkPrice(price: bigint): void {
  if (price <= 0n || price > MAX_PRICE) {
    throw new MathError(`price out of range: ${price}`);
  }
}

function checkBps(bps: number, min: number): void {
  if (!Number.isInteger(bps) || bps < min || bps > MAX_BPS) {
    throw new MathError(`bps out of range: ${bps}`);
  }
}

function usdBpsCeil(notional: bigint, price: bigint, bps: number): bigint {
  checkNotional(notional);
  checkPrice(price);
  const num = notional * price * BigInt(bps);
  const den = PRICE_SCALE * BPS_SCALE;
  return (num + den - 1n) / den;
}

/** Collateral each side locks: ceil(notional * strike * cap_bps / 1e18). */
export function collateral(notional: bigint, strike: bigint, capBps: number): bigint {
  checkBps(capBps, 1);
  return usdBpsCeil(notional, strike, capBps);
}

/** Quote fee: ceil(notional * strike * fee_bps / 1e18). fee_bps may be 0. */
export function fee(notional: bigint, strike: bigint, feeBps: number): bigint {
  checkBps(feeBps, 0);
  return usdBpsCeil(notional, strike, feeBps);
}

/** Uncapped hedger P&L, rounded toward zero (bigint division truncates). */
export function rawPnl(side: Side, notional: bigint, strike: bigint, settle: bigint): bigint {
  checkNotional(notional);
  checkPrice(strike);
  checkPrice(settle);
  const diff = side === "BuyEUR" ? settle - strike : strike - settle;
  return (diff * notional) / PRICE_SCALE;
}

/** Full settlement breakdown; hedgerOut + vaultOut === 2 * collateral. */
export function payoff(
  side: Side,
  notional: bigint,
  strike: bigint,
  capBps: number,
  settle: bigint,
): Payoff {
  const c = collateral(notional, strike, capBps);
  const raw = rawPnl(side, notional, strike, settle);
  const pnl = raw > c ? c : raw < -c ? -c : raw;
  const hedgerOut = c + pnl;
  const vaultOut = 2n * c - hedgerOut;
  return { collateral: c, rawPnl: raw, pnl, hedgerOut, vaultOut };
}

/** Arithmetic mean of positive prices, rounded down. */
export function meanPrice(prices: readonly bigint[]): bigint {
  if (prices.length === 0) throw new MathError("no prices");
  const sum = prices.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) throw new MathError("non-positive price sum");
  return sum / BigInt(prices.length);
}
