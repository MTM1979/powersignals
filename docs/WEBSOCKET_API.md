# Streaming API

The engine distributes market, signal, lifecycle and engine events over **Server-Sent Events (SSE)** and **WebSocket**. The web app uses SSE; the browser extension uses WebSocket. Both transports share one bounded in-process broker (`backend/powersignals_engine/stream.py`).

Base URL: `http://127.0.0.1:8000` by default.

## Channels

| Channel | Contents |
| --- | --- |
| `signals` | New and updated signals |
| `market` | Market quotes and overview changes |
| `lifecycle` | Lifecycle transitions |
| `engine` | Engine status, heartbeat and gap notices |
| `notifications` | User-facing notification records |

Subscribe to a subset with `channels=signals,engine`. An unknown channel name is ignored; an empty selection defaults to `signals,engine`. A publish to an unknown channel raises an error server-side.

## Event types

| Type | Channel | Data |
| --- | --- | --- |
| `signal.created` | `signals` | `signal`, `summary` |
| `signal.updated` | `signals` | `signal`, `summary` |
| `signal.lifecycle` | `lifecycle` | `signal`, `summary`, transition |
| `market.quote` | `market` | Quote snapshot |
| `engine.status` | `engine` | Engine status projection |
| `stream.gap` | `engine` | Gap metadata and a refetch instruction |
| `heartbeat` | — | Timestamp only (WebSocket), comment ping (SSE) |
| `stream.ready` | — | WebSocket handshake metadata |

## SSE

```http
GET /api/v1/stream?channels=signals,engine,lifecycle
Accept: text/event-stream
```

Optional replay:

```http
Last-Event-ID: 412
```

or `?lastEventId=412`.

Frame format:

```text
id: 413
event: signal.created
data: {"signal":{...},"summary":{...}}

```

The stream opens with `retry: 3000` and a `: connected` comment. A heartbeat comment (`: ping`) is sent every 15 seconds when no event is pending. Headers disable caching and proxy buffering.

### Replay and gaps

- The broker keeps the last `POWERSIGNALS_STREAM_REPLAY` events (default 500).
- Reconnecting with `Last-Event-ID` replays matching events on the subscribed channels.
- If the requested ID predates the buffer, the client first receives `stream.gap` with `from` and a refetch instruction.
- If a client's queue overflows, queued events are dropped, the client receives `stream.gap` with a `dropped` count, and it should refetch the snapshot.

The client must treat `stream.gap` as **refetch, do not assume continuity**.

## WebSocket

```text
ws://127.0.0.1:8000/api/v1/ws?channels=signals,market,lifecycle&lastEventId=412
```

On connect the server sends:

```json
{
  "type": "stream.ready",
  "channels": ["signals", "market", "lifecycle"],
  "at": "2026-12-15T12:00:00+00:00",
  "feedMode": "live",
  "policy": "Informational only. No execution."
}
```

Then every message is:

```json
{
  "id": 413,
  "channel": "signals",
  "type": "signal.created",
  "at": "2026-12-15T12:00:01+00:00",
  "data": { "signal": { }, "summary": { } }
}
```

A heartbeat is `{"type":"heartbeat","at":"..."}` every 15 seconds when idle.

If the client limit is reached the server closes with code `1013`. Reconnect with backoff.

## Limits

| Limit | Default | Setting |
| --- | --- | --- |
| Concurrent stream clients | 50 | `POWERSIGNALS_MAX_STREAM_CLIENTS` |
| Replay buffer | 500 | `POWERSIGNALS_STREAM_REPLAY` |
| Per-client queue | 100 | `POWERSIGNALS_STREAM_QUEUE` |
| Heartbeat | 15 s | fixed |
| SSE retry hint | 3 s | fixed |

These are real resource bounds. When the client limit is reached, new SSE requests receive HTTP 503 and new WebSocket clients are closed; the engine does not queue unbounded connections.

## Deduplication

- Every event has a monotonic integer ID.
- Publish calls can carry a dedupe key with a 300-second TTL, so a repeated transition cannot produce a duplicate notification.
- Signal events carry the same deterministic signal ID, so clients merge by ID.
- The replay buffer only contains events that were actually published.

## Client recovery pattern

1. Load the snapshot from `/api/v1/signals` and `/api/v1/engine`.
2. Open the stream with the last known event ID.
3. Merge events by signal ID; never append duplicates.
4. On `stream.gap`, refetch the snapshot and continue.
5. On disconnect, reconnect with exponential backoff and the last event ID.
6. Show stream state (`live`, `reconnecting`, `offline`) in the UI.

This is what `src/signals/useSignalFeed.ts` and `extension/lib/engine.js` implement.

## Security

The stream is read-only and local. It carries no credentials, no account data and no order endpoints. The engine binds to `127.0.0.1` by default. If you change the bind address, add authentication and TLS at a reverse proxy first; the engine itself has no user authentication and must not be exposed directly to a network.

See [MARKET_DATA_ARCHITECTURE.md](MARKET_DATA_ARCHITECTURE.md) and [DATA_PROVIDER_CONFIGURATION.md](DATA_PROVIDER_CONFIGURATION.md).
