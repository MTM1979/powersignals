# Operations and configuration

This guide covers running the local engine, its configuration surface and routine recovery. Setup is in [WINDOWS_10_SETUP.md](WINDOWS_10_SETUP.md).

## Process topology

```text
npm run engine  ──►  backend/.venv/Scripts/python.exe -m powersignals_engine
                      │
                      ├── provider WebSocket (Deriv) or REST (Twelve Data) or simulated
                      ├── SQLite: backend/data/powersignals.db
                      ├── analysis loop (every POWERSIGNALS_ANALYSIS_INTERVAL seconds)
                      ├── lifecycle loop (closed M1 candles, expiry, stale watchdog)
                      └── HTTP/SSE/WS on 127.0.0.1:8000

npm run dev     ──►  Vite on 127.0.0.1:5173
```

The app and engine are separate processes. The app can run without the engine and falls back to the static/demo feed; the engine can run without the app and serves the API and interactive docs at `/docs`.

## Health checks

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
Invoke-RestMethod http://127.0.0.1:8000/api/v1/engine
Invoke-RestMethod http://127.0.0.1:8000/api/v1/providers
```

`/health` returns `ok`, `startupError`, provider, feed mode, running state, last analysis, database path, candle/signal counts, stream stats and session label. A reachable server with `ok: false` means startup failed; read `startupError`.

## Configuration

All engine settings are environment variables read at process start. Changing one requires restarting `npm run engine`.

| Variable | Default | Notes |
| --- | --- | --- |
| `POWERSIGNALS_PROVIDER` | `deriv` | `deriv`, `ccxt`, `twelvedata`, `simulated` |
| `POWERSIGNALS_CCXT_EXCHANGES` | `binance,bybit,okx` | ccxt exchange fallback order |
| `POWERSIGNALS_MEMORY_GUARD` | `true` | Causal analog-memory guard (live and backtests) |
| `POWERSIGNALS_DATA_MODE` | `auto` | `auto`, `live`, `simulated` |
| `POWERSIGNALS_HOST` | `127.0.0.1` | Do not expose without authentication |
| `POWERSIGNALS_PORT` | `8000` | |
| `POWERSIGNALS_DB_PATH` | `backend/data/powersignals.db` | SQLite file |
| `POWERSIGNALS_CORS_ORIGINS` | local app origins | Comma-separated |
| `POWERSIGNALS_INSTRUMENTS` | all registry keys | Comma-separated registry keys |
| `POWERSIGNALS_ANALYSIS_INTERVAL` | `60` | Seconds |
| `POWERSIGNALS_HISTORY_COUNT` | `260` | Candles per timeframe |
| `POWERSIGNALS_HISTORY_CONCURRENCY` | `3` | Concurrent history requests |
| `POWERSIGNALS_MAX_SIGNALS_PER_MARKET` | `3` | Active-signal cap |
| `POWERSIGNALS_MIN_CONFIDENCE` | `65` | Publish threshold |
| `POWERSIGNALS_SPREAD_TICKS` | `1.0` | Configured assumption |
| `POWERSIGNALS_SLIPPAGE_TICKS` | `0.5` | Configured assumption |
| `POWERSIGNALS_STOP_ATR` | `1.5` | ATR stop multiplier |
| `POWERSIGNALS_MIN_STOP_TICKS` | `8` | Minimum stop distance |
| `POWERSIGNALS_SIGNAL_MAX_AGE_HOURS` | `24` | Expiry |
| `POWERSIGNALS_STALE_SECONDS` | `180` | Provider watchdog |
| `POWERSIGNALS_SIMULATED_SEED` | `1979` | Deterministic seed |
| `POWERSIGNALS_STREAM_REPLAY` | `500` | Replay buffer |
| `POWERSIGNALS_STREAM_QUEUE` | `100` | Per-client queue |
| `POWERSIGNALS_MAX_STREAM_CLIENTS` | `50` | Concurrent clients |
| `POWERSIGNALS_VERSION` | `2.0.0` | Reported version |
| `TWELVE_DATA_API_KEY` | empty | Required for `twelvedata` |
| `TWELVE_DATA_BASE_URL` | `https://api.twelvedata.com` | |

Frontend:

