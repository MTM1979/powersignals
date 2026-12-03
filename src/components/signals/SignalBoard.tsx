import { useCallback, useMemo, useState } from "react";
import { Activity, Filter } from "lucide-react";
import type { MarketConfig, Signal, Timeframe } from "../../data/types";
import { SignalCard } from "./SignalCard";
import { SignalDialog } from "./SignalDialog";
import { SignalFilters, type StatusFilter } from "./SignalFilters";
import { SectionHeader } from "../ui/SectionHeader";

export function SignalBoard({ market, signals }: { market: MarketConfig; signals: Signal[] }) {
  const [timeframe, setTimeframe] = useState<Timeframe | "all">("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [symbol, setSymbol] = useState("all");
  const [selected, setSelected] = useState<Signal | null>(null);

  const closeDialog = useCallback(() => setSelected(null), []);

  const filtered = useMemo(() => {
    return signals.filter((signal) => {
      if (timeframe !== "all" && signal.timeframe !== timeframe) return false;
      if (symbol !== "all" && signal.symbol !== symbol) return false;
      if (status === "active" && signal.status !== "active") return false;
      if (status === "targets" && !signal.status.startsWith("tp")) return false;
      if (status === "stopped" && signal.status !== "sl") return false;
      return true;
    });
  }, [signals, status, symbol, timeframe]);

  const reset = () => {
    setTimeframe("all");
    setStatus("all");
    setSymbol("all");
  };

  const activeCount = signals.filter((signal) => signal.status === "active").length;

  return (
    <section className="section signal-board-section" id="signal-board">
      <div className="container">
        <SectionHeader
          eyebrow="Signal board · demo feed"
          title="Read the plan before the market moves"
          description={
            <>
              Filter by timeframe, status or instrument. Every card carries a
              fixed entry, protective stop and four staged targets. Statuses are
              illustrative sample outcomes, not a live execution record.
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

        <SignalFilters
          signals={signals}
          timeframe={timeframe}
          status={status}
          symbol={symbol}
          resultCount={filtered.length}
          onTimeframe={setTimeframe}
          onStatus={setStatus}
          onSymbol={setSymbol}
          onReset={reset}
        />

        {filtered.length > 0 ? (
          <div className="signal-grid">
            {filtered.map((signal) => (
              <SignalCard
                key={signal.id}
                signal={signal}
                market={market}
                onOpen={setSelected}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h3>No signals match those filters</h3>
            <p>
              The sample board is intentionally small. Reset the filters to see
              the full set of plans for this desk.
            </p>
            <button type="button" className="button button--small" onClick={reset}>
              Reset filters
            </button>
          </div>
        )}
      </div>

      <SignalDialog signal={selected} market={market} onClose={closeDialog} />
    </section>
  );
}
