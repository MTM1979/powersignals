# HTTP API reference

Base URL: `http://127.0.0.1:8000`. Interactive OpenAPI docs: `/docs`. All endpoints are informational; none places an order.

Responses use `application/json` unless noted. Errors use FastAPI's `{"detail": "..."}` shape with standard status codes.

## Service

### `GET /`

Service identity and policy.

```json
{
  "service": "powersignals-engine",
  "version": "2.0.0",
  "docs": "/docs",
  "health": "/health",
  "policy": "Informational market analysis only. No broker connection or order execution."
}
```

### `GET /health`

Compact health snapshot: `ok`, `startupError`, `version`, `provider`, `feedMode`, `running`, `lastAnalysisAt`, `database`, `signals`, `candles`, `stream`, `session`.

Status `200` even when `ok` is `false`; read the body.

### `GET /api/v1/engine`

Full engine status, including:

- version, provider status, feed mode/label;
- instrument and timeframe lists (`analysisTimeframes`);
- last analysis time and session;
- stream and storage stats;
- policy flags:
  - `liveExecution: false`
  - `liveSignalPublishing: false` (all six strategy evaluators retired from live publishing; analysis only)
  - `confidenceIsProbability: false`
  - `volumeFabricated: false`
  - `newsFilterAvailable: false`
- `startupError` when applicable.

## Instruments and providers

### `GET /api/v1/instruments`

```json
{
  "provider": "deriv",
  "feedMode": "live",
  "instruments": [
    {
      "key": "EUR/USD",
      "market": "forex",
      "providerSymbol": "frxEURUSD",
      "displayName": "EUR/USD",
      "precision": 5,
      "tickSize": 0.00001,
      "pipSize": 0.0001,
      "sessions": ["..."],
      "coverageNote": "...",
      "volumeAvailable": false
    }
  ]
}
```

### `GET /api/v1/providers`

Active provider status plus the provider research matrix and `twelveDataConfigured`. The research matrix is documented evaluation data; it is not a live entitlement check.

Provider status includes the market-clock fields `clockOffsetSeconds`, `clockSource`, `clockSyncedAt` and `marketNow`. `clockSource` is `host` until a provider server-time response is received. `stale` is evaluated against the synchronized clock, not the host wall clock.

## Market and analysis

### `GET /api/v1/market/overview?market=forex`

Market overview for all instruments or one market. `market` accepts the registry market keys (`forex`, `crypto`, `indices_global`, `indices_us`, `gold_silver`, bot markets as applicable). Unknown values return `400`.

Each row carries provider status, last quote/candle, session, volume availability, stale flag and the latest rejection reason when no signal is active.

### `GET /api/v1/analysis/{instrument}`

Path uses the display key, for example `/api/v1/analysis/EUR/USD`.

Returns:

- `instrument` metadata;
- `analysis.timeframes` keyed by `1m`…`1d`, each with the indicator snapshot, trend/momentum/volatility scores, levels, patterns and `volumeAvailable`/volume note;
- `analysis.bias`, `analysis.conflicts`, `analysis.mtfAlignment`;
- `decisions: []` and `score: null` because strategy evaluators are retired from live publishing;
- a `rejection` explaining that all strategy evaluators are retired from live signal publishing;
- `newsFilter` with `available: false` and the reason.

Unknown instruments return `404`.

### `GET /api/v1/sessions`

Active sessions, session quality and the news-filter unavailability object. Session times use `zoneinfo` and are DST-correct.

## Signals

### `GET /api/v1/signals`

Query parameters:

| Parameter | Default | Notes |
| --- | --- | --- |
| `market` | all | Registry market key |
| `active` | `false` | Only active lifecycle states |
| `limit` | `200` | 1–1000 |
| `format` | `list` | `list` or `feed` |

`format=list` returns `{"signals": [...]}`. `format=feed` returns the frontend feed payload with `signals`, `mode`, `source`, `generatedAt`, `feedMode`, `feedLabel`, `volumeAvailable`, `disclaimer`, and `Cache-Control: no-store`.

Each signal uses the canonical frontend contract plus an `engine` block: strategy, confidence/band, lifecycle state, candle state, feed mode/label, timestamps, stale flag, ATR, spread cost, evidence, overrides, score and lifecycle events. Engine signals carry three targets; legacy demo signals may carry four.

### `GET /api/v1/signals/{id}`

One signal in the same shape. `404` if unknown.

### `POST /api/v1/signals/{id}/cancel`

```json
{ "reason": "Operator cancelled the plan." }
```

`reason` is capped at 240 characters. Returns the updated signal. `404` for unknown, `409` when the signal is already terminal.

## Notifications

### `GET /api/v1/notifications?limit=50`

Returns `{"notifications": [...]}` newest first. `limit` is 1–500. Notifications are also pushed on the `notifications` stream channel. They are local records, not email/SMS/webhook integrations.

## Backtests

### `POST /api/v1/backtests`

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

Bounds: `bars` 220–1200, `max_hold_bars` 4–1000, `walk_forward` 0.5–0.9, `baseline_interval` 5–200, `min_confidence` 0–100. Invalid bodies return `422`; invalid instrument or semantic bounds return `400`; a second concurrent request returns `429`; history failure returns `502`; a runtime failure returns `422`.

The result includes `id`, `mode: "historical"`, in-sample/out-of-sample/overall segments, trades, baseline, metrics, sample sizes, warnings, `noLookAhead: true` and `profitableClaim: false`.

### `GET /api/v1/backtests/{id}`

Stored result wrapper with request metadata and the result. `404` if unknown.

## Streaming

### `GET /api/v1/stream`

Server-Sent Events. Query: `channels`, `lastEventId`; header `Last-Event-ID`. See [WEBSOCKET_API.md](WEBSOCKET_API.md). `503` when the client limit is reached.

### `WS /api/v1/ws`

WebSocket. Query: `channels`, `lastEventId`. Sends `stream.ready`, then event envelopes, heartbeats and gap notices. Close code `1013` when the client limit is reached.

## Status codes

| Code | Meaning |
| --- | --- |
| `200` | Success |
| `400` | Invalid market or semantic request |
| `404` | Unknown signal, instrument or backtest |
| `409` | Terminal-state conflict |
| `422` | Schema or runtime validation failure |
| `429` | Backtest concurrency limit |
| `502` | Provider/history failure |
| `503` | Stream client limit |

## Policy

- No endpoint accepts a broker credential, places an order, or changes an account.
- Confidence is not a probability.
- Volume is not fabricated.
- News filtering is unavailable without a verified calendar.
- Backtests are historical measurements, not profitability claims.
