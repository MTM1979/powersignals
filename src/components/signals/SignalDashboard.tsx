import { useCallback, useMemo, useState } from "react";
import { Activity, Filter, RefreshCw } from "lucide-react";
import type { ConfidenceBand, MarketConfig, Signal, Timeframe } from "../../data/types";
import type { SignalFeedResult } from "../../signals/useSignalFeed";
import { useNow } from "../../hooks/useNow";
import { formatUtcTime, modeDescription, modeLabel } from "../../utils/format";
import { cn } from "../../utils/cn";
import { SectionHeader } from "../ui/SectionHeader";
import { EngineStatusPanel } from "./EngineStatusPanel";
import { MarketOverviewPanel } from "./MarketOverviewPanel";
import { SignalCard } from "./SignalCard";
import { SignalDialog } from "./SignalDialog";
import {
  SignalFilters,
  type DirectionFilter,
  type SortOption,
  type StatusFilter,
} from "./SignalFilters";

interface SignalDashboardProps {
  market: MarketConfig;
  feed: SignalFeedResult;
}

function matchesStatus(signal: Signal, status: StatusFilter): boolean {
  if (status === "active") return signal.status === "active";
  if (status === "targets") return signal.status.startsWith("tp");
  if (status === "stopped") return signal.status === "sl";
  if (status === "closed") {
    return (
      signal.status === "closed" ||
      signal.status === "cancelled" ||
      signal.status === "expired"
    );
  }
  return true;
}

const BAND_LABELS: Array<{ band: ConfidenceBand; label: string }> = [
  { band: "very_strong", label: "Very strong" },
  { band: "strong", label: "Strong" },
  { band: "moderate", label: "Moderate" },
];

function confidenceCounts(signals: Signal[]): Record<ConfidenceBand, number> {
  const counts: Record<ConfidenceBand, number> = {
    very_strong: 0,
    strong: 0,
    moderate: 0,
    no_trade: 0,
  };
  for (const signal of signals) {
    if (signal.engine) counts[signal.engine.confidenceBand] += 1;
  }
  return counts;
}