| Variable | Default | Notes |
| --- | --- | --- |
| `VITE_ENGINE_URL` | unset | Example `http://127.0.0.1:8000`; public |
| `VITE_SIGNAL_FEED_URL` | unset | Static JSON feed; takes precedence over the engine |
| `VITE_SIGNAL_FEED_MODE` | unset | Fallback label, not an override |

Never put a provider key in a `VITE_*` variable.

## Logs and diagnostics

The engine logs to the terminal that runs `npm run engine`. It has no file logger, log rotation or remote telemetry. Provider status exposes:

- `state`, `connectedAt`, `lastMessageAt`, `lastTickAt`;
- `lastError`, `reconnects`, `stale`;
- `clockOffsetSeconds`, `clockSource`, `clockSyncedAt`, `marketNow`;
- counts of rejected ticks or candles where applicable.

The market clock is synchronized from the provider's `time` response. If `clockSource` is `host`, no server-time sample has been received yet. A large `clockOffsetSeconds` means the host clock differs from the provider; feed-relative decisions are corrected, but the host clock should still be fixed for logs and other tools.

The stream exposes `client`, `published`, `dropped`, replay size and last event ID. `dropped > 0` means a client fell behind and received a gap notice; it is not silent data loss.

## Routine operations

### Start

```powershell
npm run engine
```

### Stop

`Ctrl+C` in the engine terminal. The lifespan handler stops the provider, cancels background loops and closes the broker.

### Restart after a configuration change

Stop, set the variable, start again. In-memory state (replay buffer, provider connection) is rebuilt; SQLite state persists.

### Reset local history

Stop the engine, then:

```powershell
Remove-Item backend\data\powersignals.db
```

The next start recreates the schema and bootstraps history. This deletes signals, events, outcomes, notifications and backtests. It does not affect providers.

### Backup

Stop the engine and copy `backend/data/powersignals.db`. SQLite WAL files, if present, must be copied with it or checkpointed first. There is no built-in export.

### Change instruments

```powershell
$env:POWERSIGNALS_INSTRUMENTS = "EUR/USD,XAU/USD,BTC/USD"
npm run engine
```

Keys must exist in the registry. Unknown keys fail configuration; unverified symbols are not added at runtime.

## Failure handling

| Failure | Behavior |
| --- | --- |
| Provider startup fails | API still starts; `/health` reports `ok:false` and `startupError`; UI shows unreachable/degraded |
| Provider disconnects | Adapter reconnects with jittered exponential backoff (1s to 30s); status shows `reconnects` and `lastError` |
| No ticks for 90 seconds | Provider `stale` is true against the synchronized market clock; the engine watchdog uses `max(90, STALE_SECONDS)` for interruption notices and signal staleness; analysis may still use last closed candles |
| Host clock differs from provider | `clockOffsetSeconds` exposes the difference; feed-relative decisions use provider time; future-dated persisted signals are cancelled |
| History request fails | Instrument is skipped for that pass; the reason is exposed in market overview |
| Stream client limit | SSE 503; WebSocket close 1013 |
| Slow stream client | Oldest queued events dropped; `stream.gap` sent; client refetches |
| Backtest already running | HTTP 429; one backtest at a time |
| Invalid backtest bounds | HTTP 422 |
| Unknown instrument/analysis | HTTP 404 |
| Terminal signal cancel | HTTP 409 |

## Resource bounds

- One active signal per instrument; at most 3 per market.
- 260 candles per timeframe per instrument by default.
- Bounded history concurrency (3).
- Stream clients 50, replay 500, queue 100.
- One backtest at a time.
- No unbounded queues or timers.

## Security operations

- Keep the bind address on localhost.
- Do not commit `.env`, the database or the virtual environment.
- Rotate a provider key by restarting the engine with the new value; there is no key store.
- The engine has no operator authentication or per-user rate limiting. A reverse proxy must provide both if exposed.

See [DATA_PROVIDER_CONFIGURATION.md](DATA_PROVIDER_CONFIGURATION.md), [WEBSOCKET_API.md](WEBSOCKET_API.md) and [SECURITY_AND_DATA_LICENSING.md](SECURITY_AND_DATA_LICENSING.md).
