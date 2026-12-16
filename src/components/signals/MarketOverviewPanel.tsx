import type { MarketOverview } from "../../data/types";
import {
  confidenceTone,
  formatPrice,
  formatSignedPercent,
  modeLabel,
} from "../../utils/format";
import { cn } from "../../utils/cn";

interface MarketOverviewPanelProps {
  market: MarketOverview;
}

export function MarketOverviewPanel({ market }: MarketOverviewPanelProps) {
  const activeWindows = market.sessions.windows.filter((window) => window.active);

  return (
    <div className="market-panel" data-testid="market-overview">
      <div className="market-panel-head">
        <div>
          <h3>Market overview</h3>
          <p>
            {market.instruments.length} instruments · {market.provider} ·{" "}
            {modeLabel(market.feedMode)} data · {market.sessions.label}
          </p>
        </div>
        <div className="market-panel-tags">
          <span>{market.stale} stale</span>
          <span>
            {activeWindows.length > 0
              ? activeWindows.map((window) => window.label).join(" / ")
              : "Outside major sessions"}
          </span>
        </div>
      </div>

      <div className="market-table-wrap">
        <table className="market-table">
          <thead>
            <tr>
              <th scope="col">Instrument</th>
              <th scope="col">Price</th>
              <th scope="col">Day</th>
              <th scope="col">Trend</th>
              <th scope="col">Confidence</th>
              <th scope="col">ATR</th>
              <th scope="col">Data</th>
            </tr>
          </thead>
          <tbody>
            {market.instruments.map((quote) => (
              <tr key={quote.key} className={cn(quote.stale && "is-stale")}>
                <td>
                  <strong>{quote.displayName}</strong>
                  <span className="market-symbol">
                    {quote.key} · {quote.kind}
                  </span>
                </td>
                <td className="market-number">
                  {formatPrice(quote.price, quote.precision)}
                </td>
                <td
                  className={cn(
                    "market-number",
                    typeof quote.dayChangePct === "number" &&
                      (quote.dayChangePct >= 0 ? "is-positive" : "is-negative"),
                  )}
                >
                  {formatSignedPercent(quote.dayChangePct)}
                </td>
                <td>{quote.trendLabel}</td>
                <td>
                  {typeof quote.confidence === "number" ? (
                    <span
                      className={cn(
                        "confidence-chip confidence-chip--small",
                        `confidence-chip--${confidenceTone(quote.confidenceBand)}`,
                      )}
                    >
                      <strong>{quote.confidence}</strong>
                      <span>{quote.confidenceLabel ?? ""}</span>
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="market-number">
                  {formatPrice(quote.atr, quote.precision)}
                </td>
                <td>
                  <span
                    className={cn(
                      "data-quality",
                      quote.stale ? "data-quality--stale" : "data-quality--fresh",
                    )}
                  >
                    {quote.stale ? "Stale" : quote.instrumentSessionOpen ? "Open" : "Closed"}
                  </span>
                  {quote.rejection && (
                    <span className="market-rejection" title={quote.rejection}>
                      No setup
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="market-panel-notes">
        <p>{market.volumeNote}</p>
        <p>
          News-risk filter unavailable: {market.sessions.newsFilter.reason}
        </p>
        <p>
          Prices are provider observations; stale rows are retained for context
          and must not be treated as current quotes.
        </p>
      </div>
    </div>
  );
}
