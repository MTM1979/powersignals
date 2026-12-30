# Existing-strategy edge evaluation — results

Status: complete. This report applies the pre-registered protocol in
[`EDGE_EVALUATION_PLAN.md`](EDGE_EVALUATION_PLAN.md). The evaluation itself
changed no strategy, indicator, model or live-engine behaviour, and no tuning
was performed after the holdout was opened. After the verdicts were reported,
the user explicitly approved retiring all six evaluators from live signal
publishing; the implementation is described under "Live retirement" below.

## Headline

**All six existing strategies are RETIRE.** None passes the pre-registered
primary test and none has a positive gross edge in both development and
holdout. Pooled holdout net results are negative for every strategy, their 95%
confidence intervals are entirely below zero, and none beats random entries
using the same exits at the 5% level. Even before costs, holdout average R is
essentially zero or negative (range -0.058 to +0.006).

## Pre-registered periods and costs

- Data: public `ejtraderLabs/historical-data` CSVs for EUR/USD, GBP/USD,
  USD/JPY and XAU/USD, H4/H1/M15 only (no M5/M1).
- Development: 2014-01-01 to 2018-12-31 UTC.
- Final untouched holdout: 2019-01-01 to 2020-12-31 UTC.
- Quarantined and not used for pass/fail: 2021-01-01 to 2022-03-04 UTC (the
  prior sandbox report showed aggregate results for the final months of data).
- Costs (assumed, not broker quotes): full spread in ticks EUR/USD 10,
  GBP/USD 14, USD/JPY 12, XAU/USD 30; slippage 20% of spread per side. Entry,
  stop and time exits pay half spread plus slippage; a target exit pays half
  spread only. A setup is rejected when spread is 20% or more of stop distance.
- Pass criteria: at least 200 trades, positive average R after costs on the
  holdout, 95% CI strictly above zero, and one-sided random-entry p < 0.05
  (1,000 random schedules, seed 1979, matching direction mix and trade count).
- KEEP also requires positive net average R in development; FIX requires
  positive gross average R in both periods. 95% CI uses 10,000 percentile
  bootstrap resamples (seed 1979).

## Pooled verdicts (four instruments)

| Strategy | Dev gross avgR | Dev net avgR | Holdout gross avgR | Holdout net avgR | Holdout net trades | 95% CI (net) | Random p (net) | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| EMA trend following | -0.0106 | -0.1641 | -0.0157 | -0.1666 | 3638 | -0.2214 to -0.1109 | 0.5345 | RETIRE |
| Momentum breakout | 0.0037 | -0.1539 | -0.0166 | -0.1580 | 2463 | -0.2252 to -0.0901 | 0.4176 | RETIRE |
| Trend pullback | 0.0087 | -0.1669 | -0.0102 | -0.1613 | 3553 | -0.2170 to -0.1058 | 0.4615 | RETIRE |
| S/R reversal | -0.0055 | -0.1632 | -0.0181 | -0.1658 | 4218 | -0.2154 to -0.1151 | 0.4915 | RETIRE |
| Gold/silver specialist | -0.0033 | -0.2164 | -0.0576 | -0.1976 | 927 | -0.3024 to -0.0914 | 0.8901 | RETIRE |
| Forex specialist | -0.0653 | -0.1941 | 0.0057 | -0.1328 | 2126 | -0.2067 to -0.0610 | 0.1059 | RETIRE |

Additional pooled diagnostics:

| Strategy | Dev gross trades | Dev net trades | Holdout gross PF | Holdout net PF | Holdout net max DD (R) |
| --- | ---: | ---: | ---: | ---: | ---: |
| EMA trend following | 9914 | 9794 | 0.979 | 0.797 | 606.0 |
| Momentum breakout | 6780 | 6359 | 0.978 | 0.809 | 394.4 |
| Trend pullback | 9843 | 9452 | 0.986 | 0.805 | 590.2 |
| S/R reversal | 11300 | 10868 | 0.976 | 0.799 | 703.4 |
| Gold/silver specialist | 2552 | 2474 | 0.923 | 0.760 | 189.2 |
| Forex specialist | 5687 | 5712 | 1.008 | 0.838 | 289.4 |

