import { useMemo, type CSSProperties } from "react";
import { ArrowRight, BarChart3, Check, Clock3, Gauge, Layers3 } from "lucide-react";
import type { MarketConfig, Signal, SignalMode } from "../../data/types";
import {
  buildDailyPoints,
  formatPerformanceValue,
  summarizeDaily,
} from "../../data/performance";
import { formatPrice, formatSignalAge, modeLabel } from "../../utils/format";
import { Breadcrumb } from "../ui/Breadcrumb";
import { Sparkline } from "../ui/Sparkline";

interface SignalHeroProps {
  market: MarketConfig;
  signals: Signal[];
  mode: SignalMode | null;
}

export function SignalHero({ market, signals, mode }: SignalHeroProps) {
  const daily = useMemo(() => buildDailyPoints(market, [], 30), [market]);
  const summary = useMemo(() => summarizeDaily(daily), [daily]);
  const active = signals.filter((signal) => signal.status === "active");
  const latest = [...signals].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  )[0];
  const instruments = new Set(signals.map((signal) => signal.symbol)).size;
  const lastSignal = latest
    ? formatSignalAge(latest.publishedAt)
    : "Waiting for feed";

  return (
    <section
      className="hero signal-hero"
      style={{ "--accent": market.accent } as CSSProperties}
    >
      <div className="hero-grid" aria-hidden="true" />
      <div className="container">
        <Breadcrumb current={market.label} />
        <div className="hero-layout">
          <div className="hero-copy">
            <span className="hero-kicker">
              <span className="status-dot status-dot--live" />
              {market.kicker}
              {mode && (
                <>
                  <span className="hero-kicker-divider" aria-hidden="true" />
                  {modeLabel(mode)} feed
                </>
              )}
            </span>
            <h1>
              {market.titleLead}{" "}
              <span className="accent-text">{market.titleAccent}</span>
            </h1>
            <p className="hero-description">{market.description}</p>
            <div className="hero-actions">
              <a href="#signal-board" className="button">
                View signals <ArrowRight size={16} aria-hidden="true" />
              </a>
              <a href="#method" className="button button--ghost">
                How the desk works
              </a>
            </div>
            <div className="hero-meta">
              <span>
                <Layers3 size={14} aria-hidden="true" />
                {instruments} instruments
              </span>
              <span>
                <Gauge size={14} aria-hidden="true" />
                {active.length} active now
              </span>
              <span>
                <Clock3 size={14} aria-hidden="true" />
                Last signal {lastSignal}
              </span>
            </div>
            <div className="hero-features">
              {market.heroFeatures.map((feature) => (
                <span key={feature}>
                  <Check size={14} aria-hidden="true" />
                  {feature}
                </span>
              ))}
            </div>
          </div>

          <aside className="desk-panel" aria-label={`${market.label} desk snapshot`}>
            <div className="desk-panel-head">
              <div>
                <span className="eyebrow">Desk snapshot</span>
                <strong>30 sample sessions</strong>
              </div>
              <span className="live-chip">
                <span className="status-dot status-dot--live" />
                Sample
              </span>
            </div>

            <div className="desk-chart">
              <div className="desk-chart-top">
                <span>Net movement</span>
                <strong className={summary.net >= 0 ? "value-positive" : "value-negative"}>
                  {formatPerformanceValue(summary.net, market.unit)}
                </strong>
              </div>
              <Sparkline
                values={daily.map((point) => point.value)}
                accent={market.accent}
                label={`${market.label} sample net movement over 30 sessions`}
              />
            </div>

            <div className="desk-stats">
              <div>
                <span>Win rate</span>
                <strong>{market.winRate}%</strong>
              </div>
              <div>
                <span>Avg reward</span>
                <strong>{market.avgRR.toFixed(1)}R</strong>
              </div>
              <div>
                <span>Profit factor</span>
                <strong>{market.profitFactor.toFixed(2)}</strong>
              </div>
              <div>
                <span>Active plans</span>
                <strong>{active.length}</strong>
              </div>
            </div>

            {latest && (
              <div className="desk-latest">
                <div className="desk-latest-head">
                  <span>Latest plan</span>
                  <span>{formatSignalAge(latest.publishedAt)}</span>
                </div>
                <div className="desk-latest-row">
                  <span
                    className={`side-badge side-badge--${latest.direction.toLowerCase()}`}
                  >
                    {latest.direction}
                  </span>
                  <strong>{latest.symbol}</strong>
                  <span>{latest.timeframe}</span>
                  <span className="desk-latest-entry">
                    {formatPrice(latest.entry, latest.precision)}
                  </span>
                </div>
              </div>
            )}

            <div className="desk-panel-foot">
              <BarChart3 size={14} aria-hidden="true" />
              Illustrative sample data, not a live record.
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
