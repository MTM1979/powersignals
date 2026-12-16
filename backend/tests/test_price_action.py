from __future__ import annotations

from datetime import datetime, timedelta, timezone

from powersignals_engine.analysis import detect_patterns
from powersignals_engine.models import Candle, Timeframe

UTC = timezone.utc
START = datetime(2026, 1, 1, tzinfo=UTC)


def candle(
    index: int,
    open_price: float,
    high: float,
    low: float,
    close: float,
) -> Candle:
    open_time = START + timedelta(minutes=index)
    return Candle(
        symbol="EUR/USD",
        timeframe=Timeframe.M1,
        open_time=open_time,
        close_time=open_time + timedelta(minutes=1),
        open=open_price,
        high=high,
        low=low,
        close=close,
        source="test",
        is_closed=True,
    )


def names(candles: list[Candle]) -> set[str]:
    return {pattern.name for pattern in detect_patterns(candles)}


def test_three_white_soldiers_and_black_crows() -> None:
    soldiers = [
        candle(0, 100.0, 101.2, 99.9, 101.0),
        candle(1, 100.8, 102.2, 100.7, 102.0),
        candle(2, 101.8, 103.2, 101.7, 103.0),
    ]
    assert "three_white_soldiers" in names(soldiers)

    crows = [
        candle(0, 103.0, 103.1, 101.8, 102.0),
        candle(1, 102.2, 102.3, 100.8, 101.0),
        candle(2, 101.2, 101.3, 99.8, 100.0),
    ]
    assert "three_black_crows" in names(crows)


def test_morning_and_evening_stars() -> None:
    morning = [
        candle(0, 102.0, 102.2, 99.8, 100.0),
        candle(1, 100.1, 100.3, 99.7, 100.0),
        candle(2, 100.1, 101.7, 100.0, 101.5),
    ]
    assert "morning_star" in names(morning)

    evening = [
        candle(0, 100.0, 102.2, 99.8, 102.0),
        candle(1, 101.9, 102.3, 101.7, 102.0),
        candle(2, 101.9, 102.0, 100.3, 100.5),
    ]
    assert "evening_star" in names(evening)


def test_bullish_and_bearish_pin_bars() -> None:
    bullish = [
        candle(0, 100.0, 100.4, 99.6, 100.1),
        candle(1, 100.1, 100.5, 99.7, 100.2),
        candle(2, 100.0, 100.3, 98.5, 100.2),
    ]
    assert "pin_bar_bullish" in names(bullish)

    bearish = [
        candle(0, 100.0, 100.4, 99.6, 99.9),
        candle(1, 99.9, 100.3, 99.5, 99.8),
        candle(2, 100.0, 101.5, 99.7, 99.8),
    ]
    assert "pin_bar_bearish" in names(bearish)
