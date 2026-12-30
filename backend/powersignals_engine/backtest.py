"""Historical backtesting with explicit, conservative assumptions.

No bar is ever read before its close. A setup decided on bar *i* is entered at
bar *i+1*'s open plus configured spread and slippage. When a stop and any target
are touched in the same candle, the stop wins. Gaps through a stop fill at the
worse open; gaps through a target never fill better than the target.

The result is a historical test, not a profitability claim. It reports trade and
observation counts, an in-sample/out-of-sample split and a deterministic
long-only baseline.
"""

from __future__ import annotations

from bisect import bisect_right
from statistics import median
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from . import indicators
from .analysis import analyze_market
from .memory import TradeMemory
from .models import (
    Candle,
    CandleState,
    Direction,
    FeedMode,
    Instrument,
    RiskPlan,
    Timeframe,
    iso,
    utc_now,
)
from .risk import build_risk_plan
from .scoring import score_decision
from .sessions import session_quality
from .strategies import evaluate_strategies

REQUIRED = (Timeframe.H4, Timeframe.H1, Timeframe.M15, Timeframe.M5, Timeframe.M1)


@dataclass(frozen=True, slots=True)
class BacktestRequest:
    instrument: str
    bars: int = 400
    max_hold_bars: int = 96
    walk_forward: float = 0.7
    baseline_interval: int = 20
    min_confidence: int = 65
    seed: int = 1979

    def validate(self) -> "BacktestRequest":
        if not 220 <= self.bars <= 1200:
            raise ValueError("bars must be between 220 and 1200.")
        if not 4 <= self.max_hold_bars <= 1000:
            raise ValueError("max_hold_bars must be between 4 and 1000.")
        if not 0.5 <= self.walk_forward <= 0.9:
            raise ValueError("walk_forward must be between 0.5 and 0.9.")
        if not 5 <= self.baseline_interval <= 200:
            raise ValueError("baseline_interval must be between 5 and 200.")
        if not 0 <= self.min_confidence <= 100:
            raise ValueError("min_confidence must be between 0 and 100.")
        return self


@dataclass(frozen=True, slots=True)
class SimulatedTrade:
    direction: Direction
    entry_at: datetime
    exit_at: datetime
    entry: float
    exit: float
    stop: float
    target: float
    r_multiple: float
    bars_held: int
    outcome: str
    ambiguous: bool
    targets_reached: int
    entry_index: int
    exit_index: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "direction": self.direction.value,
            "entryAt": iso(self.entry_at),
            "exitAt": iso(self.exit_at),
            "entry": self.entry,
            "exit": self.exit,
            "stop": self.stop,
            "target": self.target,
            "rMultiple": round(self.r_multiple, 4),
            "barsHeld": self.bars_held,
            "outcome": self.outcome,
            "ambiguous": self.ambiguous,
            "targetsReached": self.targets_reached,
        }


@dataclass(slots=True)
class SegmentResult:
    label: str
    start: datetime
    end: datetime
    trades: list[SimulatedTrade] = field(default_factory=list)
    bars_examined: int = 0
    setups: int = 0
    rejected: dict[str, int] = field(
        default_factory=lambda: {
            "score": 0,
            "risk": 0,
            "session": 0,
            "insufficient_history": 0,
            "no_setup": 0,
        }
    )
    seconds: float = 0.0
    baseline_trades: list[SimulatedTrade] = field(default_factory=list)

    def metrics(self) -> dict[str, Any]:
        return _metrics(self.trades, self.bars_examined, self.setups, self.rejected)

    def baseline_metrics(self) -> dict[str, Any]:
        return _metrics(
            self.baseline_trades, self.bars_examined, len(self.baseline_trades), {}
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "start": iso(self.start),
            "end": iso(self.end),
            "barsExamined": self.bars_examined,
            "setups": self.setups,
            "rejected": dict(self.rejected),
            "metrics": self.metrics(),
            "baseline": self.baseline_metrics(),
            "trades": [trade.to_dict() for trade in self.trades[:40]],
            "tradeSampleTruncated": max(0, len(self.trades) - 40),
        }


