import { RotateCcw } from "lucide-react";
import type { Signal, Timeframe } from "../../data/types";
import { cn } from "../../utils/cn";

export type StatusFilter = "all" | "active" | "targets" | "stopped";

interface SignalFiltersProps {
  signals: Signal[];
  timeframe: Timeframe | "all";
  status: StatusFilter;
  symbol: string;
  resultCount: number;
  onTimeframe: (value: Timeframe | "all") => void;
  onStatus: (value: StatusFilter) => void;
  onSymbol: (value: string) => void;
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
];

export function SignalFilters({
  signals,
  timeframe,
  status,
  symbol,
  resultCount,
  onTimeframe,
  onStatus,
  onSymbol,
  onReset,
}: SignalFiltersProps) {
  const timeframes = TIMEFRAME_ORDER.filter(
    (value) =>
      value === "all" || signals.some((signal) => signal.timeframe === value),
  );
  const symbols = [...new Set(signals.map((signal) => signal.symbol))].sort();
  const isFiltered = timeframe !== "all" || status !== "all" || symbol !== "all";

  return (
    <div className="signal-filters">
      <div className="filter-row">
        <div className="filter-group" aria-label="Filter by timeframe">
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
        </div>
      </div>

      <div className="filter-summary">
        <span>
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
