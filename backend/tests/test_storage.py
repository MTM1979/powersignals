from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from powersignals_engine import lifecycle
from powersignals_engine.models import LifecycleState, Market, Timeframe
from powersignals_engine.storage import Repository

from conftest import make_signal

UTC = timezone.utc
BASE = datetime(2026, 1, 1, tzinfo=UTC)


@pytest.fixture()
def repository(tmp_path):
    repo = Repository(tmp_path / "test.db")
    repo.initialize()
    yield repo
    repo.close()


def test_signal_roundtrip_preserves_score_and_events(repository) -> None:
    signal = make_signal(timeframe=Timeframe.M15)
    events = lifecycle.activation_events(signal, at=signal.published_at)
    lifecycle.apply_events(signal, events)
    repository.save_signal(signal, events)

    loaded = repository.get_signal(signal.id)
    assert loaded is not None
    assert loaded.symbol == "EUR/USD"
    assert loaded.timeframe is Timeframe.M15
    assert loaded.lifecycle_state is LifecycleState.ACTIVE
    assert loaded.targets == (101.0, 102.0, 103.0)
    assert loaded.score.confidence == signal.score.confidence
    assert loaded.score.band is signal.score.band
    assert [event.to_state for event in loaded.events] == [
        LifecycleState.NEW,
        LifecycleState.VALIDATING,
        LifecycleState.ACTIVE,
    ]
    assert repository.has_active("EUR/USD")
    assert repository.signal_exists(signal.id)
    assert repository.count_signals() == 1
    assert repository.count_signals(Market.FOREX) == 1
    assert repository.count_signals(Market.CRYPTO) == 0


def test_lifecycle_events_append_without_duplicates(repository) -> None:
    signal = make_signal(timeframe=Timeframe.M15)
    events = lifecycle.activation_events(signal, at=signal.published_at)
    lifecycle.apply_events(signal, events)
    repository.save_signal(signal, events)

    target = lifecycle.LifecycleEvent(
        signal_id=signal.id,
        from_state=LifecycleState.ACTIVE,
        to_state=LifecycleState.TARGET_1_HIT,
        event_at=BASE + timedelta(minutes=1),
        price=101.0,
        reason="Target 1 reached.",
        candle_time=BASE,
        sequence=4,
    )
    lifecycle.apply_events(signal, [target])
    repository.append_events(signal, [target])
    repository.append_events(signal, [target])

    loaded = repository.get_signal(signal.id)
    assert loaded is not None
    assert loaded.lifecycle_state is LifecycleState.TARGET_1_HIT
    assert len(loaded.events) == 4
    outcome = repository.get_signal(signal.id, with_events=False)
    assert outcome is not None
    # Outcome rows are written only for terminal states.
    assert repository.stats()["signals"] == 1


def test_terminal_stop_writes_outcome_and_clears_active_set(repository) -> None:
    signal = make_signal(timeframe=Timeframe.M15)
    events = lifecycle.activation_events(signal, at=signal.published_at)
    lifecycle.apply_events(signal, events)
    repository.save_signal(signal, events)
    stop = lifecycle.LifecycleEvent(
        signal_id=signal.id,
        from_state=LifecycleState.ACTIVE,
        to_state=LifecycleState.STOP_LOSS_HIT,
        event_at=BASE + timedelta(minutes=2),
        price=99.0,
        reason="Stop touched.",
        candle_time=BASE + timedelta(minutes=1),
        sequence=4,
    )
    lifecycle.apply_events(signal, [stop])
    repository.append_events(signal, [stop])
    loaded = repository.get_signal(signal.id)
    assert loaded is not None
    assert loaded.lifecycle_state is LifecycleState.STOP_LOSS_HIT
    assert repository.active_signals() == []
    assert not repository.has_active("EUR/USD")
    assert repository.stats()["activeSignals"] == 0
    outcome = repository._connect().execute(
        "SELECT final_state, r_multiple FROM signal_outcomes WHERE signal_id = ?",
        (signal.id,),
    ).fetchone()
    assert outcome is not None
    assert outcome["final_state"] == "STOP_LOSS_HIT"
    assert outcome["r_multiple"] == -1.0


def test_list_filters_and_symbol_narrowing(repository) -> None:
    eur = make_signal(signal_id="PS-A", timeframe=Timeframe.M15)
    btc = make_signal(signal_id="PS-B", timeframe=Timeframe.M15)
    btc.symbol = "BTC/USD"
    btc.instrument_key = "BTC/USD"
    btc.market = Market.CRYPTO
    repository.save_signal(eur, lifecycle.activation_events(eur))
    repository.save_signal(btc, lifecycle.activation_events(btc))

    assert len(repository.list_signals()) == 2
    assert len(repository.list_signals(market=Market.FOREX)) == 1
    assert len(repository.list_signals(symbol="EUR/USD")) == 1
    assert len(repository.list_signals(active_only=True)) == 2


def test_notifications_are_idempotent(repository) -> None:
    assert repository.record_notification(
        key="signal:PS-A:ACTIVE",
        kind="entry",
        signal_id="PS-A",
        payload={"title": "entry"},
    )
    assert not repository.record_notification(
        key="signal:PS-A:ACTIVE",
        kind="entry",
        signal_id="PS-A",
        payload={"title": "entry"},
    )
    rows = repository.list_notifications()
    assert len(rows) == 1
    assert rows[0]["kind"] == "entry"
    assert rows[0]["signalId"] == "PS-A"
    assert repository.stats()["notifications"] == 1


def test_backtest_roundtrip(repository) -> None:
    repository.save_backtest("bt-test", {"bars": 220}, {"totalR": 0.0})
    stored = repository.get_backtest("bt-test")
    assert stored is not None
    assert stored["request"]["bars"] == 220
    assert stored["result"]["totalR"] == 0.0
    assert repository.get_backtest("missing") is None


def test_candles_are_isolated_from_signals(repository) -> None:
    from conftest import make_candles

    candles = make_candles("EUR/USD", Timeframe.M1, count=5, end=BASE)
    assert repository.upsert_candles(candles) == 5
    assert repository.upsert_candles(candles) == 5
    assert repository.candle_count() == 5
    latest = repository.latest_candle("EUR/USD", Timeframe.M1)
    assert latest is not None
    assert latest.close == candles[-1].close
    assert repository.stats()["signals"] == 0