class Backtester:
    def __init__(
        self,
        instrument: Instrument,
        request: BacktestRequest,
        *,
        spread_ticks: float = 1.0,
        slippage_ticks: float = 0.5,
        stop_atr: float = 1.5,
        min_stop_ticks: int = 8,
        required: tuple[Timeframe, ...] = REQUIRED,
        memory: TradeMemory | None = None,
    ) -> None:
        self.instrument = instrument
        self.request = request.validate()
        self.spread_ticks = max(0.0, spread_ticks)
        self.slippage_ticks = max(0.0, slippage_ticks)
        self.stop_atr = stop_atr
        self.min_stop_ticks = min_stop_ticks
        if not {Timeframe.H4, Timeframe.H1, Timeframe.M15} <= set(required):
            raise ValueError("H4, H1 and M15 are always required.")
        self.required = required
        # Opt-in veto gate. ``None`` leaves the deterministic behaviour unchanged.
        self.memory = memory
        self._close_times: dict[Timeframe, list[datetime]] = {}

    def run(self, series: dict[Timeframe, list[Candle]]) -> dict[str, Any]:
        prepared = {
            timeframe: sorted(
                (candle for candle in candles if candle.is_closed),
                key=lambda candle: candle.open_time,
            )
            for timeframe, candles in series.items()
        }
        m15 = prepared.get(Timeframe.M15, [])
        if len(m15) < 220:
            raise ValueError(
                "At least 220 closed M15 candles are required for a backtest."
            )
        m15 = m15[-self.request.bars :]
        prepared[Timeframe.M15] = m15
        if len(m15) < 220:
            raise ValueError(
                f"Only {len(m15)} M15 candles are available after the requested window."
            )
        for timeframe in self.required:
            prepared[timeframe] = prepared.get(timeframe, [])
            if len(prepared[timeframe]) < 30:
                raise ValueError(
                    f"At least 30 closed {timeframe.value} candles are required."
                )
        self._close_times = {
            timeframe: [candle.close_time for candle in candles]
            for timeframe, candles in prepared.items()
        }
        # Reserve enough leading bars for the indicators that back the earliest
        # simulated decision. 150 M15 bars keep EMA20/EMA50 and the higher
        # timeframe slices usable while leaving a real out-of-sample tail at the
        # 220-bar minimum request size.
        warmup = 150
        split_index = max(warmup, int(len(m15) * self.request.walk_forward))
        if split_index >= len(m15) - 5:
            split_index = len(m15) - 5
        segments = [
            SegmentResult(
                label="in_sample",
                start=m15[warmup].open_time,
                end=m15[split_index - 1].close_time,
            ),
            SegmentResult(
                label="out_of_sample",
                start=m15[split_index].open_time,
                end=m15[-1].close_time,
            ),
        ]
        self._run_segment(prepared, warmup, split_index, segments[0])
        self._run_segment(prepared, split_index, len(m15), segments[1])
        self._run_baseline(prepared, warmup, split_index, segments[0])
        self._run_baseline(prepared, split_index, len(m15), segments[1])
        overall = SegmentResult(
            label="overall",
            start=m15[warmup].open_time,
            end=m15[-1].close_time,
        )
        overall.trades = segments[0].trades + segments[1].trades
        overall.baseline_trades = (
            segments[0].baseline_trades + segments[1].baseline_trades
        )
        overall.bars_examined = segments[0].bars_examined + segments[1].bars_examined
        overall.setups = segments[0].setups + segments[1].setups
        for key in sorted(set(segments[0].rejected) | set(segments[1].rejected)):
            overall.rejected[key] = (
                segments[0].rejected.get(key, 0) + segments[1].rejected.get(key, 0)
            )
        oos = segments[1]
        warnings = [
            "Historical results are not a profitability claim and do not establish future performance.",
            "Only closed candles are used. Entries occur at the next bar open with configured costs.",
            "Stop-and-target touches in the same candle are resolved as a stop.",
            "No partial-position policy is assumed; the simulation targets TP3 and keeps the original stop.",
        ]
        if len(oos.trades) < 30:
            warnings.append(
                f"Out-of-sample sample size is {len(oos.trades)} trades; it is not statistically meaningful."
            )
        if oos.metrics()["totalR"] > 0:
            warnings.append(
                "Positive out-of-sample R is an observation for this sample only, not evidence of future profitability."
            )
        return {
            "id": None,
            "mode": FeedMode.HISTORICAL.value,
            "modeLabel": "Historical simulation",
            "instrument": self.instrument.to_dict(),
            "request": {
                "instrument": self.request.instrument,
                "bars": len(m15),
                "maxHoldBars": self.request.max_hold_bars,
                "walkForward": self.request.walk_forward,
                "baselineInterval": self.request.baseline_interval,
                "minConfidence": self.request.min_confidence,
                "timeframes": [timeframe.value for timeframe in self.required],
                "entry": "next_bar_open",
                "costs": "configured spread and slippage ticks",
                "exitPolicy": "TP3 or stop or maximum holding period",
            },
            "generatedAt": utc_now()
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z"),
            "segments": [segment.to_dict() for segment in segments],
            "overall": {
                "metrics": overall.metrics(),
                "baseline": overall.baseline_metrics(),
                "trades": [trade.to_dict() for trade in overall.trades[:60]],
                "tradeSampleTruncated": max(0, len(overall.trades) - 60),
            },
            "warnings": warnings,
            "noLookAhead": True,
            "profitableClaim": False,
            "sampleSizes": {
                "inSampleTrades": len(segments[0].trades),
                "outOfSampleTrades": len(segments[1].trades),
                "outOfSampleBars": segments[1].bars_examined,
            },
        }

    def _slice(self, prepared: dict[Timeframe, list[Candle]], timeframe: Timeframe, as_of: datetime) -> list[Candle]:
        candles = prepared.get(timeframe, [])
        times = self._close_times.get(timeframe, [])
        end = bisect_right(times, as_of)
        start = max(0, end - 320)
        return candles[start:end]

    def _run_segment(
        self,
        prepared: dict[Timeframe, list[Candle]],
        start_index: int,
        end_index: int,
        segment: SegmentResult,
    ) -> None:
        m15 = prepared[Timeframe.M15]
        index = start_index
        while index < end_index - 1:
            segment.bars_examined += 1
            candle = m15[index]
            slices = {
                timeframe: self._slice(prepared, timeframe, candle.close_time)
                for timeframe in self.required
            }
            if any(len(items) < 30 for items in slices.values()):
                segment.rejected["insufficient_history"] += 1
                index += 1
                continue
            analysis = analyze_market(self.instrument, slices, required=self.required)
            if analysis is None:
                segment.rejected["insufficient_history"] += 1
                index += 1
                continue
            quality, _ = session_quality(self.instrument, candle.close_time)
            if quality <= 0:
                segment.rejected["session"] += 1
                index += 1
                continue
            decisions = evaluate_strategies(self.instrument, analysis)
            if not decisions:
                segment.rejected["no_setup"] += 1
                index += 1
                continue
            scored = [
                (
                    decision,
                    score_decision(
                        analysis,
                        decision,
                        quality,
                        minimum_confidence=self.request.min_confidence,
                    ),
                )
                for decision in decisions
            ]
            scored.sort(key=lambda item: item[1].confidence, reverse=True)
            chosen = next(
                (
                    (decision, score)
                    for decision, score in scored
                    if score.publishable and score.direction is decision.direction
                ),
                None,
            )
            if chosen is None:
                segment.rejected["score"] += 1
                index += 1
                continue
            decision, score = chosen
            segment.setups += 1
            frame = analysis.series[Timeframe.M15]
            if frame.atr is None or frame.atr <= 0:
                segment.rejected["risk"] += 1
                index += 1
                continue
            next_open = m15[index + 1].open
            tick = self.instrument.tick_size
            half_spread = self.request_costs()["half_spread"] * tick
            slippage = self.request_costs()["slippage"] * tick
            entry = next_open + decision.direction.sign * (half_spread + slippage)
            risk = build_risk_plan(
                self.instrument,
                decision.direction,
                entry,
                frame.atr,
                stop_atr=self.stop_atr,
                min_stop_ticks=self.min_stop_ticks,
                spread_ticks=self.spread_ticks,
            )
            if not risk.valid:
                segment.rejected["risk"] += 1
                index += 1
                continue
            trade = self._simulate(
                decision.direction,
                risk,
                m15,
                index + 1,
                min(end_index, index + 1 + self.request.max_hold_bars),
            )
            if trade is None:
                segment.rejected["risk"] += 1
                index += 1
                continue
            if self.memory is not None:
                features = tuple(item.score for item in score.components)
                verdict = self.memory.assess(
                    self.instrument.key,
                    decision.direction,
                    features,
                    as_of=candle.close_time,
                )
                # Vetoed setups are still remembered (shadow outcome), otherwise
                # a veto could never be revised. The record becomes visible
                # only once its exit time has passed.
                self.memory.add(
                    self.instrument.key,
                    decision.direction,
                    features,
                    trade.r_multiple,
                    opened_at=trade.entry_at,
                    closed_at=trade.exit_at,
                )
                if verdict.veto:
                    segment.rejected["memory"] = segment.rejected.get("memory", 0) + 1
                    index += 1
                    continue
            segment.trades.append(trade)
            index = max(index + 1, trade.exit_index + 1)

    def request_costs(self) -> dict[str, float]:
        return {
            "half_spread": self.spread_ticks / 2.0,
            "slippage": self.slippage_ticks,
        }

    def _net_r(
        self,
        exit_price: float,
        entry_price: float,
        sign: int,
        stop_distance: float,
        *,
        market_exit: bool = True,
    ) -> float:
        """R multiple after exit-side costs; entry costs are already in the price.

        A stop or time exit crosses the spread and slips. A target is a limit
        order, so it pays the half spread only.
        """

        costs = self.request_costs()
        ticks = costs["half_spread"] + (costs["slippage"] if market_exit else 0.0)
        gross = (exit_price - entry_price) * sign
        return (gross - ticks * self.instrument.tick_size) / stop_distance

    def _simulate(
        self,
        direction: Direction,
        risk: RiskPlan,
        candles: list[Candle],
        entry_index: int,
        end_index: int,
    ) -> SimulatedTrade | None:
        if entry_index >= len(candles) or entry_index >= end_index:
            return None
        sign = direction.sign
        stop = risk.stop_loss
        target = risk.targets[2]
        stop_distance = risk.stop_distance
        if stop_distance <= 0:
            return None
        entry_bar = candles[entry_index]
        entry_price = risk.entry
        entry_at = entry_bar.open_time
        reached = 0
        for index in range(entry_index, end_index):
            candle = candles[index]
            stop_touched = (
                candle.low <= stop if direction is Direction.BUY else candle.high >= stop
            )
            target_hits = 0
            for level in risk.targets:
                if direction is Direction.BUY and candle.high >= level:
                    target_hits += 1
                elif direction is Direction.SELL and candle.low <= level:
                    target_hits += 1
            reached = max(reached, target_hits)
            if stop_touched:
                if direction is Direction.BUY:
                    fill = candle.open if candle.open <= stop else stop
                else:
                    fill = candle.open if candle.open >= stop else stop
                r_multiple = self._net_r(fill, entry_price, sign, stop_distance)
                return SimulatedTrade(
                    direction=direction,
                    entry_at=entry_at,
                    exit_at=candle.close_time,
                    entry=entry_price,
                    exit=fill,
                    stop=stop,
                    target=target,
                    r_multiple=r_multiple,
                    bars_held=index - entry_index + 1,
                    outcome="stop_loss",
                    ambiguous=target_hits > 0,
                    targets_reached=reached,
                    entry_index=entry_index,
                    exit_index=index,
                )
            target_touched = (
                candle.high >= target if direction is Direction.BUY else candle.low <= target
            )
            if target_touched:
                # Never assume a better fill than the target on a gap.
                return SimulatedTrade(
                    direction=direction,
                    entry_at=entry_at,
                    exit_at=candle.close_time,
                    entry=entry_price,
                    exit=target,
                    stop=stop,
                    target=target,
                    r_multiple=self._net_r(
                        target, entry_price, sign, stop_distance, market_exit=False
                    ),
                    bars_held=index - entry_index + 1,
                    outcome="target_3",
                    ambiguous=False,
                    targets_reached=3,
                    entry_index=entry_index,
                    exit_index=index,
                )
        last = candles[min(len(candles) - 1, end_index - 1)]
        r_multiple = self._net_r(last.close, entry_price, sign, stop_distance)
        return SimulatedTrade(
            direction=direction,
            entry_at=entry_at,
            exit_at=last.close_time,
            entry=entry_price,
            exit=last.close,
            stop=stop,
            target=target,
            r_multiple=r_multiple,
            bars_held=max(1, min(len(candles), end_index) - entry_index),
            outcome="time_exit",
            ambiguous=False,
            targets_reached=reached,
            entry_index=entry_index,
            exit_index=min(len(candles) - 1, end_index - 1),
        )

    def _run_baseline(
        self,
        prepared: dict[Timeframe, list[Candle]],
        start_index: int,
        end_index: int,
        segment: SegmentResult,
    ) -> None:
        m15 = prepared[Timeframe.M15]
        atr_values = indicators.atr(m15, 14)
        index = start_index
        while index < end_index - 1:
            value = atr_values[index]
            if value is None or value <= 0:
                index += 1
                continue
            if (index - start_index) % self.request.baseline_interval != 0:
                index += 1
                continue
            tick = self.instrument.tick_size
            costs = self.request_costs()
            entry = m15[index + 1].open + (costs["half_spread"] + costs["slippage"]) * tick
            risk = build_risk_plan(
                self.instrument,
                Direction.BUY,
                entry,
                value,
                stop_atr=self.stop_atr,
                min_stop_ticks=self.min_stop_ticks,
                spread_ticks=self.spread_ticks,
            )
            if not risk.valid:
                index += 1
                continue
            trade = self._simulate(
                Direction.BUY,
                risk,
                m15,
                index + 1,
                min(end_index, index + 1 + self.request.max_hold_bars),
            )
            if trade is not None:
                segment.baseline_trades.append(trade)
                index = max(index + 1, trade.exit_index + 1)
            else:
                index += 1


