# Testing and validation

This page records the checks that were actually executed for 2.0.0 and the subsequent live-clock fix, their observed results, and the coverage that remains unverified. It is a record, not a claim that the platform is proven in production.

Last executed: 2026-12-16 on Windows 10, Node.js 26.13.1, Python 3.15.2 (local virtual environment). The host clock was about one day fast; Deriv server time was 2026-12-15 during the live checks. See [LIVE_DERIV_AUDIT.md](LIVE_DERIV_AUDIT.md).

## Executed results

| Check | Command | Observed result |
| --- | --- | --- |
| Backend suite | `cd backend` then `.\.venv\Scripts\python.exe -m pytest` | **76 passed**, 0 failed, 21.50s |
| Type check | `npm run typecheck` | Passed; no TypeScript errors in the app or build config |
| Frontend and extension suite | `npm test` | **106 passed across 12 files**, 0 failed, 42.31s |
| Production build | `npm run build` | Succeeded; 2,262 modules transformed, 451.68 kB JS (135.10 kB gzip), 92.68 kB CSS (17.03 kB gzip) |
| Extension package | `npm run extension:package` | 2.0.0 result: validated the manifest and packaged 16 files into `dist-extension/powersignals-broker-companion-2.0.0.zip` (45.4 kB); not rerun for the backend-only clock fix |
| Live Deriv clock check | `backend\.venv\Scripts\python.exe backend\scripts\verify_deriv_clock.py` | **Passed**; newest M1 candle open, prior candle closed, fresh tick not stale, 120-second-old tick stale |

One non-failing warning appears in the backend run: Starlette reports that `httpx` with `starlette.testclient` is deprecated and suggests `httpx2`. It does not affect the result and no dependency was changed solely to silence it.

## What the backend suite covers

The 76 tests are grouped by module:

| Area | File | Examples |
| --- | --- | --- |
| Market clock | `test_market_clock.py` | Server sync corrects a skewed host clock, in-progress candle stays open, fresh tick is not stale, provider time request is recorded, reset restores host time |
| Tick aggregation | `test_aggregation.py` | UTC-aligned buckets, exactly-once candle close, skipped bucket closes only the prior candle without fabricating gaps, duplicate and out-of-order ticks, symbol mismatch, forced close only after the bucket ends |
| Indicators | `test_indicators.py` | Warm-up returns `None` rather than zero, causality, RSI/ATR boundaries, Donchian excluding the current bar, MACD identity, stochastic, Keltner, historical volatility, volume indicators unavailable without genuine volume, OBV direction |
| Price action | `test_price_action.py` | Three white soldiers/black crows, morning/evening stars, bullish/bearish pin bars |
| Sessions | `test_sessions.py` | London DST boundary, New York overlap boundary, weekend and crypto, news filter explicitly unavailable, next boundary in the future |
| Risk geometry | `test_risk.py` | Buy and sell geometry, spread rejection, tick alignment, rounding by precision and tick, exact confidence bands |
| Lifecycle | `test_lifecycle.py` | Ordered `NEW`/`VALIDATING`/`ACTIVE`, timestamped target progression and terminal states, stop-first on ambiguous candles, gap-through-stop and gap-through-target fills, expiry timing, cancel guards, closed-M1-only resolution, future-dated retirement, publication tolerance |
| Storage | `test_storage.py` | Signal round-trip, event append without duplicates, terminal stop outcome, filters, idempotent notifications, backtest round-trip, candles isolated from signals |
| Providers | `test_providers.py` | Deriv candle parser marks only finished buckets closed, malformed rows ignored, Twelve Data coverage explicit and no substituted symbols, key required, simulated provider labelled and deterministic |
| Backtest | `test_backtest.py` | Request bounds, stop-first inside one candle, gap through stop uses the worse open, target gaps never fill better than the target, time exit reports open R, no look-ahead slice, historical label and split |
| Engine | `test_engine.py` | Bootstrap and projections, lifecycle resolved from closed M1 once, expiry, duplicate publication rejection, provider-symbol tick ingestion, future-dated signal retirement |
| API | `test_api.py` | Health/status, market analysis and instruments, signal feed and notifications, unknown cancel, repeat-cancel conflict, historical backtest endpoint, WebSocket `stream.ready` |

