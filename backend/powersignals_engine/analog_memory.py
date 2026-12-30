"""Causal analog-memory retrieval guard.

Pattern adapted from qrak/LLM_trader's memory-retrieval idea: similar past
setups are retrieved and their *realized* forward outcomes inform a
fail-closed guard. This module does not call an LLM, does not mutate memory and
does not execute orders. It is a pure function of closed candles up to the
decision bar.

Look-ahead safety:

* features at bar ``t`` use candles ``<= t`` only;
* an analog's forward outcome is usable only when ``t + horizon <= decision``;
* future candles appended after the decision bar are never read.

The guard can only reject or cap a setup. It never adds confidence, so it
cannot double-count momentum or trend evidence that the weighted score already
contains.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from . import indicators
from .models import Candle, Direction

MEMORY_MIN_AGREEMENT = 0.40
DEFAULT_HORIZON = 12
DEFAULT_NEIGHBORS = 15
DEFAULT_MIN_SAMPLES = 30
FEATURE_WARMUP = 50
_WEIGHT_FLOOR = 0.05


def _clamp(value: float, low: float = -1.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


@dataclass(frozen=True, slots=True)
class MemoryVerdict:
    samples: int
    neighbors: int
    long_agreement: float
    short_agreement: float
    mean_forward_atr: float
    median_distance: float
    horizon: int
    reliable: bool
    note: str

    def agreement(self, direction: Direction) -> float:
        return self.long_agreement if direction is Direction.BUY else self.short_agreement

    def to_dict(self) -> dict[str, object]:
        return {
            "samples": self.samples,
            "neighbors": self.neighbors,
            "longAgreement": round(self.long_agreement, 4),
            "shortAgreement": round(self.short_agreement, 4),
            "meanForwardAtr": round(self.mean_forward_atr, 4),
            "medianDistance": round(self.median_distance, 4),
            "horizon": self.horizon,
            "reliable": self.reliable,
            "note": self.note,
        }


def _features(
    candles: Sequence[Candle],
) -> tuple[list[tuple[float, ...] | None], list[float | None]]:
    closes = [candle.close for candle in candles]
    fast = indicators.ema(closes, 20)
    slow = indicators.ema(closes, 50)
    rsi_values = indicators.rsi(closes, 14)
    atr_values = indicators.atr(candles, 14)
    rows: list[tuple[float, ...] | None] = []
    for index, candle in enumerate(candles):
        atr_value = atr_values[index]
        rsi_value = rsi_values[index]
        fast_value = fast[index]
        slow_value = slow[index]
        if (
            index < 4
            or atr_value is None
            or atr_value <= 0
            or rsi_value is None
            or fast_value is None
            or slow_value is None
        ):
            rows.append(None)
            continue
        window = candles[max(0, index - 19) : index + 1]
        highest = max(item.high for item in window)
        lowest = min(item.low for item in window)
        range_position = (
            0.0
            if highest <= lowest
            else 2.0 * (candle.close - lowest) / (highest - lowest) - 1.0
        )
        body_range = max(candle.high - candle.low, atr_value * 0.1)
        rows.append(
            (
                _clamp((candle.close - fast_value) / (atr_value * 2.0)),
                _clamp((fast_value - slow_value) / (atr_value * 2.0)),
                _clamp((rsi_value - 50.0) / 50.0),
                _clamp((candle.close - closes[index - 4]) / (atr_value * 2.0)),
                _clamp((candle.close - candle.open) / body_range),
                _clamp(range_position),
            )
        )
    return rows, atr_values


def compute_memory_verdict(
    candles: Sequence[Candle],
    *,
    index: int | None = None,
    horizon: int = DEFAULT_HORIZON,
    neighbors: int = DEFAULT_NEIGHBORS,
    min_samples: int = DEFAULT_MIN_SAMPLES,
) -> MemoryVerdict | None:
    """Retrieve past analogs and score their realized forward outcomes.

    ``index`` is the decision bar. When omitted the last candle is used. Only
    candles at indexes ``<= index`` are read, so passing a longer list with
    future bars cannot change the verdict. Returns ``None`` when the prefix is
    too short to form a feature vector or has no realized analog outcomes.
    """

    if horizon < 1:
        raise ValueError("horizon must be at least 1")
    if neighbors < 1:
        raise ValueError("neighbors must be at least 1")
    if min_samples < 1:
        raise ValueError("min_samples must be at least 1")
    if not candles:
        return None
    decision_index = len(candles) - 1 if index is None else index
    if decision_index < 0 or decision_index >= len(candles):
        raise ValueError("index is outside the candle series")
    if decision_index < FEATURE_WARMUP:
        return None

    # Truncate before any computation: later candles are invisible to this call.
    prefix = list(candles[: decision_index + 1])
    features, atr_values = _features(prefix)
    current = features[decision_index]
    if current is None:
        return None

    candidates: list[tuple[float, int, float]] = []
    for t in range(FEATURE_WARMUP, decision_index - horizon + 1):
        analog = features[t]
        atr_value = atr_values[t]
        if analog is None or atr_value is None or atr_value <= 0:
            continue
        forward = (prefix[t + horizon].close - prefix[t].close) / atr_value
        if not math.isfinite(forward):
            continue
        distance = math.sqrt(
            sum((left - right) ** 2 for left, right in zip(current, analog))
            / len(current)
        )
        if not math.isfinite(distance):
            continue
        candidates.append((distance, t, forward))

    if not candidates:
        return None
    # Ties resolve toward the more recent analog for determinism.
    candidates.sort(key=lambda item: (item[0], -item[1]))
    selected = candidates[:neighbors]

    long_weight = 0.0
    short_weight = 0.0
    total_weight = 0.0
    weighted_forward = 0.0
    for distance, _, forward in selected:
        weight = 1.0 / (distance + _WEIGHT_FLOOR)
        total_weight += weight
        weighted_forward += weight * forward
        if forward > 0:
            long_weight += weight
        elif forward < 0:
            short_weight += weight
    long_agreement = long_weight / total_weight
    short_agreement = short_weight / total_weight
    mean_forward = weighted_forward / total_weight
    distances = sorted(item[0] for item in selected)
    median_distance = distances[len(distances) // 2]
    samples = len(candidates)
    reliable = samples >= min_samples
    note = (
        f"Analog memory: {len(selected)} nearest of {samples} realized "
        f"{horizon}-bar outcomes; long {long_agreement:.2f}, short "
        f"{short_agreement:.2f}, mean {mean_forward:+.2f} ATR; "
        f"{'reliable' if reliable else 'below minimum sample size'}."
    )
    return MemoryVerdict(
        samples=samples,
        neighbors=len(selected),
        long_agreement=long_agreement,
        short_agreement=short_agreement,
        mean_forward_atr=mean_forward,
        median_distance=median_distance,
        horizon=horizon,
        reliable=reliable,
        note=note,
    )
