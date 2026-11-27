import { useEffect, useRef, type ReactNode } from "react";
import type { Position } from "../api";
import { PayoffChart } from "../charts/PayoffChart";
import { accountUrl } from "../config";
import { amount, countdown, dateTime, price, shortAddr, signed } from "../format";
import { payoff } from "../payoff";
import { StatusPill, TxLink } from "./ui";

/** Contract grace period (config.grace): refund opens this long after maturity if no price. */
const GRACE_SEC = 43_200;

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="pd-row">
      <dt>{label}</dt>
      <dd>
        <span className="pd-val">{children}</span>
        {hint && <small>{hint}</small>}
      </dd>
    </div>
  );
}

function Pnl({ v }: { v: bigint }) {
  return (
    <span className={`pnl ${v > 0n ? "up" : v < 0n ? "down" : ""}`}>
      {v > 0n ? "▲" : v < 0n ? "▼" : "■"} {signed(v)} USDC
    </span>
  );
}

/** Full detail of one position in a modal dialog. */
export function PositionDetail(props: { position: Position; now: number; spot: bigint | null; onClose: () => void }) {
  const { position: p, now, spot, onClose } = props;
  const ref = useRef<HTMLDialogElement>(null);

  // Open as a modal on mount. No close() in cleanup: it would fire `close` -> onClose while
  // unmounting (and immediately close the dialog under StrictMode's double effect run).
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const notional = BigInt(p.notional);
  const strike = BigInt(p.strike);
  const c = BigInt(p.collateral);
  const fee = BigInt(p.fee);
  const buy = p.side === "BuyEUR";
  const capPct = p.cap_bps / 100;
  const left = p.maturity - now;
  const settle = p.settle_price ? BigInt(p.settle_price) : null;
  const estimate = p.status === "OPEN" && spot ? payoff(p.side, notional, strike, p.cap_bps, spot) : null;
  const marker = settle ?? (p.status === "OPEN" ? spot ?? undefined : undefined);

  return (
    <dialog
      ref={ref}
      className="pd"
      aria-labelledby="pd-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close(); // backdrop click
      }}
    >
      <div className="pd-body">
        <header className="pd-head">
          <span className={`side ${buy ? "buy" : "sell"}`}>{buy ? "Pay EUR" : "Receive EUR"}</span>
          <h2 id="pd-title">
            Position <span className="mono">#{p.id}</span>
          </h2>
          <StatusPill status={p.status} hold={p.hold} />
          <button type="button" className="pd-close" onClick={() => ref.current?.close()} aria-label="Close">
            ✕
          </button>
        </header>

        <p className="pd-lead">
          {buy
            ? "Protects a future EUR payment: you gain if EUR/USD settles above the locked rate and lose if it settles below."
            : "Protects a future EUR receipt: you gain if EUR/USD settles below the locked rate and lose if it settles above."}{" "}
          Gains and losses are capped at the collateral each side locked.
        </p>

        <div className="pd-grid">
          <section>
            <h3>Terms</h3>
            <dl>
              <Row label="Notional">
                <b className="mono">€{amount(notional, 0)}</b>
              </Row>
              <Row label="Locked rate">
                <b className="mono t-amber">{price(strike)}</b> <span className="muted">USD/EUR</span>
              </Row>
              <Row label="Protection cap">
                <b className="mono">±{capPct}%</b>
              </Row>
              <Row
                label="Maturity"
                hint={p.status === "OPEN" ? (left > 0 ? `in ${countdown(left)}` : "reached") : undefined}
              >
                <span className="mono">{dateTime(p.maturity)}</span>
              </Row>
              {p.status === "OPEN" && (
                <Row label="Refund possible from" hint="only if the oracle has no price for maturity">
                  <span className="mono">{dateTime(p.maturity + GRACE_SEC)}</span>
                </Row>
              )}
            </dl>
          </section>

          <section>
            <h3>Collateral</h3>
            <dl>
              <Row label="Your collateral">
                <b className="mono">{amount(c)}</b> <span className="muted">USDC</span>
              </Row>
              <Row label="Vault collateral" hint="locked by the LP vault as your counterparty">
                <b className="mono">{amount(c)}</b> <span className="muted">USDC</span>
              </Row>
              <Row label="Fee" hint="paid to the vault, not refunded">
                <span className="mono">{amount(fee)}</span> <span className="muted">USDC</span>
              </Row>
              <Row label="Total you paid in">
                <span className="mono">{amount(c + fee)}</span> <span className="muted">USDC</span>
              </Row>
            </dl>
          </section>

          <section className="pd-wide">
            <h3>{p.status === "OPEN" ? "Outcome so far" : "Outcome"}</h3>
            <dl>
              {p.status === "OPEN" && (
                <>
                  <Row label="Max gain / max loss">
                    <span className="mono">
                      +{amount(c)} / −{amount(c)}
                    </span>{" "}
                    <span className="muted">USDC</span>
                  </Row>
                  {estimate && spot && (
                    <Row
                      label={`If settled at today's ${price(spot)}`}
                      hint="estimate; the real price is the mean of 6 oracle ticks ending at maturity"
                    >
                      <Pnl v={estimate.pnl} />
                    </Row>
                  )}
                  <Row label="Settlement">
                    {p.hold
                      ? "held for evidence (the keeper skips it)"
                      : left > 0
                        ? "the keeper settles it automatically about 2 minutes after maturity"
                        : "keeper settling…"}
                  </Row>
                </>
              )}
              {p.status === "SETTLED" && (
                <>
                  <Row label="Settlement price" hint="mean of the oracle ticks ending at maturity">
                    <b className="mono">{settle !== null ? price(settle) : "—"}</b>
                  </Row>
                  {p.pnl && (
                    <Row label="Your P&L">
                      <Pnl v={BigInt(p.pnl)} />
                    </Row>
                  )}
                  {p.hedger_out && (
                    <Row label="You received">
                      <b className="mono">{amount(p.hedger_out)}</b> <span className="muted">USDC</span>
                    </Row>
                  )}
                  {p.vault_out && (
                    <Row label="Vault received">
                      <span className="mono">{amount(p.vault_out)}</span> <span className="muted">USDC</span>
                    </Row>
                  )}
                </>
              )}
              {p.status === "REFUNDED" && (
                <Row label="Refund" hint="the oracle had no price for maturity; the fee stays with the vault">
                  <b className="mono">{amount(c)}</b> <span className="muted">USDC returned to you</span>
                </Row>
              )}
            </dl>
          </section>
        </div>

        <section className="pd-chart">
          <h3>Payoff at maturity</h3>
          <PayoffChart side={p.side} notional={notional} strike={strike} capBps={p.cap_bps} spot={marker} />
        </section>

        <footer className="pd-links">
          <span className="muted">On Stellar Expert:</span>
          <TxLink hash={p.open_tx} label="open tx" />
          {p.settle_tx && <TxLink hash={p.settle_tx} label="settle tx" />}
          {p.refund_tx && <TxLink hash={p.refund_tx} label="refund tx" />}
          <a className="mono" href={accountUrl(p.hedger)} target="_blank" rel="noreferrer">
            hedger {shortAddr(p.hedger)} ↗
          </a>
        </footer>
      </div>
    </dialog>
  );
}
