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
8. **Causal analog memory.** When the memory guard is enabled, the verdict at each decision bar uses only that closed M15 slice; future bars cannot change it.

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

## Analog memory guard

The backtest runs the same scoring and risk gates as the live engine, including the causal analog-memory guard. It is enabled by default; `POWERSIGNALS_MEMORY_GUARD=false` disables it for both live analysis and API backtests, and the effective flag is reported in `request.memoryGuard`. A reliable memory disagreement caps the score at 64 (no trade) and increases `rejected.score`; agreement never adds score, so a setup is never double-counted by memory. The guard reads only the closed M15 slice ending at each decision bar. See [OPEN_SOURCE_SIGNAL_UPGRADE.md](OPEN_SOURCE_SIGNAL_UPGRADE.md) for the measured guard-on/guard-off comparisons.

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
- `rejected` counts by reason: `score`, `risk`, `session`, `insufficient_history`, `no_setup`.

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
- It does not model broker contract specifications (lot size, contract size, margin, swap, commission) or ingest live broker spreads; it uses configured spread and slippage ticks.
- Synthetic indices are not registered in the instrument registry yet, so Deriv synthetics are not backtestable through this API until they are added with their contract specs.
- History depth limits matter: during Sprint 1 verification Deriv returned about 2,000 M1 candles (and about 600 M15) for a larger request, and ccxt returned 5,000 M1 candles per call, so longer M15 windows can show `rejected.insufficient_history` rather than borrowing future bars.

## Importing TradingView CSV history

`backend/powersignals_engine/tradingview_csv.py` imports TradingView-exported OHLCV rows as closed historical candles labelled `tradingview-export`. It accepts Unix seconds, Unix milliseconds or ISO dates, common header names (`time`/`date`/`datetime`, `volume`/`vol`), and UTF-8 BOM files. It rejects missing required columns, malformed or non-positive prices, duplicate timestamps and empty data instead of silently shifting the window.

```python
from pathlib import Path
from powersignals_engine.models import Timeframe
from powersignals_engine.tradingview_csv import load_tradingview_csv

candles = load_tradingview_csv(
    Path("data/BTCUSD_15m.csv"),
    symbol="BTC/USD",
    timeframe=Timeframe.M15,
)
```

This is a history-import helper, not a live provider. No TradingView-exported files were present in the workspace during Sprint 1, so the recorded backtests used live ccxt and Deriv history; export your own history for the symbols and timeframes you want to test.

## Comparing guard on vs off

`backend/scripts/backtest_comparison.py` fetches public history through the engine provider adapters and runs the same backtest twice (memory guard on and off), printing progress and a JSON comparison:

```powershell
cd backend
.\.venv\Scripts\python.exe scripts\backtest_comparison.py --provider ccxt --instrument BTC/USD --bars 500
.\.venv\Scripts\python.exe scripts\backtest_comparison.py --provider deriv --instrument EUR/USD --bars 500
```

Use `--output path.json` to keep the result. The output keeps `noLookAhead: true`, `profitableClaim: false` and small-sample warnings; it never constitutes a profitability claim.

## Persistence

Backtest requests and results are stored in the `backtests` table as JSON with a creation time. `GET /api/v1/backtests/{id}` returns a stored result. The API runs at most one backtest at a time (a semaphore), so an expensive request cannot starve the engine.

## Reproducing

The strategies and indicators are deterministic. Given the same candles, settings and costs, the same trades result. Provider history can change as the provider revises candles; record the retrieval time when comparing runs.

See [QUANTITATIVE_STRATEGIES.md](QUANTITATIVE_STRATEGIES.md), [SIGNAL_SCORING_MODEL.md](SIGNAL_SCORING_MODEL.md) and [TESTING_AND_VALIDATION.md](TESTING_AND_VALIDATION.md).
