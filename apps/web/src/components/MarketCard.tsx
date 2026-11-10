import type { Market } from "../api";
import { Sparkline } from "../charts/Sparkline";
import { useNow } from "../hooks";

export function MarketCard({ market }: { market: Market | null }) {
  const now = useNow();
  if (!market) {
    return (
      <section className="card market skeleton">
        <div className="market-head">
          <span className="eyebrow">EUR / USD · Reflector FX</span>
        </div>
        <div className="market-price shimmer">1.00000</div>
        <div className="chart-empty muted">Loading oracle prices… (first load can take a few seconds)</div>
      </section>
    );
  }
  const spot = Number(market.spot.price) / 1e14;
  const first = Number(market.history[0]?.price ?? market.spot.price) / 1e14;
  const change = spot - first;
  const changePct = (change / first) * 100;
  const age = now - market.spot.t;
  const fresh = age < 900;
  const days = market.feed_expires ? Math.floor((market.feed_expires - now) / 86_400) : null;

  return (
    <section className="card market">
      <div className="market-head">
        <span className="eyebrow">EUR / USD · Reflector FX oracle</span>
        <span className={`live ${fresh ? "" : "stale"}`}>
          <i />
          {fresh ? "live" : "stale"} · {Math.max(0, Math.floor(age / 60))}m ago
        </span>
      </div>
      <div className="market-row">
        <div className="market-price mono">{spot.toFixed(5)}</div>
        <div className={`market-change ${change > 0 ? "up" : change < 0 ? "down" : ""}`}>
          {change > 0 ? "▲" : change < 0 ? "▼" : "■"} {change >= 0 ? "+" : ""}
          {change.toFixed(5)} ({changePct >= 0 ? "+" : ""}
          {changePct.toFixed(2)}%)
          <span className="muted"> · 20h</span>
        </div>
      </div>
      <Sparkline points={market.history} />
      <div className="market-foot muted">
        <span>Tick every {market.resolution / 60} min · settlement = mean of 6 ticks</span>
        {days !== null && <span>Feed live for {days} more days</span>}
      </div>
    </section>
  );
}
