"""Signal lifecycle state machine.

Conservative rules:

* only closed candles can produce a final outcome;
* when a stop and a target are touched in the same candle, the stop wins;
* a gap through a stop fills at the worse open, never at the stop price;
* a gap through a target does not invent a better fill than the target;
* terminal states are immutable.

The engine records every transition as a separate timestamped event.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from .models import (
    Candle,
    Direction,
    LifecycleEvent,
    LifecycleState,
    Signal,
    Timeframe,
    ensure_utc,
    utc_now,
)

TERMINAL = {
    LifecycleState.TARGET_3_HIT,
    LifecycleState.STOP_LOSS_HIT,
    LifecycleState.EXPIRED,
    LifecycleState.CANCELLED,
}

ALLOWED: dict[LifecycleState, set[LifecycleState]] = {
    LifecycleState.NEW: {LifecycleState.VALIDATING, LifecycleState.CANCELLED, LifecycleState.EXPIRED},
    LifecycleState.VALIDATING: {LifecycleState.ACTIVE, LifecycleState.CANCELLED, LifecycleState.EXPIRED},
    LifecycleState.ACTIVE: {
        LifecycleState.TARGET_1_HIT,
        LifecycleState.STOP_LOSS_HIT,
        LifecycleState.EXPIRED,
        LifecycleState.CANCELLED,
    },
    LifecycleState.TARGET_1_HIT: {
        LifecycleState.TARGET_2_HIT,
        LifecycleState.STOP_LOSS_HIT,
        LifecycleState.EXPIRED,
        LifecycleState.CANCELLED,
    },
    LifecycleState.TARGET_2_HIT: {
        LifecycleState.TARGET_3_HIT,
        LifecycleState.STOP_LOSS_HIT,
        LifecycleState.EXPIRED,
        LifecycleState.CANCELLED,
    },
    LifecycleState.TARGET_3_HIT: set(),
    LifecycleState.STOP_LOSS_HIT: set(),
    LifecycleState.EXPIRED: set(),
    LifecycleState.CANCELLED: set(),
}


# A signal is published during the analysis of a closed candle, so its stored
# publication time may trail the market clock by processing latency but can
# never legitimately lead it. This tolerance absorbs sub-second scheduling
# noise without accepting a record produced by a skewed host clock.
FUTURE_PUBLICATION_TOLERANCE = timedelta(minutes=2)


class LifecycleError(ValueError):
    pass


def transition(
    signal: Signal,
    to_state: LifecycleState,
    *,
    at: datetime | None = None,
    price: float | None = None,
    reason: str = "",
    candle_time: datetime | None = None,
    sequence: int | None = None,
) -> LifecycleEvent:
    if signal.lifecycle_state is to_state:
        raise LifecycleError("The signal already has that state.")
    if to_state not in ALLOWED[signal.lifecycle_state]:
        raise LifecycleError(
            f"Illegal lifecycle transition {signal.lifecycle_state.value} -> {to_state.value}."
        )
    event_at = ensure_utc(at or utc_now())
    if event_at < signal.published_at:
        raise LifecycleError("A transition cannot predate the signal.")
    return LifecycleEvent(
        signal_id=signal.id,
        from_state=signal.lifecycle_state,
        to_state=to_state,
        event_at=event_at,
        price=price,
        reason=reason,
        candle_time=ensure_utc(candle_time) if candle_time else None,
        sequence=sequence if sequence is not None else len(signal.events) + 1,
    )


def activation_events(signal: Signal, *, at: datetime | None = None) -> list[LifecycleEvent]:
    event_at = ensure_utc(at or signal.published_at)
    first = LifecycleEvent(
        signal_id=signal.id,
        from_state=None,
        to_state=LifecycleState.NEW,
        event_at=event_at,
        price=signal.entry,
        reason="Signal created from a closed-candle strategy evaluation.",
        candle_time=signal.published_candle_at,
        sequence=1,
    )

    class _Proxy:
        def __init__(self, state: LifecycleState, events: list[LifecycleEvent]) -> None:
            self.lifecycle_state = state
            self.events = events
            self.id = signal.id
            self.published_at = signal.published_at

    validating_proxy = _Proxy(LifecycleState.NEW, [first])
    second = transition(
        validating_proxy,  # type: ignore[arg-type]
        LifecycleState.VALIDATING,
        at=event_at,
        price=signal.entry,
        reason="Checking freshness, geometry, costs and conflicting active signals.",
        candle_time=signal.published_candle_at,
        sequence=2,
    )
    active_proxy = _Proxy(LifecycleState.VALIDATING, [first, second])
    third = transition(
        active_proxy,  # type: ignore[arg-type]
        LifecycleState.ACTIVE,
        at=event_at,
        price=signal.entry,
        reason="Validation passed; plan is active.",
        candle_time=signal.published_candle_at,
        sequence=3,
    )
    return [first, second, third]


def _next_target_state(state: LifecycleState) -> LifecycleState | None:
    return {
        LifecycleState.ACTIVE: LifecycleState.TARGET_1_HIT,
        LifecycleState.TARGET_1_HIT: LifecycleState.TARGET_2_HIT,
        LifecycleState.TARGET_2_HIT: LifecycleState.TARGET_3_HIT,
    }.get(state)


def _target_index(state: LifecycleState) -> int:
    return {
        LifecycleState.ACTIVE: 0,
        LifecycleState.TARGET_1_HIT: 1,
        LifecycleState.TARGET_2_HIT: 2,
        LifecycleState.TARGET_3_HIT: 3,
    }.get(state, 0)


def _stop_hit(signal: Signal, candle: Candle) -> float | None:
    if signal.direction is Direction.BUY:
        if candle.low <= signal.stop_loss:
            return candle.open if candle.open <= signal.stop_loss else signal.stop_loss
        return None
    if candle.high >= signal.stop_loss:
        return candle.open if candle.open >= signal.stop_loss else signal.stop_loss
    return None


def _target_hits(signal: Signal, candle: Candle, start: int) -> list[tuple[int, float]]:
    hits: list[tuple[int, float]] = []
    for index in range(start, 3):
        target = signal.targets[index]
        if signal.direction is Direction.BUY and candle.high >= target:
            hits.append((index, target))
        elif signal.direction is Direction.SELL and candle.low <= target:
            hits.append((index, target))
    return hits


def evaluate_candle(
    signal: Signal,
    candle: Candle,
    *,
    now: datetime | None = None,
) -> list[LifecycleEvent]:
    """Evaluate one closed candle. Returns zero or more timestamped transitions."""

    if signal.lifecycle_state.terminal:
        return []
    if not candle.is_closed:
        return []
    if candle.open_time < signal.published_candle_at:
        return []
    if candle.symbol != signal.symbol:
        return []
    # Signals declare the setup timeframe (M15 by default) for display, but the
    # engine resolves their stop/target lifecycle from closed M1 candles for
    # precise timing. Only those closed M1 candles are valid resolution inputs.
    if candle.timeframe is not Timeframe.M1:
        return []

    events: list[LifecycleEvent] = []
    state = signal.lifecycle_state
    event_at = candle.close_time

    if state is LifecycleState.NEW or state is LifecycleState.VALIDATING:
        # Activation is normally done before publication. If a signal is
        # persisted mid-validation, do not let a later candle skip the gate.
        return []

    stop_fill = _stop_hit(signal, candle)
    target_hits = _target_hits(signal, candle, _target_index(state))
    if stop_fill is not None:
        reason = "Protective stop touched on a closed candle."
        if target_hits:
            reason = (
                "Stop and target were both touched in the same candle; "
                "the stop outcome is applied conservatively."
            )
        events.append(
            LifecycleEvent(
                signal_id=signal.id,
                from_state=state,
                to_state=LifecycleState.STOP_LOSS_HIT,
                event_at=event_at,
                price=stop_fill,
                reason=reason,
                candle_time=candle.open_time,
                sequence=len(signal.events) + 1,
            )
        )
        return events

    for index, fill in target_hits:
        next_state = {
            0: LifecycleState.TARGET_1_HIT,
            1: LifecycleState.TARGET_2_HIT,
            2: LifecycleState.TARGET_3_HIT,
        }[index]
        if next_state not in ALLOWED[state]:
            break
        events.append(
            LifecycleEvent(
                signal_id=signal.id,
                from_state=state,
                to_state=next_state,
                event_at=event_at,
                price=fill,
                reason=(
                    f"Target {index + 1} reached on a closed candle."
                    + (
                        " Gap through the target; the event uses the target, not a better open."
                        if (signal.direction is Direction.BUY and candle.open >= fill)
                        or (signal.direction is Direction.SELL and candle.open <= fill)
                        else ""
                    )
                ),
                candle_time=candle.open_time,
                sequence=len(signal.events) + len(events) + 1,
            )
        )
        state = next_state
        if state is LifecycleState.TARGET_3_HIT:
            break

    if events:
        return events

    expires_at = signal.expires_at
    if expires_at is not None and ensure_utc(now or utc_now()) >= expires_at:
        events.append(
            LifecycleEvent(
                signal_id=signal.id,
                from_state=state,
                to_state=LifecycleState.EXPIRED,
                event_at=ensure_utc(now or utc_now()),
                price=candle.close,
                reason="Signal expired without a stop or final target.",
                candle_time=candle.open_time,
                sequence=len(signal.events) + 1,
            )
        )
    return events


def expire(
    signal: Signal, *, at: datetime | None = None, reason: str = "Signal expired."
) -> LifecycleEvent | None:
    if signal.lifecycle_state.terminal:
        return None
    return transition(
        signal,
        LifecycleState.EXPIRED,
        at=at or utc_now(),
        price=None,
        reason=reason,
    )


def cancel(
    signal: Signal, *, at: datetime | None = None, reason: str = "Signal cancelled."
) -> LifecycleEvent | None:
    if signal.lifecycle_state.terminal:
        return None
    return transition(
        signal,
        LifecycleState.CANCELLED,
        at=at or utc_now(),
        price=None,
        reason=reason,
    )


def is_future_dated(signal: Signal, *, at: datetime) -> bool:
    """Report whether the stored publication time cannot be genuine."""

    return signal.published_at > ensure_utc(at) + FUTURE_PUBLICATION_TOLERANCE


def retire_future_dated(
    signal: Signal, *, at: datetime
) -> LifecycleEvent | None:
    """Cancel a signal recorded with a publication time after the market clock.

    Such a record was written while the host clock was ahead of the market
    clock, so its publication and expiry timestamps are not comparable with
    closed candles. The transition deliberately bypasses the usual
    "cannot predate the signal" guard: the guard protects normal transitions,
    while this event exists precisely to close an impossible record. The
    original stored timestamps are left untouched so the defect stays
    auditable.
    """

    if signal.lifecycle_state.terminal:
        return None
    event_at = ensure_utc(at)
    return LifecycleEvent(
        signal_id=signal.id,
        from_state=signal.lifecycle_state,
        to_state=LifecycleState.CANCELLED,
        event_at=event_at,
        price=None,
        reason=(
            "Cancelled after market-clock synchronization because the stored "
            "publication time is in the future; the record came from a skewed "
            "host clock and cannot be resolved against closed candles."
        ),
        candle_time=None,
        sequence=len(signal.events) + 1,
    )


def apply_events(signal: Signal, events: list[LifecycleEvent]) -> Signal:
    """Return the updated signal without mutating the original event list."""

    if not events:
        return signal
    last = events[-1]
    signal.lifecycle_state = last.to_state
    signal.updated_at = last.event_at
    signal.events = [*signal.events, *events]
    return signal


def notification_key(signal_id: str, state: LifecycleState) -> str:
    return f"{signal_id}:{state.value}"
