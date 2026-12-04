import { ArrowRight, Radio } from "lucide-react";
import { Link } from "react-router-dom";
import type { BotConfig } from "../../data/types";
import { MARKETS, getSignals } from "../../data/markets";
import { formatPrice, statusLabel } from "../../utils/format";
import { SectionHeader } from "../ui/SectionHeader";

export function BotCoverage({ bot }: { bot: BotConfig }) {
  const market = MARKETS[bot.market];
  const signals = getSignals(market)
    .filter(
      (signal) =>
        signal.direction !== "WAIT" &&
        (signal.status === "active" || signal.status.startsWith("tp")),
    )
    .slice(0, 3);

  return (
    <section className="section section--coverage" id="coverage">
      <div className="container">
        <SectionHeader
          eyebrow="Signals coverage"
          title={bot.coverage.heading}
          description={bot.coverage.description}
          actions={
            <span className="sample-badge">
              <Radio size={15} aria-hidden="true" /> Demo snapshot
            </span>
          }
        />
        <div className="bot-coverage-grid">
          {bot.coverage.symbols.map((item) => (
            <article className="bot-symbol-card" key={item.symbol}>
              <span className="bot-symbol-symbol">{item.symbol}</span>
              <h3>{item.name}</h3>
              <p>{item.note}</p>
            </article>
          ))}
        </div>

        <div className="mini-board">
          <div className="mini-board-head">
            <span>
              <span className="status-dot status-dot--live" /> Latest on the board
            </span>
            <Link to={`/signals/${market.slug}#signal-board`} className="text-link">
              Open the full board <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <div className="mini-board-list">
            {signals.map((signal) => (
              <div className="mini-board-row" key={signal.id}>
                <span
                  className={`side-badge side-badge--${signal.direction.toLowerCase()}`}
                >
                  {signal.direction}
                </span>
                <strong>{signal.symbol}</strong>
                <span className="mini-board-meta">{signal.timeframe}</span>
                <span className="mini-board-entry">
                  Entry {formatPrice(signal.entry, signal.precision)}
                </span>
                <span className="mini-board-status">{statusLabel(signal.status)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
