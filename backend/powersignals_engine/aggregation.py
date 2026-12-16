"""Tick-to-candle aggregation with duplicate and out-of-order protection.

The provider's ticks are the only live price inputs. A tick that belongs to an
older candle is ignored rather than allowed to rewrite history. New-candle
detection happens when a tick crosses a UTC bucket boundary; the completed
candle is emitted only once.
"""

from __future__ import annotations

from datetime import datetime, timezone

from .models import Candle, Tick, Timeframe, ensure_utc, utc_now


def bucket_start(epoch: datetime, timeframe: Timeframe) -> datetime:
    seconds = int(ensure_utc(epoch).timestamp())
    size = timeframe.seconds
    return datetime.fromtimestamp((seconds // size) * size, tz=timezone.utc)


class CandleAggregator:
    def __init__(self, symbol: str, timeframe: Timeframe, source: str = "deriv") -> None:
        self.symbol = symbol
        self.timeframe = timeframe
        self.source = source
        self.current: Candle | None = None
        self.last_tick_at: datetime | None = None
        self.last_epoch: datetime | None = None
        self.duplicates = 0
        self.out_of_order = 0
        self.closed_count = 0
        self._seen: set[tuple[str, int, float]] = set()
        self._recent_keys: list[tuple[str, int, float]] = []

    def _remember(self, tick: Tick) -> None:
        key = tick.key
        if key in self._seen:
            self.duplicates += 1
            raise ValueError("duplicate tick")
        self._seen.add(key)
        self._recent_keys.append(key)
        if len(self._recent_keys) > 500:
            old = self._recent_keys.pop(0)
            self._seen.discard(old)

    def add_tick(self, tick: Tick) -> list[Candle]:
        if tick.symbol != self.symbol:
            raise ValueError("Tick symbol does not match the aggregator.")
        if self.last_epoch is not None and tick.epoch < self.last_epoch:
            self.out_of_order += 1
            return []
        try:
            self._remember(tick)
        except ValueError:
            return []
        self.last_epoch = tick.epoch
        self.last_tick_at = tick.epoch
        start = bucket_start(tick.epoch, self.timeframe)
        closed: list[Candle] = []
        if self.current is None:
            self.current = self._new_candle(start, tick)
            return closed
        if start < self.current.open_time:
            self.out_of_order += 1
            return []
        if start > self.current.open_time:
            closed.append(self._close_current())
            self.current = self._new_candle(start, tick)
            return closed
        self.current = Candle(
            symbol=self.current.symbol,
            timeframe=self.current.timeframe,
            open_time=self.current.open_time,
            close_time=self.current.close_time,
            open=self.current.open,
            high=max(self.current.high, tick.quote),
            low=min(self.current.low, tick.quote),
            close=tick.quote,
            volume=self.current.volume,
            tick_count=(self.current.tick_count or 0) + 1,
            source=self.source,
            is_closed=False,
        )
        return closed

    def _new_candle(self, start: datetime, tick: Tick) -> Candle:
        return Candle(
            symbol=self.symbol,
            timeframe=self.timeframe,
            open_time=start,
            close_time=start + self.timeframe.delta,
            open=tick.quote,
            high=tick.quote,
            low=tick.quote,
            close=tick.quote,
            volume=None,
            tick_count=1,
            source=self.source,
            is_closed=False,
        )

    def _close_current(self) -> Candle:
        if self.current is None:
            raise ValueError("No current candle to close.")
        candle = Candle(
            symbol=self.current.symbol,
            timeframe=self.current.timeframe,
            open_time=self.current.open_time,
            close_time=self.current.close_time,
            open=self.current.open,
            high=self.current.high,
            low=self.current.low,
            close=self.current.close,
            volume=None,
            tick_count=self.current.tick_count,
            source=self.source,
            is_closed=True,
        )
        self.closed_count += 1
        return candle

    def force_close(self, now: datetime | None = None) -> Candle | None:
        at = ensure_utc(now or utc_now())
        if self.current is None or self.current.close_time > at:
            return None
        candle = self._close_current()
        self.current = None
        return candle

    def snapshot(self) -> Candle | None:
        if self.current is None:
            return None
        return Candle(
            symbol=self.current.symbol,
            timeframe=self.current.timeframe,
            open_time=self.current.open_time,
            close_time=self.current.close_time,
            open=self.current.open,
            high=self.current.high,
            low=self.current.low,
            close=self.current.close,
            volume=None,
            tick_count=self.current.tick_count,
            source=self.source,
            is_closed=False,
        )


class AggregationSet:
    def __init__(self, symbol: str, timeframes: tuple[Timeframe, ...], source: str = "deriv") -> None:
        self.symbol = symbol
        self.aggregators = {
            timeframe: CandleAggregator(symbol, timeframe, source)
            for timeframe in timeframes
        }
        self.last_tick_at: datetime | None = None
        self.ticks = 0

    def ingest(self, tick: Tick) -> list[Candle]:
        if tick.symbol != self.symbol:
            raise ValueError("Tick symbol does not match the aggregation set.")
        self.ticks += 1
        self.last_tick_at = tick.epoch
        closed: list[Candle] = []
        for aggregator in self.aggregators.values():
            closed.extend(aggregator.add_tick(tick))
        return closed

    def force_close(self, now: datetime | None = None) -> list[Candle]:
        closed: list[Candle] = []
        for aggregator in self.aggregators.values():
            candle = aggregator.force_close(now)
            if candle is not None:
                closed.append(candle)
        return closed

    def snapshots(self) -> list[Candle]:
        return [
            candle
            for candle in (aggregator.snapshot() for aggregator in self.aggregators.values())
            if candle is not None
        ]

    def metrics(self) -> dict[str, object]:
        return {
            "symbol": self.symbol,
            "ticks": self.ticks,
            "lastTickAt": self.last_tick_at.isoformat().replace("+00:00", "Z") if self.last_tick_at else None,
            "timeframes": {
                timeframe.value: {
                    "duplicates": aggregator.duplicates,
                    "outOfOrder": aggregator.out_of_order,
                    "closed": aggregator.closed_count,
                }
                for timeframe, aggregator in self.aggregators.items()
            },
        }
