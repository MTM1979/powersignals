import { Link } from "react-router-dom";
import { ALL_SIGNALS, MARKETS } from "../data/markets";
import { statusLabel, statusTone } from "../utils/format";
import { cn } from "../utils/cn";

export function Ticker() {
  const latest = [...ALL_SIGNALS]
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, 8);

  return (
    <div className="ticker" aria-label="Latest signal updates">
      <div className="ticker-label">
        <span className="status-dot status-dot--live" />
        Latest signals
      </div>
      <div className="ticker-track">
        {latest.map((signal) => {
          const market = MARKETS[signal.market];
          const tone = statusTone(signal.status);
          return (
            <Link
              key={signal.id}
              to={`/signals/${market.slug}#signal-board`}
              className="ticker-item"
            >
              <span
                className={cn(
                  "side-badge",
                  `side-badge--${signal.direction.toLowerCase()}`,
                )}
              >
                {signal.direction}
              </span>
              <strong>{signal.symbol}</strong>
              <span
                className={cn(
                  "ticker-status",
                  `ticker-status--${tone === "loss" ? "loss" : "win"}`,
                )}
              >
                {statusLabel(signal.status)}
              </span>
            </Link>
          );
        })}
      </div>
      <span className="ticker-demo">Demo feed</span>
    </div>
  );
}
