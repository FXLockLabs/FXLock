import { useState } from "react";
import { api, ApiError, type Account, type Market, type Position, type QuoteResponse, type Side } from "../api";
import { PayoffChart } from "../charts/PayoffChart";
import { amount, countdown, dateTime, explain, price } from "../format";
import { useNow, usePoll } from "../hooks";
import { signAndSubmit } from "../wallet";
import { MarketCard } from "./MarketCard";
import { PositionCards } from "./PositionCards";
import { Button, Card, Segmented, Sk, type Toast } from "./ui";

const TENORS = [
  { value: 900, label: "15m" },
  { value: 3_600, label: "1h" },
  { value: 86_400, label: "1d" },
  { value: 7 * 86_400, label: "7d" },
  { value: 30 * 86_400, label: "30d" },
];
const CAPS = [500, 1_000, 1_500, 2_000];
const PRESETS = ["10000", "50000", "100000", "250000"];

export function HedgePanel(props: {
  address: string | null;
  account: Account | null;
  market: Market | null;
  reloadAccount: () => void;
  notify: (t: Toast) => void;
  connect: () => void;
}) {
  const { address, account, market, reloadAccount, notify, connect } = props;
  const now = useNow();
  const [side, setSide] = useState<Side>("BuyEUR");
  const [notional, setNotional] = useState("100000");
  const [tenor, setTenor] = useState(900);
  const [cap, setCap] = useState(1_000);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [busy, setBusy] = useState<"quote" | "open" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const mine = usePoll(address ? () => api.positions(address) : null, 10_000, [address]);
  // Positions this tab just opened. The indexer picks up the `opened` event 10-30 s later, so
  // show them right away from the submitted quote until the server list includes them.
  const [pending, setPending] = useState<Position[]>([]);
  const rows =
    mine.data === null && pending.length === 0
      ? null
      : [
          ...pending.filter((p) => p.hedger === address && !mine.data?.some((s) => s.id === p.id)),
          ...(mine.data ?? []),
        ];

  const validNotional = /^\d+(\.\d{1,7})?$/.test(notional) && Number(notional) > 0;
  const expiresIn = quote ? quote.quote.quote_expiry - now : 0;
  const ttl = 120;
  const totalIn = quote ? BigInt(quote.collateral) + BigInt(quote.fee) : 0n;
  const enoughUsdc = account && quote ? BigInt(account.usdc) >= totalIn : false;
  // Rough collateral preview before quoting, from the live spot.
  const spot = market ? BigInt(market.spot.price) : null;
  const previewCollateral =
    spot && validNotional ? (Number(notional) * (Number(spot) / 1e14) * cap) / 10_000 : null;

  const reset = () => setQuote(null);

  async function getQuote() {
    if (!address) return connect();
    setBusy("quote");
    setFormError(null);
    try {
      setQuote(await api.quote({ hedger: address, side, notional, tenor: String(tenor), cap_bps: String(cap) }));
    } catch (e) {
      setFormError(explain((e as ApiError).code, (e as Error).message));
    } finally {
      setBusy(null);
    }
  }

  async function open() {
    if (!address || !quote) return;
    setBusy("open");
    try {
      const { xdr } = await api.txOpen(quote);
      const r = await signAndSubmit(xdr, address);
      notify({
        kind: "ok",
        title: `Position #${r.value} opened`,
        detail: `Rate locked at ${price(quote.quote.strike)} USD/EUR until ${dateTime(quote.quote.maturity)}.`,
        hash: r.hash,
      });
      const q = quote.quote;
      setPending((ps) => [
        {
          id: Number(r.value),
          hedger: q.hedger,
          side: q.side,
          notional: q.notional,
          strike: q.strike,
          cap_bps: q.cap_bps,
          maturity: q.maturity,
          collateral: quote.collateral,
          fee: quote.fee,
          status: "OPEN",
          hold: false,
          open_tx: r.hash,
          settle_tx: null,
          refund_tx: null,
          settle_price: null,
          pnl: null,
          hedger_out: null,
          vault_out: null,
        },
        ...ps,
      ]);
      setQuote(null);
      reloadAccount();
      // Catch the indexer as soon as it has the event instead of waiting for the next 10 s poll.
      for (const ms of [0, 4_000, 8_000, 15_000, 25_000]) setTimeout(() => void mine.reload(), ms);
    } catch (e) {
      notify({ kind: "error", title: "Could not open position", detail: explain((e as ApiError).code, (e as Error).message) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">On-chain FX forwards · Stellar Testnet</span>
          <h1>
            Lock tomorrow's <span className="grad">EUR/USD</span> rate today.
          </h1>
          <p>
            Both you and the liquidity vault post collateral in a Soroban contract. At maturity it reads the Reflector
            oracle and settles the difference in USDC. Your maximum loss is capped and known upfront: no margin calls,
            no liquidations.
          </p>
          <ul className="hero-points">
            <li>
              <b>Capped</b> ±5–20%
            </li>
            <li>
              <b>Cash-settled</b> in USDC
            </li>
            <li>
              <b>Permissionless</b> settlement
            </li>
          </ul>
        </div>
        <MarketCard market={market} />
      </section>

      <div className="grid-2">
        <Card title="Lock a rate">
          <div className="form">
            <span className="field-label">I will…</span>
            <Segmented
              value={side}
              onChange={(v) => {
                setSide(v);
                reset();
              }}
              options={[
                { value: "BuyEUR", label: "Pay EUR later" },
                { value: "SellEUR", label: "Receive EUR later" },
              ]}
            />
            <p className="help">
              {side === "BuyEUR"
                ? "Protects you if EUR gets more expensive before you pay."
                : "Protects you if EUR gets cheaper before you receive it."}
            </p>

            <label htmlFor="notional">Amount</label>
            <div className="amount-input">
              <span className="prefix">€</span>
              <input
                id="notional"
                inputMode="decimal"
                value={notional}
                onChange={(e) => {
                  setNotional(e.target.value.replaceAll(",", ""));
                  reset();
                }}
              />
              <span className="suffix">EUR</span>
            </div>
            <div className="chips">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`chip ${p === notional ? "active" : ""}`}
                  onClick={() => {
                    setNotional(p);
                    reset();
                  }}
                >
                  €{Number(p).toLocaleString("en-US")}
                </button>
              ))}
            </div>

            <span className="field-label">Maturity</span>
            <Segmented
              value={tenor}
              onChange={(v) => {
                setTenor(v);
                reset();
              }}
              options={TENORS}
            />

            <span className="field-label">Protection cap</span>
            <Segmented
              value={cap}
              onChange={(v) => {
                setCap(v);
                reset();
              }}
              options={CAPS.map((c) => ({ value: c, label: `±${c / 100}%` }))}
            />
            {previewCollateral !== null && (
              <p className="help">
                ≈ <b className="mono">{previewCollateral.toLocaleString("en-US", { maximumFractionDigits: 0 })} USDC</b>{" "}
                margin instead of €{Number(notional).toLocaleString("en-US")}.
              </p>
            )}

            {formError && <p className="error">{formError}</p>}
            <Button onClick={getQuote} busy={busy === "quote"} disabled={!validNotional}>
              {address ? (quote ? "Refresh quote" : "Get quote") : "Connect Freighter"}
            </Button>
          </div>
        </Card>

        <Card
          title="Your quote"
          aside={
            quote && (
              <span className={`timer ${expiresIn > 0 ? "" : "expired"}`}>
                <svg viewBox="0 0 20 20" aria-hidden>
                  <circle cx="10" cy="10" r="8" className="timer-track" />
                  <circle
                    cx="10"
                    cy="10"
                    r="8"
                    className="timer-value"
                    strokeDasharray={`${(Math.max(expiresIn, 0) / ttl) * 50.3} 50.3`}
                    transform="rotate(-90 10 10)"
                  />
                </svg>
                {expiresIn > 0 ? countdown(expiresIn) : "expired"}
              </span>
            )
          }
        >
          {!quote ? (
            <div className="quote-empty">
              {spot ? (
              <PayoffChart
                  side={side}
                  notional={validNotional ? BigInt(Math.round(Number(notional) * 1e7)) : 1_000_000_000_000n}
                  strike={spot}
                  capBps={cap}
                  spot={spot}
                />
              ) : (
                <Sk w="100%" h={230} r={12} />
              )}
              <p className="muted">
                Preview at today's rate. Request a quote to get a signed strike that you can lock for 2 minutes.
              </p>
              <ol className="how">
                <li>
                  <b>Quote</b>
                  <span>The service signs a strike: oracle spot plus a small spread.</span>
                </li>
                <li>
                  <b>Lock</b>
                  <span>You and the vault each lock the capped collateral in the contract.</span>
                </li>
                <li>
                  <b>Settle</b>
                  <span>At maturity a keeper settles from 6 oracle ticks; you receive collateral ± P&amp;L.</span>
                </li>
              </ol>
            </div>
          ) : (
            <>
              <div className="quote-head">
                <div>
                  <small>Locked rate</small>
                  <b className="mono big">{price(quote.quote.strike)}</b>
                  <span className="muted">spot {price(quote.spot.price)}</span>
                </div>
                <div>
                  <small>Matures</small>
                  <b>{dateTime(quote.quote.maturity)}</b>
                </div>
                <div>
                  <small>You lock</small>
                  <b className="mono">{amount(quote.collateral)}</b>
                  <span className="muted">+ fee {amount(quote.fee)}</span>
                </div>
              </div>
              <PayoffChart
                side={quote.quote.side}
                notional={BigInt(quote.quote.notional)}
                strike={BigInt(quote.quote.strike)}
                capBps={quote.quote.cap_bps}
                spot={BigInt(quote.spot.price)}
              />
              <div className="actions">
                <Button onClick={open} busy={busy === "open"} disabled={expiresIn <= 0 || !enoughUsdc}>
                  Lock rate · {amount(totalIn)} USDC
                </Button>
                {expiresIn <= 0 && (
                  <Button variant="ghost" onClick={getQuote}>
                    Refresh quote
                  </Button>
                )}
                {account && !enoughUsdc && expiresIn > 0 && (
                  <span className="error">Not enough USDC (you have {amount(account.usdc)}).</span>
                )}
              </div>
            </>
          )}
        </Card>
      </div>

      <Card title="My positions" aside={rows && rows.length > 0 && <span className="muted">{rows.length}</span>}>
        {address ? (
          <PositionCards rows={rows} now={now} spot={spot} />
        ) : (
          <p className="muted empty">Connect Freighter to see your positions.</p>
        )}
      </Card>
    </>
  );
}
