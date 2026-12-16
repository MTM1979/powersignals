"""Deterministic technical indicators.

All functions are causal: the value at index ``i`` only uses values at indexes
less than or equal to ``i``. Warm-up positions are ``None`` rather than zero so
callers can distinguish "not enough observations" from a real indicator value.

No volume indicator is implemented. The selected public provider does not supply
traded volume, and fabricating it (for example from tick counts) would violate
the data contract.
"""

from __future__ import annotations

import math
from collections.abc import Sequence

from .models import Candle


def sma(values: Sequence[float], period: int) -> list[float | None]:
    if period <= 0:
        raise ValueError("period must be positive")
    result: list[float | None] = [None] * len(values)
    running = 0.0
    for index, value in enumerate(values):
        running += value
        if index >= period:
            running -= values[index - period]
        if index >= period - 1:
            result[index] = running / period
    return result


def ema(values: Sequence[float], period: int) -> list[float | None]:
    if period <= 0:
        raise ValueError("period must be positive")
    result: list[float | None] = [None] * len(values)
    if len(values) < period:
        return result
    seed = sum(values[:period]) / period
    result[period - 1] = seed
    multiplier = 2.0 / (period + 1)
    previous = seed
    for index in range(period, len(values)):
        previous = (values[index] - previous) * multiplier + previous
        result[index] = previous
    return result


def true_ranges(candles: Sequence[Candle]) -> list[float]:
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


def atr(candles: Sequence[Candle], period: int = 14) -> list[float | None]:
    ranges = true_ranges(candles)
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


def rsi(values: Sequence[float], period: int = 14) -> list[float | None]:
    result: list[float | None] = [None] * len(values)
    if len(values) <= period:
        return result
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
    result[period] = _rsi_value(average_gain, average_loss)
    for index in range(period + 1, len(values)):
        change = values[index] - values[index - 1]
        gain = max(change, 0.0)
        loss = max(-change, 0.0)
        average_gain = (average_gain * (period - 1) + gain) / period
        average_loss = (average_loss * (period - 1) + loss) / period
        result[index] = _rsi_value(average_gain, average_loss)
    return result


def _rsi_value(gain: float, loss: float) -> float:
    if loss == 0:
        return 100.0 if gain > 0 else 50.0
    relative_strength = gain / loss
    return 100.0 - 100.0 / (1.0 + relative_strength)


def macd(
    values: Sequence[float],
    fast: int = 12,
    slow: int = 26,
    signal_period: int = 9,
) -> tuple[list[float | None], list[float | None], list[float | None]]:
    fast_line = ema(values, fast)
    slow_line = ema(values, slow)
    line: list[float | None] = [
        (fast_line[index] - slow_line[index])
        if fast_line[index] is not None and slow_line[index] is not None
        else None
        for index in range(len(values))
    ]
    # The signal EMA must not see Nones as zeros.
    signal: list[float | None] = [None] * len(values)
    histogram: list[float | None] = [None] * len(values)
    valid_indices = [index for index, value in enumerate(line) if value is not None]
    if len(valid_indices) >= signal_period:
        signal_values = ema([line[index] for index in valid_indices], signal_period)  # type: ignore[arg-type]
        for offset, value in enumerate(signal_values):
            if value is not None:
                signal[valid_indices[offset]] = value
    for index in range(len(values)):
        if line[index] is not None and signal[index] is not None:
            histogram[index] = line[index] - signal[index]  # type: ignore[operator]
    return line, signal, histogram


