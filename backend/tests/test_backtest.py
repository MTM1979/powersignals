from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

import pytest

from powersignals_engine.backtest import BacktestRequest, Backtester
from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import Candle, Direction, Timeframe
from powersignals_engine.providers.simulated import SimulatedProvider
from powersignals_engine.risk import build_risk_plan

UTC = timezone.utc
BASE = datetime(2026, 1, 1, tzinfo=UTC)


def bar(index: int, *, open_: float, high: float, low: float, close: float) -> Candle:
    start = BASE + timedelta(minutes=15 * index)
    return Candle(
        symbol="EUR/USD",
        timeframe=Timeframe.M15,
        open_time=start,
        close_time=start + Timeframe.M15.delta,
        open=open_,
        high=high,
        low=low,
        close=close,
        source="test",
        is_closed=True,
    )


def test_request_bounds() -> None:
    with pytest.raises(ValueError):
        BacktestRequest(instrument="EUR/USD", bars=100).validate()
    with pytest.raises(ValueError):
        BacktestRequest(instrument="EUR/USD", walk_forward=0.95).validate()
    valid = BacktestRequest(instrument="EUR/USD").validate()
    assert valid.bars == 400


def test_stop_wins_inside_one_simulated_candle() -> None:
    instrument = get_instrument("EUR/USD")
    risk = build_risk_plan(instrument, Direction.BUY, 100.0, 0.5)
    assert risk.valid
    candles = [
        bar(0, open_=100.0, high=100.1, low=99.9, close=100.0),
        bar(1, open_=100.0, high=103.2, low=98.5, close=100.2),
    ]
    backtester = Backtester(instrument, BacktestRequest(instrument="EUR/USD"))
    trade = backtester._simulate(Direction.BUY, risk, candles, 1, 2)
    assert trade is not None
    assert trade.outcome == "stop_loss"
    assert trade.ambiguous is True
    assert trade.r_multiple == pytest.approx(-1.0)
    assert trade.targets_reached == 3


def test_gap_through_stop_uses_the_worse_open() -> None:
    instrument = get_instrument("EUR/USD")
    risk = build_risk_plan(instrument, Direction.BUY, 100.0, 0.5)
    candles = [
        bar(0, open_=100.0, high=100.1, low=99.9, close=100.0),
        bar(1, open_=97.0, high=97.2, low=96.0, close=96.5),
    ]
    backtester = Backtester(instrument, BacktestRequest(instrument="EUR/USD"))
    trade = backtester._simulate(Direction.BUY, risk, candles, 1, 2)
    assert trade is not None
    assert trade.outcome == "stop_loss"
    assert trade.exit == 97.0
    assert trade.r_multiple == pytest.approx((97.0 - risk.entry) / risk.stop_distance)


def test_target_gap_never_fills_better_than_target() -> None:
    instrument = get_instrument("EUR/USD")
    risk = build_risk_plan(instrument, Direction.BUY, 100.0, 0.5)
    candles = [
        bar(0, open_=100.0, high=100.1, low=99.9, close=100.0),
        bar(1, open_=103.5, high=104.0, low=103.1, close=103.8),
    ]
    backtester = Backtester(instrument, BacktestRequest(instrument="EUR/USD"))
    trade = backtester._simulate(Direction.BUY, risk, candles, 1, 2)
    assert trade is not None
    assert trade.outcome == "target_3"
    assert trade.exit == risk.targets[2]
    assert trade.r_multiple == 3.0


def test_time_exit_reports_open_r() -> None:
    instrument = get_instrument("EUR/USD")
    risk = build_risk_plan(instrument, Direction.BUY, 100.0, 0.5)
    candles = [
        bar(0, open_=100.0, high=100.1, low=99.9, close=100.0),
        bar(1, open_=100.1, high=101.0, low=99.8, close=100.5),
    ]
    backtester = Backtester(instrument, BacktestRequest(instrument="EUR/USD"))
    trade = backtester._simulate(Direction.BUY, risk, candles, 1, 2)
    assert trade is not None
    assert trade.outcome == "time_exit"
    assert trade.exit == 100.5


