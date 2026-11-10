import type { Market } from "../api";
import { Sparkline } from "../charts/Sparkline";
import { useNow } from "../hooks";
import { Sk } from "./ui";

export function MarketCard({ market }: { market: Market | null }) {
  const now = useNow();
  if (!market) {
    return (
      <section className="card market sk-card" aria-busy="true" aria-label="Loading EUR/USD prices">
        <div className="market-head">
          <span className="eyebrow">EUR / USD · Reflector FX oracle</span>
          <Sk w={80} h={12} />
        </div>
        <div className="market-row">
          <Sk w={210} h={44} r={10} />
          <Sk w={150} h={14} />
        </div>
        <Sk w="100%" h={132} r={12} />
        <div className="market-foot">
          <Sk w={220} h={11} />
          <Sk w={120} h={11} />
        </div>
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
