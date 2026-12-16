"""ATR-scaled risk plans and cost rejection.

Stops and targets are derived from the signal's own ATR and then checked against
the instrument's tick size, precision and a configured spread assumption. The
configured spread is clearly labelled as an assumption; it is not presented as a
live broker quote.
"""

from __future__ import annotations

from .models import Direction, Instrument, RiskPlan


def round_price(value: float, tick_size: float, precision: int) -> float:
    if tick_size <= 0:
        raise ValueError("tick_size must be positive")
    ticks = round(value / tick_size)
    return round(ticks * tick_size, precision)


def build_risk_plan(
    instrument: Instrument,
    direction: Direction,
    entry: float,
    atr_value: float,
    *,
    stop_atr: float = 1.5,
    min_stop_ticks: int = 8,
    spread_ticks: float = 1.0,
) -> RiskPlan:
    reasons: list[str] = []
    if entry <= 0 or atr_value <= 0:
        reasons.append("Entry and ATR must be positive.")
    tick_size = instrument.tick_size
    raw_distance = max(atr_value * stop_atr, tick_size * min_stop_ticks)
    stop_distance = max(tick_size, round_price(raw_distance, tick_size, instrument.precision))
    rounded_entry = round_price(entry, tick_size, instrument.precision)
    sign = direction.sign
    stop = round_price(rounded_entry - sign * stop_distance, tick_size, instrument.precision)
    targets = tuple(
        round_price(rounded_entry + sign * stop_distance * multiple, tick_size, instrument.precision)
        for multiple in (1.0, 2.0, 3.0)
    )
    spread_cost = spread_ticks * tick_size
    risk_reward = 3.0

    if rounded_entry <= 0 or stop <= 0 or any(target <= 0 for target in targets):
        reasons.append("The plan contains a non-positive price.")
    if direction is Direction.BUY:
        if not (stop < rounded_entry < targets[0] < targets[1] < targets[2]):
            reasons.append("BUY geometry must be stop < entry < TP1 < TP2 < TP3.")
    else:
        if not (stop > rounded_entry > targets[0] > targets[1] > targets[2]):
            reasons.append("SELL geometry must be stop > entry > TP1 > TP2 > TP3.")
    if stop_distance <= 0:
        reasons.append("Stop distance must be positive.")
    if spread_cost >= stop_distance * 0.2:
        reasons.append("Spread assumption consumes 20% or more of the stop distance.")
    first_target_distance = abs(targets[0] - rounded_entry)
    if first_target_distance - spread_cost < stop_distance * 0.5:
        reasons.append("First target does not clear costs by at least 0.5R.")
    if abs(abs(rounded_entry - stop) - stop_distance) > tick_size / 2:
        reasons.append("Stop is not aligned to the configured tick size.")

    return RiskPlan(
        entry=rounded_entry,
        stop_loss=stop,
        targets=targets,  # type: ignore[arg-type]
        stop_distance=abs(rounded_entry - stop),
        atr=atr_value,
        spread_cost=spread_cost,
        risk_reward=risk_reward,
        precision=instrument.precision,
        tick_size=tick_size,
        valid=not reasons,
        reasons=tuple(reasons),
        cost_note=(
            f"Assumes {spread_ticks:g} tick(s) of spread "
            f"({spread_cost:.{instrument.precision}f} in price). "
            "This is a configured assumption, not a live broker quote."
        ),
    )


def validate_rr(direction: Direction, entry: float, stop: float, targets: tuple[float, ...]) -> bool:
    if direction is Direction.BUY:
        return stop < entry < targets[0] < targets[1] < targets[2]
    return stop > entry > targets[0] > targets[1] > targets[2]
