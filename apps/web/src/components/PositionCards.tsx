import type { Position } from "../api";
import { amount, countdown, dateTime, price, signed } from "../format";
import { Sk, StatusPill, TxLink } from "./ui";

/** The connected hedger's positions as cards: countdown while open, outcome once closed. */
export function PositionCards({ rows, now }: { rows: Position[] | null; now: number }) {
  if (!rows) {
    return (
      <div className="pos-grid" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <article key={i} className="pos-card sk-card">
            <header>
              <Sk w={70} h={20} r={999} />
              <Sk w={24} h={12} />
              <span style={{ marginLeft: "auto" }}>
                <Sk w={58} h={20} r={999} />
              </span>
            </header>
            <div className="pos-main">
              <div className="sk-stack">
                <Sk w={60} h={9} />
                <Sk w={96} h={20} />
              </div>
              <div className="sk-stack">
                <Sk w={70} h={9} />
                <Sk w={80} h={20} />
              </div>
            </div>
            <Sk w="70%" h={12} />
            <div className="pos-links">
              <Sk w={48} h={12} />
              <Sk w={56} h={12} />
            </div>
          </article>
        ))}
      </div>
    );
  }
  if (rows.length === 0)
    return <p className="muted empty">No positions yet. Lock a rate above and it will show up here.</p>;
  return (
    <div className="pos-grid">
      {rows.map((p) => {
        const left = p.maturity - now;
        const pnl = p.pnl ? BigInt(p.pnl) : null;
        return (
          <article key={p.id} className={`pos-card ${p.status.toLowerCase()}`}>
            <header>
              <span className={`side ${p.side === "BuyEUR" ? "buy" : "sell"}`}>
                {p.side === "BuyEUR" ? "Pay EUR" : "Receive EUR"}
              </span>
              <span className="pos-id mono">#{p.id}</span>
              <StatusPill status={p.status} hold={p.hold} />
            </header>
            <div className="pos-main">
              <div>
                <small>Notional</small>
                <b className="mono">€{amount(p.notional, 0)}</b>
              </div>
              <div>
                <small>Locked rate</small>
                <b className="mono">{price(p.strike)}</b>
              </div>
            </div>
            {p.status === "OPEN" ? (
              <div className="pos-foot">
                <span className="countdown">
                  {left > 0 ? (
                    <>
                      matures in <b className="mono">{countdown(left)}</b>
                    </>
                  ) : p.hold ? (
                    "held for evidence"
                  ) : (
                    <>
                      <i className="pulse" /> keeper settling…
                    </>
                  )}
                </span>
                <span className="muted">{dateTime(p.maturity)}</span>
              </div>
            ) : (
              <div className="pos-foot">
                <span>
                  {p.settle_price && (
                    <>
                      settled at <b className="mono">{price(p.settle_price)}</b>
                    </>
                  )}
                  {p.status === "REFUNDED" && "collateral refunded"}
                </span>
                {pnl !== null && (
                  <span className={`pnl ${pnl > 0n ? "up" : pnl < 0n ? "down" : ""}`}>
                    {pnl > 0n ? "▲" : pnl < 0n ? "▼" : "■"} {signed(pnl)} USDC
                  </span>
                )}
              </div>
            )}
            <div className="pos-links">
              <TxLink hash={p.open_tx} label="open" />
              {p.settle_tx && <TxLink hash={p.settle_tx} label="settle" />}
              {p.refund_tx && <TxLink hash={p.refund_tx} label="refund" />}
            </div>
          </article>
        );
      })}
    </div>
  );
}
