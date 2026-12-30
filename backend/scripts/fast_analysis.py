"""Last-value-only equivalents of the live timeframe/market analysis.

The edge study evaluates hundreds of thousands of M15 decision bars. The live
``analyze_timeframe`` computes full indicator series for levels, patterns and
scores, which is far too slow at that scale. This module computes the same
``TimeframeAnalysis`` for the final bar of a *sorted* candle slice, reusing the
same indicator recurrences and arithmetic order. The live engine is untouched.

Parity with ``powersignals_engine.analysis`` is enforced by tests on synthetic
candles and was checked on real M15/H1/H4 slices before the study was run.
"""

from __future__ import annotations

import math
from datetime import datetime

from powersignals_engine import indicators
from powersignals_engine.analysis import (
    MarketAnalysis,
    TimeframeAnalysis,
    detect_patterns,
    find_levels,
)
from powersignals_engine.models import Candle, Direction, Instrument, Timeframe


def _ema_last(values: list[float], period: int) -> float | None:
    if len(values) < period:
        return None
    previous = sum(values[:period]) / period
    multiplier = 2.0 / (period + 1)
    for index in range(period, len(values)):
        previous = (values[index] - previous) * multiplier + previous
    return previous


def _rsi_last(values: list[float], period: int = 14) -> float | None:
    if len(values) <= period:
        return None
    gains = 0.0
    losses = 0.0
    for index in range(1, period + 1):
        change = values[index] - values[index - 1]
        if change >= 0:
            gains += change
        else:
            losses -= change
    average_gain = gains / period
    average_loss = losses / period
    for index in range(period + 1, len(values)):
        change = values[index] - values[index - 1]
        gain = max(change, 0.0)
        loss = max(-change, 0.0)
        average_gain = (average_gain * (period - 1) + gain) / period
        average_loss = (average_loss * (period - 1) + loss) / period
    return _rsi_value(average_gain, average_loss)


def _rsi_value(gain: float, loss: float) -> float:
    if loss == 0:
        return 100.0 if gain > 0 else 50.0
    relative_strength = gain / loss
    return 100.0 - 100.0 / (1.0 + relative_strength)


def _macd_last(
    values: list[float], fast: int = 12, slow: int = 26, signal_period: int = 9
) -> tuple[float | None, float | None, float | None]:
    fast_line = indicators.ema(values, fast)
    slow_line = indicators.ema(values, slow)
    line = [
        (fast_line[index] - slow_line[index])
        if fast_line[index] is not None and slow_line[index] is not None
        else None
        for index in range(len(values))
    ]
    valid = [value for value in line if value is not None]
    last_line = line[-1] if line else None
    if len(valid) >= signal_period:
        signal_last = _ema_last(valid, signal_period)
    else:
        signal_last = None
    histogram = (
        last_line - signal_last
        if last_line is not None and signal_last is not None
        else None
    )
    return last_line, signal_last, histogram


def _true_ranges(candles: list[Candle]) -> list[float]:
    if not candles:
        return []
    ranges = [candles[0].high - candles[0].low]
    for index in range(1, len(candles)):
        current = candles[index]
        previous_close = candles[index - 1].close
        ranges.append(
            max(
                current.high - current.low,
                abs(current.high - previous_close),
                abs(current.low - previous_close),
            )
        )
    return ranges


def _atr_series_from_ranges(ranges: list[float], period: int = 14) -> list[float | None]:
    if len(ranges) < period:
        return [None] * len(ranges)
    result: list[float | None] = [None] * len(ranges)
    seed = sum(ranges[:period]) / period
    result[period - 1] = seed
    previous = seed
    for index in range(period, len(ranges)):
        previous = (previous * (period - 1) + ranges[index]) / period
        result[index] = previous
    return result


