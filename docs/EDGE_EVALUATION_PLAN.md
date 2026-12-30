# Existing-strategy edge evaluation plan (pre-registered)

Status: locked before running the per-strategy study. No new strategies,
indicators, models or live changes are in scope. The question is only whether
any of the six existing strategies has a real edge after costs.

## Data and unavoidable differences from live

- **Source:** public `ejtraderLabs/historical-data` CSVs (Apache-2.0), symbols
  EURUSD, GBPUSD, USDJPY and XAUUSD. Data is not committed to this repository.
- **Bars:** H4, H1 and M15 only, from 2012-11-14 to 2022-03-04. The files
  contain no M1 or M5 bars, so the live five-timeframe alignment is replaced by
  the three available timeframes. This changes the multi-timeframe score and
  is an unavoidable limitation of this dataset, not a live-equivalent test.
- **Time zone:** CSV `Date` is treated as broker time = New York + 7 h and
  converted to UTC with daylight-saving rules, matching the prior research
  runner. No timezone metadata was supplied with the data.
- **Live alignment differences:** the backtest enters at the next M15 bar open
  with configured costs, while the live engine enters at the last closed M15
  close; the backtest slices 320 bars per timeframe while the live engine
  keeps 260; the live engine also has M1/M5, an active-signal lock, market
  limits and broker execution. Spreads, swaps, commissions, lot sizes and
  requotes are not modelled. Results are in R and are a historical test, not a
  profitability claim.
- **Costs (assumptions, not broker quotes):** full spread in ticks EUR/USD 10,
  GBP/USD 14, USD/JPY 12, XAU/USD 30. Slippage is 20% of spread per side.
  Entry pays half spread plus slippage; stop and time exits pay half spread
  plus slippage; a target exit pays half spread only. Risk plans reject a
  setup when spread is 20% or more of stop distance (same rule as the engine).
  Both zero-cost (gross) and with-cost (net) variants are reported.

## Fixed periods

All timestamps are UTC. Warm-up before the development start is available to
indicators and is not counted as trades.

| Period | Start | End | Use |
| --- | --- | --- | --- |
| Development | 2014-01-01 | 2018-12-31 | Diagnosis and consistency check only |
| Final holdout | 2019-01-01 | 2020-12-31 | Untouched pass/fail check |
| Quarantined | 2021-01-01 | 2022-03-04 | Not used for pass/fail; the prior sandbox report already showed aggregate results for the final months |

The holdout stops at 2020-12-31 so it does not overlap the earlier sandbox
report, which evaluated only the final 20 overlapping windows ending
2022-03-04.

## Evaluation protocol

1. Run each of the six existing strategy evaluators separately on every M15
   bar in the development and holdout periods, using the same analysis,
   scoring, session filter, risk geometry, TP3/stop/time-exit rules and
   non-overlap skip rule as the backtester. Signals suppressed only by another
   strategy's higher score are not suppressed here, because each strategy is
   measured on its own.
2. Report gross (zero-cost) and net (with-cost) results for each
   strategy/instrument and for each strategy pooled across all four
   instruments.
3. For each strategy/instrument/cost mode, simulate random entries using the
   same exits: random schedules match the actual trade count and long/short
   direction mix, choose entry bars uniformly from session-open bars, and use
   the identical ATR stop, TP3 target, maximum holding period and cost model.
   The one-sided p-value is the fraction of random schedules whose mean R is
   at least the actual mean R (plus-one correction), with 1,000 schedules and
   fixed seed 1979.
4. Compute a 95% percentile bootstrap confidence interval for mean R with
   10,000 resamples and fixed seed 1979.

## Pass criteria (fixed in advance)

The primary unit is a strategy pooled across the four instruments on the final
holdout, net of costs. A strategy passes only if all of the following hold:

1. at least 200 trades on the holdout;
2. positive average R after costs on the holdout;
3. the 95% confidence interval for average R lies strictly above zero;
4. it beats random entries using the same exits (one-sided p < 0.05).

For a **KEEP** verdict it must also have a positive net average R in the
development period. Per-instrument results are diagnostics and do not rescue
a strategy that fails the pooled primary test.

## Verdict rules

- **KEEP:** passes every primary holdout criterion and has positive net
  average R in development.
- **FIX:** fails the primary test, but shows a positive gross (zero-cost)
  average R in both development and holdout, so costs or exit mechanics
  explain the failure.
- **RETIRE:** no positive gross edge in development and holdout, or fails
  without a gross edge to preserve.

No tuning is allowed after seeing holdout results. If nothing passes, the
result is reported as such and the next step is a recommendation to retire or
rework the failed strategies, not further searching until something looks
profitable. Multiple testing (six primary strategy tests) is a known risk;
borderline results will be treated cautiously and reported with both gross and
net figures, not promoted.
