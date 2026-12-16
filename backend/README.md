# Powersignals engine

Local FastAPI service for market ingestion, technical analysis, deterministic strategies, scoring, signal lifecycle, SSE/WebSocket distribution and backtesting. It is informational only: it has no broker connection and no order-execution endpoint.

## Requirements

- Python 3.11+ (3.15 used for delivery validation)
- Windows 10 or a POSIX host
- No API key for the default Deriv public provider or simulated mode

## Setup

From the repository root:

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

or start it through Node:

```powershell
npm run engine
```

## Run

```powershell
.\.venv\Scripts\python.exe -m powersignals_engine
```

Defaults: `127.0.0.1:8000`, Deriv public provider, SQLite at `backend/data/powersignals.db`.

- Interactive API docs: `http://127.0.0.1:8000/docs`
- Health: `http://127.0.0.1:8000/health`
- Engine status: `http://127.0.0.1:8000/api/v1/engine`

The engine synchronizes `utc_now` to Deriv's server time. Candle closure, staleness, expiry and sessions use that market clock, not the host wall clock. Provider status reports `clockOffsetSeconds`, `clockSource`, `clockSyncedAt` and `marketNow`.

## Test

```powershell
.\.venv\Scripts\python.exe -m pytest
```

Tests run with the simulated provider and temporary SQLite databases. They do not place orders or depend on a live provider.

A read-only live check of the Deriv clock and candle closure is available from the repository root:

```powershell
backend\.venv\Scripts\python.exe backend\scripts\verify_deriv_clock.py
```

## Package layout

| Module | Responsibility |
| --- | --- |
| `models.py` | Domain models, the frontend JSON contract and the provider-synchronized market clock |
| `config.py` | Environment settings, bounds and defaults |
| `instruments.py` | Exact provider symbol registry, precision, sessions |
| `indicators.py` | Causal technical indicators |
| `analysis.py` | Multi-timeframe analysis, levels, patterns |
| `sessions.py` | DST-correct sessions and quality |
| `strategies.py` | Six deterministic setup evaluators |
| `scoring.py` | Direction-aware 0–100 score and bands |
| `risk.py` | ATR stop, 1R/2R/3R targets, tick alignment, cost rejection |
| `lifecycle.py` | State machine, stop-first ambiguity, gaps |
| `aggregation.py` | Tick → M1 aggregation, duplicates, out-of-order |
| `storage.py` | SQLite candles, signals, events, outcomes, notifications, backtests |
| `notifications.py` | Idempotent local notification records |
| `stream.py` | Bounded broker, replay, dedupe, SSE/WS framing |
| `providers/` | Deriv, Twelve Data and simulated adapters |
| `engine.py` | Bootstrap, orchestration, publication, projections |
| `backtest.py` | Costs, next-bar entries, splits, baseline, metrics |
| `api.py` | FastAPI endpoints and streams |
| `__main__.py` | Uvicorn entrypoint |

## Configuration

Every setting is an environment variable. See [docs/DATA_PROVIDER_CONFIGURATION.md](../docs/DATA_PROVIDER_CONFIGURATION.md) for the full table. Common overrides:

```powershell
$env:POWERSIGNALS_PROVIDER = "simulated"
$env:POWERSIGNALS_PORT = "8010"
$env:POWERSIGNALS_MIN_CONFIDENCE = "70"
```

Provider keys must be in the process environment:

```powershell
$env:POWERSIGNALS_PROVIDER = "twelvedata"
$env:TWELVE_DATA_API_KEY = "<key>"
```

Never commit keys or the database.

## Invariants

- Closed candles only for final signals.
- Feed-relative decisions use the provider-synchronized clock, not the host wall clock.
- One active signal per instrument.
- No volume fabrication.
- Confidence is not a probability.
- Stop-first on ambiguous candles.
- Terminal lifecycle states are immutable.
- Bounded stream resources.
- No live execution.

See [docs/MARKET_DATA_ARCHITECTURE.md](../docs/MARKET_DATA_ARCHITECTURE.md), [docs/SIGNAL_LIFECYCLE.md](../docs/SIGNAL_LIFECYCLE.md), [docs/LIVE_DERIV_AUDIT.md](../docs/LIVE_DERIV_AUDIT.md), [docs/BACKTESTING_GUIDE.md](../docs/BACKTESTING_GUIDE.md) and [docs/api-reference.md](../docs/api-reference.md).