def _adx_last(
    candles: list[Candle], ranges: list[float], period: int = 14
) -> tuple[float | None, float | None, float | None]:
    length = len(candles)
    if length <= period:
        return None, None, None
    plus_dm = [0.0] * length
    minus_dm = [0.0] * length
    for index in range(1, length):
        up = candles[index].high - candles[index - 1].high
        down = candles[index - 1].low - candles[index].low
        plus_dm[index] = up if up > down and up > 0 else 0.0
        minus_dm[index] = down if down > up and down > 0 else 0.0

    smoothed_range = sum(ranges[1 : period + 1])
    smoothed_plus = sum(plus_dm[1 : period + 1])
    smoothed_minus = sum(minus_dm[1 : period + 1])
    dx_values: list[float | None] = [None] * length
    plus_last: float | None = None
    minus_last: float | None = None

    def calculate(index: int, s_range: float, s_plus: float, s_minus: float) -> None:
        nonlocal plus_last, minus_last
        if s_range <= 0:
            plus_last = None
            minus_last = None
            return
        pdi = 100.0 * s_plus / s_range
        mdi = 100.0 * s_minus / s_range
        plus_last = pdi
        minus_last = mdi
        denominator = pdi + mdi
        dx_values[index] = 100.0 * abs(pdi - mdi) / denominator if denominator else 0.0

    calculate(period, smoothed_range, smoothed_plus, smoothed_minus)
    for index in range(period + 1, length):
        smoothed_range = smoothed_range - smoothed_range / period + ranges[index]
        smoothed_plus = smoothed_plus - smoothed_plus / period + plus_dm[index]
        smoothed_minus = smoothed_minus - smoothed_minus / period + minus_dm[index]
        calculate(index, smoothed_range, smoothed_plus, smoothed_minus)

    first_dx_index = period
    if dx_values[first_dx_index] is None:
        return None, plus_last, minus_last
    initial_window = [
        value
        for value in dx_values[first_dx_index : first_dx_index + period]
        if value is not None
    ]
    if len(initial_window) < period:
        return None, plus_last, minus_last
    seed = sum(initial_window) / period
    seed_index = first_dx_index + period - 1
    previous = seed
    for index in range(seed_index + 1, length):
        value = dx_values[index]
        if value is None:
            continue
        previous = (previous * (period - 1) + value) / period
    return previous, plus_last, minus_last


def _bollinger_last(
    values: list[float], period: int = 20, deviations: float = 2.0
) -> tuple[float | None, float | None, float | None]:
    if len(values) < period:
        return None, None, None
    running = 0.0
    for index, value in enumerate(values):
        running += value
        if index >= period:
            running -= values[index - period]
    mean = running / period
    window = values[-period:]
    variance = sum((value - mean) ** 2 for value in window) / period
    deviation = math.sqrt(variance)
    return mean, mean + deviations * deviation, mean - deviations * deviation


def _hist_vol_last(values: list[float], period: int = 20) -> float | None:
    if len(values) <= period:
        return None
    window = values[-period - 1 :]
    if any(value <= 0 for value in window):
        return None
    returns = [
        math.log(window[offset] / window[offset - 1])
        for offset in range(1, len(window))
    ]
    mean = sum(returns) / len(returns)
    variance = sum((value - mean) ** 2 for value in returns) / len(returns)
    return math.sqrt(variance) * math.sqrt(1.0)


def _volume_sma_last(volumes: list[float | None], period: int = 20) -> float | None:
    if len(volumes) < period:
        return None
    window = volumes[-period:]
    if any(value is None for value in window):
        return None
    return sum(value for value in window if value is not None) / period


def _obv_last(closes: list[float], volumes: list[float | None]) -> float | None:
    running: float | None = None
    previous_close: float | None = None
    last_result: float | None = None
    for close, volume in zip(closes, volumes):
        if previous_close is not None and volume is not None and running is not None:
            if close > previous_close:
                running += volume
            elif close < previous_close:
                running -= volume
            last_result = running
        elif volume is not None and running is None:
            running = 0.0
            last_result = running
        else:
            last_result = None
        previous_close = close
    return last_result


