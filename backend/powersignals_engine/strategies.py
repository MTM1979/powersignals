"""Research-only deterministic strategy evaluators.

Each evaluator is a pure function of already-closed candles and the derived
market analysis. All six are retired from live signal publishing after the
pre-registered edge study found no edge; the live engine no longer calls
``evaluate_strategies``. They remain available only for research scripts and
backtesting. No strategy places an order, chooses position size or claims a win
probability.
"""

from __future__ import annotations

from dataclasses import dataclass

from .analysis import MarketAnalysis, TimeframeAnalysis
from .models import Direction, Instrument, Market, StrategyDecision, Timeframe


@dataclass(frozen=True, slots=True)
class StrategyParameters:
    ema_adx_min: float = 18.0
    breakout_adx_min: float = 15.0
    pullback_atr_fraction: float = 0.2
    reversal_atr_fraction: float = 0.65
    specialist_adx_min: float = 20.0
    min_session_quality: float = 0.55


DEFAULT_PARAMETERS = StrategyParameters()


def _decision(
    strategy: str,
    label: str,
    direction: Direction,
    setup_score: float,
    note: str,
    evidence: list[str],
    overrides: tuple[str, ...] = (),
) -> StrategyDecision:
    return StrategyDecision(
        strategy=strategy,
        label=label,
        direction=direction,
        setup_score=max(0.0, min(1.0, setup_score)),
        note=note,
        evidence=tuple(evidence),
        components={},
        overrides=overrides,
    )


def _aligned_direction(analysis: MarketAnalysis) -> Direction | None:
    return analysis.bias


def _m15(analysis: MarketAnalysis) -> TimeframeAnalysis:
    result = analysis.series.get(Timeframe.M15)
    if result is None:
        raise ValueError("M15 analysis is required")
    return result


def _h1(analysis: MarketAnalysis) -> TimeframeAnalysis:
    result = analysis.series.get(Timeframe.H1)
    if result is None:
        raise ValueError("H1 analysis is required")
    return result


def _h4(analysis: MarketAnalysis) -> TimeframeAnalysis:
    result = analysis.series.get(Timeframe.H4)
    if result is None:
        raise ValueError("H4 analysis is required")
    return result


def ema_trend_following(
    instrument: Instrument,
    analysis: MarketAnalysis,
    parameters: StrategyParameters = DEFAULT_PARAMETERS,
) -> StrategyDecision | None:
    direction = _aligned_direction(analysis)
    if direction is None:
        return None
    h1 = _h1(analysis)
    m15 = _m15(analysis)
    if h1.ema20 is None or h1.ema50 is None or h1.ema200 is None:
        return None
    if h1.adx is None or h1.adx < parameters.ema_adx_min:
        return None
    if direction is Direction.BUY:
        aligned = h1.ema20 > h1.ema50 > h1.ema200 and m15.last_close > h1.ema50
        rsi_ok = h1.rsi is None or h1.rsi < 82
    else:
        aligned = h1.ema20 < h1.ema50 < h1.ema200 and m15.last_close < h1.ema50
        rsi_ok = h1.rsi is None or h1.rsi > 18
    if not aligned or not rsi_ok:
        return None
    adx_bonus = min(0.2, max(0.0, (h1.adx - parameters.ema_adx_min) / 40.0))
    macd_bonus = 0.08 if (m15.macd_hist or 0.0) * direction.sign > 0 else 0.0
    setup = 0.6 + adx_bonus + macd_bonus
    return _decision(
        "ema_trend",
        "EMA trend following",
        direction,
        setup,
        (
            f"H1 EMA stack is {'bullish' if direction is Direction.BUY else 'bearish'} "
            f"with ADX {h1.adx:.1f}; M15 price confirms the H1 trend."
        ),
        [
            f"H4 trend {_h4(analysis).trend:+.2f}, H1 trend {h1.trend:+.2f}.",
            f"H1 EMA20/50/200: {h1.ema20:.5f} / {h1.ema50:.5f} / {h1.ema200:.5f}.",
            f"H1 ADX {h1.adx:.1f}; M15 close {m15.last_close:.5f}.",
            "Signal is candle-confirmed on the closed M15 bar.",
        ],
    )


