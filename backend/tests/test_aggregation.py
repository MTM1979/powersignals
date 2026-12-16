from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from powersignals_engine.aggregation import CandleAggregator, bucket_start
from powersignals_engine.models import Tick, Timeframe

UTC = timezone.utc
BASE = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)


def tick(at: datetime, quote: float) -> Tick:
    return Tick(symbol="EUR/USD", epoch=at, quote=quote, source="test")


def test_bucket_start_is_utc_aligned() -> None:
    at = datetime(2026, 1, 1, 12, 7, 42, tzinfo=UTC)
    assert bucket_start(at, Timeframe.M1) == BASE + timedelta(minutes=7)
    assert bucket_start(at, Timeframe.M15) == BASE
    assert bucket_start(at, Timeframe.H1) == datetime(2026, 1, 1, 12, tzinfo=UTC)


def test_ticks_aggregate_and_close_exactly_once() -> None:
    aggregator = CandleAggregator("EUR/USD", Timeframe.M1, source="test")
    assert aggregator.add_tick(tick(BASE + timedelta(seconds=1), 1.1000)) == []
    assert aggregator.add_tick(tick(BASE + timedelta(seconds=20), 1.1004)) == []
    assert aggregator.add_tick(tick(BASE + timedelta(seconds=40), 1.0998)) == []

    closed = aggregator.add_tick(tick(BASE + timedelta(minutes=1, seconds=1), 1.1002))
    assert len(closed) == 1
    candle = closed[0]
    assert candle.open_time == BASE
    assert candle.close_time == BASE + timedelta(minutes=1)
    assert candle.open == 1.1000
    assert candle.high == 1.1004
    assert candle.low == 1.0998
    assert candle.close == 1.0998
    assert candle.is_closed is True
    assert candle.tick_count == 3
    assert candle.volume is None
    assert aggregator.closed_count == 1

    # The next tick starts a new candle; it never re-emits the closed one.
    assert aggregator.add_tick(tick(BASE + timedelta(minutes=1, seconds=5), 1.1001)) == []


def test_skipped_bucket_closes_prior_candle_without_fabricating_gaps() -> None:
    aggregator = CandleAggregator("EUR/USD", Timeframe.M1, source="test")
    aggregator.add_tick(tick(BASE + timedelta(seconds=10), 1.1000))

    closed = aggregator.add_tick(tick(BASE + timedelta(minutes=3, seconds=5), 1.1010))

    assert len(closed) == 1
    assert closed[0].open_time == BASE
    assert closed[0].close_time == BASE + timedelta(minutes=1)
    assert aggregator.current is not None
    assert aggregator.current.open_time == BASE + timedelta(minutes=3)
    assert aggregator.current.open == 1.1010


def test_duplicate_ticks_are_ignored_without_rewriting_ohlc() -> None:
    aggregator = CandleAggregator("EUR/USD", Timeframe.M1, source="test")
    first = tick(BASE + timedelta(seconds=1), 1.1000)
    aggregator.add_tick(first)
    assert aggregator.add_tick(first) == []
    assert aggregator.duplicates == 1
    assert aggregator.current is not None
    assert aggregator.current.tick_count == 1
    assert aggregator.current.close == 1.1000


def test_out_of_order_tick_is_ignored() -> None:
    aggregator = CandleAggregator("EUR/USD", Timeframe.M1, source="test")
    aggregator.add_tick(tick(BASE + timedelta(seconds=30), 1.1000))
    assert aggregator.add_tick(tick(BASE + timedelta(seconds=10), 1.2000)) == []
    assert aggregator.out_of_order == 1
    assert aggregator.current is not None
    assert aggregator.current.close == 1.1000


def test_symbol_mismatch_raises() -> None:
    aggregator = CandleAggregator("EUR/USD", Timeframe.M1, source="test")
    mismatch = Tick(symbol="GBP/USD", epoch=BASE, quote=1.27, source="test")
    with pytest.raises(ValueError):
        aggregator.add_tick(mismatch)


def test_force_close_only_after_the_bucket_ends() -> None:
    aggregator = CandleAggregator("EUR/USD", Timeframe.M1, source="test")
    aggregator.add_tick(tick(BASE + timedelta(seconds=10), 1.1000))
    assert aggregator.force_close(BASE + timedelta(seconds=30)) is None
    closed = aggregator.force_close(BASE + timedelta(minutes=1))
    assert closed is not None and closed.is_closed
    assert aggregator.current is None
    assert aggregator.force_close(BASE + timedelta(minutes=2)) is None