def _vwap_last(candles: list[Candle], period: int = 20) -> float | None:
    if len(candles) < period:
        return None
    window = candles[-period:]
    if any(candle.volume is None for candle in window):
        return None
    total_volume = sum(candle.volume or 0.0 for candle in window)
    if total_volume <= 0:
        return None
    weighted = sum(
        ((candle.high + candle.low + candle.close) / 3.0) * (candle.volume or 0.0)
        for candle in window
    )
    return weighted / total_volume


def _mfi_last(candles: list[Candle], period: int = 14) -> float | None:
    if len(candles) <= period:
        return None
    window = candles[-period - 1 :]
    if any(candle.volume is None for candle in window):
        return None
    positive = 0.0
    negative = 0.0
    for offset in range(1, len(window)):
        current = window[offset]
        previous = window[offset - 1]
        typical = (current.high + current.low + current.close) / 3.0
        previous_typical = (previous.high + previous.low + previous.close) / 3.0
        flow = typical * (current.volume or 0.0)
        if typical > previous_typical:
            positive += flow
        elif typical < previous_typical:
            negative += flow
    if positive == 0 and negative == 0:
        return 50.0
    if negative == 0:
        return 100.0
    ratio = positive / negative
    return 100.0 - 100.0 / (1.0 + ratio)


def _stochastic_last(
    candles: list[Candle], period: int = 14, smoothing: int = 3
) -> tuple[float | None, float | None]:
    length = len(candles)
    if length < period:
        return None, None
    raw_tail: list[float] = []
    # Only the last ``smoothing`` raw values are needed for the smoothed value.
    tail_start = max(period - 1, length - smoothing)
    for index in range(tail_start, length):
        window = candles[index - period + 1 : index + 1]
        highest = max(candle.high for candle in window)
        lowest = min(candle.low for candle in window)
        if highest == lowest:
            raw_tail.append(50.0)
        else:
            raw_tail.append(100.0 * (candles[index].close - lowest) / (highest - lowest))
    raw_last = raw_tail[-1]
    valid_count = length - period + 1
    if valid_count >= smoothing:
        running = 0.0
        for value in raw_tail[-smoothing:]:
            running += value
        smoothed_last = running / smoothing
        # Note: for long series this omits earlier running-sum rounding drift;
        # see parity test tolerance.
    else:
        smoothed_last = None
    return raw_last, smoothed_last


def _stochastic_last_exact(
    candles: list[Candle], period: int = 14, smoothing: int = 3
) -> tuple[float | None, float | None]:
    length = len(candles)
    if length < period:
        return None, None
    raw_values: list[float] = []
    for index in range(period - 1, length):
        window = candles[index - period + 1 : index + 1]
        highest = max(candle.high for candle in window)
        lowest = min(candle.low for candle in window)
        if highest == lowest:
            raw_values.append(50.0)
        else:
            raw_values.append(
                100.0 * (candles[index].close - lowest) / (highest - lowest)
            )
    raw_last = raw_values[-1]
    if len(raw_values) >= smoothing:
        running = 0.0
        smoothed_last: float | None = None
        for index, value in enumerate(raw_values):
            running += value
            if index >= smoothing:
                running -= raw_values[index - smoothing]
            if index >= smoothing - 1:
                smoothed_last = running / smoothing
    else:
        smoothed_last = None
    return raw_last, smoothed_last


def _donchian_last(
    candles: list[Candle], period: int = 20
) -> tuple[float | None, float | None]:
    if len(candles) <= period:
        return None, None
    window = candles[-period - 1 : -1]
    return max(candle.high for candle in window), min(candle.low for candle in window)


def _roc_last(values: list[float], period: int = 10) -> float | None:
    if len(values) <= period:
        return None
    previous = values[-period - 1]
    if previous == 0:
        return None
    return 100.0 * (values[-1] - previous) / previous


def _atr_percentile_last(atr_values: list[float | None], lookback: int = 100) -> float:
    valid = [value for value in atr_values[-lookback:] if value is not None]
    current = atr_values[-1] if atr_values else None
    if current is None or not valid:
        return 0.5
    return sum(1 for value in valid if value <= current) / len(valid)


