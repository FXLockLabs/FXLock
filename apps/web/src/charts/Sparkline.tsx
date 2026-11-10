import { useId, useMemo, useRef, useState } from "react";
import type { MarketPoint } from "../api";

/**
 * EUR/USD price over the oracle history: single series (no legend), 2px line,
 * soft area, recessive grid, crosshair + tooltip on hover.
 */
export function Sparkline({ points, height = 132 }: { points: MarketPoint[]; height?: number }) {
  const id = useId().replace(/:/g, "");
  const wrap = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 560;
  const H = height;
  const PAD = { t: 10, r: 8, b: 20, l: 8 };

  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const xs = points.map((p) => p.t);
    const ys = points.map((p) => Number(p.price) / 1e14);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    let y0 = Math.min(...ys);
    let y1 = Math.max(...ys);
    const pad = Math.max((y1 - y0) * 0.25, 0.0004);
    y0 -= pad;
    y1 += pad;
    const sx = (t: number) => PAD.l + ((t - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
    const sy = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
    const pts = points.map((p, i) => ({ x: sx(p.t), y: sy(ys[i]), t: p.t, v: ys[i] }));
    const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${H - PAD.b} L${pts[0].x.toFixed(1)},${H - PAD.b} Z`;
    const ticks = [0, 0.5, 1].map((f) => x0 + f * (x1 - x0));
    return { pts, line, area, sx, ticks };
  }, [points, H]);

  if (!geo) return <div className="chart-empty muted">Waiting for oracle ticks…</div>;

  function onMove(e: React.PointerEvent) {
    const r = wrap.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i < geo!.pts.length; i++) {
      if (Math.abs(geo!.pts[i].x - x) < Math.abs(geo!.pts[best].x - x)) best = i;
    }
    setHover(best);
  }

  const h = hover === null ? null : geo.pts[hover];
  const fmtTime = (t: number) =>
    new Date(t * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="chart" ref={wrap} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="EUR/USD price, last 20 hours">
        <defs>
          <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-line)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--chart-line)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} className="chart-axis" />
        <path d={geo.area} fill={`url(#fill-${id})`} />
        <path d={geo.line} className="chart-line" vectorEffect="non-scaling-stroke" />
        {h && (
          <>
            <line x1={h.x} x2={h.x} y1={PAD.t} y2={H - PAD.b} className="chart-crosshair" vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      {h && (
        <span className="chart-dot" style={{ left: `${(h.x / W) * 100}%`, top: `${(h.y / H) * 100}%` }} />
      )}
      <div className="chart-xlabels">
        {geo.ticks.map((t, i) => (
          <span key={i}>{fmtTime(t)}</span>
        ))}
      </div>
      {h && (
        <div className="chart-tip" style={{ left: `${(h.x / W) * 100}%` }}>
          <b className="mono">{h.v.toFixed(5)}</b>
          <span>{fmtTime(h.t)}</span>
        </div>
      )}
    </div>
  );
}