def momentum_breakout(
    instrument: Instrument,
    analysis: MarketAnalysis,
    parameters: StrategyParameters = DEFAULT_PARAMETERS,
) -> StrategyDecision | None:
    direction = _aligned_direction(analysis)
    if direction is None:
        return None
    m15 = _m15(analysis)
    h1 = _h1(analysis)
    if m15.donchian_upper is None or m15.donchian_lower is None or m15.atr is None:
        return None
    if h1.adx is not None and h1.adx < parameters.breakout_adx_min:
        return None
    if direction is Direction.BUY:
        broke = m15.last_close > m15.donchian_upper
        momentum_ok = (m15.macd_hist or 0.0) > 0 and m15.momentum > 0.03
        extension = (m15.last_close - m15.donchian_upper) / m15.atr
    else:
        broke = m15.last_close < m15.donchian_lower
        momentum_ok = (m15.macd_hist or 0.0) < 0 and m15.momentum < -0.03
        extension = (m15.donchian_lower - m15.last_close) / m15.atr
    if not broke or not momentum_ok or extension > 1.6:
        return None
    setup = 0.66 + max(0.0, 0.18 * (1.0 - extension / 1.6))
    return _decision(
        "momentum_breakout",
        "Momentum breakout",
        direction,
        setup,
        (
            f"M15 closed beyond its prior 20-bar Donchian channel with "
            f"MACD histogram {m15.macd_hist:+.5f}."  # type: ignore[str-format]
            if m15.macd_hist is not None
            else "M15 closed beyond its prior 20-bar Donchian channel."
        ),
        [
            f"Prior channel: {m15.donchian_lower:.5f} to {m15.donchian_upper:.5f}.",
            f"Breakout extension {extension:.2f} ATR; values above 1.6 ATR are rejected as exhausted.",
            f"M15 momentum {m15.momentum:+.2f}, RSI {m15.rsi:.1f}.",
            "Entry is considered only after the M15 candle has closed.",
        ],
    )


def trend_pullback(
    instrument: Instrument,
    analysis: MarketAnalysis,
    parameters: StrategyParameters = DEFAULT_PARAMETERS,
) -> StrategyDecision | None:
    direction = _aligned_direction(analysis)
    if direction is None:
        return None
    m15 = _m15(analysis)
    h1 = _h1(analysis)
    if m15.ema20 is None or m15.atr is None or h1.trend * direction.sign < 0.25:
        return None
    atr_buffer = m15.atr * parameters.pullback_atr_fraction
    pattern_aligned = any(pattern.direction == direction.sign for pattern in m15.patterns)
    if direction is Direction.BUY:
        touched = m15.last_candle.low <= m15.ema20 + atr_buffer
        reclaimed = m15.last_close >= m15.ema20
        momentum_ok = m15.momentum >= -0.15
    else:
        touched = m15.last_candle.high >= m15.ema20 - atr_buffer
        reclaimed = m15.last_close <= m15.ema20
        momentum_ok = m15.momentum <= 0.15
    if not touched or not reclaimed or not momentum_ok:
        return None
    setup = 0.61 + (0.12 if pattern_aligned else 0.0) + max(0.0, min(0.12, abs(h1.trend) * 0.15))
    return _decision(
        "trend_pullback",
        "Trend pullback",
        direction,
        setup,
        "Price pulled into the M15 EMA20 inside a confirmed H1 trend and closed back in the trend direction.",
        [
            f"H1 trend {h1.trend:+.2f}; M15 EMA20 {m15.ema20:.5f}.",
            f"M15 low/high {m15.last_candle.low:.5f} / {m15.last_candle.high:.5f} tested the dynamic support/resistance.",
            f"Aligned candlestick pattern: {'yes' if pattern_aligned else 'no'}.",
            "The pullback is evaluated only on closed candles, never on an intrabar final print.",
        ],
    )


def support_resistance_reversal(
    instrument: Instrument,
    analysis: MarketAnalysis,
    parameters: StrategyParameters = DEFAULT_PARAMETERS,
) -> StrategyDecision | None:
    m15 = _m15(analysis)
    h1 = _h1(analysis)
    if m15.atr is None or not m15.levels:
        return None
    supports = [level for level in m15.levels if level.kind == "support"]
    resistances = [level for level in m15.levels if level.kind == "resistance"]
    best_support = min(supports, key=lambda level: abs(level.price - m15.last_close)) if supports else None
    best_resistance = min(resistances, key=lambda level: abs(level.price - m15.last_close)) if resistances else None
    pattern = next((item for item in m15.patterns if item.direction != 0), None)
    if pattern is None:
        return None
    distance_support = abs(m15.last_close - best_support.price) if best_support else 999.0
    distance_resistance = abs(m15.last_close - best_resistance.price) if best_resistance else 999.0
    threshold = m15.atr * parameters.reversal_atr_fraction
    if pattern.direction > 0 and best_support and distance_support <= threshold:
        direction = Direction.BUY
        level = best_support
        distance = distance_support
    elif pattern.direction < 0 and best_resistance and distance_resistance <= threshold:
        direction = Direction.SELL
        level = best_resistance
        distance = distance_resistance
    else:
        return None
    # The reversal is allowed to disagree with H4/H1, but the disagreement is
    # recorded as an explicit override and the MTF component still penalises it.
    conflicts_with_bias = analysis.bias is not None and analysis.bias is not direction
    if h1.trend * direction.sign < -0.45:
        return None
    setup = 0.62 + max(0.0, 0.12 * (1.0 - distance / max(threshold, 1e-9)))
    overrides = ("counter_trend_reversal",) if conflicts_with_bias else ()
    return _decision(
        "support_resistance_reversal",
        "Support/resistance reversal",
        direction,
        setup,
        f"{pattern.name.replace('_', ' ')} at the nearest {level.kind} cluster.",
        [
            f"{level.kind.title()} {level.price:.5f}, {distance / m15.atr:.2f} ATR from the close.",
            f"Candlestick pattern: {pattern.name} ({pattern.note}).",
            f"H4 trend {_h4(analysis).trend:+.2f}; H1 trend {h1.trend:+.2f}.",
            "Counter-trend disagreement is recorded and confidence is reduced, never hidden.",
        ],
        overrides=overrides,
    )


