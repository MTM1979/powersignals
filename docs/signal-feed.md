# Signal feed and dashboard

The web app has one canonical signal contract. Demo generation, remote ingestion, the local engine, local caching, filtering and presentation all consume that contract. This document describes the data shape, validation rules, feed configuration and dashboard behaviour.

> Data provenance is declared, not independently proven. A `live` label means the configured provider declared the observation live. It does not mean this repository verified the publisher, the fill or the outcome. Nothing here places an order.

## Canonical signal

```ts
interface Signal {
  id: string;                 // 3-40 chars: letters, numbers, dash, underscore
  market: "forex" | "crypto" | "indices-global" | "indices-us" | "gold-silver";
  symbol: string;             // e.g. "EUR/USD"
  direction: "BUY" | "SELL" | "WAIT";
  timeframe: "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "1d";
  entry: number | null;
  stopLoss: number | null;
  takeProfits: number[];      // three or four for BUY/SELL, empty for WAIT
  precision: number;          // 0-8 decimal places
  status: "active" | "tp1" | "tp2" | "tp3" | "tp4" | "sl"
        | "closed" | "cancelled" | "expired";
  publishedAt: string;        // ISO-8601 instant, rendered in UTC
  riskReward: number | null;  // 0.1-50 for directional plans, null for WAIT
  mode: "demo" | "delayed" | "live" | "simulated" | "historical";
  source: string;             // short publisher/source label
  session?: string;           // optional session label
  note: string;               // rationale, max 600 chars
  engine?: SignalEngine;      // optional quantitative detail
}
```

`SignalEngine` carries the local engine's strategy, deterministic 0–100 confidence, confidence band, candle-confirmation state, lifecycle state, data timestamp, staleness flag, score components, evidence, overrides and lifecycle events. Legacy demo signals and static feeds may omit it. The UI shows engine panels only when the block passes strict validation.

### Rules

- `BUY` and `SELL` require a positive entry, a positive stop on the correct side, and three or four strictly ordered take-profit levels. Engine signals use three (1R/2R/3R); legacy demo signals use four.
- `WAIT` is a watching brief. It must carry `entry: null`, `stopLoss: null`, `takeProfits: []` and `riskReward: null`. It cannot carry a trade outcome such as `tp1` or `sl`.
- `publishedAt` cannot be more than five minutes in the future relative to the receiver's clock.
- Unknown keys are dropped rather than passed into the application.
- Invalid entries are reported with a field path and index. They are never silently converted into a valid-looking plan.
- Duplicate ids and duplicate `market + symbol + direction + publishedAt` content are rejected. The first valid occurrence wins.
- A batch is capped at 250 signals by default. Extra entries are counted as truncated.
- Engine metadata is validated as a unit. A malformed confidence, band, candle state, lifecycle state, score component or lifecycle event rejects the signal instead of trusting it.
- `confidence` is a deterministic setup score. It is never parsed, displayed or described as a win probability.

The implementation is in [`src/signals/schema.ts`](../src/signals/schema.ts) and [`src/signals/engine.ts`](../src/signals/engine.ts).

## Layers

| Layer | File | Responsibility |
| --- | --- | --- |
| Authoring | `src/data/markets.ts` | Demo specs and desk copy |
| Generation | `src/signals/generator.ts` | Deterministic demo plans with explicit stop/targets |
| Validation | `src/signals/schema.ts` | Parse, reject and de-duplicate untrusted input |
| Storage | `src/signals/storage.ts` | Versioned `localStorage` cache, revalidated on read |
| Distribution | `src/signals/feed.ts` | Demo, cache, remote JSON or local engine selection |
| Engine parsing | `src/signals/engine.ts` | Status, market overview and stream-event projection |
| Streaming | `src/signals/useSignalFeed.ts` | SSE merge, gap recovery and reconnect state |
| Presentation | `src/components/signals/*` | Dashboard, cards, dialog, engine and market panels |

Every generated demo signal is labelled `mode: "demo"` and names the deterministic generator as its source. The engine declares its own mode and label; the app never overrides a signal's declared mode with `VITE_SIGNAL_FEED_MODE`. Feed-level mode is only a batch fallback.

## Feed response

A configured feed may return either a JSON array or an object with a `signals` array. The local engine returns the same envelope:

```json
{
  "signals": [
    {
      "id": "PS-FX-3001",
      "market": "forex",
      "symbol": "EUR/USD",
      "direction": "SELL",
      "timeframe": "15m",
      "entry": 1.0868,
      "stopLoss": 1.08717,
      "takeProfits": [1.08643, 1.08614, 1.08584],
      "precision": 5,
      "status": "active",
      "publishedAt": "2026-01-01T10:00:00.000Z",
      "riskReward": 3,
      "mode": "simulated",
      "source": "deriv-engine",
      "note": "Closed-candle setup.",
      "engine": {
        "strategy": "ema_trend",
        "strategyLabel": "EMA trend following",
        "confidence": 82,
        "confidenceBand": "strong",
        "confidenceLabel": "Strong",
        "lifecycleState": "ACTIVE",
        "candleState": "candle_confirmed",
        "candleStateLabel": "Closed-candle confirmed",
        "feedMode": "simulated",
        "feedLabel": "Simulated",
        "dataAt": "2026-01-01T09:59:00.000Z",
        "updatedAt": "2026-01-01T10:00:00.000Z",
        "stale": false
      }
    }
  ],
  "mode": "simulated",
  "source": "simulated-engine",
  "generatedAt": "2026-01-01T10:00:01.000Z",
  "feedMode": "simulated",
  "feedLabel": "Simulated",
  "volumeAvailable": false,
  "disclaimer": "Deterministic setups. Not recommendations."
}
```

