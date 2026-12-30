from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest

from powersignals_engine.backtest import REQUIRED, Backtester, BacktestRequest
from powersignals_engine.instruments import get_instrument
from powersignals_engine.memory import TradeMemory
from powersignals_engine.models import Direction, Timeframe
from powersignals_engine.providers.simulated import SimulatedProvider

T0 = datetime(2026, 1, 5, tzinfo=timezone.utc)
HOUR = timedelta(hours=1)


def fill(memory, count, r=-1.0, start=T0):
    for n in range(count):
        memory.add("EUR/USD", Direction.BUY, (0.5, 0.5), r,
                   opened_at=start + n * HOUR, closed_at=start + (n + 1) * HOUR)


def ask(memory, as_of, direction=Direction.BUY):
    return memory.assess("EUR/USD", direction, (0.5, 0.5), as_of=as_of)


def test_outcomes_are_invisible_until_closed():
    memory = TradeMemory(neighbours=5)
    fill(memory, 5)
    assert not ask(memory, T0 + 4 * HOUR).veto
    assert ask(memory, T0 + 5 * HOUR).veto


def test_overlapping_trades_count_once():
    memory = TradeMemory(neighbours=5)
    for n in range(10):
        memory.add("EUR/USD", Direction.BUY, (0.5, 0.5), -1.0,
                   opened_at=T0 + timedelta(minutes=n), closed_at=T0 + HOUR)
    assert ask(memory, T0 + 9 * HOUR).neighbours == 1


def test_direction_isolation_and_positive_history():
    memory = TradeMemory(neighbours=5)
    fill(memory, 5, r=2.0)
    assert not ask(memory, T0 + 9 * HOUR).veto
    assert ask(memory, T0 + 9 * HOUR, Direction.SELL).neighbours == 0


def test_rejects_non_finite_values():
    with pytest.raises(ValueError):
        TradeMemory().add("EUR/USD", Direction.BUY, (float("nan"),), 1.0,
                          opened_at=T0, closed_at=T0)


@pytest.fixture(scope="module")
def series():
    import asyncio

    provider = SimulatedProvider(seed=7)
    instrument = get_instrument("BTC/USD")

    async def load():
        counts = {Timeframe.H4: 420, Timeframe.H1: 720, Timeframe.M15: 600,
                  Timeframe.M5: 1500, Timeframe.M1: 5000}
        return {t: await provider.fetch_candles(instrument, t, counts[t]) for t in REQUIRED}

    return asyncio.run(load())


def run(series, memory=None):
    request = BacktestRequest(instrument="BTC/USD", bars=600, min_confidence=0)
    return Backtester(get_instrument("BTC/USD"), request, memory=memory,
                      required=(Timeframe.H4, Timeframe.H1, Timeframe.M15)).run(series)


def test_memory_that_never_vetoes_changes_nothing(series):
    plain = run(series)
    gated = run(series, TradeMemory(veto_mean_r=-100))
    assert plain["overall"]["trades"] == gated["overall"]["trades"]


@pytest.mark.parametrize("use_memory", [False, True])
def test_no_look_ahead_future_candles_cannot_change_past_trades(series, use_memory):
    cutoff = series[Timeframe.M15][-120].open_time

    def distort(candle):
        if candle.close_time <= cutoff:
            return candle
        return replace(candle, open=candle.open * 3, high=candle.high * 3,
                       low=candle.low * 3, close=candle.close * 3)

    changed = {t: [distort(c) for c in items] for t, items in series.items()}

    def past(result):
        stamp = cutoff.isoformat().replace("+00:00", "")
        return [t for t in result["overall"]["trades"] if t["exitAt"][:19] <= stamp]

    def memory():
        return TradeMemory(neighbours=5, veto_mean_r=0.0) if use_memory else None

    before = past(run(series, memory()))
    assert before
    assert before == past(run(changed, memory()))


def test_exit_costs_are_charged():
    tester = Backtester(get_instrument("EUR/USD"), BacktestRequest(instrument="EUR/USD"),
                        spread_ticks=10, slippage_ticks=2)
    tick = get_instrument("EUR/USD").tick_size
    stop = 100 * tick
    assert tester._net_r(1.0 - stop, 1.0, 1, stop) == pytest.approx(-1.07)
    assert tester._net_r(1.0 + 3 * stop, 1.0, 1, stop, market_exit=False) == pytest.approx(2.95)


def test_fx_pip_is_ten_ticks():
    for key in ("EUR/USD", "GBP/USD", "AUD/USD", "USD/CAD", "USD/JPY"):
        item = get_instrument(key)
        assert item.pip_size == pytest.approx(item.tick_size * 10)