def gold_silver_specialist(
    instrument: Instrument,
    analysis: MarketAnalysis,
    parameters: StrategyParameters = DEFAULT_PARAMETERS,
) -> StrategyDecision | None:
    if instrument.market is not Market.GOLD_SILVER:
        return None
    direction = _aligned_direction(analysis)
    if direction is None:
        return None
    h1 = _h1(analysis)
    m15 = _m15(analysis)
    if h1.adx is None or h1.adx < parameters.specialist_adx_min:
        return None
    if m15.atr_percentile < 0.3:
        return None
    extension_ok = direction.sign * (m15.last_close - (m15.ema20 or m15.last_close)) >= -(m15.atr or 0.0) * 0.9
    if not extension_ok:
        return None
    metal = "Gold" if instrument.key.startswith("XAU") else "Silver"
    setup = 0.63 + min(0.15, max(0.0, (h1.adx - parameters.specialist_adx_min) / 60.0))
    if m15.atr_percentile > 0.75:
        setup += 0.04
    return _decision(
        "gold_silver_specialist",
        "Gold & silver specialist",
        direction,
        setup,
        f"{metal} trend continuation with a live volatility and session filter.",
        [
            f"{metal} H1 ADX {h1.adx:.1f}; M15 ATR percentile {m15.atr_percentile:.2f}.",
            f"H4 trend {_h4(analysis).trend:+.2f}; H1 trend {h1.trend:+.2f}.",
            "Metals are priced on Deriv spot data; a broker's contract specs may differ.",
            "No volume indicator is used because the provider does not supply traded volume.",
        ],
    )


def forex_specialist(
    instrument: Instrument,
    analysis: MarketAnalysis,
    parameters: StrategyParameters = DEFAULT_PARAMETERS,
) -> StrategyDecision | None:
    if instrument.market is not Market.FOREX:
        return None
    direction = _aligned_direction(analysis)
    if direction is None:
        return None
    h1 = _h1(analysis)
    m15 = _m15(analysis)
    if h1.adx is None or h1.adx < parameters.specialist_adx_min:
        return None
    if m15.atr is None or m15.ema20 is None:
        return None
    # FX specialist prefers London or the overlap, and a pullback/round-trip
    # entry rather than an extended breakout.
    if direction is Direction.BUY:
        pullback = m15.last_candle.low <= m15.ema20 + m15.atr * 0.25 and m15.last_close >= m15.ema20
    else:
        pullback = m15.last_candle.high >= m15.ema20 - m15.atr * 0.25 and m15.last_close <= m15.ema20
    if not pullback:
        return None
    setup = 0.6 + min(0.16, max(0.0, (h1.adx - parameters.specialist_adx_min) / 50.0))
    return _decision(
        "forex_specialist",
        "Forex specialist",
        direction,
        setup,
        "FX session-continuation setup with an EMA20 pullback and trend filter.",
        [
            f"H1 ADX {h1.adx:.1f}; H1 trend {h1.trend:+.2f}.",
            f"M15 EMA20 {m15.ema20:.5f}; close {m15.last_close:.5f}.",
            "Session preference is London or the London/New York overlap.",
            "Spread and slippage are configured assumptions; the broker quote is not ingested.",
        ],
    )


STRATEGIES = (
    ema_trend_following,
    momentum_breakout,
    trend_pullback,
    support_resistance_reversal,
    gold_silver_specialist,
    forex_specialist,
)


def evaluate_strategies(
    instrument: Instrument,
    analysis: MarketAnalysis,
    parameters: StrategyParameters = DEFAULT_PARAMETERS,
) -> list[StrategyDecision]:
    decisions: list[StrategyDecision] = []
    for strategy in STRATEGIES:
        try:
            decision = strategy(instrument, analysis, parameters)
        except (ValueError, TypeError):
            decision = None
        if decision is not None:
            decisions.append(decision)
    # Keep the strongest setup per direction. Duplicate opposite directions are
    # left for the engine; the scoring layer and active-signal guard decide.
    best: dict[Direction, StrategyDecision] = {}
    for decision in decisions:
        current = best.get(decision.direction)
        if current is None or decision.setup_score > current.setup_score:
            best[decision.direction] = decision
    return sorted(best.values(), key=lambda item: item.setup_score, reverse=True)
