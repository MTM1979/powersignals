# Data provider configuration

Powersignals ships with one keyless live source (Deriv), one optional keyless crypto source (ccxt), one deterministic offline source and one optional REST-history adapter. This document states exactly what is implemented, what is verified and what remains unsupported. It does not repeat provider marketing claims.

## Implemented providers

| Provider | Feed mode | Transport | Ticks | History | Credentials | Status in this repository |
| --- | --- | --- | --- | --- | --- | --- |
| Deriv public market data | `live` | WebSocket | Yes | Yes | None for public data | Short real tick and closed M1 aggregation verified |
| ccxt (Binance/Bybit/OKX) | `live` | HTTPS REST | Polled public trades | Yes | None | Optional crypto-only adapter; public OHLCV and trade fetch exercised against live exchanges |
| Simulated | `simulated` | In-process | Yes | Yes | None | Fully exercised by the test suite and smoke checks |
| Twelve Data | `delayed` | HTTPS REST | No | Yes | `TWELVE_DATA_API_KEY` | Adapter implemented; **no real key was available, so live behavior is unverified** |
| Alpha Vantage | — | — | — | — | — | Evaluated, not implemented |
| Polygon/Massive | — | — | — | — | — | Evaluated, not implemented; paid licensing required |

No adapter claims unrestricted real-time access on a free tier. The Twelve Data adapter deliberately exposes REST history only and labels its observations delayed. It does not open a live WebSocket, and the engine does not present its history as live.

## Deriv public market data

The default provider uses:

- `wss://api.derivws.com/trading/v1/options/ws/public` for public market data;
- `active_symbols` to confirm the symbol;
- `ticks_history` with `style: "candles"` for history;
- `ticks` for live tick subscriptions.

The instrument registry maps internal keys such as `EUR/USD` to exact Deriv symbols such as `frxEURUSD`. The mapping was checked against the public symbol list. A short real request returned a `frxEURUSD` tick and a closed M1 candle aggregated from ticks.

The adapter synchronizes the engine clock to Deriv's `time` response before using candle closure or staleness. This is required because host clocks can be wrong by hours, while Deriv epochs are server time. Provider status reports `clockOffsetSeconds`, `clockSource`, `clockSyncedAt` and `marketNow`. The live check is `backend/scripts/verify_deriv_clock.py`; the defect that motivated it is documented in [LIVE_DERIV_AUDIT.md](LIVE_DERIV_AUDIT.md).

Deriv OTC index symbols are **provider trackers**. They are not the exchange-traded cash index. The registry and coverage notes say so explicitly. Do not describe them as the cash market.

The public endpoint needs no API key. The extension's separate Deriv account link uses a personal access token and App ID; that credential is never used by the Python engine and never written to disk.

Deriv's terms, symbol availability and public endpoint behavior can change. Review the current Deriv developer terms before redistributing data.

## ccxt crypto provider

ccxt is an optional crypto-only provider; Deriv remains the default for Forex, metals and all other desks.

```powershell
$env:POWERSIGNALS_PROVIDER = "ccxt"
$env:POWERSIGNALS_CCXT_EXCHANGES = "binance,bybit,okx"
npm run engine
```

Rules:

- `ccxt==4.6.0` is pinned in `backend/requirements.txt` and imported lazily. If it is missing, selecting `ccxt` raises a clear `ProviderError`; Deriv and simulated modes still work without it.
- Only mapped crypto instruments are served: `BTC/USD` -> `BTC/USDT`, `ETH/USD` -> `ETH/USDT`. An unmapped instrument (for example `EUR/USD`) is rejected, never substituted with a similar ticker.
- Exchanges are tried in the configured order with fallback; the first healthy exchange becomes preferred until it fails. Configured exchanges: `binance`, `bybit`, `okx` by default.
- History uses public `fetch_ohlcv`; the most recent, still-forming exchange candle is marked `is_closed=False` and is excluded from decisions and backtests. Live ticks are polled from deduplicated public trades (`fetch_trades`), not exchange WebSocket subscriptions.
- No API key, account scope or order endpoint is used. Public exchange endpoints, rate limits and terms still govern data use; review them before deploying.

## Simulated provider

Simulated mode is deterministic and offline:

```powershell
$env:POWERSIGNALS_PROVIDER = "simulated"
npm run engine
```

It generates reproducible candles and ticks from `POWERSIGNALS_SIMULATED_SEED` (default `1979`). Every signal is labelled `simulated`. It is suitable for UI development, lifecycle tests and demonstrations. It is **not** a market observation and must never be presented as a live price.

`POWERSIGNALS_DATA_MODE=simulated` also selects the simulated provider, even if another provider is named.

## Twelve Data

Twelve Data is an optional delayed REST-history adapter. It requires a key:

```powershell
$env:POWERSIGNALS_PROVIDER = "twelvedata"
$env:TWELVE_DATA_API_KEY = "<your-key>"
npm run engine
```

Optional overrides:

```powershell
$env:TWELVE_DATA_BASE_URL = "https://api.twelvedata.com"
```

Rules:

- The key is read from the process environment only. It is not read from a `VITE_*` variable and is never sent to the browser.
- Do not commit the key, put it in `.env.example`, or paste it into documentation.
- The adapter requests history only. It reports `supports_ticks() == False`.
- Its feed mode is `delayed`. The exact delay depends on the account plan and is not independently verified here.
- Symbol mapping for Twelve Data is not exercised against a live key in this repository. Treat the current mappings as unverified until you check them with your own account.
- Provider terms may restrict caching, redistribution and commercial use. Review them before deploying.

