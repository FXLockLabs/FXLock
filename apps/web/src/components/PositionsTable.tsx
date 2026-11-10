import type { Position } from "../api";
import { amount, countdown, dateTime, price, shortAddr, signed } from "../format";
import { Sk, StatusPill, TxLink } from "./ui";

export function PositionsTable(props: { rows: Position[] | null; now: number; empty: string; showHedger?: boolean }) {
  const { rows, now, empty, showHedger } = props;
  if (!rows) {
    const cols = showHedger ? 10 : 9;
    return (
      <div className="table-wrap" aria-busy="true">
        <table className="positions">
          <tbody>
            {[0, 1, 2, 3, 4, 5].map((r) => (
              <tr key={r}>
                {Array.from({ length: cols }, (_, c) => (
                  <td key={c}>
                    <Sk w={c === 0 ? 16 : c === 5 ? 120 : 64} h={14} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (rows.length === 0) return <p className="muted empty">{empty}</p>;
  return (
    <div className="table-wrap">
      <table className="positions">
        <thead>
          <tr>
            <th>#</th>
            {showHedger && <th>Hedger</th>}
            <th>Side</th>
            <th className="num">Notional EUR</th>
            <th className="num">Strike</th>
            <th>Maturity</th>
            <th>Status</th>
            <th className="num">Settled at</th>
            <th className="num">P&L USDC</th>
            <th>Txs</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const left = p.maturity - now;
            return (
              <tr key={p.id}>
                <td>{p.id}</td>
                {showHedger && <td className="mono">{shortAddr(p.hedger)}</td>}
                <td className={p.side === "BuyEUR" ? "side-buy" : "side-sell"}>{p.side === "BuyEUR" ? "Buy EUR" : "Sell EUR"}</td>
                <td className="num">{amount(p.notional, 0)}</td>
                <td className="num strike">{price(p.strike)}</td>
                <td>
                  {dateTime(p.maturity)}
                  {p.status === "OPEN" && (
                    <small className="sub muted">
                      {left > 0 ? `in ${countdown(left)}` : p.hold ? "held for evidence" : "awaiting keeper"}
                    </small>
                  )}
                </td>
                <td>
                  <StatusPill status={p.status} hold={p.hold} />
                </td>
                <td className="num">{p.settle_price ? price(p.settle_price) : "—"}</td>
                <td className={`num ${p.pnl && BigInt(p.pnl) > 0n ? "pos" : p.pnl && BigInt(p.pnl) < 0n ? "neg" : ""}`}>
                  {p.pnl ? `${BigInt(p.pnl) > 0n ? "▲" : BigInt(p.pnl) < 0n ? "▼" : "■"} ${signed(p.pnl)}` : "—"}
                </td>
                <td>
                  <span className="txs">
                    <TxLink hash={p.open_tx} label="open" />
                    {p.settle_tx && <TxLink hash={p.settle_tx} label="settle" />}
                    {p.refund_tx && <TxLink hash={p.refund_tx} label="refund" />}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
