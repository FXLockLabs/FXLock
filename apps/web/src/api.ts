import { config } from "./config";

export type Side = "BuyEUR" | "SellEUR";

export interface QuoteJson {
  contract: string;
  hedger: string;
  side: Side;
  notional: string;
  strike: string;
  cap_bps: number;
  maturity: number;
  fee: string;
  quote_expiry: number;
  nonce: number;
}

export interface QuoteResponse {
  quote: QuoteJson;
  quote_hash: string;
  sig: string;
  collateral: string;
  fee: string;
  spot: { price: string; timestamp: number };
}

export interface Account {
  address: string;
  funded: boolean;
  xlm: string;
  usdc: string;
  trustline: boolean;
  shares: string;
  share_value: string;
}

export interface Position {
  id: number;
  hedger: string;
  side: Side;
  notional: string;
  strike: string;
  cap_bps: number;
  maturity: number;
  collateral: string;
  fee: string;
  status: "OPEN" | "SETTLED" | "REFUNDED";
  hold: boolean;
  open_tx: string | null;
  settle_tx: string | null;
  refund_tx: string | null;
  settle_price: string | null;
  pnl: string | null;
  hedger_out: string | null;
  vault_out: string | null;
}

export interface VaultInfo {
  contract: string;
  vault: { total_assets: string; total_shares: string; locked: string };
  exposure: string;
  config: {
    max_cap_bps: number;
    max_notional: string;
    max_net_exposure: string;
    max_tenor: string;
    min_ticks: number;
    grace: string;
    paused: boolean;
  };
}

export interface MarketPoint {
  t: number;
  price: string;
}

export interface Market {
  pair: "EUR/USD";
  spot: MarketPoint;
  history: MarketPoint[];
  feed_expires: number | null;
  resolution: number;
}

export interface TxResult {
  hash: string;
  status: "SUCCESS" | "FAILED";
  value?: unknown;
  error?: { name: string };
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${config.apiUrl}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(body.message ?? r.statusText, body.error);
  return body as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  account: (a: string) => call<Account>(`/account/${a}`),
  vault: () => call<VaultInfo>("/vault"),
  market: () => call<Market>("/market"),
  positions: (hedger?: string) => call<Position[]>(`/positions${hedger ? `?hedger=${hedger}` : ""}`),
  quote: (p: Record<string, string>) => call<QuoteResponse>(`/quote?${new URLSearchParams(p)}`),
  txOpen: (q: QuoteResponse) => post<{ xdr: string }>("/tx/open", { quote: q.quote, sig: q.sig }),
  txDeposit: (lp: string, amount: string) => post<{ xdr: string }>("/tx/lp-deposit", { lp, amount }),
  txWithdraw: (lp: string, shares: string) => post<{ xdr: string }>("/tx/lp-withdraw", { lp, shares }),
  txTrustline: (account: string) => post<{ xdr: string }>("/tx/trustline", { account }),
  submit: (xdr: string) => post<TxResult>("/tx/submit", { xdr }),
  faucetXlm: (address: string) => post<{ funded: boolean }>("/faucet/xlm", { address }),
  faucetUsdc: (address: string) => post<{ tx: string; amount: string }>("/faucet/usdc", { address }),
};
