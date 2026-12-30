# Powersignals

Powersignals is an original seven-page market-intelligence app and a privacy-first Chromium companion for Deriv and Exness. Version 2.0.0 adds a local Python engine for verified market ingestion, causal technical analysis, six deterministic strategies, direction-aware scoring, signal lifecycle, backtesting and SSE/WebSocket distribution.

> **Informational tool, not a signal service or broker.** Signals are deterministic technical scenarios, not recommendations or execution records. Confidence is a setup score, not a win probability. Nothing here places an order. Provider behavior and profitability claims are limited to what was actually executed and verified.

## Requirements

- Node.js **22.22.2+**, **24.15+** or **26+** and npm 10+ (pinned in `.nvmrc`)
- Python **3.11+** for the engine
- A Chromium browser for the extension
- No broker account, paid data key or administrator rights are required for the default Deriv and simulated modes

## Quick start

```powershell
npm ci

cd backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..

npm run engine
```

In a second terminal:

```powershell
npm run dev
```

Open <http://127.0.0.1:5173>. The engine listens on <http://127.0.0.1:8000>; its OpenAPI docs are at `/docs`.

The app runs without the engine using the deterministic demo feed. To exercise the full engine path, keep both processes running and set `VITE_ENGINE_URL=http://127.0.0.1:8000` in `.env`.

Production build:

```powershell
npm run build
npm run preview
```

The built app is written to `dist/` and needs a host rewrite for client-side routes. See [deployment](docs/deployment.md) and [Windows 10 setup](docs/WINDOWS_10_SETUP.md).

## The seven pages

| Route | Page |
| --- | --- |
| `/signals/forex` | Forex signal desk |
| `/signals/crypto` | Crypto signal desk |
| `/signals/indices-global` | Global index signal desk |
| `/signals/indices-us` | US index signal desk |
| `/signals/gold-silver` | Gold and silver signal desk |
| `/trading-bots/gold-silver` | Metals browser companion |
| `/trading-bots/forex` | Forex browser companion |

There are no additional product routes. `/` and unknown paths redirect to `/signals/forex`. The dashboard is embedded in the five signal desks, not added as an eighth page.

## Engine

The engine is a local FastAPI service in `backend/powersignals_engine/`.

```text
provider ticks/history
        │
        ▼
normalize → validate → SQLite candles
        │
        ▼
M1/M5/M15/M30/H1/H4/D1 analysis on closed candles
        │
        ▼
six strategies → score → ATR risk → cost/session/conflict gates
        │
        ▼
signal + lifecycle events → SQLite → SSE/WebSocket → app + extension
```

### Guarantees

- Final signals use **closed candles**; intrabar is a separate declared state.
- H4 bias, H1 trend, M15 setup, M5 refinement, M1 entry timing.
- Confidence is direction-aware, capped by conflicts and explicitly **not a probability**.
- Stops and targets respect tick size, precision, spread and minimum stop distance.
- Incomplete candles never drive a final outcome.
- Ambiguous same-candle stop/target touches resolve to the **stop**.
- Terminal lifecycle states are immutable; transitions are timestamped.
- One active signal per instrument; deterministic IDs prevent duplicates.
- Volume is marked unavailable when the provider does not supply it.
- News filtering is marked unavailable without a verified calendar.
- No execution, order, transfer or account-mutation endpoint exists.

### Providers

| Provider | Mode | Status |
| --- | --- | --- |
| Deriv public WebSocket | `live` | Short real tick, closed M1 aggregation and server-clock synchronization verified; long-run uptime unverified |
| ccxt (Binance/Bybit/OKX) | `live` | Optional crypto-only provider; public OHLCV and polled trades verified against live exchanges; no API key or order scope |
| Simulated | `simulated` | Fully deterministic and covered by tests |
| Twelve Data REST | `delayed` | Implemented; no real key available, so live behavior unverified |
| Alpha Vantage | — | Evaluated, not implemented |
| Polygon/Massive | — | Evaluated, not implemented; paid licence required |

Deriv OTC index symbols are provider trackers, not exchange cash indices. See [DATA_PROVIDER_CONFIGURATION.md](docs/DATA_PROVIDER_CONFIGURATION.md), [MARKET_DATA_ARCHITECTURE.md](docs/MARKET_DATA_ARCHITECTURE.md) and the [live Deriv audit](docs/LIVE_DERIV_AUDIT.md).

### Strategies and scoring

The six strategies are EMA trend following, momentum breakout, trend pullback, support/resistance reversal, gold/silver specialist and forex specialist. Each records its evidence, and any counter-trend override is visible in the signal detail.

