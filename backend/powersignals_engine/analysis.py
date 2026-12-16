"""Market structure, candlestick and multi-timeframe analysis."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from . import indicators
from .models import Candle, Direction, Instrument, Timeframe, iso


@dataclass(frozen=True, slots=True)
class Level:
    price: float
    kind: str
    touches: int
    strength: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "price": self.price,
            "kind": self.kind,
            "touches": self.touches,
            "strength": round(self.strength, 3),
        }


@dataclass(frozen=True, slots=True)
class Pattern:
    name: str
    direction: int
    bars_ago: int
    note: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "direction": self.direction,
            "barsAgo": self.bars_ago,
            "note": self.note,
        }


@dataclass(frozen=True, slots=True)
class TimeframeAnalysis:
    timeframe: Timeframe
    candles: int
    last_close: float
    last_close_time: datetime
    last_candle: Candle
    ema20: float | None
    ema50: float | None
    ema200: float | None
    rsi: float | None
    macd_line: float | None
    macd_signal: float | None
    macd_hist: float | None
    adx: float | None
    plus_di: float | None
    minus_di: float | None
    atr: float | None
    bollinger_upper: float | None
    bollinger_middle: float | None
    bollinger_lower: float | None
    stochastic_k: float | None
    stochastic_d: float | None
    donchian_upper: float | None
    donchian_lower: float | None
    roc: float | None
    trend: float
    momentum: float
    volatility: float
    atr_percentile: float
    levels: tuple[Level, ...]
    patterns: tuple[Pattern, ...]
    volume_available: bool = False
    keltner_upper: float | None = None
    keltner_middle: float | None = None
    keltner_lower: float | None = None
    historical_volatility: float | None = None
    volume_sma: float | None = None
    obv: float | None = None
    vwap: float | None = None
    mfi: float | None = None

    @property
    def trend_label(self) -> str:
        if self.trend > 0.25:
            return "bullish"
        if self.trend < -0.25:
            return "bearish"
        return "neutral"

    def to_dict(self) -> dict[str, Any]:
        return {
            "timeframe": self.timeframe.value,
            "candles": self.candles,
            "lastClose": self.last_close,
            "lastCloseTime": iso(self.last_close_time),
            "ema20": self.ema20,
            "ema50": self.ema50,
            "ema200": self.ema200,
            "rsi": self.rsi,
            "macd": {
                "line": self.macd_line,
                "signal": self.macd_signal,
                "histogram": self.macd_hist,
            },
            "adx": self.adx,
            "di": {"plus": self.plus_di, "minus": self.minus_di},
            "atr": self.atr,
            "bollinger": {
                "upper": self.bollinger_upper,
                "middle": self.bollinger_middle,
                "lower": self.bollinger_lower,
            },
            "stochastic": {"k": self.stochastic_k, "d": self.stochastic_d},
            "donchian": {"upper": self.donchian_upper, "lower": self.donchian_lower},
            "keltner": {
                "upper": self.keltner_upper,
                "middle": self.keltner_middle,
                "lower": self.keltner_lower,
            },
            "roc": self.roc,
            "historicalVolatility": self.historical_volatility,
            "trend": round(self.trend, 4),
            "trendLabel": self.trend_label,
            "momentum": round(self.momentum, 4),
            "volatility": round(self.volatility, 4),
            "atrPercentile": round(self.atr_percentile, 4),
            "levels": [level.to_dict() for level in self.levels],
            "patterns": [pattern.to_dict() for pattern in self.patterns],
            "volumeAvailable": self.volume_available,
            "volumeNote": (
                "Traded volume is not supplied by the selected provider; "
                "volume indicators are unavailable."
                if not self.volume_available
                else None
            ),
            "volumeIndicators": (
                {
                    "sma": self.volume_sma,
                    "obv": self.obv,
                    "vwap": self.vwap,
                    "mfi": self.mfi,
                }
                if self.volume_available
                else None
            ),
        }


@dataclass(frozen=True, slots=True)
class MarketAnalysis:
    instrument: Instrument
    series: dict[Timeframe, TimeframeAnalysis]
    bias: Direction | None
    confluence: Direction | None
    confluence_score: float
    summary: str
    conflicts: tuple[str, ...]

    def get(self, timeframe: Timeframe) -> TimeframeAnalysis | None:
        return self.series.get(timeframe)

    def mtf_alignment(self, direction: Direction) -> float:
        wanted = direction.sign
        requested = (Timeframe.H4, Timeframe.H1, Timeframe.M15, Timeframe.M5, Timeframe.M1)
        values = []
        for timeframe in requested:
            analysis = self.series.get(timeframe)
            if analysis is None:
                continue
            values.append(max(0.0, analysis.trend * wanted))
        if not values:
            return 0.0
        return sum(values) / len(values)

    def to_dict(self) -> dict[str, Any]:
        return {
            "instrument": self.instrument.to_dict(),
            "bias": self.bias.value if self.bias else None,
            "confluence": self.confluence.value if self.confluence else None,
            "confluenceScore": round(self.confluence_score, 4),
            "summary": self.summary,
            "conflicts": list(self.conflicts),
            "timeframes": {
                timeframe.value: analysis.to_dict()
                for timeframe, analysis in self.series.items()
            },
        }


def _value(values: list[float | None], offset: int = 0) -> float | None:
    index = len(values) - 1 - offset
    if index < 0 or index >= len(values):
        return None
    return values[index]


def _atr_percentile(atr_values: list[float | None], lookback: int = 100) -> float:
    valid = [value for value in atr_values[-lookback:] if value is not None]
    current = _value(atr_values)
    if current is None or not valid:
        return 0.5
    return sum(1 for value in valid if value <= current) / len(valid)


def _trend(values: list[float], candles: list[Candle]) -> float:
    if len(values) < 50:
        return 0.0
    last = values[-1]
    ema20 = _value(indicators.ema(values, 20))
    ema50 = _value(indicators.ema(values, 50))
    ema200 = _value(indicators.ema(values, 200))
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
    # ADX is a strength modifier, not a direction source.
    adx_values, plus_di, minus_di = indicators.adx(candles, 14)
    adx_value = _value(adx_values)
    pdi = _value(plus_di)
    mdi = _value(minus_di)
    if adx_value is not None and pdi is not None and mdi is not None:
        strength = min(1.0, max(0.0, (adx_value - 15.0) / 25.0))
        direction = 1.0 if pdi > mdi else -1.0
        score += direction * 0.12 * strength
    return max(-1.0, min(1.0, score))


def _momentum(values: list[float], candles: list[Candle], atr_value: float | None) -> float:
    if len(values) < 30:
        return 0.0
    rsi_values = indicators.rsi(values, 14)
    rsi_value = _value(rsi_values)
    _, _, histogram = indicators.macd(values, 12, 26, 9)
    hist = _value(histogram)
    roc_values = indicators.roc(values, 10)
    roc_value = _value(roc_values)
    stochastic_values, _ = indicators.stochastic(candles, 14, 3)
    stochastic_k = _value(stochastic_values)
    score = 0.0
    if rsi_value is not None:
        score += (rsi_value - 50.0) / 50.0 * 0.3
    if hist is not None and atr_value and atr_value > 0:
        score += max(-0.35, min(0.35, math.tanh(hist / (atr_value * 0.35)) * 0.35))
    if roc_value is not None:
        score += max(-0.2, min(0.2, math.tanh(roc_value / 0.6) * 0.2))
    if stochastic_k is not None:
        score += (stochastic_k - 50.0) / 50.0 * 0.15
    return max(-1.0, min(1.0, score))


def _pivots(candles: list[Candle], lookback: int = 150, width: int = 2) -> tuple[list[float], list[float]]:
    window = candles[-lookback:]
    highs: list[float] = []
    lows: list[float] = []
    for index in range(width, len(window) - width):
        high = window[index].high
        low = window[index].low
        if high == max(item.high for item in window[index - width : index + width + 1]):
            highs.append(high)
        if low == min(item.low for item in window[index - width : index + width + 1]):
            lows.append(low)
    return highs, lows


def find_levels(candles: list[Candle], atr_value: float | None) -> tuple[Level, ...]:
    highs, lows = _pivots(candles)
    last = candles[-1].close
    tolerance = max((atr_value or last * 0.002) * 0.35, last * 0.00005)
    candidates: list[tuple[float, str]] = [(price, "resistance") for price in highs]
    candidates.extend((price, "support") for price in lows)
    clustered: list[dict[str, Any]] = []
    for price, kind in candidates:
        existing = next(
            (item for item in clustered if abs(item["price"] - price) <= tolerance),
            None,
        )
        if existing:
            existing["touches"] += 1
            existing["prices"].append(price)
            existing["price"] = sum(existing["prices"]) / len(existing["prices"])
        else:
            clustered.append({"price": price, "kind": kind, "touches": 1, "prices": [price]})
    levels = []
    for item in clustered:
        side = "support" if item["price"] < last else "resistance"
        strength = min(1.0, item["touches"] / 5.0)
        levels.append(Level(round(item["price"], 8), side, item["touches"], strength))
    levels.sort(key=lambda level: abs(level.price - last))
    return tuple(levels[:8])


def detect_patterns(candles: list[Candle]) -> tuple[Pattern, ...]:
    if len(candles) < 3:
        return ()
    current = candles[-1]
    previous = candles[-2]
    prior = candles[-3]
    body = abs(current.close - current.open)
    full_range = max(current.high - current.low, 1e-12)
    upper_wick = current.high - max(current.open, current.close)
    lower_wick = min(current.open, current.close) - current.low
    patterns: list[Pattern] = []

    if (
        previous.close < previous.open
        and current.close > current.open
        and current.open <= previous.close
        and current.close >= previous.open
        and current.close > current.open
    ):
        patterns.append(Pattern("bullish_engulfing", 1, 0, "Bullish candle engulfs the prior bearish body."))
    if (
        previous.close > previous.open
        and current.close < current.open
        and current.open >= previous.close
        and current.close <= previous.open
        and current.close < current.open
    ):
        patterns.append(Pattern("bearish_engulfing", -1, 0, "Bearish candle engulfs the prior bullish body."))
    if body / full_range <= 0.12:
        patterns.append(Pattern("doji", 0, 0, "Open and close are nearly equal; indecision."))
    if lower_wick >= body * 2 and upper_wick <= max(body, full_range * 0.12):
        patterns.append(Pattern("hammer", 1, 0, "Long lower wick rejected the lows."))
    if upper_wick >= body * 2 and lower_wick <= max(body, full_range * 0.12):
        patterns.append(Pattern("shooting_star", -1, 0, "Long upper wick rejected the highs."))
    if current.high <= previous.high and current.low >= previous.low and body / full_range > 0.05:
        patterns.append(Pattern("inside_bar", 0, 0, "Inside bar; compression under the prior range."))
    if previous.high < prior.high and previous.low > prior.low and current.close > previous.high:
        patterns.append(Pattern("inside_breakout", 1, 0, "Breakout above an inside-bar range."))
    if previous.high < prior.high and previous.low > prior.low and current.close < previous.low:
        patterns.append(Pattern("inside_breakdown", -1, 0, "Breakdown below an inside-bar range."))
    prior_body = abs(prior.close - prior.open)
    previous_body = abs(previous.close - previous.open)
    prior_mid = (prior.open + prior.close) / 2.0
    if (
        prior.close < prior.open
        and previous_body <= max(prior_body * 0.5, full_range * 0.08)
        and current.close > current.open
        and current.close > prior_mid
        and current.close > prior.close
    ):
        patterns.append(
            Pattern(
                "morning_star",
                1,
                0,
                "Bearish candle, small indecision body, then a bullish close above the first body midpoint.",
            )
        )
    if (
        prior.close > prior.open
        and previous_body <= max(prior_body * 0.5, full_range * 0.08)
        and current.close < current.open
        and current.close < prior_mid
        and current.close < prior.close
    ):
        patterns.append(
            Pattern(
                "evening_star",
                -1,
                0,
                "Bullish candle, small indecision body, then a bearish close below the first body midpoint.",
            )
        )
    recent = candles[-3:]
    if all(candle.close > candle.open for candle in recent) and all(
        recent[index].close > recent[index - 1].close for index in (1, 2)
    ):
        patterns.append(
            Pattern(
                "three_white_soldiers",
                1,
                0,
                "Three consecutive bullish candles with higher closes.",
            )
        )
    if all(candle.close < candle.open for candle in recent) and all(
        recent[index].close < recent[index - 1].close for index in (1, 2)
    ):
        patterns.append(
            Pattern(
                "three_black_crows",
                -1,
                0,
                "Three consecutive bearish candles with lower closes.",
            )
        )
    if full_range > 0 and body / full_range <= 0.25:
        if lower_wick >= full_range * 0.6 and upper_wick <= full_range * 0.2:
            patterns.append(
                Pattern("pin_bar_bullish", 1, 0, "Long lower wick with a small body.")
            )
        elif upper_wick >= full_range * 0.6 and lower_wick <= full_range * 0.2:
            patterns.append(
                Pattern("pin_bar_bearish", -1, 0, "Long upper wick with a small body.")
            )
    return tuple(patterns[:4])


def analyze_timeframe(candles: list[Candle], timeframe: Timeframe) -> TimeframeAnalysis | None:
    if len(candles) < 20:
        return None
    ordered = sorted(candles, key=lambda candle: candle.open_time)
    closes = [candle.close for candle in ordered]
    ema20_values = indicators.ema(closes, 20)
    ema50_values = indicators.ema(closes, 50)
    ema200_values = indicators.ema(closes, 200)
    rsi_values = indicators.rsi(closes, 14)
    macd_line, macd_signal, macd_hist = indicators.macd(closes, 12, 26, 9)
    adx_values, plus_di, minus_di = indicators.adx(ordered, 14)
    atr_values = indicators.atr(ordered, 14)
    bollinger_middle, bollinger_upper, bollinger_lower = indicators.bollinger(closes, 20, 2)
    keltner_middle, keltner_upper, keltner_lower = indicators.keltner(ordered, 20, 20, 2.0)
    historical_volatility = indicators.historical_volatility(closes, 20)
    volumes = [candle.volume for candle in ordered]
    volume_sma_values = indicators.volume_sma(volumes, 20)
    obv_values = indicators.obv(closes, volumes)
    vwap_values = indicators.vwap(ordered, 20)
    mfi_values = indicators.money_flow_index(ordered, 14)
    stochastic_raw, stochastic_smoothed = indicators.stochastic(ordered, 14, 3)
    donchian_upper, donchian_lower = indicators.donchian(ordered, 20)
    roc_values = indicators.roc(closes, 10)
    atr_value = _value(atr_values)
    trend = _trend(closes, ordered)
    momentum = _momentum(closes, ordered, atr_value)
    atr_percentile = _atr_percentile(atr_values)
    volatility = atr_percentile
    levels = find_levels(ordered, atr_value)
    patterns = detect_patterns(ordered)
    return TimeframeAnalysis(
        timeframe=timeframe,
        candles=len(ordered),
        last_close=ordered[-1].close,
        last_close_time=ordered[-1].close_time,
        last_candle=ordered[-1],
        ema20=_value(ema20_values),
        ema50=_value(ema50_values),
        ema200=_value(ema200_values),
        rsi=_value(rsi_values),
        macd_line=_value(macd_line),
        macd_signal=_value(macd_signal),
        macd_hist=_value(macd_hist),
        adx=_value(adx_values),
        plus_di=_value(plus_di),
        minus_di=_value(minus_di),
        atr=atr_value,
        bollinger_upper=_value(bollinger_upper),
        bollinger_middle=_value(bollinger_middle),
        bollinger_lower=_value(bollinger_lower),
        keltner_upper=_value(keltner_upper),
        keltner_middle=_value(keltner_middle),
        keltner_lower=_value(keltner_lower),
        historical_volatility=_value(historical_volatility),
        volume_sma=_value(volume_sma_values),
        obv=_value(obv_values),
        vwap=_value(vwap_values),
        mfi=_value(mfi_values),
        stochastic_k=_value(stochastic_raw),
        stochastic_d=_value(stochastic_smoothed),
        donchian_upper=_value(donchian_upper),
        donchian_lower=_value(donchian_lower),
        roc=_value(roc_values),
        trend=trend,
        momentum=momentum,
        volatility=volatility,
        atr_percentile=atr_percentile,
        levels=levels,
        patterns=patterns,
        volume_available=ordered[-1].volume is not None,
    )


def analyze_market(
    instrument: Instrument,
    series: dict[Timeframe, list[Candle]],
    required: tuple[Timeframe, ...] = (Timeframe.H4, Timeframe.H1, Timeframe.M15, Timeframe.M5, Timeframe.M1),
) -> MarketAnalysis | None:
    analyses: dict[Timeframe, TimeframeAnalysis] = {}
    for timeframe, candles in series.items():
        result = analyze_timeframe(candles, timeframe)
        if result is not None:
            analyses[timeframe] = result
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
        analyses[timeframe].trend
        for timeframe in requested
        if timeframe in analyses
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
            conflicts.append(
                "Opposing timeframe trend on " + ", ".join(opposing) + "."
            )
    summary_parts = [
        f"H4 {h4.trend_label}",
        f"H1 {h1.trend_label}",
    ]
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