def test_slice_excludes_unclosed_future_bars() -> None:
    instrument = get_instrument("EUR/USD")
    backtester = Backtester(instrument, BacktestRequest(instrument="EUR/USD"))
    candles = [bar(index, open_=100.0, high=101.0, low=99.0, close=100.5) for index in range(10)]
    prepared = {Timeframe.M15: candles}
    backtester._close_times = {
        Timeframe.M15: [candle.close_time for candle in candles]
    }
    sliced = backtester._slice(prepared, Timeframe.M15, candles[4].close_time)
    assert len(sliced) == 5
    assert sliced[-1] is candles[4]


def test_full_backtest_is_labelled_historical_and_split(tmp_path) -> None:
    async def scenario() -> dict:
        provider = SimulatedProvider(seed=1979)
        await provider.start()
        try:
            instrument = get_instrument("EUR/USD")
            series = {}
            for timeframe in (
                Timeframe.M1,
                Timeframe.M5,
                Timeframe.M15,
                Timeframe.H1,
                Timeframe.H4,
                Timeframe.D1,
            ):
                series[timeframe] = await provider.fetch_candles(instrument, timeframe, 400)
            backtester = Backtester(
                instrument,
                BacktestRequest(instrument="EUR/USD", bars=240, max_hold_bars=32),
            )
            return backtester.run(series)
        finally:
            await provider.stop()

    result = asyncio.run(scenario())
    assert result["mode"] == "historical"
    assert result["noLookAhead"] is True
    assert result["profitableClaim"] is False
    assert [segment["label"] for segment in result["segments"]] == [
        "in_sample",
        "out_of_sample",
    ]
    assert result["request"]["entry"] == "next_bar_open"
    assert any("not a profitability claim" in warning for warning in result["warnings"])
    in_sample, out_of_sample = result["segments"]
    assert result["overall"]["metrics"]["trades"] == (
        in_sample["metrics"]["trades"] + out_of_sample["metrics"]["trades"]
    )
    assert in_sample["metrics"]["barsExamined"] > 0
    assert out_of_sample["metrics"]["barsExamined"] > 0
    assert result["sampleSizes"]["inSampleTrades"] == in_sample["metrics"]["trades"]
    assert result["sampleSizes"]["outOfSampleTrades"] == out_of_sample["metrics"]["trades"]


def test_backtester_memory_guard_toggle_changes_scoring(monkeypatch) -> None:
    from powersignals_engine import backtest as backtest_module
    from powersignals_engine.analog_memory import MemoryVerdict

    calls: list[int] = []
    verdict = MemoryVerdict(
        samples=120,
        neighbors=15,
        long_agreement=0.0,
        short_agreement=0.0,
        mean_forward_atr=0.0,
        median_distance=0.1,
        horizon=12,
        reliable=True,
        note="forced disagreement",
    )

    def fake_verdict(candles, **kwargs):
        calls.append(len(candles))
        return verdict

    monkeypatch.setattr(backtest_module, "compute_memory_verdict", fake_verdict)

    async def scenario() -> tuple[dict, dict]:
        provider = SimulatedProvider(seed=1979)
        await provider.start()
        try:
            instrument = get_instrument("EUR/USD")
            series = {}
            for timeframe in (
                Timeframe.M1,
                Timeframe.M5,
                Timeframe.M15,
                Timeframe.H1,
                Timeframe.H4,
                Timeframe.D1,
            ):
                series[timeframe] = await provider.fetch_candles(
                    instrument, timeframe, 400
                )
            guarded = Backtester(
                instrument,
                BacktestRequest(instrument="EUR/USD", bars=240, max_hold_bars=32),
                memory_guard=True,
            ).run(series)
            unguarded = Backtester(
                instrument,
                BacktestRequest(instrument="EUR/USD", bars=240, max_hold_bars=32),
                memory_guard=False,
            ).run(series)
            return guarded, unguarded
        finally:
            await provider.stop()

    guarded, unguarded = asyncio.run(scenario())
    # Every setup is rejected by the forced, reliable memory disagreement.
    assert calls
    assert guarded["request"]["memoryGuard"] is True
    assert guarded["overall"]["metrics"]["setups"] == 0
    assert guarded["overall"]["metrics"]["rejected"]["score"] > 0
    assert unguarded["request"]["memoryGuard"] is False
    assert unguarded["overall"]["metrics"]["setups"] > 0
    assert unguarded["overall"]["metrics"]["trades"] > 0