def _trend_from(
    values: list[float],
    ema20: float | None,
    ema50: float | None,
    ema200: float | None,
    adx_value: float | None,
    pdi: float | None,
    mdi: float | None,
) -> float:
    if len(values) < 50:
        return 0.0
    last = values[-1]
    score = 0.0
    if ema20 is not None:
        score += 0.18 if last > ema20 else -0.18
    if ema50 is not None:
        score += 0.18 if last > ema50 else -0.18
    if ema200 is not None:
        score += 0.2 if last > ema200 else -0.2
    if ema20 is not None and ema50 is not None:
        score += 0.16 if ema20 > ema50 else -0.16
    if ema50 is not None and ema200 is not None:
        score += 0.12 if ema50 > ema200 else -0.12
    slope_window = values[-20:]
    if len(slope_window) >= 10:
        slope = (slope_window[-1] - slope_window[0]) / max(1, len(slope_window) - 1)
        scale = max(abs(last) * 0.001, 1e-9)
        score += max(-0.16, min(0.16, math.tanh(slope / scale) * 0.16))
    if adx_value is not None and pdi is not None and mdi is not None:
        strength = min(1.0, max(0.0, (adx_value - 15.0) / 25.0))
        direction = 1.0 if pdi > mdi else -1.0
        score += direction * 0.12 * strength
    return max(-1.0, min(1.0, score))


def _momentum_from(
    values: list[float],
    rsi_value: float | None,
    histogram: float | None,
    roc_value: float | None,
    stochastic_k: float | None,
    atr_value: float | None,
) -> float:
    if len(values) < 30:
        return 0.0
    score = 0.0
    if rsi_value is not None:
        score += (rsi_value - 50.0) / 50.0 * 0.3
    if histogram is not None and atr_value and atr_value > 0:
        score += max(-0.35, min(0.35, math.tanh(histogram / (atr_value * 0.35)) * 0.35))
    if roc_value is not None:
        score += max(-0.2, min(0.2, math.tanh(roc_value / 0.6) * 0.2))
    if stochastic_k is not None:
        score += (stochastic_k - 50.0) / 50.0 * 0.15
    return max(-1.0, min(1.0, score))


def fast_timeframe_analysis(
    candles: list[Candle], timeframe: Timeframe
) -> TimeframeAnalysis | None:
    """Return the same result as ``analysis.analyze_timeframe`` for sorted input."""

    if len(candles) < 20:
        return None
    ordered = candles
    closes = [candle.close for candle in ordered]
    volumes = [candle.volume for candle in ordered]

    ema20 = _ema_last(closes, 20)
    ema50 = _ema_last(closes, 50)
    ema200 = _ema_last(closes, 200)
    rsi_value = _rsi_last(closes, 14)
    macd_line, macd_signal, macd_hist = _macd_last(closes, 12, 26, 9)
    ranges = _true_ranges(ordered)
    adx_value, plus_di, minus_di = _adx_last(ordered, ranges, 14)
    atr_values = _atr_series_from_ranges(ranges, 14)
    atr_value = atr_values[-1]
    bollinger_middle, bollinger_upper, bollinger_lower = _bollinger_last(
        closes, 20, 2.0
    )
    atr20_values = _atr_series_from_ranges(ranges, 20)
    keltner_middle = _ema_last(closes, 20)
    keltner_width = atr20_values[-1]
    if keltner_middle is not None and keltner_width is not None:
        keltner_upper: float | None = keltner_middle + 2.0 * keltner_width
        keltner_lower: float | None = keltner_middle - 2.0 * keltner_width
    else:
        keltner_upper = None
        keltner_lower = None
    historical_volatility = _hist_vol_last(closes, 20)
    volume_sma = _volume_sma_last(volumes, 20)
    obv_value = _obv_last(closes, volumes)
    vwap_value = _vwap_last(ordered, 20)
    mfi_value = _mfi_last(ordered, 14)
    stochastic_k, stochastic_d = _stochastic_last_exact(ordered, 14, 3)
    donchian_upper, donchian_lower = _donchian_last(ordered, 20)
    roc_value = _roc_last(closes, 10)
    atr_percentile = _atr_percentile_last(atr_values, 100)
    trend = _trend_from(
        closes, ema20, ema50, ema200, adx_value, plus_di, minus_di
    )
    momentum = _momentum_from(
        closes, rsi_value, macd_hist, roc_value, stochastic_k, atr_value
    )
    levels = find_levels(ordered, atr_value)
    patterns = detect_patterns(ordered)
    return TimeframeAnalysis(
        timeframe=timeframe,
        candles=len(ordered),
        last_close=ordered[-1].close,
        last_close_time=ordered[-1].close_time,
        last_candle=ordered[-1],
        ema20=ema20,
        ema50=ema50,
        ema200=ema200,
        rsi=rsi_value,
        macd_line=macd_line,
        macd_signal=macd_signal,
        macd_hist=macd_hist,
        adx=adx_value,
        plus_di=plus_di,
        minus_di=minus_di,
        atr=atr_value,
        bollinger_upper=bollinger_upper,
        bollinger_middle=bollinger_middle,
        bollinger_lower=bollinger_lower,
        keltner_upper=keltner_upper,
        keltner_middle=keltner_middle,
        keltner_lower=keltner_lower,
        historical_volatility=historical_volatility,
        volume_sma=volume_sma,
        obv=obv_value,
        vwap=vwap_value,
        mfi=mfi_value,
        stochastic_k=stochastic_k,
        stochastic_d=stochastic_d,
        donchian_upper=donchian_upper,
        donchian_lower=donchian_lower,
        roc=roc_value,
        trend=trend,
        momentum=momentum,
        volatility=atr_percentile,
        atr_percentile=atr_percentile,
        levels=levels,
        patterns=patterns,
        volume_available=ordered[-1].volume is not None,
    )