## Alpha Vantage and Polygon/Massive

These providers were evaluated for coverage, transport, history, limits and licensing, but no adapter is shipped:

- **Alpha Vantage** was not implemented because its free-tier limits, delayed/intraday entitlements and redistribution terms require an account-specific review, and no key was available for verification.
- **Polygon/Massive** was not implemented because it is a paid, license-bound market-data service. Adding an adapter without a subscription and a licensing decision would create an unverifiable claim.

This is an explicit unsupported state, not a hidden fallback. The engine raises a configuration error for an unknown provider.

## Environment reference

| Variable | Default | Meaning |
| --- | --- | --- |
| `POWERSIGNALS_PROVIDER` | `deriv` | `deriv`, `ccxt`, `twelvedata` or `simulated` |
| `POWERSIGNALS_CCXT_EXCHANGES` | `binance,bybit,okx` | Comma-separated ccxt exchange fallback order |
| `POWERSIGNALS_MEMORY_GUARD` | `true` | Causal analog-memory fail-closed guard for live analysis and backtests |
| `POWERSIGNALS_DATA_MODE` | `auto` | `auto`, `live` or `simulated` |
| `POWERSIGNALS_HOST` | `127.0.0.1` | Bind address |
| `POWERSIGNALS_PORT` | `8000` | Bind port |
| `POWERSIGNALS_DB_PATH` | `backend/data/powersignals.db` | SQLite file |
| `POWERSIGNALS_CORS_ORIGINS` | local app origins | Comma-separated allowed origins |
| `POWERSIGNALS_INSTRUMENTS` | all registry rows | Comma-separated registry keys |
| `POWERSIGNALS_ANALYSIS_INTERVAL` | `60` | Seconds between analysis passes |
| `POWERSIGNALS_HISTORY_COUNT` | `260` | Candles requested per timeframe |
| `POWERSIGNALS_HISTORY_CONCURRENCY` | `3` | Concurrent history requests |
| `POWERSIGNALS_MAX_SIGNALS_PER_MARKET` | `3` | Concurrent active-signal cap |
| `POWERSIGNALS_MIN_CONFIDENCE` | `65` | Publish threshold |
| `POWERSIGNALS_SPREAD_TICKS` | `1.0` | Cost assumption |
| `POWERSIGNALS_SLIPPAGE_TICKS` | `0.5` | Cost assumption |
| `POWERSIGNALS_STOP_ATR` | `1.5` | ATR stop multiplier |
| `POWERSIGNALS_MIN_STOP_TICKS` | `8` | Minimum stop distance |
| `POWERSIGNALS_SIGNAL_MAX_AGE_HOURS` | `24` | Expiry horizon |
| `POWERSIGNALS_STALE_SECONDS` | `180` | Provider watchdog threshold |
| `POWERSIGNALS_SIMULATED_SEED` | `1979` | Deterministic seed |
| `POWERSIGNALS_STREAM_REPLAY` | `500` | Replay buffer size |
| `POWERSIGNALS_STREAM_QUEUE` | `100` | Per-client queue |
| `POWERSIGNALS_MAX_STREAM_CLIENTS` | `50` | Concurrent stream clients |
| `TWELVE_DATA_API_KEY` | empty | Twelve Data key |
| `TWELVE_DATA_BASE_URL` | `https://api.twelvedata.com` | Twelve Data base URL |

The frontend has a separate, non-secret setting:

```dotenv
VITE_ENGINE_URL=http://127.0.0.1:8000
```

`VITE_ENGINE_URL` is public and must never contain credentials.

## Connecting the frontend

1. Start the engine: `npm run engine`.
2. Set `VITE_ENGINE_URL=http://127.0.0.1:8000` in `.env`.
3. Start the app: `npm run dev`.
4. Open a signal desk. The engine panel shows the provider, feed label, session, candle count and stream state.
5. If the engine is unreachable, the app shows an error with a start hint instead of silently switching labels.

The extension reads the same engine at `http://127.0.0.1:8000` (configured in `extension/lib/config.js`). It falls back to the bundled demo snapshot when the engine is not running.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `TWELVE_DATA_API_KEY is required` | Set the key in the same PowerShell session that runs `npm run engine` |
| `ccxt is not installed` | Install `backend/requirements.txt`, or keep `POWERSIGNALS_PROVIDER=deriv` |
| `ccxt has no configured mapping for ...` | Use `BTC/USD` or `ETH/USD`, or extend the mapped crypto symbols in the provider |
| Provider status `stale` | Check network access, provider status page and `POWERSIGNALS_STALE_SECONDS`; compare `providerStatus.marketNow` with `clockSyncedAt` |
| `clockSource` is `host` | The engine has not received a Deriv `time` response yet; check the WebSocket connection |
| `clockOffsetSeconds` is unexpectedly large | The host clock differs from Deriv server time; the engine corrects feed-relative decisions, but fix the host clock for logs and other tools |
| No signals for an instrument | Check the registry mapping, provider availability, session and rejection reason in `/api/v1/market/overview` |
| Engine reachable but `running: false` | Read the startup error in the console or `/api/v1/engine` |
| Browser blocks SSE/CORS | Add the app origin to `POWERSIGNALS_CORS_ORIGINS` and restart |
| Extension shows demo plans | Start the engine and confirm `http://127.0.0.1:8000/api/v1/engine` responds |

See [MARKET_DATA_ARCHITECTURE.md](MARKET_DATA_ARCHITECTURE.md) and [SECURITY_AND_DATA_LICENSING.md](SECURITY_AND_DATA_LICENSING.md).
