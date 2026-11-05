export const UNIT = 10_000_000n;
export const PRICE_SCALE = 10n ** 14n;

/** 7-decimal integer string -> "1,234.56" */
export function amount(v: string | bigint, digits = 2): string {
  const n = BigInt(v);
  const neg = n < 0n;
  const a = neg ? -n : n;
  const whole = (a / UNIT).toLocaleString("en-US");
  const frac = (a % UNIT).toString().padStart(7, "0").slice(0, digits);
  return `${neg ? "−" : ""}${whole}${digits ? `.${frac}` : ""}`;
}

/** 14-decimal price -> "1.123456" */
export function price(v: string | bigint, digits = 5): string {
  return (Number(BigInt(v)) / 1e14).toFixed(digits);
}

export function signed(v: string | bigint): string {
  const n = BigInt(v);
  return `${n > 0n ? "+" : ""}${amount(n)}`;
}

export function shortAddr(a: string): string {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

export function shortHash(h: string): string {
  return `${h.slice(0, 8)}…`;
}

export function dateTime(ts: number): string {
  return new Date(ts * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function countdown(seconds: number): string {
  if (seconds <= 0) return "now";
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  const s = seconds % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s.toString().padStart(2, "0")}s`;
  return `${s}s`;
}

/** Decimal string -> 7-decimal bigint, or null if invalid. */
export function parseAmount(s: string): bigint | null {
  if (!/^\d+(\.\d{0,7})?$/.test(s.trim())) return null;
  const [w, f = ""] = s.trim().split(".");
  return BigInt(w) * UNIT + BigInt(f.padEnd(7, "0"));
}

const ERRORS: Record<string, string> = {
  InsufficientFreeLiquidity: "Not enough free liquidity: part of the vault is locked as collateral for open positions.",
  ExposureLimit: "This trade would push the vault's net EUR exposure over its limit.",
  FeedExpiresBeforeMaturity: "The oracle feed expires before this maturity (plus the 12h grace period).",
  TenorTooLong: "Maturity is further out than the maximum tenor.",
  CapTooHigh: "Cap is above the maximum allowed.",
  NotionalTooLarge: "Notional is above the maximum allowed.",
  QuoteExpired: "The quote expired. Request a new one.",
  QuoteUsed: "This quote was already used.",
  InsufficientShares: "You do not own that many shares.",
  Paused: "Opening new positions is paused.",
  InvalidSignature: "The quote signature is invalid.",
  TooEarly: "The position has not matured yet.",
};

export function explain(code?: string, fallback?: string): string {
  return (code && ERRORS[code]) || fallback || code || "Something went wrong";
}
