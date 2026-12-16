from __future__ import annotations

import math
from dataclasses import replace

import pytest

from powersignals_engine import indicators
from powersignals_engine.models import Timeframe

from conftest import make_candles


def test_sma_and_ema_warmup_is_none_not_zero() -> None:
    values = [1.0, 2.0, 3.0, 4.0, 5.0]
    sma = indicators.sma(values, 3)
    ema = indicators.ema(values, 3)
    assert sma == [None, None, 2.0, 3.0, 4.0]
    assert ema[0] is None and ema[1] is None
    assert ema[2] == pytest.approx(2.0)
    assert ema[4] == pytest.approx(4.0)


def test_indicators_are_causal() -> None:
    values = [100 + math.sin(index / 7) * 3 for index in range(80)]
    full = indicators.ema(values, 20)
    partial = indicators.ema(values[:50], 20)
    assert full[:50] == partial
    full_rsi = indicators.rsi(values, 14)
    partial_rsi = indicators.rsi(values[:50], 14)
    assert full_rsi[:50] == partial_rsi


def test_rsi_and_atr_boundaries() -> None:
    rising = [100.0 + index for index in range(40)]
    rsi = indicators.rsi(rising, 14)
    assert rsi[-1] == 100.0
    falling = [100.0 - index for index in range(40)]
    assert indicators.rsi(falling, 14)[-1] == 0.0
    candles = make_candles("EUR/USD", Timeframe.M15, count=40)
    atr = indicators.atr(candles, 14)
    assert len(atr) == len(candles)
    assert all(value is None for value in atr[:13])
    assert atr[-1] is not None and atr[-1] > 0


def test_donchian_excludes_current_bar() -> None:
    candles = make_candles("EUR/USD", Timeframe.M15, count=60)
    upper, lower = indicators.donchian(candles, 20)
    assert upper[19] is None
    expected_upper = max(candle.high for candle in candles[0:20])
    assert upper[20] == expected_upper
    assert lower[20] == min(candle.low for candle in candles[0:20])


def test_macd_histogram_matches_line_minus_signal() -> None:
    values = [100 + math.sin(index / 5) * 2 for index in range(120)]
    line, signal, histogram = indicators.macd(values)
    for index in range(len(values)):
        if line[index] is None or signal[index] is None:
            assert histogram[index] is None
        else:
            assert histogram[index] == pytest.approx(line[index] - signal[index])


def test_stochastic_warmup_and_percentile() -> None:
    candles = make_candles("XAU/USD", Timeframe.M15, count=60)
    raw, smoothed = indicators.stochastic(candles, 14, 3)
    assert all(value is None for value in raw[:13])
    assert raw[-1] is not None
    assert smoothed[-1] is not None
    percentile = indicators.percentile_rank([float(index) for index in range(50)], 20)
    assert percentile[-1] == 1.0
    assert percentile[18] is None


def test_keltner_bands_and_historical_volatility() -> None:
    candles = make_candles("EUR/USD", Timeframe.M15, count=80)
    middle, upper, lower = indicators.keltner(candles, 20, 20, 2.0)
    assert middle[18] is None
    assert middle[19] is not None
    assert upper[-1] is not None and lower[-1] is not None
    assert upper[-1] > middle[-1] > lower[-1]
    assert indicators.historical_volatility([100.0] * 30, 20)[-1] == pytest.approx(0.0)


def test_volume_indicators_are_unavailable_without_genuine_volume() -> None:
    candles = make_candles("EUR/USD", Timeframe.M15, count=80)
    closes = [candle.close for candle in candles]
    volumes = [candle.volume for candle in candles]

    assert indicators.volume_sma(volumes, 20)[-1] is None
    assert indicators.obv(closes, volumes)[-1] is None
    assert indicators.vwap(candles, 20)[-1] is None
    assert indicators.money_flow_index(candles, 14)[-1] is None

    with_volume = [
        replace(candle, volume=100.0 + index) for index, candle in enumerate(candles)
    ]
    volume_values = [candle.volume for candle in with_volume]
    assert indicators.volume_sma(volume_values, 20)[-1] is not None
    assert indicators.obv(closes, volume_values)[-1] is not None
    assert indicators.vwap(with_volume, 20)[-1] is not None
    mfi = indicators.money_flow_index(with_volume, 14)[-1]
    assert mfi is not None and 0.0 <= mfi <= 100.0


def test_obv_uses_directional_volume() -> None:
    closes = [10.0, 11.0, 10.0, 10.5]
    volumes = [100.0, 200.0, 300.0, 400.0]
    assert indicators.obv(closes, volumes) == [0.0, 200.0, -100.0, 300.0]
