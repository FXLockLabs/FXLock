/** Utilization ring: a single value, so a meter rather than a chart. */
export function Ring({ value, label }: { value: number; label: string }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const v = Math.min(Math.max(value, 0), 100);
  return (
    <div className="ring" role="meter" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <svg viewBox="0 0 120 120">
        <circle cx="60" cy="60" r={r} className="ring-track" />
        {v > 0 && (
        <circle
          cx="60"
          cy="60"
          r={r}
          className="ring-value"
          strokeLinecap={v < 4 ? "butt" : "round"}
          strokeDasharray={`${(v / 100) * c} ${c}`}
          transform="rotate(-90 60 60)"
        />
        )}
      </svg>
      <div className="ring-text">
        <b className="mono">{v < 10 ? v.toFixed(2) : v.toFixed(1)}%</b>
        <small>{label}</small>
      </div>
    </div>
  );
}

/** Net exposure on a −limit … 0 … +limit scale. */
export function ExposureGauge({ value, limit }: { value: number; limit: number }) {
  const f = limit > 0 ? Math.max(-1, Math.min(1, value / limit)) : 0;
  const left = f < 0 ? 50 + f * 50 : 50;
  const width = Math.abs(f) * 50;
  return (
    <div className="gauge" role="meter" aria-valuenow={value} aria-valuemin={-limit} aria-valuemax={limit}>
      <div className="gauge-track">
        <div className="gauge-fill" style={{ left: `${left}%`, width: `${width}%` }} />
        <div className="gauge-zero" />
      </div>
      <div className="gauge-labels muted mono">
        <span>−{(limit / 1000).toLocaleString("en-US")}k</span>
        <span>0</span>
        <span>+{(limit / 1000).toLocaleString("en-US")}k</span>
      </div>
    </div>
  );
}
