import { RotateCcw, Search } from "lucide-react";
import type { Signal, SignalDirection, Timeframe } from "../../data/types";
import { cn } from "../../utils/cn";

export type StatusFilter = "all" | "active" | "targets" | "stopped" | "closed";
export type DirectionFilter = "all" | SignalDirection;
export type SortOption = "newest" | "risk" | "symbol";

interface SignalFiltersProps {
  signals: Signal[];
  search: string;
  timeframe: Timeframe | "all";
  status: StatusFilter;
  direction: DirectionFilter;
  symbol: string;
  sort: SortOption;
  resultCount: number;
  onSearch: (value: string) => void;
  onTimeframe: (value: Timeframe | "all") => void;
  onStatus: (value: StatusFilter) => void;
  onDirection: (value: DirectionFilter) => void;
  onSymbol: (value: string) => void;
  onSort: (value: SortOption) => void;
  onReset: () => void;
}

const TIMEFRAME_ORDER: Array<Timeframe | "all"> = [
  "all",
  "1m",
  "5m",
  "15m",
  "30m",
  "1h",
  "4h",
  "1d",
];

const DIRECTIONS: Array<{ value: DirectionFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "BUY", label: "Buy" },
  { value: "SELL", label: "Sell" },
  { value: "WAIT", label: "Wait" },
];

export function SignalFilters({
  signals,
  search,
  timeframe,
  status,
  direction,
  symbol,
  sort,
  resultCount,
  onSearch,
  onTimeframe,
  onStatus,
  onDirection,
  onSymbol,
  onSort,
  onReset,
}: SignalFiltersProps) {
  const timeframes = TIMEFRAME_ORDER.filter(
    (value) =>
      value === "all" || signals.some((signal) => signal.timeframe === value),
  );
  const symbols = [...new Set(signals.map((signal) => signal.symbol))].sort();
  const isFiltered =
    search.trim() !== "" ||
    timeframe !== "all" ||
    status !== "all" ||
    direction !== "all" ||
    symbol !== "all";

  return (
    <div className="signal-filters">
      <div className="filter-search-row">
        <label className="search-field">
          <span className="filter-label">Search</span>
          <span className="search-input-wrap">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={search}
              placeholder="Symbol, plan ID or note"
              aria-label="Search signals"
              onChange={(event) => onSearch(event.target.value)}
            />
          </span>
        </label>

        <div className="filter-controls">
          <label className="select-field">
            <span className="filter-label">Status</span>
            <select
              value={status}
              onChange={(event) => onStatus(event.target.value as StatusFilter)}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="targets">Targets reached</option>
              <option value="stopped">Stopped out</option>
              <option value="closed">Closed / cancelled</option>
            </select>
          </label>
          <label className="select-field">
            <span className="filter-label">Symbol</span>
            <select
              value={symbol}
              onChange={(event) => onSymbol(event.target.value)}
            >
              <option value="all">All symbols</option>
              {symbols.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="select-field">
            <span className="filter-label">Sort by</span>
            <select
              value={sort}
              onChange={(event) => onSort(event.target.value as SortOption)}
            >
              <option value="newest">Newest first</option>
              <option value="risk">Risk/reward</option>
              <option value="symbol">Symbol A-Z</option>
            </select>
          </label>
        </div>
      </div>

      <div className="filter-row">
        <div className="filter-group" role="group" aria-label="Filter by timeframe">
          <span className="filter-label">Timeframe</span>
          <div className="pill-row">
            {timeframes.map((value) => (
              <button
                key={value}
                type="button"
                className={cn("filter-pill", timeframe === value && "is-active")}
                aria-pressed={timeframe === value}
                onClick={() => onTimeframe(value)}
              >
                {value === "all" ? "All" : value}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-group" role="group" aria-label="Filter by direction">
          <span className="filter-label">Direction</span>
          <div className="pill-row">
            {DIRECTIONS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={cn(
                  "filter-pill",
                  direction === item.value && "is-active",
                )}
                aria-pressed={direction === item.value}
                onClick={() => onDirection(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="filter-summary">
        <span aria-live="polite">
          Showing <strong>{resultCount}</strong> of {signals.length} signals
        </span>
        {isFiltered && (
          <button type="button" className="text-button" onClick={onReset}>
            <RotateCcw size={13} aria-hidden="true" /> Reset filters
          </button>
        )}
      </div>
    </div>
  );
}