The trade-count criterion (>= 200) is met by every strategy, but all three
performance criteria fail for every strategy. The `FIX` category is also empty:
no strategy shows positive gross average R in both development and holdout.
Two development gross averages are barely positive (momentum breakout +0.0037,
trend pullback +0.0087), but both turn negative on holdout, so the pre-registered
rule classifies them as RETIRE.

## Holdout net results by instrument (diagnostic only)

The primary test is pooled across the four instruments. Per-instrument results
are diagnostics and do not rescue a strategy that fails the pooled test.

| Strategy | Instrument | Trades | Win rate | Avg R | Total R | PF | Max DD (R) | 95% CI | Random p |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| EMA trend following | EUR/USD | 941 | 0.240 | -0.159 | -149.48 | 0.806 | 153.3 | -0.265 to -0.051 | 0.328 |
| EMA trend following | GBP/USD | 961 | 0.251 | -0.112 | -107.54 | 0.861 | 115.1 | -0.217 to -0.006 | 0.264 |
| EMA trend following | USD/JPY | 894 | 0.214 | -0.261 | -232.94 | 0.696 | 245.3 | -0.367 to -0.157 | 0.851 |
| EMA trend following | XAU/USD | 842 | 0.246 | -0.138 | -116.05 | 0.830 | 116.1 | -0.251 to -0.025 | 0.554 |
| Momentum breakout | EUR/USD | 637 | 0.221 | -0.228 | -145.05 | 0.729 | 161.6 | -0.352 to -0.098 | 0.750 |
| Momentum breakout | GBP/USD | 653 | 0.250 | -0.086 | -55.83 | 0.894 | 76.4 | -0.216 to 0.048 | 0.168 |
| Momentum breakout | USD/JPY | 585 | 0.217 | -0.225 | -131.57 | 0.738 | 146.8 | -0.358 to -0.091 | 0.617 |
| Momentum breakout | XAU/USD | 588 | 0.252 | -0.096 | -56.71 | 0.879 | 57.1 | -0.233 to 0.046 | 0.341 |
| Trend pullback | EUR/USD | 977 | 0.255 | -0.088 | -86.23 | 0.890 | 121.5 | -0.195 to 0.019 | 0.052 |
| Trend pullback | GBP/USD | 936 | 0.253 | -0.098 | -91.27 | 0.879 | 114.4 | -0.207 to 0.011 | 0.196 |
| Trend pullback | USD/JPY | 794 | 0.213 | -0.253 | -200.55 | 0.707 | 204.9 | -0.362 to -0.136 | 0.766 |
| Trend pullback | XAU/USD | 846 | 0.216 | -0.231 | -195.14 | 0.725 | 208.3 | -0.339 to -0.120 | 0.972 |
| S/R reversal | EUR/USD | 1110 | 0.244 | -0.132 | -146.06 | 0.838 | 154.8 | -0.230 to -0.034 | 0.175 |
| S/R reversal | GBP/USD | 1092 | 0.244 | -0.122 | -133.50 | 0.849 | 149.9 | -0.222 to -0.020 | 0.277 |
| S/R reversal | USD/JPY | 1037 | 0.211 | -0.268 | -277.38 | 0.691 | 287.5 | -0.362 to -0.173 | 0.878 |
| S/R reversal | XAU/USD | 979 | 0.242 | -0.145 | -142.41 | 0.821 | 151.5 | -0.248 to -0.039 | 0.627 |
| Gold/silver specialist | XAU/USD | 927 | 0.230 | -0.198 | -183.14 | 0.760 | 189.2 | -0.301 to -0.092 | 0.890 |
| Forex specialist | EUR/USD | 760 | 0.263 | -0.065 | -49.72 | 0.918 | 73.2 | -0.185 to 0.059 | 0.029 |
| Forex specialist | GBP/USD | 731 | 0.248 | -0.105 | -76.83 | 0.871 | 88.6 | -0.228 to 0.021 | 0.246 |
| Forex specialist | USD/JPY | 635 | 0.214 | -0.245 | -155.79 | 0.714 | 165.8 | -0.370 to -0.114 | 0.738 |