def assemble_market_analysis(
    instrument: Instrument,
    analyses: dict[Timeframe, TimeframeAnalysis],
    required: tuple[Timeframe, ...],
) -> MarketAnalysis | None:
    """Replicate the assembly step of ``analysis.analyze_market``."""

    if not all(timeframe in analyses for timeframe in required):
        return None
    h4 = analyses[Timeframe.H4]
    h1 = analyses[Timeframe.H1]
    conflicts: list[str] = []
    direction: Direction | None = None
    if abs(h4.trend) >= 0.25 and abs(h1.trend) >= 0.2:
        if h4.trend * h1.trend > 0:
            direction = Direction.BUY if h4.trend > 0 else Direction.SELL
        else:
            conflicts.append("H4 bias and H1 trend point in opposite directions.")
    elif abs(h4.trend) >= 0.25:
        direction = Direction.BUY if h4.trend > 0 else Direction.SELL
    elif abs(h1.trend) >= 0.3:
        direction = Direction.BUY if h1.trend > 0 else Direction.SELL

    requested = (Timeframe.H4, Timeframe.H1, Timeframe.M15, Timeframe.M5, Timeframe.M1)
    weighted = [
        analyses[timeframe].trend for timeframe in requested if timeframe in analyses
    ]
    confluence_score = sum(weighted) / len(weighted) if weighted else 0.0
    confluence: Direction | None = None
    if abs(confluence_score) >= 0.2:
        confluence = Direction.BUY if confluence_score > 0 else Direction.SELL
    if direction is None and confluence is not None:
        direction = confluence
    if direction is not None:
        opposing = [
            timeframe.value
            for timeframe in requested
            if timeframe in analyses and analyses[timeframe].trend * direction.sign < -0.25
        ]
        if opposing:
            conflicts.append("Opposing timeframe trend on " + ", ".join(opposing) + ".")
    summary_parts = [f"H4 {h4.trend_label}", f"H1 {h1.trend_label}"]
    if Timeframe.M15 in analyses:
        summary_parts.append(f"M15 {analyses[Timeframe.M15].trend_label}")
    return MarketAnalysis(
        instrument=instrument,
        series=analyses,
        bias=direction,
        confluence=confluence,
        confluence_score=confluence_score,
        summary=" · ".join(summary_parts),
        conflicts=tuple(conflicts),
    )
