// Contract error codes (contracts/forward/src/errors.rs). Never renumber.

export const CONTRACT_ERRORS: Record<number, string> = {
  1: "NotInitialized",
  2: "Paused",
  3: "Unauthorized",
  4: "InvalidSignature",
  5: "QuoteExpired",
  6: "QuoteUsed",
  7: "WrongContract",
  8: "InvalidMaturity",
  9: "FeedExpiresBeforeMaturity",
  10: "TenorTooLong",
  11: "CapTooHigh",
  12: "NotionalTooLarge",
  13: "ExposureLimit",
  14: "InsufficientFreeLiquidity",
  15: "PositionNotFound",
  16: "InvalidStatus",
  17: "TooEarly",
  18: "InsufficientTicks",
  19: "GraceNotElapsed",
  20: "PriceAvailable",
  21: "InvalidConfig",
  22: "InvalidAmount",
  23: "InsufficientShares",
  24: "MathOverflow",
  25: "InvalidQuote",
};

export interface DecodedError {
  /** "Contract", "Crypto", "Auth", ... (soroban ScErrorType without the prefix). */
  type: string;
  /** Contract error code, or the host error code name. */
  code: number | string;
  /** Human name: contract error name, or `${type}:${code}`. */
  name: string;
}

/**
 * Decodes the first `Error(Type, code)` in a host error string (simulation
 * error or diagnostic dump). A bad quote signature traps the host with
 * `Error(Crypto, InvalidInput)`; it is mapped to `InvalidSignature`.
 */
export function decodeErrorText(text: string): DecodedError | undefined {
  const m = /Error\((\w+), #?(\w+)\)/.exec(text);
  if (!m) return undefined;
  return fromParts(m[1], m[2]);
}

export function fromParts(type: string, rawCode: string | number): DecodedError {
  if (type === "Contract") {
    const code = Number(rawCode);
    return { type, code, name: CONTRACT_ERRORS[code] ?? `Contract#${code}` };
  }
  if (type === "Crypto" && String(rawCode) === "InvalidInput") {
    return { type, code: rawCode, name: "InvalidSignature" };
  }
  return { type, code: rawCode, name: `${type}:${rawCode}` };
}
