from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

from powersignals_engine import lifecycle
from powersignals_engine.config import load_settings
from powersignals_engine.engine import Engine
from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import (
    Candle,
    LifecycleState,
    Market,
    Tick,
    Timeframe,
)
from powersignals_engine.providers.simulated import SimulatedProvider

from conftest import make_signal

UTC = timezone.utc
BASE = datetime(2026, 1, 1, tzinfo=UTC)


def settings_for(tmp_path, symbol: str = "EUR/USD"):
    return load_settings(
        {
            "POWERSIGNALS_DATA_MODE": "simulated",
            "POWERSIGNALS_DB_PATH": str(tmp_path / "engine.db"),
            "POWERSIGNALS_INSTRUMENTS": symbol,
            "POWERSIGNALS_HISTORY_COUNT": "260",
            "POWERSIGNALS_ANALYSIS_INTERVAL": "60",
        }
    )


def m1(open_time: datetime, *, open_: float, high: float, low: float, close: float, symbol: str = "EUR/USD") -> Candle:
    return Candle(
        symbol=symbol,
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


def test_engine_bootstrap_and_projections(tmp_path) -> None:
    async def scenario() -> None:
        engine = Engine(settings_for(tmp_path), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            await engine.bootstrap()
            status = engine.status_payload()
            assert status["instruments"] == 1
            assert status["feedMode"] == "simulated"
            assert status["storage"]["candles"] > 0
            assert status["policy"]["liveExecution"] is False
            assert status["policy"]["confidenceIsProbability"] is False
            assert "EUR/USD" in engine.analyses

            overview = engine.market_overview(Market.FOREX)
            assert len(overview["instruments"]) == 1
            row = overview["instruments"][0]
            assert row["key"] == "EUR/USD"
            assert row["feedMode"] == "simulated"
            assert row["price"] is not None
            assert row["volumeAvailable"] is False
            assert overview["volumeNote"].startswith("The selected provider")

            payload = engine.analysis_payload("EUR/USD")
            assert payload["analysis"] is not None
            assert payload["feedMode"] == "simulated"
            assert payload["newsFilter"]["available"] is False
            assert payload["session"]["newsFilter"]["available"] is False

            feed = engine.feed_payload()
            assert feed["mode"] in {"simulated", "demo"}
            assert "confidence" not in feed["disclaimer"].lower() or "not a win probability" in feed["disclaimer"]
            assert feed["feedLabel"] == "Simulated"
            assert all(signal["mode"] == "simulated" for signal in feed["signals"])
        finally:
            await engine.provider.stop()
            engine.repository.close()

    asyncio.run(scenario())


def test_live_engine_does_not_publish_retired_strategy_signals(tmp_path, monkeypatch) -> None:
    async def scenario() -> None:
        from powersignals_engine import strategies

        def fail_if_called(*args, **kwargs):
            raise AssertionError("live engine must not call retired strategy evaluators")

        monkeypatch.setattr(strategies, "evaluate_strategies", fail_if_called)
        engine = Engine(settings_for(tmp_path), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            await engine.bootstrap()
            payload = engine.analysis_payload("EUR/USD")
            assert payload["analysis"] is not None
            assert payload["decisions"] == []
            assert payload["score"] is None
            assert "retired" in (payload["rejection"] or "").lower()

            instrument = get_instrument("EUR/USD")
            assert await engine.run_analysis(instrument, publish=False) is None
            assert engine.repository.stats()["signals"] == 0
            assert engine.feed_payload()["signals"] == []
            assert engine.status_payload()["policy"]["liveSignalPublishing"] is False
        finally:
            await engine.provider.stop()
            engine.repository.close()

    asyncio.run(scenario())


def test_engine_resolves_lifecycle_from_closed_m1_once(tmp_path) -> None:
    async def scenario() -> None:
        engine = Engine(settings_for(tmp_path), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            signal = make_signal(signal_id="PS-LIFE000001", timeframe=Timeframe.M15)
            events = lifecycle.activation_events(signal, at=signal.published_at)
            lifecycle.apply_events(signal, events)
            engine.repository.save_signal(signal, events)
            engine.repository.upsert_candles(
                [
                    m1(BASE, open_=100.0, high=101.4, low=99.6, close=101.2),
                    m1(BASE + timedelta(minutes=1), open_=101.2, high=102.2, low=101.0, close=102.0),
                ]
            )

            updated = await engine.process_lifecycle(now=BASE + timedelta(minutes=3))
            assert [item.id for item in updated] == [signal.id]
            loaded = engine.repository.get_signal(signal.id)
            assert loaded is not None
            assert loaded.lifecycle_state is LifecycleState.TARGET_2_HIT
            assert [event.to_state for event in loaded.events] == [
                LifecycleState.NEW,
                LifecycleState.VALIDATING,
                LifecycleState.ACTIVE,
                LifecycleState.TARGET_1_HIT,
                LifecycleState.TARGET_2_HIT,
            ]

            again = await engine.process_lifecycle(now=BASE + timedelta(minutes=3))
            assert again == []
            reloaded = engine.repository.get_signal(signal.id)
            assert reloaded is not None
            assert len(reloaded.events) == 5
            assert engine.repository.stats()["events"] == 5
        finally:
            await engine.provider.stop()
            engine.repository.close()

    asyncio.run(scenario())


def test_engine_expires_untouched_signal(tmp_path) -> None:
    async def scenario() -> None:
        engine = Engine(settings_for(tmp_path), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            signal = make_signal(
                signal_id="PS-EXPIRE0001",
                timeframe=Timeframe.M15,
                expires_at=BASE + timedelta(minutes=2),
            )
            events = lifecycle.activation_events(signal, at=signal.published_at)
            lifecycle.apply_events(signal, events)
            engine.repository.save_signal(signal, events)
            engine.repository.upsert_candles(
                [m1(BASE, open_=100.0, high=100.4, low=99.8, close=100.1)]
            )
            updated = await engine.process_lifecycle(now=BASE + timedelta(minutes=5))
            assert len(updated) == 1
            assert updated[0].lifecycle_state is LifecycleState.EXPIRED
            assert engine.repository.active_signals() == []
        finally:
            await engine.provider.stop()
            engine.repository.close()

    asyncio.run(scenario())


def test_engine_retires_future_dated_signal_after_clock_sync(tmp_path) -> None:
    async def scenario() -> None:
        engine = Engine(settings_for(tmp_path), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            signal = make_signal(
                signal_id="PS-SKEWED0001",
                timeframe=Timeframe.M15,
                published_at=BASE + timedelta(days=1),
            )
            events = lifecycle.activation_events(signal, at=signal.published_at)
            lifecycle.apply_events(signal, events)
            engine.repository.save_signal(signal, events)

            updated = await engine.process_lifecycle(now=BASE)

            assert [item.id for item in updated] == [signal.id]
            loaded = engine.repository.get_signal(signal.id)
            assert loaded is not None
            assert loaded.lifecycle_state is LifecycleState.CANCELLED
            assert loaded.events[-1].event_at == BASE
            assert "skewed host clock" in loaded.events[-1].reason
            assert engine.repository.active_signals() == []
        finally:
            await engine.provider.stop()
            engine.repository.close()

    asyncio.run(scenario())


def test_engine_rejects_duplicate_signal_publication(tmp_path) -> None:
    async def scenario() -> None:
        engine = Engine(settings_for(tmp_path), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            signal = make_signal(signal_id="PS-DUPLICATE1", timeframe=Timeframe.M15)
            first = await engine._save_new_signal(signal)
            assert first is not None
            second = await engine._save_new_signal(signal)
            assert second is None
            assert "identical signal" in engine.latest_rejections["EUR/USD"]
            assert engine.repository.stats()["activeSignals"] == 1
            assert engine.repository.stats()["events"] == 3
        finally:
            await engine.provider.stop()
            engine.repository.close()

    asyncio.run(scenario())


def test_engine_ingests_provider_symbol_ticks(tmp_path) -> None:
    async def scenario() -> None:
        engine = Engine(settings_for(tmp_path), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            assert await engine.handle_tick(
                Tick(symbol="frxEURUSD", epoch=BASE + timedelta(seconds=5), quote=1.1000, source="deriv-public")
            ) == []
            snapshot = engine._aggregators["EUR/USD"].snapshots()
            assert snapshot and snapshot[0].close == 1.1000
            assert engine._last_tick_at["EUR/USD"] == BASE + timedelta(seconds=5)

            closed = await engine.handle_tick(
                Tick(symbol="frxEURUSD", epoch=BASE + timedelta(minutes=1, seconds=5), quote=1.1004, source="deriv-public")
            )
            assert len(closed) == 1
            stored = engine.repository.latest_candle("EUR/USD", Timeframe.M1)
            assert stored is not None
            assert stored.close == 1.1000
            assert stored.is_closed
        finally:
            await engine.provider.stop()
            engine.repository.close()

    asyncio.run(scenario())


def test_refresh_due_uses_completion_time_after_slow_refresh(tmp_path, monkeypatch) -> None:
    async def scenario():
        engine = Engine(settings_for(tmp_path, "BTC/USD"), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            clock = {"now": datetime(2026, 1, 1, 12, 0, tzinfo=UTC)}
            completion = clock["now"] + timedelta(minutes=5)
            monkeypatch.setattr("powersignals_engine.engine.utc_now", lambda: clock["now"])
            lifecycle_calls = []

            async def slow_refresh(instrument, *, now=None, full=False):
                # A slow provider call can outlive the start of the cycle.
                clock["now"] = completion
                return None

            async def fake_series(instrument, timeframe):
                return []

            async def fake_lifecycle(*, now=None, instrument_key=None):
                lifecycle_calls.append(now)
                return []

            engine._refresh_and_analyze = slow_refresh
            engine._refresh_series = fake_series
            engine.process_lifecycle = fake_lifecycle
            await engine.refresh_due()
            return lifecycle_calls, engine.last_analysis_at, completion
        finally:
            await engine.provider.stop()
            engine.repository.close()

    lifecycle_calls, last_analysis, completion = asyncio.run(scenario())
    # Reusing the cycle start time would be 5 minutes stale and could mark a
    # freshly published signal as future-dated and cancel it.
    assert lifecycle_calls == [completion]
    assert last_analysis == completion


def test_refresh_due_waits_for_next_closed_bucket(tmp_path, monkeypatch) -> None:
    async def scenario():
        engine = Engine(settings_for(tmp_path, "BTC/USD"), provider=SimulatedProvider(seed=1979))
        await engine.provider.start()
        try:
            clock = {"now": datetime(2026, 1, 1, 12, 5, tzinfo=UTC)}
            monkeypatch.setattr("powersignals_engine.engine.utc_now", lambda: clock["now"])
            refreshed = []
            series_calls = []

            class Latest:
                close_time = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)

            monkeypatch.setattr(
                engine.repository,
                "latest_candle",
                lambda symbol, timeframe, closed_only=True: Latest(),
            )

            async def fake_refresh(instrument, *, now=None, full=False):
                refreshed.append(instrument.key)
                return None

            async def fake_series(instrument, timeframe):
                series_calls.append(timeframe)
                return []

            async def fake_lifecycle(*, now=None, instrument_key=None):
                return []

            engine._refresh_and_analyze = fake_refresh
            engine._refresh_series = fake_series
            engine.process_lifecycle = fake_lifecycle

            await engine.refresh_due()
            assert refreshed == []
            assert series_calls == []

            # 12:15:02 is when the next M15 candle after the 12:00 close is due.
            clock["now"] = datetime(2026, 1, 1, 12, 15, 3, tzinfo=UTC)
            await engine.refresh_due()
            return refreshed, series_calls
        finally:
            await engine.provider.stop()
            engine.repository.close()

    refreshed, series_calls = asyncio.run(scenario())
    assert refreshed == ["BTC/USD"]
    assert series_calls == []
