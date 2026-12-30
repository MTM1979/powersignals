# Market data architecture

This document describes how market observations move from an authorized provider to the Powersignals web app and extension. It covers the real implementation in `backend/powersignals_engine/`, not an aspirational design.

## Principles

1. **Provider adapters, not provider coupling.** Every source implements the same `MarketDataProvider` protocol. The engine, analysis and strategies do not import a provider SDK directly.
2. **UTC everywhere, anchored to the market clock.** Provider timestamps are normalized to timezone-aware UTC datetimes. Feed-relative decisions use a clock synchronized to the provider's server time, not the host wall clock.
3. **Declared provenance.** Every provider status carries a `FeedMode`: `live`, `delayed`, `simulated` or `historical`. The UI never upgrades a label.
4. **Closed candles only for final signals.** A signal is generated from completed candles unless a strategy explicitly records an intrabar override. Candle confirmation is a first-class field.
5. **No invented values.** Missing volume, missing sessions, stale quotes and unsupported symbols remain explicitly unavailable.
6. **Separate stores.** Market candles are stored separately from signals, lifecycle events, outcomes, notifications and backtests.

## Component map

| Component | Module | Responsibility |
| --- | --- | --- |
| Instrument registry | `instruments.py` | Exact provider symbol, precision, tick size, pip size, sessions and coverage note |
| Provider protocol | `providers/base.py` | History, ticks, status, capabilities |
| Deriv adapter | `providers/deriv.py` | Public keyless WebSocket history and tick subscription |
| Twelve Data adapter | `providers/twelvedata.py` | REST history only; delayed label; no ticks |
| Simulated adapter | `providers/simulated.py` | Deterministic offline candles and ticks |
| Provider factory | `providers/__init__.py` | Configuration-driven selection |
| Aggregation | `aggregation.py` | Tick → M1 candle, duplicate/out-of-order handling, closure |
| Storage | `storage.py` | SQLite candles, signals, events, outcomes, notifications, backtests |
| Analysis | `analysis.py` | Indicators, structure, patterns and multi-timeframe snapshot |
| Strategies | `strategies.py` | Six deterministic setup generators, research/backtest only (retired from live publishing) |
| Scoring | `scoring.py` | Direction-aware confidence and bands |
| Risk | `risk.py` | ATR stop and 1R/2R/3R targets with tick alignment |
| Lifecycle | `lifecycle.py` | Closed-candle outcome resolution |
| Engine | `engine.py` | Bootstrap, orchestration, publication, projections |
| Distribution | `stream.py`, `api.py` | SSE, WebSocket, replay, dedupe, client limits |

## Instrument mapping

The registry contains the requested forex, crypto, global-index, US-index and metals categories. Each row records:

- the exact `provider_symbol` sent to the provider;
- display name, market and instrument kind;
- decimal precision and tick size;
- pip size where the convention differs from the tick;
- a contract note and a coverage note;
- the sessions in which the instrument is expected to trade.

Deriv OTC index symbols are **provider trackers**, not exchange cash indices. The registry says so in every coverage note, and the UI must not present them as the cash index. A missing mapping is a hard failure: the engine does not silently substitute a similarly named symbol.

The `POWERSIGNALS_INSTRUMENTS` environment variable can restrict the active set to registry keys. It cannot add an unverified symbol at runtime.

## Ingestion flow

```text
provider history/tick
        │
        ▼
normalize to Candle/Tick (UTC, symbol, timeframe, closed flag)
        │
        ▼
validate identity, OHLC geometry, timestamp order, duplicates
        │
        ├──► SQLite candles (separate table, indexed by symbol/timeframe/time)
        │
        ▼
aggregate ticks into M1 when the provider supplies ticks
        │
        ▼
analyse M1/M5/M15/M30/H1/H4/D1 on closed candles
        │
        ▼
strategy decisions → scoring → risk geometry → validation
        │
        ▼
signal + lifecycle events → SQLite → SSE/WebSocket → web app/extension
```

### Normalization

- Provider symbols are mapped through the registry; the internal key is the display symbol (for example `EUR/USD`).
- Epoch seconds and ISO strings become timezone-aware UTC datetimes.
- Numeric strings are parsed once at the adapter boundary. Malformed rows are rejected or skipped with a provider error; they are not repaired into plausible prices.
- OHLC rows must satisfy `low <= open/close <= high` and positive prices.
- Duplicate candles for the same symbol/timeframe/open time are collapsed; the newest complete row wins during history ingestion.
- Out-of-order history is sorted before use. Out-of-order ticks are rejected if they predate the current aggregation bucket, and counted.

### Tick aggregation

`aggregation.py` maintains one M1 bucket per instrument:

- A tick at or after the next minute boundary closes the prior bucket and opens a new one.
- A tick before the current bucket is rejected as out-of-order.
- A duplicate timestamp/price tick does not create a second candle.
- The closed candle carries `is_closed=True`; the open bucket is never used for a final signal.
- Late ticks do not rewrite a closed candle. The next history refresh reconciles the provider's final candle.