Confidence bands: **85–100 very strong**, **75–84 strong**, **65–74 moderate**, below 65 no trade. The default publish threshold is 65. Read [QUANTITATIVE_STRATEGIES.md](docs/QUANTITATIVE_STRATEGIES.md) and [SIGNAL_SCORING_MODEL.md](docs/SIGNAL_SCORING_MODEL.md).

An optional causal analog-memory guard compares the current M15 setup with past realized outcomes. Reliable disagreement caps the score at 64 (no trade); agreement never adds points. Set `POWERSIGNALS_MEMORY_GUARD=false` to disable it.

### Lifecycle

`NEW → VALIDATING → ACTIVE → TARGET_1_HIT → TARGET_2_HIT → TARGET_3_HIT`, with `STOP_LOSS_HIT`, `EXPIRED` and `CANCELLED` terminal states. Resolution uses closed M1 candles. See [SIGNAL_LIFECYCLE.md](docs/SIGNAL_LIFECYCLE.md).

### Backtesting

`POST /api/v1/backtests` uses next-bar entries, configured spread/slippage, gap-aware fills, stop-first ambiguity, a chronological in-sample/out-of-sample split, a long-only baseline, observation counts and explicit non-profitability warnings. See [BACKTESTING_GUIDE.md](docs/BACKTESTING_GUIDE.md).

## Signals and dashboard

Engine signals carry three targets (1R/2R/3R). Legacy demo signals keep four; the frontend accepts both rather than forcing a breaking migration.

The dashboard shows:

- market overview and engine status;
- KPI counts with confidence-band distribution;
- search, timeframe/direction/symbol/status filters and sorting;
- signal cards with strategy, confidence, candle state, stale flag and mode;
- a detail dialog with the score component table, evidence, overrides, lifecycle timeline and feed-mode explanation.

Modes are explicit: `live`, `delayed`, `simulated`, `historical` and the local `demo`. A remote feed's declared mode is preserved; the feed-level setting is only a fallback.

The remote static feed, when configured, takes precedence over the engine; the engine takes precedence over the demo feed. Full contract: [signal-feed.md](docs/signal-feed.md).

## Browser companion

### Load the extension

1. Run `npm run dev` (or change `APP_URL` in [`extension/lib/config.js`](extension/lib/config.js)).
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select [`extension/`](extension).
5. Pin Powersignals.

There is no build step. To produce an archive:

```powershell
npm run extension:package
```

The zip is written to `dist-extension/` for manual installation or review.

### Engine bridge

The extension reads the engine snapshot at `http://127.0.0.1:8000` and merges WebSocket signal events. It reconnects with bounded exponential backoff, refetches on gaps, deduplicates by ID and falls back to the bundled demo snapshot when the engine is not running. It requests localhost HTTP/WS access only for the engine.

### Connect a broker

| Broker | Behavior | Verification |
| --- | --- | --- |
| **Deriv** | PAT + App ID → account list → OTP WebSocket → balance subscription. Credentials stay in worker memory; the account label is sealed in the local vault. | API-verified only when the account list and OTP session succeed |
| **Exness** | Local account label, no network request | **Unverified reference only** |

The extension never places, modifies, closes or sizes an order, and never transfers funds. See [broker-integrations.md](docs/broker-integrations.md).

## Security model

- Local-only storage in `chrome.storage.local`; no synced credentials.
- PBKDF2-SHA-256 (310,000 iterations) derives an AES-256 key; AES-256-GCM encrypts the vault payload with a fresh IV per save.
- The passphrase, derived key, PAT, App ID and OTP URL are never written to storage; the PAT is dropped on disconnect, lock, worker restart or failed authentication.
- The popup asks the worker for state; content scripts cannot read the vault.
- Manifest V3, self-only CSP, no remote code and least-privilege host permissions.
- The engine binds to localhost, has no user authentication and must not be exposed directly.
- Provider keys live in the engine process environment, never in `VITE_*` variables.

See [SECURITY.md](SECURITY.md) and [SECURITY_AND_DATA_LICENSING.md](docs/SECURITY_AND_DATA_LICENSING.md).

## Broker API caveats

### Deriv

```text
GET  https://api.derivws.com/trading/v1/options/accounts
POST https://api.derivws.com/trading/v1/options/accounts/{accountId}/otp
WS   wss://api.derivws.com/trading/v1/options/ws/{demo|real}?otp=...
```

PAT authentication requires an App ID from a registered Deriv application; there is no default App ID in this repository. The endpoints declare the `trade` scope, so the token must carry it even though the extension sends no order. Use a dedicated token, start with a demo account and revoke it when finished. Never paste a Deriv password.

