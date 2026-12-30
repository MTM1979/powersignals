# Backtesting guide

The backtester is in `backend/powersignals_engine/backtest.py`. It tests the same strategies, scoring, risk and session rules used by the live engine against historical candles. It is a historical measurement tool, **not a profitability claim**.

## Non-negotiable assumptions

1. **No look-ahead.** A setup evaluated on bar *i* is entered at bar *i+1*'s open. No indicator reads a future bar.
2. **Explicit costs.** Entries pay configured spread plus slippage ticks. Exit prices are adjusted conservatively.
3. **Gap-aware stops.** A gap through a stop fills at the worse open, never at the stop price.
4. **Gap-aware targets.** A gap through a target never fills better than the target.
5. **Stop-first ambiguity.** If a candle touches both the stop and a target, the stop wins.
6. **No partial policy.** The simulation targets TP3 and keeps the original stop. Targets reached before a stop are reported, but the R outcome is not blended as if a partial exit had occurred.
7. **Closed bars only.** Every bar used for a decision is closed.

## Request

`POST /api/v1/backtests`

```json
{
  "instrument": "EUR/USD",
  "bars": 400,
  "max_hold_bars": 96,
  "walk_forward": 0.7,
  "baseline_interval": 20,
  "min_confidence": 65
}
```

| Field | Bounds | Meaning |
| --- | --- | --- |
| `instrument` | registry key | Must map to a verified provider symbol |
| `bars` | 220–1200 | M15 bars prepared from history |
| `max_hold_bars` | 4–1000 | Time exit horizon |
| `walk_forward` | 0.5–0.9 | In-sample fraction; the remainder is out-of-sample |
| `baseline_interval` | 5–200 | Bar interval for the deterministic long-only baseline |
| `min_confidence` | 0–100 | Score gate, matching the live default of 65 |

The backtest requires H4, H1, M15, M5 and M1 history for the instrument. Missing timeframes fail the request; they are not silently substituted.

## Validation split

The M15 series is split at `walk_forward` (default 70%). The warm-up region is excluded from trade entries. Results are reported separately for:

- **in-sample** — the earlier segment;
- **out-of-sample** — the later, untouched segment;
- **overall** — both segments combined.

A strategy that only looks good in-sample has not demonstrated anything. The route returns `warnings` when the out-of-sample sample is small (fewer than 30 trades) and always sets `profitableClaim: false`.

## Baseline

A deterministic long-only baseline enters on a fixed bar interval (`baseline_interval`), uses the same cost and exit rules, and is reported alongside the strategies. If the strategy cannot beat a naive baseline after costs on out-of-sample data, that is the honest result.

## Metrics

Each segment reports:

- `trades`, `wins`, `losses`, `timeExits`, `ambiguousStops`;
- `winRate` (may be `null` with no trades);
- `totalR`, `averageR`, `medianR`;
- `profitFactor` (`null` when gross loss is zero);
- `expectancyR`;
- `maxDrawdownR`;
- `barsExamined`, `setups`, `tradesPerHundredBars`, `exposureBars`;
- `rejected` counts by reason: `score`, `risk`, `session`, `insufficient_history`, `no_setup` (plus `memory` when the research gate is on).

R is measured against the signal's own stop distance. A win rate without the sample size, the costs and the out-of-sample split is not meaningful.

## Reading the result

- **Observation counts first.** A 70% win rate over 12 trades is noise. The response includes the counts so the claim can be sized correctly.
- **Out-of-sample first.** The in-sample segment is where the rules were developed; the out-of-sample segment is the check.
- **Costs matter.** Spread and slippage are configured assumptions, not a broker quote. Change them and re-run before believing a thin edge.
- **Ambiguous stops count as losses.** `ambiguousStops` shows how often the conservative rule fired.
- **Time exits are not wins.** `timeExits` is separate from `wins`.

## What the backtester does not prove

- It does not prove future profitability.
- It does not model broker execution, requotes, swap, commission, margin or liquidity.
- It does not model partial fills or partial position management.
- It does not have a verified economic calendar, so news filtering is absent.
- It does not establish live-provider uptime or data quality.
- Simulated-provider backtests exercise the code, not the market.

## Persistence

Backtest requests and results are stored in the `backtests` table as JSON with a creation time. `GET /api/v1/backtests/{id}` returns a stored result. The API runs at most one backtest at a time (a semaphore), so an expensive request cannot starve the engine.

## Reproducing

The strategies and indicators are deterministic. Given the same candles, settings and costs, the same trades result. Provider history can change as the provider revises candles; record the retrieval time when comparing runs.

See [QUANTITATIVE_STRATEGIES.md](QUANTITATIVE_STRATEGIES.md), [SIGNAL_SCORING_MODEL.md](SIGNAL_SCORING_MODEL.md) and [TESTING_AND_VALIDATION.md](TESTING_AND_VALIDATION.md).

## Exit costs

A stop or time exit pays half the spread plus slippage; a target pays the half spread only. Stop and target trigger prices are not spread-adjusted.

## Trade-memory gate (research only)

`Backtester(memory=TradeMemory())` vetoes a setup when its 20 most similar closed outcomes (same instrument and direction) average -0.10 R or worse. It is **not** used by the live engine or the API.

Run of 2026-12-30, September 2021 to March 2022, H4/H1/M15 only (no M1/M5), public ejtraderLabs candles, assumed spreads (see `backend/scripts/research_backtest.py`):

| Instrument | Variant | Trades | Win rate | Total R | Avg R | PF | Max DD (R) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| EUR/USD | baseline | 336 | 22.0% | -83.8 | -0.249 | 0.7 | 102.0 |
| EUR/USD | memory | 204 | 23.5% | -44.7 | -0.219 | 0.73 | 61.2 |
| GBP/USD | baseline | 366 | 22.7% | -75.1 | -0.205 | 0.75 | 99.3 |
| GBP/USD | memory | 283 | 22.3% | -69.7 | -0.246 | 0.7 | 95.4 |
| USD/JPY | baseline | 332 | 23.2% | -68.2 | -0.206 | 0.75 | 92.3 |
| USD/JPY | memory | 274 | 23.7% | -51.9 | -0.189 | 0.77 | 71.0 |
| XAU/USD | baseline | 352 | 25.9% | -54.4 | -0.155 | 0.81 | 73.6 |
| XAU/USD | memory | 295 | 24.1% | -56.4 | -0.191 | 0.77 | 80.9 |

Every variant lost after costs. The gate raised average R on EUR/USD and USD/JPY and lowered it on GBP/USD and XAU/USD, so it shows no reliable edge and stays off.

```bash
cd backend
PYTHONPATH=. python scripts/research_backtest.py <data-dir> --instrument EUR/USD --windows 11
```