def adx(
    candles: Sequence[Candle], period: int = 14
) -> tuple[list[float | None], list[float | None], list[float | None]]:
    length = len(candles)
    plus_di: list[float | None] = [None] * length
    minus_di: list[float | None] = [None] * length
    adx_line: list[float | None] = [None] * length
    if length <= period:
        return adx_line, plus_di, minus_di

    plus_dm = [0.0] * length
    minus_dm = [0.0] * length
    ranges = true_ranges(candles)
    for index in range(1, length):
        up = candles[index].high - candles[index - 1].high
        down = candles[index - 1].low - candles[index].low
        plus_dm[index] = up if up > down and up > 0 else 0.0
        minus_dm[index] = down if down > up and down > 0 else 0.0

    smoothed_range = sum(ranges[1 : period + 1])
    smoothed_plus = sum(plus_dm[1 : period + 1])
    smoothed_minus = sum(minus_dm[1 : period + 1])
    dx_values: list[float | None] = [None] * length

    def calculate(index: int, s_range: float, s_plus: float, s_minus: float) -> None:
        if s_range <= 0:
            return
        pdi = 100.0 * s_plus / s_range
        mdi = 100.0 * s_minus / s_range
        plus_di[index] = pdi
        minus_di[index] = mdi
        denominator = pdi + mdi
        dx_values[index] = 100.0 * abs(pdi - mdi) / denominator if denominator else 0.0

    calculate(period, smoothed_range, smoothed_plus, smoothed_minus)
    for index in range(period + 1, length):
        smoothed_range = smoothed_range - smoothed_range / period + ranges[index]
        smoothed_plus = smoothed_plus - smoothed_plus / period + plus_dm[index]
        smoothed_minus = smoothed_minus - smoothed_minus / period + minus_dm[index]
        calculate(index, smoothed_range, smoothed_plus, smoothed_minus)

    first_dx_index = period
    first_dx = dx_values[first_dx_index]
    if first_dx is None:
        return adx_line, plus_di, minus_di
    initial_window = [value for value in dx_values[first_dx_index : first_dx_index + period] if value is not None]
    if len(initial_window) < period:
        return adx_line, plus_di, minus_di
    seed = sum(initial_window) / period
    seed_index = first_dx_index + period - 1
    adx_line[seed_index] = seed
    previous = seed
    for index in range(seed_index + 1, length):
        value = dx_values[index]
        if value is None:
            continue
        previous = (previous * (period - 1) + value) / period
        adx_line[index] = previous
    return adx_line, plus_di, minus_di


def bollinger(
    values: Sequence[float], period: int = 20, deviations: float = 2.0
) -> tuple[list[float | None], list[float | None], list[float | None]]:
    middle = sma(values, period)
    upper: list[float | None] = [None] * len(values)
    lower: list[float | None] = [None] * len(values)
    for index in range(period - 1, len(values)):
        window = values[index - period + 1 : index + 1]
        mean = middle[index]
        if mean is None:
            continue
        variance = sum((value - mean) ** 2 for value in window) / period
        deviation = math.sqrt(variance)
        upper[index] = mean + deviations * deviation
        lower[index] = mean - deviations * deviation
    return middle, upper, lower


def keltner(
    candles: Sequence[Candle],
    period: int = 20,
    atr_period: int = 20,
    multiplier: float = 2.0,
) -> tuple[list[float | None], list[float | None], list[float | None]]:
    """EMA centre line with ATR-scaled bands.

    The centre uses the closing price EMA. A band value is available only when
    both the EMA and ATR are available at that index.
    """

    if period <= 0 or atr_period <= 0:
        raise ValueError("periods must be positive")
    if multiplier <= 0:
        raise ValueError("multiplier must be positive")
    middle = ema([candle.close for candle in candles], period)
    ranges = atr(candles, atr_period)
    upper: list[float | None] = [None] * len(candles)
    lower: list[float | None] = [None] * len(candles)
    for index in range(len(candles)):
        centre = middle[index]
        width = ranges[index]
        if centre is None or width is None:
            continue
        upper[index] = centre + multiplier * width
        lower[index] = centre - multiplier * width
    return middle, upper, lower


def historical_volatility(
    values: Sequence[float],
    period: int = 20,
    annualization: float = 1.0,
) -> list[float | None]:
    """Rolling standard deviation of log returns.

    ``annualization`` is a caller-supplied scale factor (for example 252 for
    daily bars). The default returns per-bar volatility without inventing an
    annualization convention for intraday timeframes.
    """

    if period <= 1:
        raise ValueError("period must be greater than one")
    if annualization <= 0:
        raise ValueError("annualization must be positive")
    result: list[float | None] = [None] * len(values)
    for index in range(period, len(values)):
        window = values[index - period : index + 1]
        if any(value <= 0 for value in window):
            continue
        returns = [
            math.log(window[offset] / window[offset - 1])
            for offset in range(1, len(window))
        ]
        mean = sum(returns) / len(returns)
        variance = sum((value - mean) ** 2 for value in returns) / len(returns)
        result[index] = math.sqrt(variance) * math.sqrt(annualization)
    return result


def stochastic(
    candles: Sequence[Candle], period: int = 14, smoothing: int = 3
) -> tuple[list[float | None], list[float | None]]:
    raw: list[float | None] = [None] * len(candles)
    for index in range(period - 1, len(candles)):
        window = candles[index - period + 1 : index + 1]
        highest = max(candle.high for candle in window)
        lowest = min(candle.low for candle in window)
        if highest == lowest:
            raw[index] = 50.0
        else:
            raw[index] = 100.0 * (candles[index].close - lowest) / (highest - lowest)
    valid = [index for index, value in enumerate(raw) if value is not None]
    smoothed: list[float | None] = [None] * len(candles)
    if len(valid) >= smoothing:
        values = sma([raw[index] for index in valid], smoothing)  # type: ignore[arg-type]
        for offset, value in enumerate(values):
            if value is not None:
                smoothed[valid[offset]] = value
    return raw, smoothed


