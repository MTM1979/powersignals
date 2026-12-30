"""Direction-aware 0-100 confidence scoring.

The score is a weighted, deterministic setup score. It is not a probability and
must never be presented as a win rate. Correlation between trend indicators and
the multi-timeframe component is penalised instead of being counted twice.
Contradictory higher-timeframe evidence fails closed unless the strategy records
an explicit override.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from .analysis import MarketAnalysis, TimeframeAnalysis
from .analog_memory import MEMORY_MIN_AGREEMENT, MemoryVerdict
from .models import (
    ConfidenceBand,
    Direction,
    ScoreComponent,
    ScoreResult,
    StrategyDecision,
    Timeframe,
)

WEIGHTS: dict[str, float] = {
    "trend": 0.22,
    "momentum": 0.16,
    "volatility": 0.08,
    "price_action": 0.14,
    "levels": 0.12,
    "multi_timeframe": 0.22,
    "session": 0.06,
}

LABELS = {
    "trend": "EMA / ADX trend",
    "momentum": "RSI / MACD / stochastic",
    "volatility": "ATR volatility regime",
    "price_action": "Candlestick and setup",
    "levels": "Support and resistance",
    "multi_timeframe": "H4 / H1 / M15 / M5 / M1 confluence",
    "session": "Session liquidity",
}

GROUPS = {
    "trend": "trend",
    "momentum": "momentum",
    "volatility": "volatility",
    "price_action": "price_action",
    "levels": "structure",
    "multi_timeframe": "trend",
    "session": "session",
}


def confidence_band(score: int) -> ConfidenceBand:
    if score >= 85:
        return ConfidenceBand.VERY_STRONG
    if score >= 75:
        return ConfidenceBand.STRONG
    if score >= 65:
        return ConfidenceBand.MODERATE
    return ConfidenceBand.NO_TRADE


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def _directional(value: float, direction: Direction) -> float:
    return _clamp((value * direction.sign + 1.0) / 2.0)


def _nearest_level(analysis: TimeframeAnalysis, side: str) -> float | None:
    candidates = [level.price for level in analysis.levels if level.kind == side]
    if not candidates:
        return None
    return min(candidates, key=lambda price: abs(price - analysis.last_close))


def _level_component(analysis: TimeframeAnalysis, direction: Direction) -> float:
    atr_value = analysis.atr
    if not atr_value or atr_value <= 0:
        return 0.4
    support = _nearest_level(analysis, "support")
    resistance = _nearest_level(analysis, "resistance")
    if direction is Direction.BUY:
        support_distance = abs(analysis.last_close - support) / atr_value if support else 2.0
        room = abs(resistance - analysis.last_close) / atr_value if resistance else 1.0
        support_quality = _clamp(1.0 - support_distance / 1.5)
        room_quality = _clamp(room / 2.0)
        return _clamp(0.55 * support_quality + 0.45 * room_quality)
    resistance_distance = abs(analysis.last_close - resistance) / atr_value if resistance else 2.0
    room = abs(analysis.last_close - support) / atr_value if support else 1.0
    resistance_quality = _clamp(1.0 - resistance_distance / 1.5)
    room_quality = _clamp(room / 2.0)
    return _clamp(0.55 * resistance_quality + 0.45 * room_quality)


def _pattern_component(analysis: TimeframeAnalysis, direction: Direction) -> tuple[float, str]:
    wanted = direction.sign
    aligned = [pattern for pattern in analysis.patterns if pattern.direction == wanted]
    opposing = [pattern for pattern in analysis.patterns if pattern.direction == -wanted]
    if aligned:
        return _clamp(0.65 + 0.1 * len(aligned)), aligned[0].name.replace("_", " ")
    if opposing:
        return 0.2, opposing[0].name.replace("_", " ")
    return 0.45, "no decisive candle pattern"


def _volatility_component(analysis: TimeframeAnalysis) -> float:
    percentile = analysis.atr_percentile
    # Moderate expansion is preferred. Dead volatility and exhaustion both lose points.
    return _clamp(1.0 - abs(percentile - 0.6) / 0.65)


def _session_component(quality: float) -> float:
    return _clamp(quality)


def _build_components(
    analysis: MarketAnalysis,
    decision: StrategyDecision,
    session_quality: float,
) -> tuple[ScoreComponent, ...]:
    h4 = analysis.series[Timeframe.H4]
    h1 = analysis.series[Timeframe.H1]
    m15 = analysis.series[Timeframe.M15]
    direction = decision.direction
    trend_raw = (h4.trend * 0.4 + h1.trend * 0.6)
    trend = _directional(trend_raw, direction)
    momentum = _directional(m15.momentum, direction)
    pattern_score, pattern_label = _pattern_component(m15, direction)
    price_action = _clamp(0.55 * pattern_score + 0.45 * decision.setup_score)
    levels = _level_component(m15, direction)
    mtf = _clamp(analysis.mtf_alignment(direction))
    session = _session_component(session_quality)
    row = [
        (
            "trend",
            trend,
            f"H4 {h4.trend_label}, H1 {h1.trend_label}; directional trend blend {trend_raw:+.2f}.",
        ),
        (
            "momentum",
            momentum,
            f"M15 RSI {m15.rsi:.1f}, MACD histogram {m15.macd_hist if m15.macd_hist is not None else 'n/a'}, stochastic {m15.stochastic_k if m15.stochastic_k is not None else 'n/a'}.",
        ),
        (
            "volatility",
            _volatility_component(m15),
            f"ATR percentile {m15.atr_percentile:.2f}; moderate expansion is preferred.",
        ),
        (
            "price_action",
            price_action,
            f"{pattern_label}; strategy setup score {decision.setup_score:.2f}.",
        ),
        (
            "levels",
            levels,
            "Distance to the nearest support/resistance cluster, scaled by ATR.",
        ),
        (
            "multi_timeframe",
            mtf,
            f"H4/H1/M15/M5/M1 alignment for {direction.value}: {mtf:.2f}.",
        ),
        (
            "session",
            session,
            f"Session quality {session_quality:.2f}.",
        ),
    ]
    return tuple(
        ScoreComponent(
            key=key,
            label=LABELS[key],
            weight=WEIGHTS[key],
            score=score,
            group=GROUPS[key],
            note=note,
        )
        for key, score, note in row
    )


def score_decision(
    analysis: MarketAnalysis,
    decision: StrategyDecision,
    session_quality: float,
    *,
    minimum_confidence: int = 65,
    memory: MemoryVerdict | None = None,
) -> ScoreResult:
    direction = decision.direction
    conflicts: list[str] = []
    if analysis.conflicts:
        conflicts.extend(analysis.conflicts)
    if analysis.bias is not None and analysis.bias is not direction:
        conflicts.append(
            f"Higher-timeframe bias is {analysis.bias.value}, not {direction.value}."
        )
    if analysis.mtf_alignment(direction) < 0.08:
        conflicts.append("Multi-timeframe alignment is too weak for a directional plan.")
    opposing_alignment = analysis.mtf_alignment(
        Direction.SELL if direction is Direction.BUY else Direction.BUY
    )
    if opposing_alignment > 0.38:
        conflicts.append("The opposing timeframe alignment is substantial.")
    # Analog memory is a fail-closed guard, never a bonus: agreeing analogs do
    # not add confidence (which would double-count trend/momentum), while
    # reliable disagreement caps the setup below the publishable band.
    memory_agreement: float | None = None
    if memory is not None and memory.reliable:
        memory_agreement = memory.agreement(direction)
        if memory_agreement < MEMORY_MIN_AGREEMENT:
            conflicts.append(
                f"Analog memory disagrees with {direction.value}: agreement "
                f"{memory_agreement:.2f} across {memory.samples} realized analogs "
                f"(minimum {MEMORY_MIN_AGREEMENT:.2f})."
            )

    override = "counter_trend_reversal" in decision.overrides
    blocking_conflicts = conflicts
    if override:
        # Record the override but keep the score honest through the MTF component.
        blocking_conflicts = [item for item in conflicts if "bias is" not in item]

    components = _build_components(analysis, decision, session_quality)
    raw = sum(component.score * component.weight for component in components)
    trend = next(component.score for component in components if component.key == "trend")
    mtf = next(component.score for component in components if component.key == "multi_timeframe")
    overlap = max(0.0, trend + mtf - 1.2)
    correlation_penalty = int(round(overlap * 8.0))
    score = int(round(raw * 100.0 - correlation_penalty))
    score = max(0, min(97, score))
    if blocking_conflicts:
        score = min(score, 64)
    band = confidence_band(score)
    if score < minimum_confidence and band is not ConfidenceBand.NO_TRADE:
        band = ConfidenceBand.NO_TRADE
        conflicts.append(
            f"Score {score} is below the configured minimum confidence {minimum_confidence}."
        )

    explanation = "; ".join(
        [
            f"Weighted setup score {raw:.3f}",
            f"correlation penalty {correlation_penalty}",
            f"final {score}/100 ({band.label})",
        ]
    )
    if blocking_conflicts:
        explanation += "; fail-closed: " + " ".join(blocking_conflicts)
    if override:
        explanation += "; strategy override recorded: counter-trend reversal."
    return ScoreResult(
        direction=direction,
        confidence=score,
        band=band,
        components=components,
        conflicts=tuple(conflicts),
        correlation_penalty=correlation_penalty,
        explanation=explanation,
    )
