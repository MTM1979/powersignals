# Signal feed and dashboard

The web app has one canonical signal contract. Demo generation, remote ingestion, local caching, filtering and presentation all consume that contract. This document describes the data shape, validation rules and feed configuration.

> The repository has no backend. A "feed" is either the deterministic demo generator or a static JSON document fetched from a configured HTTPS URL. Nothing in this repository authenticates a publisher, proves that a signal was issued at the stated time, or verifies performance.

## Canonical signal

```ts
interface Signal {
  id: string;                 // 3-40 chars: letters, numbers, dash, underscore
  market: "forex" | "crypto" | "indices-global" | "indices-us" | "gold-silver";
  symbol: string;             // e.g. "EUR/USD"
  direction: "BUY" | "SELL" | "WAIT";
  timeframe: "1m" | "5m" | "15m" | "30m" | "1h" | "4h";
  entry: number | null;
  stopLoss: number | null;
  takeProfits: number[];      // exactly four for BUY/SELL, empty for WAIT
  precision: number;          // 0-8 decimal places
  status: "active" | "tp1" | "tp2" | "tp3" | "tp4" | "sl"
        | "closed" | "cancelled" | "expired";
  publishedAt: string;        // ISO-8601 instant, rendered in UTC
  riskReward: number | null;  // 0.1-50 for directional plans, null for WAIT
  mode: "demo" | "delayed" | "live";
  source: string;             // short publisher/source label
  session?: string;           // optional session label
  note: string;               // rationale, max 600 chars
}
```

### Rules

- `BUY` and `SELL` require a positive entry, a positive stop on the correct side, and exactly four strictly ordered take-profit levels.
- `WAIT` is a watching brief. It must carry `entry: null`, `stopLoss: null`, `takeProfits: []` and `riskReward: null`. It cannot carry a trade outcome such as `tp1` or `sl`.
- `publishedAt` cannot be more than five minutes in the future relative to the receiver's clock.
- Unknown keys are dropped rather than passed into the application.
- Invalid entries are reported with a field path and index. They are never silently converted into a valid-looking plan.
- Duplicate ids and duplicate `market + symbol + direction + publishedAt` content are rejected. The first valid occurrence wins.
- A batch is capped at 250 signals by default. Extra entries are counted as truncated.

The implementation is in [`src/signals/schema.ts`](../src/signals/schema.ts).

## Layers

| Layer | File | Responsibility |
| --- | --- | --- |
| Authoring | `src/data/markets.ts` | Demo specs and desk copy |
| Generation | `src/signals/generator.ts` | Deterministic demo plans with explicit stop/targets |
| Validation | `src/signals/schema.ts` | Parse, reject and de-duplicate untrusted input |
| Storage | `src/signals/storage.ts` | Versioned `localStorage` cache, revalidated on read |
| Distribution | `src/signals/feed.ts` | Demo, cache and HTTPS feed selection |
| Presentation | `src/signals/useSignalFeed.ts`, `src/components/signals/*` | Loading/error/empty states, dashboard, cards, dialog |

Every generated demo signal is labelled `mode: "demo"` and names the deterministic generator as its source. A remote feed's declared mode is applied by the feed operator; the app does not independently verify freshness or authorship.

## Feed response

A configured feed may return either a JSON array or an object with a `signals` array:

```json
{
  "signals": [
    {
      "id": "PS-FX-3001",
      "market": "forex",
      "symbol": "EUR/USD",
      "direction": "SELL",
      "timeframe": "1h",
      "entry": 1.0868,
      "stopLoss": 1.08717,
      "takeProfits": [1.08643, 1.08614, 1.08584, 1.08555],
      "precision": 5,
      "status": "active",
      "publishedAt": "2026-01-01T10:00:00.000Z",
      "riskReward": 3.4,
      "mode": "delayed",
      "source": "Example publisher",
      "note": "Illustrative plan."
    }
  ]
}
```

Responses are limited to 1 MB, requested with `credentials: "omit"` and `cache: "no-store"`, and must be valid JSON. A non-2xx response, unreadable body, missing signal list, or a feed whose entries are all invalid is shown as an error with a retry action. A valid feed with no plans for the current desk shows the empty state rather than inventing a plan.

## Configuration

Copy `.env.example` to a local `.env` only if a feed is needed:

```dotenv
VITE_SIGNAL_FEED_URL=https://signals.example.com/feed.json
VITE_SIGNAL_FEED_MODE=delayed
```

- `VITE_SIGNAL_FEED_URL` must be an absolute HTTPS URL, except for `localhost`/`127.0.0.1` during development.
- `VITE_SIGNAL_FEED_MODE` is `demo`, `delayed` or `live`. For a remote feed it is the authoritative label applied to every accepted signal; a payload `mode` is still required and validated but does not override the deployment label.
- A URL with `demo` mode produces a warning and is ignored; the deterministic demo feed remains in use.
- A non-demo mode without a URL falls back to demo with a warning.
- Vite inlines these values into the public bundle. **Never place a secret in a `VITE_*` variable.**

When no feed URL is configured, the app combines any validated local cache with the deterministic demo feed. The cache is a convenience only; it is revalidated on every read and can be cleared at any time.

## Labels and honesty rules

- Every surfaced plan carries a demo, delayed or live label.
- The dashboard banner states what the label does and does not prove.
- Demo performance figures and statuses are illustrative sample outcomes. They are not an audited track record.
- A live label means "the configured publisher declared this live". It does not mean the app verified the publisher, the price, the fill or the outcome.
- The app never places orders. Copying a plan is a text action.

## Dashboard behaviour

The dashboard is embedded in each of the five signal desks. It provides:

- KPI counts for plans, active ideas, WAIT ideas, targets reached, stopped/closed plans and feed load time.
- Search over symbol, plan id, note and session.
- Timeframe, direction, symbol, status and sort controls.
- A demo/delayed/live banner.
- Loading skeleton, error with retry, empty feed and empty filter states.
- Cards with symbol, direction, entry, stop loss, four take profits, timeframe, UTC publication time, status, risk/reward, live age and feed label.
- A detail dialog that repeats the complete plan and labels WAIT ideas as level-free.
- A clearly visible `—` for every unavailable level. A WAIT idea never fabricates a price.

## Tests

The automated suite covers schema rejection, duplicate detection, batch limits, demo generation, remote-feed success and failure, cache revalidation, dashboard loading/error/empty states, search/filter behaviour, WAIT cards, and dialog labelling. It uses simulated feeds and never contacts a real publisher or broker.

See [production verification](production-checklist.md) for the checks that must be repeated against a real deployment.