def donchian(
    candles: Sequence[Candle], period: int = 20
) -> tuple[list[float | None], list[float | None]]:
    """Prior-N channel, excluding the current bar.

    Excluding the current bar is what makes a close above the upper channel a
    genuine breakout rather than a comparison with the bar's own high.
    """

    upper: list[float | None] = [None] * len(candles)
    lower: list[float | None] = [None] * len(candles)
    for index in range(period, len(candles)):
        window = candles[index - period : index]
        upper[index] = max(candle.high for candle in window)
        lower[index] = min(candle.low for candle in window)
    return upper, lower


def roc(values: Sequence[float], period: int = 10) -> list[float | None]:
    result: list[float | None] = [None] * len(values)
    for index in range(period, len(values)):
        previous = values[index - period]
        if previous != 0:
            result[index] = 100.0 * (values[index] - previous) / previous
    return result


def percentile_rank(values: Sequence[float], lookback: int = 100) -> list[float | None]:
    result: list[float | None] = [None] * len(values)
    for index in range(lookback - 1, len(values)):
        window = values[index - lookback + 1 : index + 1]
        current = values[index]
        result[index] = sum(1 for value in window if value <= current) / len(window)
    return result


def last_valid(values: Sequence[float | None]) -> float | None:
    for value in reversed(values):
        if value is not None:
            return value
    return None


def value_at(values: Sequence[float | None], offset_from_end: int = 0) -> float | None:
    index = len(values) - 1 - offset_from_end
    if index < 0 or index >= len(values):
        return None
    return values[index]


def volume_sma(
    volumes: Sequence[float | None], period: int = 20
) -> list[float | None]:
    """Simple average of genuine volume only.

    A window containing any missing observation returns ``None`` rather than
    treating the gap as zero volume.
    """

    if period <= 0:
        raise ValueError("period must be positive")
    result: list[float | None] = [None] * len(volumes)
    for index in range(period - 1, len(volumes)):
        window = volumes[index - period + 1 : index + 1]
        if any(value is None for value in window):
            continue
        result[index] = sum(value for value in window if value is not None) / period
    return result


def obv(
    closes: Sequence[float], volumes: Sequence[float | None]
) -> list[float | None]:
    """On-balance volume; ``None`` where genuine volume is unavailable."""

    if len(closes) != len(volumes):
        raise ValueError("closes and volumes must have the same length")
    result: list[float | None] = [None] * len(closes)
    running: float | None = None
    previous_close: float | None = None
    for index, (close, volume) in enumerate(zip(closes, volumes)):
        if previous_close is not None and volume is not None and running is not None:
            if close > previous_close:
                running += volume
            elif close < previous_close:
                running -= volume
            result[index] = running
        elif volume is not None and running is None:
            running = 0.0
            result[index] = running
        previous_close = close
    return result


def vwap(
    candles: Sequence[Candle], period: int = 20
) -> list[float | None]:
    """Rolling volume-weighted average of the typical price.

    Spot forex and Deriv synthetic candles have no reliable volume, so this
    returns ``None`` for those windows instead of substituting tick count.
    """

    if period <= 0:
        raise ValueError("period must be positive")
    result: list[float | None] = [None] * len(candles)
    for index in range(period - 1, len(candles)):
        window = candles[index - period + 1 : index + 1]
        if any(candle.volume is None for candle in window):
            continue
        total_volume = sum(candle.volume or 0.0 for candle in window)
        if total_volume <= 0:
            continue
        weighted = sum(
            ((candle.high + candle.low + candle.close) / 3.0)
            * (candle.volume or 0.0)
            for candle in window
        )
        result[index] = weighted / total_volume
    return result


def money_flow_index(
    candles: Sequence[Candle], period: int = 14
) -> list[float | None]:
    """Money Flow Index using typical price and genuine volume."""

    if period <= 0:
        raise ValueError("period must be positive")
    result: list[float | None] = [None] * len(candles)
    for index in range(period, len(candles)):
        window = candles[index - period : index + 1]
        if any(candle.volume is None for candle in window):
            continue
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
            result[index] = 50.0
        elif negative == 0:
            result[index] = 100.0
        else:
            ratio = positive / negative
            result[index] = 100.0 - 100.0 / (1.0 + ratio)
    return result
