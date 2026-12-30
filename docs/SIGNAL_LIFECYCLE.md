# Signal lifecycle

Every signal is a durable record with an auditable state history. The state machine lives in `backend/powersignals_engine/lifecycle.py`; transitions are persisted to `signal_events` and published to clients.

> **No new live signals are generated.** All six strategy evaluators are retired from live signal publishing after the pre-registered edge study found no edge (see [EDGE_EVALUATION_RESULTS.md](EDGE_EVALUATION_RESULTS.md)). The engine still analyzes markets and resolves previously persisted signals through this lifecycle. The states below describe that lifecycle and the retired research/backtest path.

## States

| State | Meaning |
| --- | --- |
| `NEW` | Signal created from a closed-candle strategy evaluation (research/backtest or pre-retirement history) |
| `VALIDATING` | Freshness, geometry, cost and conflict gates are being checked |
| `ACTIVE` | Validation passed; the plan is live |
| `TARGET_1_HIT` | First target reached on a closed candle |
| `TARGET_2_HIT` | Second target reached |
| `TARGET_3_HIT` | Final target reached (terminal) |
| `STOP_LOSS_HIT` | Protective stop reached (terminal) |
| `EXPIRED` | Maximum age exceeded without resolution (terminal) |
| `CANCELLED` | Operator or engine cancellation (terminal) |

`TARGET_3_HIT`, `STOP_LOSS_HIT`, `EXPIRED` and `CANCELLED` are terminal and immutable. A terminal signal accepts no further transitions.

## Allowed transitions

```text
NEW ──► VALIDATING ──► ACTIVE ──► TARGET_1_HIT ──► TARGET_2_HIT ──► TARGET_3_HIT
 │           │            │              │                  │
 ├──► CANCELLED          ├──► STOP_LOSS_HIT ◄────────────────┘
 └──► EXPIRED           ├──► CANCELLED
                        └──► EXPIRED
```

The implementation rejects:

- a transition to the current state;
- a transition not listed in `ALLOWED`;
- a transition timestamped before publication;
- any transition from a terminal state.

Illegal transitions raise `LifecycleError`; they are never silently ignored.

## Activation

A published signal is recorded with three timestamped events at publication time:

1. `NEW` — created from a closed-candle evaluation;
2. `VALIDATING` — checking freshness, geometry, costs and conflicting active signals;
3. `ACTIVE` — validation passed.

This preserves the full audit trail rather than starting at `ACTIVE`.

## Resolution rules

Lifecycle resolution uses **closed M1 candles only**. The signal declares its setup timeframe (M15 by default) for display, but M1 gives precise stop/target timing. A candle that is not closed, predates the signal, belongs to another symbol or is not M1 is ignored.

### Stop-first precedence

If a candle touches both the stop and one or more targets, the **stop wins**. The event reason says so explicitly:

> Stop and target were both touched in the same candle; the stop outcome is applied conservatively.

This avoids the classic backtest bug of assuming the favourable level was hit first. The engine never marks a winner because price later moved favourably.

### Gap handling

- A gap **through the stop** fills at the candle open when the open is worse than the stop; otherwise the stop price is used.
- A gap **through a target** fills at the target, never better than the target. The event reason records that the gap was seen.

### Multiple targets in one candle

Targets are advanced in order (TP1 → TP2 → TP3), each as a separate timestamped event, but only through allowed transitions. A candle that reaches TP3 produces the full chain. The stop check runs before any target advance.

## Expiry

A signal expires when it exceeds `POWERSIGNALS_SIGNAL_MAX_AGE_HOURS` (default 24) without reaching a terminal state. Expiry is evaluated periodically by the engine, recorded as a timestamped transition and published.

## Cancellation

`POST /api/v1/signals/{id}/cancel` cancels an active signal with a bounded reason string. Cancellation is rejected for terminal signals and unknown IDs. The web UI and extension receive the update over the stream.

## Clock recovery

If a persisted active signal has a `published_at` more than two minutes after the synchronized market clock, the engine cancels it with a `CANCELLED` event and an explicit reason. Such a record can only come from a host clock that was ahead when it was written; it cannot be resolved against closed candles and would otherwise block the instrument until its skewed expiry.

This is the one deliberate exception to the "a transition cannot predate the signal" rule. The event time is the corrected market time; the original `published_at` and `expires_at` are preserved so the defect remains auditable, while `updated_at` moves to the corrected event time. See [LIVE_DERIV_AUDIT.md](LIVE_DERIV_AUDIT.md).

## Duplicates and conflicts

- Signal identity is deterministic from instrument, strategy, direction and publication candle. Re-publishing the same evaluation cannot create a second record.
- The engine permits one active signal per instrument. A new setup for an instrument with an active plan is rejected and the reason is recorded.
- At most `POWERSIGNALS_MAX_SIGNALS_PER_MARKET` (default 3) active signals exist per market.
- Notification idempotency keys prevent repeated alerts for the same transition.
- The stream layer deduplicates events by ID.

## Persistence

| Table | Contents |
| --- | --- |
| `signals` | Current state, levels, score, mode, timestamps |
| `signal_events` | Every transition: from/to state, event time, price, reason, candle time, sequence |
| `signal_outcomes` | Final state, R multiple, resolution time |
| `notifications` | Delivered notification records with idempotency keys |

Events are ordered by sequence and event time. The signal detail panel renders the full timeline, including the reason for each transition.

## Streaming contract

Lifecycle changes emit:

- SSE `signal.lifecycle` events with the updated signal and summary;
- WebSocket `lifecycle` channel messages;
- `signal.updated` events for generic feed refreshes.

Clients merge by signal ID and replace stale state. A reconnect gap triggers a snapshot refetch rather than an assumption of continuity.

See [WEBSOCKET_API.md](WEBSOCKET_API.md) and [SIGNAL_SCORING_MODEL.md](SIGNAL_SCORING_MODEL.md).