Production availability, App ID approval, rate limits, OTP behavior and long-run WebSocket connectivity are not verified. Deriv can change or reject any endpoint.

### Exness

No verified public retail API is assumed. The Exness flow is a local label, not an integration. All Exness surfaces are marked **unverified**.

## Documentation

- [Documentation index](docs/README.md)
- [Market data architecture](docs/MARKET_DATA_ARCHITECTURE.md)
- [Data provider configuration](docs/DATA_PROVIDER_CONFIGURATION.md)
- [Technical indicators](docs/TECHNICAL_INDICATORS.md)
- [Quantitative strategies](docs/QUANTITATIVE_STRATEGIES.md)
- [Open-source component assessment](docs/OPEN_SOURCE_SIGNAL_UPGRADE.md)
- [Signal scoring model](docs/SIGNAL_SCORING_MODEL.md)
- [Signal lifecycle](docs/SIGNAL_LIFECYCLE.md)
- [Backtesting guide](docs/BACKTESTING_GUIDE.md)
- [Streaming API](docs/WEBSOCKET_API.md)
- [HTTP API reference](docs/api-reference.md)
- [Windows 10 setup](docs/WINDOWS_10_SETUP.md)
- [Operations](docs/operations.md)
- [Known limitations](docs/limitations.md)
- [Testing and validation](docs/TESTING_AND_VALIDATION.md)
- [Security and data licensing](docs/SECURITY_AND_DATA_LICENSING.md)
- [Signal feed and dashboard](docs/signal-feed.md)
- [Browser companion](docs/extension.md)
- [Deployment](docs/deployment.md)
- [Production checklist](docs/production-checklist.md)
- [Contributing](CONTRIBUTING.md)

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server at `127.0.0.1:5173` |
| `npm run engine` | Start the Python engine through its venv |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Preview the build at `127.0.0.1:4173` |
| `npm test` | App and extension tests |
| `npm run test:watch` | Watch mode |
| `npm run typecheck` | Type-check the app and build config |
| `npm run check` | Typecheck, test and build |
| `npm run extension:icons` | Regenerate extension icons |
| `npm run extension:package` | Validate the manifest and create `dist-extension/*.zip` |

Backend:

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
```

## Tests

The frontend suite covers rendering and navigation for all seven routes, the integrated dashboard, the canonical schema (including engine metadata and three-or-four targets), env precedence, declared-mode preservation, engine snapshot/status/overview loading, SSE merge/gap handling, the extension engine bridge, vault encryption, broker sessions, the content-script overlay and manifest least privilege.

The backend suite covers aggregation, indicators and causality, price patterns, analysis, scoring bands and conflicts, the six strategies, risk geometry and cost rejection, lifecycle transitions and ambiguity, storage, providers, the engine orchestration, API contracts, SSE/WebSocket readiness and backtest assumptions.

Executed results and their scope are recorded in [TESTING_AND_VALIDATION.md](docs/TESTING_AND_VALIDATION.md). Real Deriv behavior is not exercised by the automated suite; the live tick, M1 and clock checks were separate manual verifications. The clock defect and its fix are documented in [LIVE_DERIV_AUDIT.md](docs/LIVE_DERIV_AUDIT.md).

## Project structure

```text
backend/
  powersignals_engine/   FastAPI engine and domain modules
  tests/                 Pytest suite
src/
  components/            Shared app and signal UI
  config/                Build-time environment parsing
  data/                  Desk copy and deterministic demo specs
  pages/                 The seven product pages
  signals/               Schema, engine client, feed, SSE hook, demo generator
  styles/                Design system and responsive rules
extension/               Loadable Manifest V3 extension
  lib/                   Vault, storage, broker session, engine bridge
scripts/                 Icon generation, packaging and engine launcher
tests/extension/         Node/jsdom tests for extension internals
docs/                    Architecture, providers, strategy, lifecycle, API, setup
```

## Data and visual assets

- Bundled demo signals and performance series are generated sample data.
- The engine's live data comes from the selected provider and carries its declared mode.
- Volume is not fabricated; news filtering is not simulated.
- Charts, diagrams, logos and icons are original SVG/CSS work.
- Broker names are descriptive; no broker logo or brand asset is bundled.

## Risk statement

Trading foreign exchange, cryptocurrencies, indices and metals on margin carries a high level of risk. You can lose more than your initial deposit. Past performance is not indicative of future results. The figures in this project are not an audited track record, a projection or a promise.

Nothing in this repository is financial, investment, tax or legal advice. Signals are informational technical scenarios. Every order is your decision and your responsibility. Consult a qualified professional before making financial decisions.

Powersignals is not affiliated with SignalBots, Deriv or Exness.

## License

[MIT](LICENSE)