export function SignalDashboard({ market, feed }: SignalDashboardProps) {
  const now = useNow();
  const [search, setSearch] = useState("");
  const [timeframe, setTimeframe] = useState<Timeframe | "all">("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [direction, setDirection] = useState<DirectionFilter>("all");
  const [symbol, setSymbol] = useState("all");
  const [sort, setSort] = useState<SortOption>("newest");
  const [selected, setSelected] = useState<Signal | null>(null);

  const closeDialog = useCallback(() => setSelected(null), []);
  const signals = feed.feed?.signals ?? [];

  const reset = useCallback(() => {
    setSearch("");
    setTimeframe("all");
    setStatus("all");
    setDirection("all");
    setSymbol("all");
    setSort("newest");
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const next = signals.filter((signal) => {
      if (timeframe !== "all" && signal.timeframe !== timeframe) return false;
      if (symbol !== "all" && signal.symbol !== symbol) return false;
      if (direction !== "all" && signal.direction !== direction) return false;
      if (!matchesStatus(signal, status)) return false;
      if (query) {
        const haystack = [
          signal.symbol,
          signal.id,
          signal.note,
          signal.session ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    return next.sort((a, b) => {
      if (sort === "risk") {
        return (b.riskReward ?? -1) - (a.riskReward ?? -1);
      }
      if (sort === "symbol") return a.symbol.localeCompare(b.symbol);
      return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    });
  }, [direction, search, signals, sort, status, symbol, timeframe]);

  const activeCount = signals.filter((signal) => signal.status === "active").length;
  const waitCount = signals.filter((signal) => signal.direction === "WAIT").length;
  const targetCount = signals.filter((signal) => signal.status.startsWith("tp")).length;
  const closedCount = signals.filter(
    (signal) =>
      signal.status === "sl" ||
      signal.status === "closed" ||
      signal.status === "cancelled" ||
      signal.status === "expired",
  ).length;
  const mode = feed.feed?.mode ?? null;
  const engineMeta = feed.feed?.engine ?? null;
  const marketOverview = feed.feed?.market ?? null;
  const engineSignalCount = signals.filter((signal) => signal.engine).length;
  const bands = confidenceCounts(signals);

  return (
    <section className="section signal-board-section" id="signal-board">
      <div className="container">
        <SectionHeader
          eyebrow={
            mode
              ? `Integrated dashboard · ${modeLabel(mode)} feed`
              : "Integrated signal dashboard"
          }
          title="Read the plan before the market moves"
          description={
            <>
              Search, filter and sort every plan for this desk. Each card states
              the direction, entry, stop loss, three or four take-profit levels,
              timeframe, UTC publication time, risk/reward, age and feed label.
              Engine signals also show their deterministic confidence score,
              strategy, confirmation state and lifecycle. Statuses are{" "}
              {engineSignalCount > 0
                ? "tracked from closed candles, not a live execution record."
                : "illustrative sample outcomes, not a live execution record."}
            </>
          }
          actions={
            <div className="board-summary">
              <span className="board-summary-item">
                <Activity size={15} aria-hidden="true" />
                <strong>{activeCount}</strong> active
              </span>
              <span className="board-summary-item">
                <Filter size={15} aria-hidden="true" />
                <strong>{signals.length}</strong> plans
              </span>
            </div>
          }
        />

        {feed.feed && mode && (
          <div className={cn("mode-banner", `mode-banner--${mode}`)}>
            <span className={cn("mode-chip", `mode-chip--${mode}`)}>
              {modeLabel(mode)} feed
            </span>
            <span>{modeDescription(mode)}</span>
          </div>
        )}

        {engineMeta && (
          <EngineStatusPanel
            engine={engineMeta}
            streamStatus={feed.streamStatus}
            lastEventAt={feed.lastEventAt}
          />
        )}

        {feed.feed && feed.feed.warnings.length > 0 && (
          <div className="dashboard-warning" role="status">
            {feed.feed.warnings.map((warning) => (
              <span key={warning}>{warning}</span>
            ))}
          </div>
        )}

        <div className="dashboard-kpis" aria-label="Signal overview">
          <div>
            <span>Plans</span>
            <strong>{feed.status === "ready" ? signals.length : "—"}</strong>
            <small>On this desk</small>
          </div>
          <div>
            <span>Active</span>
            <strong>{feed.status === "ready" ? activeCount : "—"}</strong>
            <small>Published</small>
          </div>
          <div>
            <span>Waiting</span>
            <strong>{feed.status === "ready" ? waitCount : "—"}</strong>
            <small>No levels yet</small>
          </div>
          <div>
            <span>Targets reached</span>
            <strong>{feed.status === "ready" ? targetCount : "—"}</strong>
            <small>Closed-candle lifecycle</small>
          </div>
          <div>
            <span>Stopped / closed</span>
            <strong>{feed.status === "ready" ? closedCount : "—"}</strong>
            <small>Closed-candle lifecycle</small>
          </div>
          <div>
            <span>Feed loaded</span>
            <strong>
              {feed.feed ? formatUtcTime(feed.feed.loadedAt) : "—"}
            </strong>
            <small>UTC</small>
          </div>
        </div>

        {feed.status === "ready" && engineSignalCount > 0 && (
          <div className="confidence-mix" aria-label="Signal confidence distribution">
            <span className="confidence-mix-label">
              Setup score distribution
            </span>
            {BAND_LABELS.map(({ band, label }) => (
              <span
                key={band}
                className={cn("confidence-mix-item", `confidence-mix-item--${band}`)}
              >
                {label}: <strong>{bands[band]}</strong>
              </span>
            ))}
            {bands.no_trade > 0 && (
              <span className="confidence-mix-item confidence-mix-item--none">
                No trade: <strong>{bands.no_trade}</strong>
              </span>
            )}
            <span className="confidence-mix-note">
              Deterministic score, not a win probability
            </span>
          </div>
        )}

        {marketOverview && <MarketOverviewPanel market={marketOverview} />}

        {feed.status === "loading" && (
          <div
            className="dashboard-skeleton"
            role="status"
            aria-busy="true"
            data-testid="dashboard-loading"
          >
            <span className="sr-only">Loading the signal feed.</span>
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div className="skeleton-card" key={index} aria-hidden="true">
                <span className="skeleton-line skeleton-line--short" />
                <span className="skeleton-line" />
                <span className="skeleton-line skeleton-line--tall" />
                <span className="skeleton-line" />
              </div>
            ))}
          </div>
        )}

        {feed.status === "error" && (
          <div className="dashboard-error" role="alert" data-testid="dashboard-error">
            <strong>The signal feed could not be loaded.</strong>
            <p>{feed.error}</p>
            <button type="button" className="button button--small" onClick={feed.reload}>
              <RefreshCw size={15} aria-hidden="true" /> Try again
            </button>
          </div>
        )}

        {feed.status === "ready" && signals.length === 0 && (
          <div className="empty-state" data-testid="dashboard-empty">
            <h3>No signals are published for this desk</h3>
            <p>
              The current feed has no {market.label.toLowerCase()} plans. Check
              the configured source or reload the feed.
            </p>
            <button type="button" className="button button--small" onClick={feed.reload}>
              <RefreshCw size={15} aria-hidden="true" /> Reload feed
            </button>
          </div>
        )}

        {feed.status === "ready" && signals.length > 0 && (
          <>
            <SignalFilters
              signals={signals}
              search={search}
              timeframe={timeframe}
              status={status}
              direction={direction}
              symbol={symbol}
              sort={sort}
              resultCount={filtered.length}
              onSearch={setSearch}
              onTimeframe={setTimeframe}
              onStatus={setStatus}
              onDirection={setDirection}
              onSymbol={setSymbol}
              onSort={setSort}
              onReset={reset}
            />

            {filtered.length > 0 ? (
              <div className="signal-grid">
                {filtered.map((signal) => (
                  <SignalCard
                    key={signal.id}
                    signal={signal}
                    market={market}
                    now={now}
                    onOpen={setSelected}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state" data-testid="dashboard-filter-empty">
                <h3>No signals match those filters</h3>
                <p>
                  The board is intentionally small. Reset the filters to see the
                  full set of plans for this desk.
                </p>
                <button type="button" className="button button--small" onClick={reset}>
                  Reset filters
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <SignalDialog
        signal={selected}
        market={market}
        now={now}
        onClose={closeDialog}
      />
    </section>
  );
}
