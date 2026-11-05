// Public entry point of the FXLock TS SDK.

/** Decimals used by USDC amounts and EUR notional. */
export const AMOUNT_DECIMALS = 7;

/** Decimals used by strike and oracle prices (Reflector FX). */
export const PRICE_DECIMALS = 14;

/** Oracle tick resolution in seconds. */
export const TICK_SECONDS = 300;

export * from "./math.js";
export * from "./quote.js";
export * from "./errors.js";
export * from "./tx.js";