Responses are limited to 1 MB, requested with `credentials: "omit"` and `cache: "no-store"`, and must be valid JSON. A non-2xx response, unreadable body, missing signal list, or a feed whose entries are all invalid is shown as an error with a retry action. A valid feed with no plans for the current desk shows the empty state rather than inventing a plan.

## Configuration

Copy `.env.example` to a local `.env` only if a feed or the engine is needed:

```dotenv
# Static remote feed
VITE_SIGNAL_FEED_URL=https://signals.example.com/feed.json
VITE_SIGNAL_FEED_MODE=delayed

# Or the local engine (started with `npm run engine`)
VITE_ENGINE_URL=http://127.0.0.1:8000
```

- `VITE_SIGNAL_FEED_URL` must be an absolute HTTPS URL, except for `localhost`/`127.0.0.1` during development.
- `VITE_SIGNAL_FEED_MODE` is only a reconciliation label. Accepted values are `demo`, `delayed`, `live`, `simulated` and `historical`. The feed still declares each signal's mode; the app warns when the configured label differs.
- A static remote feed takes precedence over the engine, and both take precedence over the demo feed.
- A URL with `demo` mode produces a warning and is ignored; the deterministic demo feed remains in use.
- A non-demo mode without a URL or engine falls back to demo with a warning.
- Vite inlines these values into the public bundle. **Never place a secret in a `VITE_*` variable.**

When no feed URL or engine URL is configured, the app combines any validated local cache with the deterministic demo feed. The cache is a convenience only; it is revalidated on every read and can be cleared at any time.

## Live stream

The local engine exposes Server-Sent Events at `/api/v1/stream?channels=signals,engine,market`. The app subscribes after a successful snapshot:

- `signal.created` and `signal.updated` replace a matching id and add new ones.
- `market.quote` updates the matching overview row.
- `engine.status` updates the provider status strip.
- `stream.gap` triggers a bounded snapshot refetch instead of guessing what was missed.
- The browser's `EventSource` reconnects automatically; the panel shows connecting, live, reconnecting or offline.

A malformed event is ignored. It never becomes a rendered signal. Duplicate events are safe because merging is id-based.

## Labels and honesty rules

- Every surfaced plan carries a `demo`, `delayed`, `live`, `simulated` or `historical` label.
- The dashboard banner and every card footer state the label. `simulated` and `demo` are not market observations; `delayed` latency is provider-declared; `historical` describes completed backtest candles.
- Demo performance figures and statuses are illustrative sample outcomes. They are not an audited track record.
- Engine lifecycle statuses are derived from closed M1 candles, not from a broker fill.
- Confidence is shown as a setup score out of 100 with an explicit "not a win probability" note. Bands are 85–100 very strong, 75–84 strong, 65–74 moderate and below 65 no trade.
- The app never places orders. Copying a plan is a text action.

## Dashboard behaviour

The dashboard is embedded in each of the five signal desks. It provides:

- KPI counts for plans, active ideas, WAIT ideas, targets reached, stopped/closed plans and feed load time.
- A score distribution across confidence bands when engine signals are present.
- An engine status panel with provider state, session, last analysis, candle count, active signals, stream clients, policy statements and data-quality warnings.
- A market overview table with price, daily change, trend, bias, confidence, ATR, session state, staleness and rejection reason.
- Search over symbol, plan id, note and session.
- Timeframe (including `1d`), direction, symbol, status and sort controls.
- A mode banner for the batch label.
- Loading skeleton, error with retry, empty feed and empty filter states.
- Cards with symbol, direction, entry, stop loss, three or four take profits, timeframe, UTC publication time, status, risk/reward, live age, feed label and optional confidence/confirmation chips.
- A detail dialog that repeats the complete plan, score components, evidence, strategy overrides and lifecycle timeline.
- A clearly visible `—` for every unavailable level. A WAIT idea never fabricates a price.
- Explicit "news filter unavailable" wording wherever filters are discussed.

## Tests

The automated suite covers schema rejection, duplicate detection, batch limits, demo generation, 3- and 4-target geometry, engine metadata validation, remote-feed success and failure, engine snapshot/status/overview loading, declared-mode preservation, cache revalidation, dashboard loading/error/empty states, search/filter behaviour, WAIT cards and dialog labelling. It uses simulated feeds and never contacts a real publisher or broker.

See [production verification](production-checklist.md) for the checks that must be repeated against a real deployment.
