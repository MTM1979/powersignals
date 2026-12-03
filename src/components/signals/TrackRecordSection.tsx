import { useId, useMemo, useState } from "react";
import { Calculator, ShieldCheck, Sparkles } from "lucide-react";
import type { MarketConfig } from "../../data/types";
import {
  buildEquityPoints,
  formatPerformanceValue,
  summarizeEquity,
} from "../../data/performance";
import { formatCurrency, formatPercent } from "../../utils/format";
import { cn } from "../../utils/cn";
import { SectionHeader } from "../ui/SectionHeader";
import { WinRateDonut } from "../charts/WinRateDonut";
import { EquityChart } from "../charts/EquityChart";

export function TrackRecordSection({ market }: { market: MarketConfig }) {
  const [equityRange, setEquityRange] = useState<30 | 90 | 120>(120);
  const [capital, setCapital] = useState(5000);
  const sliderId = useId();
  const equity = useMemo(
    () => buildEquityPoints(market, equityRange),
    [equityRange, market],
  );
  const equitySummary = useMemo(() => summarizeEquity(equity), [equity]);
  const ending = capital * (1 + market.sevenDayReturnPct / 100);
  const gain = ending - capital;

  return (
    <section className="section section--track" id="track-record">
      <div className="container">
        <SectionHeader
          eyebrow="Track record · sample"
          title="A track record you can inspect"
          description={
            <>
              Win rate, cumulative movement and a hypothetical calculator share
              the same sample. Read the shape of the outcomes, not just the
              headline percentage.
            </>
          }
          actions={
            <span className="sample-badge">
              <ShieldCheck size={15} aria-hidden="true" />
              {market.sampleSize} sample setups
            </span>
          }
        />

        <div className="track-grid">
          <div className="panel track-card track-card--win">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Win rate</span>
                <h3>Wins vs losses</h3>
              </div>
              <span className="metric-chip">30D</span>
            </div>
            <WinRateDonut rate={market.winRate} accent={market.accent} />
            <div className="track-metrics">
              <div>
                <span>Avg reward</span>
                <strong>{market.avgRR.toFixed(1)}R</strong>
              </div>
              <div>
                <span>Profit factor</span>
                <strong>{market.profitFactor.toFixed(2)}</strong>
              </div>
              <div>
                <span>Sample</span>
                <strong>{market.sampleSize}</strong>
              </div>
            </div>
          </div>

          <div className="panel track-card track-card--equity">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Cumulative movement</span>
                <h3>Gain chart</h3>
              </div>
              <div className="segmented" aria-label="Equity range">
                {[30, 90, 120].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={cn(
                      "segmented-button",
                      equityRange === value && "is-active",
                    )}
                    aria-pressed={equityRange === value}
                    onClick={() => setEquityRange(value as 30 | 90 | 120)}
                  >
                    {value}D
                  </button>
                ))}
              </div>
            </div>
            <EquityChart points={equity} accent={market.accent} />
            <div className="chart-stats chart-stats--compact">
              <div>
                <span>Total sample move</span>
                <strong className="value-positive">
                  {formatPerformanceValue(equitySummary.total, market.unit)}
                </strong>
              </div>
              <div>
                <span>Max drawdown</span>
                <strong className="value-negative">
                  {formatPerformanceValue(-equitySummary.maxDrawdown, market.unit)}
                </strong>
              </div>
              <div>
                <span>Sample sessions</span>
                <strong>{equityRange}</strong>
              </div>
            </div>
          </div>
        </div>

        <div className="panel roi-panel">
          <div className="roi-copy">
            <span className="eyebrow">
              <Calculator size={15} aria-hidden="true" /> Hypothetical calculator
            </span>
            <h3>What if you had followed the sample?</h3>
            <p>
              Move the slider to apply the last seven sample sessions to a
              starting balance. This is arithmetic on illustrative data, not a
              projection or a promise.
            </p>
            <div className="roi-slider">
              <div className="roi-slider-head">
                <label htmlFor={sliderId}>Starting capital</label>
                <output htmlFor={sliderId}>{formatCurrency(capital)}</output>
              </div>
              <input
                id={sliderId}
                type="range"
                min="500"
                max="25000"
                step="500"
                value={capital}
                onChange={(event) => setCapital(Number(event.target.value))}
                style={{
                  background: `linear-gradient(to right, ${market.accent} ${
                    ((capital - 500) / 24500) * 100
                  }%, rgba(148,163,184,0.18) ${
                    ((capital - 500) / 24500) * 100
                  }%)`,
                }}
              />
              <div className="roi-slider-scale">
                <span>$500</span>
                <span>$25,000</span>
              </div>
            </div>
            <p className="roi-note">
              <Sparkles size={14} aria-hidden="true" />
              <span>
                Uses a 7-session sample return of{" "}
                <strong>{formatPercent(market.sevenDayReturnPct, 1)}</strong>.
              </span>
            </p>
          </div>

          <div className="roi-result">
            <span className="roi-result-label">After the sample period</span>
            <strong className="roi-ending">{formatCurrency(ending)}</strong>
            <div className="roi-delta">
              <span className="value-positive">+{formatCurrency(gain)}</span>
              <span>{formatPercent(market.sevenDayReturnPct, 1)}</span>
            </div>
            <div className="roi-bars" aria-hidden="true">
              <span className="roi-bar roi-bar--start" style={{ width: "100%" }} />
              <span
                className="roi-bar roi-bar--gain"
                style={{
                  width: `${Math.min(100, 30 + market.sevenDayReturnPct * 6)}%`,
                  background: market.accent,
                }}
              />
            </div>
            <p>
              Hypothetical. Based on sample data. Not a guarantee of future
              returns.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