### Market clock alignment

Deriv candles and ticks carry server epochs. A host clock can be wrong by hours, so the engine does not use host time for closure, staleness, expiry or sessions.

- `models.utc_now()` returns host time corrected by a process-wide offset.
- The Deriv adapter requests `{"time":1}` before the first history fetch, on every tick-stream connection, and when the last sync is older than 60 seconds.
- The local observation time is the midpoint of the request's send and receive times; the server epoch is treated as whole-second precision and shifted to the middle of that second. This removes half the round-trip as a systematic bias.
- A candle is marked closed only after its close boundary has passed by a 0.5-second grace.
- Provider status exposes `clockOffsetSeconds`, `clockSource`, `clockSyncedAt` and `marketNow`.
- A signal whose stored publication time is more than two minutes ahead of the synchronized clock is cancelled with an explicit lifecycle event. Its original timestamps are preserved for audit.
- The repeatable live check is `backend/scripts/verify_deriv_clock.py`.

This behavior was added after a live audit found that a host clock one day fast caused the in-progress M1 candle to be marked closed and a fresh tick to be marked stale. See [LIVE_DERIV_AUDIT.md](LIVE_DERIV_AUDIT.md).

### Reconnection and staleness

- The Deriv adapter opens a dedicated history WebSocket and a separate tick WebSocket.
- Requests are serialized where the protocol requires it; a reconnect closes the old socket and re-subscribes.
- Reconnect delay starts at 1 second, grows by 1.8× to a 30-second cap, and is jittered by 0.8–1.2× to avoid synchronized retry storms.
- The provider status exposes `state`, `connectedAt`, `lastMessageAt`, `lastTickAt`, `lastError`, `reconnects`, `stale` and the clock fields.
- The provider reports `stale` when no tick has arrived for 90 seconds. The engine watchdog uses `max(90, POWERSIGNALS_STALE_SECONDS)` for interruption notices and per-signal staleness.
- The engine keeps publishing status even when the provider is stale, so the UI can show the degradation.
- On stream reconnect, the client receives a snapshot or a replay gap event; it never assumes continuity.
- A tick that crosses a skipped bucket closes the prior aggregated candle and opens a new bucket. Missing buckets are not fabricated; the next history refresh reconciles provider OHLC.

### Failover

Failover is permitted only between providers that have a verified mapping for the same instrument and a compatible feed mode. The shipped configuration does not silently fail over Deriv live data to a delayed provider. If a fallback would change the freshness label, the UI must show the new label. Twelve Data is a deliberate REST-history adapter, not a transparent live replacement.

## Timeframes

Internal timeframes are `M1`, `M5`, `M15`, `M30`, `H1`, `H4` and `D1`. The analysis snapshot uses all seven where history is available. The engine's declared setup timeframe is M15; lifecycle resolution uses closed M1 candles for timing precision.

The frontend contract uses lowercase labels: `1m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1d`.

## Storage boundaries

| Table | Contents |
| --- | --- |
| `candles` | OHLC, symbol, timeframe, open/close time, closed flag, provider |
| `signals` | Signal identity, market, strategy, direction, levels, score, mode, status |
| `signal_events` | Every lifecycle transition with timestamp, price, reason, candle time, sequence |
| `signal_outcomes` | Final state, R multiple, resolved time |
| `notifications` | Idempotency keys and delivery records |
| `backtests` | Request and result JSON with creation time |

Indexes cover symbol, market, strategy, timeframe, creation time and lifecycle state. Candles and signal history are deliberately separate: deleting or compacting candles must not erase the signal audit trail.

## Known limitations

- Deriv public data is the only live source exercised against a real endpoint in this repository. Live checks verified a real tick, a closed M1 aggregation, server-clock synchronization, and correct in-progress-candle handling. Long-run stability, reconnection under network failure and multi-day uptime are not verified. See [LIVE_DERIV_AUDIT.md](LIVE_DERIV_AUDIT.md).
- Twelve Data, Alpha Vantage and Polygon/Massive require credentials and licensing review. Their adapters are either REST-history-only or absent; see [DATA_PROVIDER_CONFIGURATION.md](DATA_PROVIDER_CONFIGURATION.md).
- Deriv OTC trackers are not exchange cash indices.
- Spot forex and Deriv synthetic instruments do not supply genuine centralized volume. Volume indicators remain unavailable.
- No provider in this repository supplies a verified economic calendar. News filtering is shown as unavailable.

See [DATA_PROVIDER_CONFIGURATION.md](DATA_PROVIDER_CONFIGURATION.md), [WEBSOCKET_API.md](WEBSOCKET_API.md) and [TESTING_AND_VALIDATION.md](TESTING_AND_VALIDATION.md).