def _metrics(
    trades: list[SimulatedTrade],
    bars_examined: int,
    setups: int,
    rejected: dict[str, int],
) -> dict[str, Any]:
    total = len(trades)
    wins = [trade for trade in trades if trade.r_multiple > 0]
    losses = [trade for trade in trades if trade.r_multiple <= 0]
    gross_win = sum(trade.r_multiple for trade in wins)
    gross_loss = abs(sum(trade.r_multiple for trade in losses))
    r_values = [trade.r_multiple for trade in trades]
    cumulative = 0.0
    peak = 0.0
    max_drawdown = 0.0
    for value in r_values:
        cumulative += value
        peak = max(peak, cumulative)
        max_drawdown = max(max_drawdown, peak - cumulative)
    exposure = sum(trade.bars_held for trade in trades)
    return {
        "trades": total,
        "wins": len(wins),
        "losses": len(losses),
        "timeExits": sum(1 for trade in trades if trade.outcome == "time_exit"),
        "ambiguousStops": sum(1 for trade in trades if trade.ambiguous),
        "winRate": round(len(wins) / total, 4) if total else None,
        "totalR": round(sum(r_values), 4),
        "averageR": round(sum(r_values) / total, 4) if total else None,
        "medianR": round(median(r_values), 4) if total else None,
        "profitFactor": round(gross_win / gross_loss, 4) if gross_loss > 0 else None,
        "expectancyR": round(sum(r_values) / total, 4) if total else None,
        "maxDrawdownR": round(max_drawdown, 4),
        "barsExamined": bars_examined,
        "setups": setups,
        "tradesPerHundredBars": round(total / bars_examined * 100, 2) if bars_examined else 0,
        "exposureBars": exposure,
        "rejected": dict(rejected),
    }