`Gold/silver specialist` only produces decisions for XAU/USD and
`Forex specialist` only for the three FX pairs by design. One diagnostic cell,
`Forex specialist` on EUR/USD, has a random-entry p of 0.029 (it is less bad
than random entries), but its average R is still -0.065 with a confidence
interval spanning zero, and the pooled strategy fails all performance criteria.
`Trend pullback` on EUR/USD is borderline on the random-entry test (p = 0.052)
for the same reason: both it and random entries lose money. These are not edges.

## Interpretation

1. **No evidence of edge before costs.** Pooled holdout gross average R ranges
   from -0.058 to +0.006, with all 95% confidence intervals spanning zero and
   every random-entry p well above 0.05. The strategies are statistically
   indistinguishable from, or worse than, random entries with the same exits.
2. **Costs make the result clearly negative.** With the configured spread and
   slippage assumptions, holdout average R drops to roughly -0.13 to -0.20 per
   trade. With 2,126 to 4,218 holdout trades per strategy, this is a large
   cumulative loss (-282R to -699R pooled) and deep drawdowns.
3. **No strategy passes.** All six fail the positive-net-average, CI-above-zero
   and beats-random criteria, and all six fail the gross-edge fallback for FIX.
   The pre-registered verdict is RETIRE for all six.

## Live retirement

On explicit user approval after these verdicts, all six strategy evaluators
were retired from live signal publishing:

- `Engine.run_analysis` still fetches data and publishes market analysis, but it
  no longer imports or calls `evaluate_strategies`. It records an empty decision
  list, no score and the rejection reason "All strategy evaluators are retired
  from live signal publishing; analysis remains available but no new signals are
  generated."
- The engine creates no new signals on bootstrap or refresh. Previously
  persisted signals remain in storage and continue through the normal lifecycle
  resolution, expiry or cancellation; none are silently deleted or rewritten.
- `GET /api/v1/engine` reports `policy.liveSignalPublishing: false`.
- `backend/powersignals_engine/strategies.py` is retained unchanged in logic as
  research-only code for `Backtester`, the edge-study scripts and parity tests.
  No new strategy, model or indicator was added, and no parameters were tuned.

## Unavoidable differences from the live engine

- Only H4/H1/M15 data is available; live uses five timeframes (H4/H1/M15/M5/M1)
  with 260-bar history. The backtest slices up to 320 bars per timeframe, so
  multi-timeframe scores and alignment differ from live.
- CSV timestamps assume broker time = New York + 7 hours (no timezone metadata
  was supplied).
- Backtest enters at the next M15 open with configured costs; live enters at
  the last closed M15 close with broker execution, active-signal locks, market
  limits and minimal lot sizes.
- Spreads and slippage are research assumptions, not live broker quotes; swaps,
  commissions, requotes and exact broker contract specifications are not
  modelled.
- Synthetic indices and crypto are not covered; no generated or simulated data
  was used as if it were real.
- The fast last-value analysis used only by the study script was checked against
  the live `analyze_timeframe`/`analyze_market` on synthetic tests and on 104
  real EUR/USD M15 bars (no differences in fields, decisions or scores). The
  production engine was not modified.

## Reproduction

Run from `backend/` with the public CSV data extracted locally:

```
.venv\Scripts\python.exe scripts\strategy_edge_study.py <data-dir> --workers 4 --output edge_raw.json --summary edge_summary.json --compact edge_summary_compact.json
.venv\Scripts\python.exe scripts\edge_report.py edge_summary_compact.json
```

The trimmed numeric record (pooled and per-instrument summaries, verdicts,
configuration) is committed at
[`edge_evaluation_results.json`](edge_evaluation_results.json). Tests for the
study helpers and analysis parity are in `backend/tests/test_edge_study.py`.
