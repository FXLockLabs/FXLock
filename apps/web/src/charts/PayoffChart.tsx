import { useId, useMemo, useRef, useState } from "react";
import type { Side } from "../api";
import { amount, signed } from "../format";
import { payoff } from "../payoff";

/**
 * Hedger P&L at maturity as a function of the EUR/USD settlement price.
 * One series; polarity is shown with a validated diverging pair (gain / loss
 * fills) plus +/− signs and labels, so it never relies on color alone.
 */
export function PayoffChart(props: { side: Side; notional: bigint; strike: bigint; capBps: number; spot?: bigint }) {
  const { side, notional, strike, capBps, spot } = props;
  const id = useId().replace(/:/g, "");
  const wrap = useRef<HTMLDivElement>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const W = 560;
  const H = 230;
  const PAD = { t: 16, r: 12, b: 28, l: 12 };

  const g = useMemo(() => {
    const k = Number(strike) / 1e14;
    const cap = capBps / 10_000;
    const lo = k * (1 - cap * 1.6);
    const hi = k * (1 + cap * 1.6);
    const c = Number(payoff(side, notional, strike, capBps, strike).collateral) / 1e7;
    const sx = (p: number) => PAD.l + ((p - lo) / (hi - lo)) * (W - PAD.l - PAD.r);
    const sy = (v: number) => PAD.t + (1 - (v + c * 1.18) / (c * 2.36)) * (H - PAD.t - PAD.b);
    const toPrice = (x: number) => lo + ((x - PAD.l) / (W - PAD.l - PAD.r)) * (hi - lo);
    const pnlAt = (p: number) =>
      payoff(side, notional, strike, capBps, BigInt(Math.round(p * 1e14)));
    // Exact kinks: the cap is reached at K ± C / N.
    const kinkLo = k * (1 - cap);
    const kinkHi = k * (1 + cap);
    const xs = [lo, kinkLo, k, kinkHi, hi];
    const pts = xs.map((p) => ({ x: sx(p), y: sy(Number(pnlAt(p).pnl) / 1e7) }));
    const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const zero = sy(0);
    const area = `${line} L${pts[pts.length - 1].x},${zero} L${pts[0].x},${zero} Z`;
    return { k, cap, lo, hi, c, sx, sy, toPrice, pnlAt, line, area, zero, kinkLo, kinkHi };
  }, [side, notional, strike, capBps]);

  const hoverPrice = hoverX === null ? null : g.toPrice(hoverX);
  const hp = hoverPrice === null ? null : g.pnlAt(hoverPrice);
  const spotX = spot ? g.sx(Number(spot) / 1e14) : null;
  const movePct = hoverPrice === null ? 0 : (hoverPrice / g.k - 1) * 100;

  function onMove(e: React.PointerEvent) {
    const r = wrap.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    setHoverX(Math.min(Math.max(x, PAD.l), W - PAD.r));
  }

  return (
    <div className="chart payoff" ref={wrap} onPointerMove={onMove} onPointerLeave={() => setHoverX(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your profit or loss at maturity by EUR/USD price">
        <defs>
          <clipPath id={`gain-${id}`}>
            <rect x="0" y="0" width={W} height={g.zero} />
          </clipPath>
          <clipPath id={`loss-${id}`}>
            <rect x="0" y={g.zero} width={W} height={H - g.zero} />
          </clipPath>
        </defs>
        {/* cap bands */}
        <line x1={PAD.l} x2={W - PAD.r} y1={g.sy(g.c)} y2={g.sy(g.c)} className="chart-grid" />
        <line x1={PAD.l} x2={W - PAD.r} y1={g.sy(-g.c)} y2={g.sy(-g.c)} className="chart-grid" />
        <line x1={PAD.l} x2={W - PAD.r} y1={g.zero} y2={g.zero} className="chart-axis" />
        <path d={g.area} className="fill-gain" clipPath={`url(#gain-${id})`} />
        <path d={g.area} className="fill-loss" clipPath={`url(#loss-${id})`} />
        <path d={g.line} className="chart-line payoff-line" />
        {/* strike */}
        <line x1={g.sx(g.k)} x2={g.sx(g.k)} y1={PAD.t} y2={H - PAD.b} className="chart-ref" />
        {spotX !== null && spotX > PAD.l && spotX < W - PAD.r && (
          <line x1={spotX} x2={spotX} y1={PAD.t} y2={H - PAD.b} className="chart-spot" />
        )}
        {hoverX !== null && <line x1={hoverX} x2={hoverX} y1={PAD.t} y2={H - PAD.b} className="chart-crosshair" />}
        {/* labels (text ink, not series color) */}
        <text x={W - PAD.r} y={g.sy(g.c) - 6} textAnchor="end" className="chart-label">
          max gain +{amount(BigInt(Math.round(g.c * 1e7)), 0)}
        </text>
        <text x={W - PAD.r} y={g.sy(-g.c) + 14} textAnchor="end" className="chart-label">
          max loss −{amount(BigInt(Math.round(g.c * 1e7)), 0)}
        </text>
        <text x={g.sx(g.k)} y={H - 10} textAnchor="middle" className="chart-label strong">
          strike {g.k.toFixed(4)}
        </text>
        <text x={g.sx(g.kinkLo)} y={H - 10} textAnchor="middle" className="chart-label">
          {g.kinkLo.toFixed(4)}
        </text>
        <text x={g.sx(g.kinkHi)} y={H - 10} textAnchor="middle" className="chart-label">
          {g.kinkHi.toFixed(4)}
        </text>
      </svg>
      {hp && hoverPrice !== null && hoverX !== null && (
        <span
          className={`chart-dot ${hp.pnl >= 0n ? "dot-gain" : "dot-loss"}`}
          style={{ left: `${(hoverX / W) * 100}%`, top: `${(g.sy(Number(hp.pnl) / 1e7) / H) * 100}%` }}
        />
      )}
      {hp && hoverPrice !== null && hoverX !== null ? (
        <div className="chart-tip" style={{ left: `${(hoverX / W) * 100}%` }}>
          <span>
            EUR at <b className="mono">{hoverPrice.toFixed(4)}</b> ({movePct >= 0 ? "+" : ""}
            {movePct.toFixed(1)}%)
          </span>
          <span>
            {hp.pnl >= 0n ? "▲ gain" : "▼ loss"} <b className="mono">{signed(hp.pnl)}</b> USDC
            {hp.capped && " · capped"}
          </span>
          <span className="muted">you receive {amount(hp.hedgerOut)}</span>
        </div>
      ) : (
        <div className="chart-hint muted">Hover to see your P&amp;L at any EUR/USD price</div>
      )}
    </div>
  );
}
