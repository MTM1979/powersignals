from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from powersignals_engine import lifecycle
from powersignals_engine.models import (
    Candle,
    Direction,
    LifecycleState,
    Timeframe,
)

from conftest import make_signal

UTC = timezone.utc
BASE = datetime(2026, 1, 1, tzinfo=UTC)


def m1(open_time: datetime, *, open_: float, high: float, low: float, close: float) -> Candle:
    return Candle(
        symbol="EUR/USD",
        timeframe=Timeframe.M1,
        open_time=open_time,
        close_time=open_time + timedelta(minutes=1),
        open=open_,
        high=high,
        low=low,
        close=close,
        source="test",
        is_closed=True,
    )


def activated(**kwargs):
    signal = make_signal(timeframe=Timeframe.M15, **kwargs)
    events = lifecycle.activation_events(signal, at=signal.published_at)
    lifecycle.apply_events(signal, events)
    return signal


def test_activation_records_new_validating_active_in_order() -> None:
    signal = make_signal(timeframe=Timeframe.M15)
    events = lifecycle.activation_events(signal, at=signal.published_at)
    assert [event.to_state for event in events] == [
        LifecycleState.NEW,
        LifecycleState.VALIDATING,
        LifecycleState.ACTIVE,
    ]
    assert [event.sequence for event in events] == [1, 2, 3]
    lifecycle.apply_events(signal, events)
    assert signal.lifecycle_state is LifecycleState.ACTIVE
    assert len(signal.events) == 3


def test_target_progression_is_timestamped_and_terminal() -> None:
    signal = activated()
    first = lifecycle.evaluate_candle(
        signal,
        m1(BASE, open_=100.0, high=101.4, low=99.6, close=101.2),
    )
    assert [event.to_state for event in first] == [LifecycleState.TARGET_1_HIT]
    lifecycle.apply_events(signal, first)

    second = lifecycle.evaluate_candle(
        signal,
        m1(BASE + timedelta(minutes=1), open_=101.2, high=103.4, low=101.0, close=103.0),
        now=BASE + timedelta(minutes=2),
    )
    assert [event.to_state for event in second] == [
        LifecycleState.TARGET_2_HIT,
        LifecycleState.TARGET_3_HIT,
    ]
    assert second[0].price == 102.0
    assert second[1].price == 103.0
    lifecycle.apply_events(signal, second)
    assert signal.lifecycle_state is LifecycleState.TARGET_3_HIT
    assert signal.lifecycle_state.terminal
    assert lifecycle.evaluate_candle(
        signal,
        m1(BASE + timedelta(minutes=2), open_=103.0, high=104.0, low=98.0, close=99.0),
    ) == []


def test_stop_wins_when_stop_and_target_share_a_candle() -> None:
    signal = activated()
    events = lifecycle.evaluate_candle(
        signal,
        m1(BASE, open_=100.0, high=102.0, low=98.5, close=100.5),
    )
    assert [event.to_state for event in events] == [LifecycleState.STOP_LOSS_HIT]
    assert "conservatively" in events[0].reason
    assert events[0].price == 99.0


def test_gap_through_stop_fills_at_the_worse_open() -> None:
    signal = activated()
    events = lifecycle.evaluate_candle(
        signal,
        m1(BASE, open_=97.0, high=97.5, low=96.5, close=97.2),
    )
    assert [event.to_state for event in events] == [LifecycleState.STOP_LOSS_HIT]
    assert events[0].price == 97.0


def test_sell_geometry_and_gap_through_target_uses_target_not_open() -> None:
    signal = activated(direction=Direction.SELL, entry=100.0, stop=101.0, targets=(99.0, 98.0, 97.0))
    events = lifecycle.evaluate_candle(
        signal,
        m1(BASE, open_=98.5, high=100.2, low=98.4, close=98.8),
    )
    assert [event.to_state for event in events] == [LifecycleState.TARGET_1_HIT]
    assert events[0].price == 99.0
    assert "Gap through the target" in events[0].reason


def test_expiry_only_after_the_configured_time() -> None:
    signal = activated(expires_at=BASE + timedelta(minutes=2))
    candle = m1(BASE, open_=100.0, high=100.4, low=99.8, close=100.1)
    assert lifecycle.evaluate_candle(signal, candle, now=BASE + timedelta(minutes=1)) == []
    events = lifecycle.evaluate_candle(signal, candle, now=BASE + timedelta(minutes=2))
    assert [event.to_state for event in events] == [LifecycleState.EXPIRED]


def test_cancel_and_terminal_guards() -> None:
    signal = activated()
    event = lifecycle.cancel(signal, at=BASE + timedelta(minutes=1), reason="operator")
    assert event is not None
    lifecycle.apply_events(signal, [event])
    assert signal.lifecycle_state is LifecycleState.CANCELLED
    assert lifecycle.cancel(signal) is None
    assert lifecycle.expire(signal) is None
    with pytest.raises(lifecycle.LifecycleError):
        lifecycle.transition(signal, LifecycleState.ACTIVE)


def test_future_dated_signal_is_retired_after_clock_sync() -> None:
    signal = activated(published_at=BASE + timedelta(days=1))
    assert lifecycle.is_future_dated(signal, at=BASE)
    event = lifecycle.retire_future_dated(signal, at=BASE)
    assert event is not None
    assert event.to_state is LifecycleState.CANCELLED
    assert event.event_at == BASE
    assert "skewed host clock" in event.reason
    lifecycle.apply_events(signal, [event])
    assert signal.lifecycle_state.terminal
    assert lifecycle.retire_future_dated(signal, at=BASE + timedelta(days=2)) is None


def test_publication_within_clock_tolerance_is_not_future_dated() -> None:
    signal = activated(published_at=BASE + timedelta(seconds=30))
    assert not lifecycle.is_future_dated(signal, at=BASE)


def test_resolution_uses_only_closed_m1_candles() -> None:
    signal = activated()
    unclosed = Candle(
        symbol="EUR/USD",
        timeframe=Timeframe.M1,
        open_time=BASE,
        close_time=BASE + timedelta(minutes=1),
        open=100.0,
        high=102.0,
        low=98.0,
        close=100.0,
        source="test",
        is_closed=False,
    )
    assert lifecycle.evaluate_candle(signal, unclosed) == []
    m15 = Candle(
        symbol="EUR/USD",
        timeframe=Timeframe.M15,
        open_time=BASE,
        close_time=BASE + timedelta(minutes=15),
        open=100.0,
        high=102.0,
        low=98.0,
        close=100.0,
        source="test",
        is_closed=True,
    )
    assert lifecycle.evaluate_candle(signal, m15) == []
    other_symbol = Candle(
        symbol="GBP/USD",
        timeframe=Timeframe.M1,
        open_time=BASE,
        close_time=BASE + timedelta(minutes=1),
        open=100.0,
        high=102.0,
        low=98.0,
        close=100.0,
        source="test",
        is_closed=True,
    )
    assert lifecycle.evaluate_candle(signal, other_symbol) == []
