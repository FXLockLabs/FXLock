import { useMemo, useState } from "react";
import { api, ApiError, type Account, type QuoteResponse, type Side } from "../api";
import { amount, countdown, dateTime, explain, price, signed } from "../format";
import { useNow, usePoll } from "../hooks";
import { payoff } from "../payoff";
import { signAndSubmit } from "../wallet";
import { PositionsTable } from "./PositionsTable";
import { Button, Card, Segmented, Stat, type Toast } from "./ui";

const TENORS = [
  { value: 900, label: "15 min" },
  { value: 3_600, label: "1 hour" },
  { value: 86_400, label: "1 day" },
  { value: 7 * 86_400, label: "7 days" },
  { value: 30 * 86_400, label: "30 days" },
];
const CAPS = [500, 1_000, 1_500, 2_000];

export function HedgePanel(props: {
  address: string | null;
  account: Account | null;
  reloadAccount: () => void;
  notify: (t: Toast) => void;
}) {
  const { address, account, reloadAccount, notify } = props;
  const now = useNow();
  const [side, setSide] = useState<Side>("BuyEUR");
  const [notional, setNotional] = useState("100000");
  const [tenor, setTenor] = useState(900);
  const [cap, setCap] = useState(1_000);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [busy, setBusy] = useState<"quote" | "open" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const mine = usePoll(address ? () => api.positions(address) : null, 10_000, [address]);

  const validNotional = /^\d+(\.\d{1,7})?$/.test(notional) && Number(notional) > 0;
  const expiresIn = quote ? quote.quote.quote_expiry - now : 0;
  const totalIn = quote ? BigInt(quote.collateral) + BigInt(quote.fee) : 0n;
  const enoughUsdc = account && quote ? BigInt(account.usdc) >= totalIn : false;

  async function getQuote() {
    if (!address) return;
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
      setQuote(null);
      mine.reload();
      reloadAccount();
    } catch (e) {
      notify({ kind: "error", title: "Could not open position", detail: explain((e as ApiError).code, (e as Error).message) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid-2">
      <Card title="Lock a EUR/USD rate">
        <div className="form">
          <label>I will…</label>
          <Segmented
            value={side}
            onChange={(v) => {
              setSide(v);
              setQuote(null);
            }}
            options={[
              { value: "BuyEUR", label: "Pay EUR later" },
              { value: "SellEUR", label: "Receive EUR later" },
            ]}
          />
          <p className="help">
            {side === "BuyEUR"
              ? "You gain if EUR gets more expensive, offsetting the higher cost of your EUR payment."
              : "You gain if EUR gets cheaper, offsetting the lower value of the EUR you receive."}
          </p>

          <label htmlFor="notional">Amount (EUR)</label>
          <input
            id="notional"
            inputMode="decimal"
            value={notional}
            onChange={(e) => {
              setNotional(e.target.value.replace(/,/g, ""));
              setQuote(null);
            }}
          />

          <label>Maturity</label>
          <Segmented
            value={tenor}
            onChange={(v) => {
              setTenor(v);
              setQuote(null);
            }}
            options={TENORS}
          />

          <label>Protection cap (max gain or loss)</label>
          <Segmented
            value={cap}
            onChange={(v) => {
              setCap(v);
              setQuote(null);
            }}
            options={CAPS.map((c) => ({ value: c, label: `±${c / 100}%` }))}
          />

          {formError && <p className="error">{formError}</p>}
          <Button onClick={getQuote} busy={busy === "quote"} disabled={!address || !validNotional}>
            {address ? "Get quote" : "Connect Freighter to get a quote"}
          </Button>
        </div>
      </Card>

      <Card
        title="Quote"
        aside={
          quote && (
            <span className={`pill ${expiresIn > 0 ? "pill-open" : "pill-refunded"}`}>
              {expiresIn > 0 ? `valid ${countdown(expiresIn)}` : "expired"}
            </span>
          )
        }
      >
        {!quote ? (
          <p className="muted empty">
            Choose an amount, maturity and cap, then request a signed quote. Both you and the liquidity vault lock
            collateral; the contract settles the difference in USDC at maturity using the Reflector FX oracle.
          </p>
        ) : (
          <QuoteView quote={quote} side={side} />
        )}
        {quote && (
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
        )}
      </Card>

      <div className="span-2">
        <Card title="My positions">
          {address ? (
            <PositionsTable rows={mine.data} now={now} empty="No positions yet." />
          ) : (
            <p className="muted empty">Connect Freighter to see your positions.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function QuoteView({ quote, side }: { quote: QuoteResponse; side: Side }) {
  const q = quote.quote;
  const strike = BigInt(q.strike);
  const notional = BigInt(q.notional);
  const scenarios = useMemo(() => {
    const capFrac = q.cap_bps / 10_000;
    return [-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((k) => {
      const move = k * capFrac;
      const s = BigInt(Math.round(Number(strike) * (1 + move)));
      return { move, settle: s, ...payoff(side, notional, strike, q.cap_bps, s) };
    });
  }, [q.cap_bps, strike, notional, side]);

  return (
    <>
      <div className="stats">
        <Stat label="Locked rate" value={`${price(q.strike)}`} hint={`spot ${price(quote.spot.price)}`} />
        <Stat label="Matures" value={dateTime(q.maturity)} />
        <Stat label="Your collateral" value={`${amount(quote.collateral)}`} hint="USDC, returned ± P&L" />
        <Stat label="Fee" value={`${amount(quote.fee)}`} hint="USDC, paid to LPs" />
      </div>
      <table className="scenarios">
        <thead>
          <tr>
            <th>EUR at maturity</th>
            <th>Your P&L</th>
            <th>You receive</th>
          </tr>
        </thead>
        <tbody>
          {scenarios.map((s) => (
            <tr key={s.move} className={s.move === 0 ? "strike-row" : ""}>
              <td>
                {price(s.settle, 4)} <span className="muted">({s.move >= 0 ? "+" : ""}{(s.move * 100).toFixed(1)}%)</span>
              </td>
              <td className={s.pnl > 0n ? "pos" : s.pnl < 0n ? "neg" : ""}>
                {signed(s.pnl)}
                {s.capped && <span className="muted"> · capped</span>}
              </td>
              <td>{amount(s.hedgerOut)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="help">
        Cash-settled: you never deposit the {amount(notional, 0)} EUR, only the margin. Settlement price is the
        mean of up to 6 Reflector ticks ending at maturity.
      </p>
    </>
  );
}
