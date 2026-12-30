"""Causal trade memory: a veto-only gate over similar past setups.

The retrieval idea follows qrak/LLM_trader (recall similar past trades before
acting). This is an independent implementation: no LLM, embeddings or code from
that project.

Rules that keep it honest:

* only outcomes closed at or before the decision time are visible;
* overlapping trades of one instrument and direction count once, so a single
  market move cannot be counted as many observations;
* it can reject a setup, never raise confidence, change direction or size.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from .models import Direction


@dataclass(frozen=True, slots=True)
class MemoryRecord:
    features: tuple[float, ...]
    r_multiple: float
    closed_at: datetime


@dataclass(frozen=True, slots=True)
class MemoryVerdict:
    veto: bool
    neighbours: int
    mean_r: float | None


class TradeMemory:
    def __init__(
        self,
        *,
        neighbours: int = 20,
        veto_mean_r: float = -0.10,
        max_records: int = 500,
    ) -> None:
        if neighbours < 5:
            raise ValueError("neighbours must be at least 5.")
        if max_records < neighbours:
            raise ValueError("max_records must be at least neighbours.")
        self.neighbours = neighbours
        self.veto_mean_r = veto_mean_r
        self.max_records = max_records
        self._records: dict[tuple[str, Direction], list[MemoryRecord]] = {}

    def add(
        self,
        instrument: str,
        direction: Direction,
        features: Sequence[float],
        r_multiple: float,
        *,
        opened_at: datetime,
        closed_at: datetime,
    ) -> bool:
        """Store one outcome. Returns ``False`` for an overlapping trade."""

        values = tuple(float(value) for value in features)
        if not values or not all(math.isfinite(v) for v in (*values, r_multiple)):
            raise ValueError("Features and R multiple must be finite.")
        if closed_at < opened_at:
            raise ValueError("A trade cannot close before it opens.")
        records = self._records.setdefault((instrument, direction), [])
        if records and opened_at < records[-1].closed_at:
            return False
        records.append(MemoryRecord(values, float(r_multiple), closed_at))
        del records[: -self.max_records]
        return True

    def assess(
        self,
        instrument: str,
        direction: Direction,
        features: Sequence[float],
        *,
        as_of: datetime,
    ) -> MemoryVerdict:
        visible = [
            record
            for record in self._records.get((instrument, direction), [])
            if record.closed_at <= as_of
        ]
        if len(visible) < self.neighbours:
            # Too little evidence: stay out of the way.
            return MemoryVerdict(False, len(visible), None)
        nearest = sorted(
            visible, key=lambda record: math.dist(record.features, features)
        )[: self.neighbours]
        mean_r = sum(record.r_multiple for record in nearest) / len(nearest)
        return MemoryVerdict(mean_r <= self.veto_mean_r, len(nearest), mean_r)
