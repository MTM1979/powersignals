import { useMemo, useState } from "react";
import { ChevronDown, Table2, TrendingDown, TrendingUp } from "lucide-react";
import type { MarketConfig } from "../../data/types";
import {
  buildDailyPoints,
  buildMonthlyRows,
  formatPerformanceValue,
  getMarketSymbols,
  summarizeDaily,
} from "../../data/performance";
import { cn } from "../../utils/cn";
import { SectionHeader } from "../ui/SectionHeader";
import { PerformanceChart } from "../charts/PerformanceChart";

export function PerformanceSection({ market }: { market: MarketConfig }) {
  const [range, setRange] = useState<7 | 30>(30);
  const [selectedSymbol, setSelectedSymbol] = useState("all");
  const [tableOpen, setTableOpen] = useState(false);
  const symbols = useMemo(() => getMarketSymbols(market), [market]);
  const daily = useMemo(
    () =>
      buildDailyPoints(
        market,
        selectedSymbol === "all" ? [] : [selectedSymbol],
        range,
      ),
    [market, range, selectedSymbol],
  );
  const summary = useMemo(() => summarizeDaily(daily), [daily]);
  const monthly = useMemo(() => buildMonthlyRows(market), [market]);

  return (
    <section className="section section--performance" id="performance">
      <div className="container">
        <SectionHeader
          eyebrow="Track record · illustrative sample"
          title="Recent results, shown session by session"
          description={
            <>
              Daily net outcomes for the last {range} sample sessions, with a
              per-symbol view. Use the filter to isolate one instrument or review
              the whole desk.
            </>
          }
          actions={
            <div className="segmented" aria-label="Performance range">
              {[7, 30].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={cn("segmented-button", range === value && "is-active")}
                  aria-pressed={range === value}
                  onClick={() => setRange(value as 7 | 30)}
                >
                  {value}D
                </button>
              ))}
            </div>
          }
        />

        <div className="performance-panel">
          <div className="performance-toolbar">
            <div className="symbol-filter" aria-label="Filter performance by symbol">
              <button
                type="button"
                className={cn(
                  "filter-pill",
                  selectedSymbol === "all" && "is-active",
                )}
                aria-pressed={selectedSymbol === "all"}
                onClick={() => setSelectedSymbol("all")}
              >
                All symbols
              </button>
              {symbols.map((symbol) => (
                <button
                  key={symbol}
                  type="button"
                  className={cn(
                    "filter-pill",
                    selectedSymbol === symbol && "is-active",
                  )}
                  aria-pressed={selectedSymbol === symbol}
                  onClick={() => setSelectedSymbol(symbol)}
                >
                  {symbol}
                </button>
              ))}
            </div>
            <div className="chart-legend">
              <span>
                <i className="legend-swatch legend-swatch--positive" /> Positive
              </span>
              <span>
                <i className="legend-swatch legend-swatch--negative" /> Negative
              </span>
            </div>
          </div>

          <PerformanceChart
            points={daily}
            unit={market.unit}
            accent={market.accent}
          />

          <div className="chart-stats">
            <div>
              <span>Net result</span>
              <strong
                className={cn(
                  summary.net >= 0 ? "value-positive" : "value-negative",
                )}
              >
                {formatPerformanceValue(summary.net, market.unit)}
              </strong>
            </div>
            <div>
              <span>Best session</span>
              <strong className="value-positive">
                {formatPerformanceValue(summary.best, market.unit)}
              </strong>
            </div>
            <div>
              <span>Weakest session</span>
              <strong className="value-negative">
                {formatPerformanceValue(summary.worst, market.unit)}
              </strong>
            </div>
            <div>
              <span>Positive sessions</span>
              <strong>
                {summary.positiveDays}/{summary.totalDays}
              </strong>
            </div>
            <div className="chart-stat-note">
              <TrendingUp size={15} aria-hidden="true" />
              <TrendingDown size={15} aria-hidden="true" />
              <span>Sample data, not an audited record.</span>
            </div>
          </div>
        </div>

        <div className="monthly-panel">
          <button
            type="button"
            className="monthly-toggle"
            aria-expanded={tableOpen}
            onClick={() => setTableOpen((open) => !open)}
          >
            <span>
              <Table2 size={17} aria-hidden="true" />
              Monthly summary
              <small>Per-symbol totals across the sample period</small>
            </span>
            <ChevronDown
              size={18}
              className={cn("chevron", tableOpen && "is-open")}
              aria-hidden="true"
            />
          </button>
          {tableOpen && (
            <div className="table-scroll">
              <table className="performance-table">
                <caption className="sr-only">
                  Monthly sample results for {market.label}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Period</th>
                    <th scope="col">Total</th>
                    {symbols.map((symbol) => (
                      <th key={symbol} scope="col">
                        {symbol}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthly.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td className="table-total">
                        {formatPerformanceValue(row.total, market.unit)}
                      </td>
                      {row.values.map((value, index) => (
                        <td
                          key={`${row.label}-${symbols[index] ?? index}`}
                          className={value >= 0 ? "value-positive" : "value-negative"}
                        >
                          {formatPerformanceValue(value, market.unit)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="disclaimer-callout">
          <strong>Past performance is not a forecast.</strong>
          <span>
            The results on this page are illustrative sample outcomes generated
            for the demonstration. They are not an audited track record, do not
            represent actual trading, and should not be used to estimate future
            returns.
          </span>
        </div>
      </div>
    </section>
  );
}