## What the frontend suite covers

The 106 tests span 12 files:

- **App routes** (`src/__tests__/app.test.tsx`): all seven routes render and navigate, including the embedded dashboard.
- **Dashboard** (`src/__tests__/dashboard.test.tsx`): signal rendering, filters, dialog, engine status and market overview panels.
- **Signal feed** (`src/__tests__/signal-feed.test.ts`): feed selection precedence, declared-mode preservation, SSE merge and gap handling, stream state.
- **Schema** (`src/__tests__/signal-schema.test.ts`): strict canonical validation, engine metadata, three-or-four targets, invalid payload rejection.
- **Extension** (`tests/extension/*.test.js`): vault encryption, broker session flows, background routing, content overlay, manifest least privilege, popup, signal normalization and the engine WebSocket bridge.

## Manual verification

A separate manual check, not part of the automated suite, exercised the Deriv public WebSocket:

- `active_symbols` returned the expected instrument list.
- One hour of historical candles was retrieved.
- A real tick was received.
- A real closed M1 candle was aggregated from ticks.

A second live check on 2026-12-15 exercised the production clock path:

- the host clock was +86,337.3 seconds from Deriv server time;
- the newest M1 candle stayed open while the prior candle was closed;
- a fresh tick was not stale and a 120-second-old tick was stale;
- the SignalBots public feed was compared with Deriv M1 candles as output-only evidence.

This verifies that the documented Deriv public flow can work from this machine. It does not establish long-run uptime, reconnection behavior, rate limits, authenticated account behavior, or multi-day stability. The external SignalBots probe is not part of the repository suite.

## Not verified

The following were **not** executed and must not be claimed as verified:

- **Twelve Data with a real key.** The adapter is implemented but no paid key was available. Symbol mappings, entitlements, delay and rate behavior are unverified.
- **Alpha Vantage and Polygon/Massive.** Evaluated only; not implemented.
- **Long-run Deriv behavior.** Reconnection, heartbeats under failure, multi-day uptime and rate limiting were not tested.
- **Real broker execution or quotes.** No Exness API, Deriv authenticated request, order placement, position management or live broker spread was exercised.
- **SignalBots engine equivalence.** Only the public signal feed was observable; its logic, parameters, subscriptions and execution were not.
- **Realistic backtest profitability.** Backtests use configured cost assumptions and historical data; no out-of-sample profitability claim is made.
- **Cross-browser and mobile UI.** Automated tests run in jsdom, not a real browser. No Safari, Firefox, mobile or accessibility audit was run.
- **Remote deployment.** No TLS proxy, public host, authentication layer or multi-user load test exists.
- **PostgreSQL.** Storage is SQLite; the PostgreSQL production path is not implemented.
- **Economic calendar.** No verified calendar provider is integrated, so news filtering is reported unavailable.

## Reproducing

```powershell
# Frontend and extension
npm ci
npm run typecheck
npm test
npm run build
npm run extension:package

# Backend
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pytest

# Live Deriv clock check (no credentials; run from the repository root)
cd ..
backend\.venv\Scripts\python.exe backend\scripts\verify_deriv_clock.py
```

Results depend on the pinned toolchain in `.nvmrc` and `package.json#packageManager`. The frontend suite runs with one Vitest worker to stay stable on slow Windows filesystems; it is slower but deterministic.

## Interpretation

Passing tests establish that the implemented contracts behave as tested. They do not establish provider correctness, market profitability, execution safety or production readiness. See [Known limitations](limitations.md) and [Security and data licensing](SECURITY_AND_DATA_LICENSING.md).
