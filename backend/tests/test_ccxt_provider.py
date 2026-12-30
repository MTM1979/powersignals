from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone

import pytest

from powersignals_engine.config import load_settings
from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import FeedMode, Timeframe
from powersignals_engine.providers import CcxtProvider, ProviderError, create_provider
from powersignals_engine.providers import ccxt as ccxt_module
from powersignals_engine.providers.ccxt import parse_ccxt_rows

UTC = timezone.utc


def rows_for(now_ms: int, count: int, step_ms: int = 60_000, base: float = 100.0):
    first = (now_ms // step_ms) * step_ms - count * step_ms
    return [
        [first + index * step_ms, base + index, base + index + 1, base + index - 1, base + index + 0.5, 10 + index]
        for index in range(count)
    ]


class FakeExchange:
    def __init__(self, name: str, *, rows=None, trades=None, fail: bool = False):
        self.name = name
        self.rows = rows or []
        self.trades = trades or []
        self.fail = fail
        self.calls = []
        self.trade_calls = []
        self.closed = False

    async def fetch_ohlcv(self, symbol, timeframe, since=None, limit=1000):
        self.calls.append((symbol, timeframe, since, limit))
        if self.fail:
            raise RuntimeError(f"{self.name} down")
        if since is None:
            return list(self.rows[-limit:])
        step_ms = 60_000
        if timeframe == "15m":
            step_ms = 900_000
        elif timeframe == "1h":
            step_ms = 3_600_000
        selected = [row for row in self.rows if row[0] >= since][:limit]
        return selected or []

    async def fetch_trades(self, symbol, limit=50):
        self.trade_calls.append((symbol, limit))
        return list(self.trades)

    async def close(self):
        self.closed = True


def test_parse_ccxt_rows_only_marks_finished_buckets_closed() -> None:
    instrument = get_instrument("BTC/USD")
    now = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
    now_ms = int(now.timestamp() * 1000)
    rows = [
        [now_ms - 120_000, 100.0, 101.0, 99.0, 100.5, 5.0],
        [now_ms, 100.5, 101.5, 100.0, 101.0, 2.0],
        ["bad", 1, 2, 0.5, 1.5, 1],
        [now_ms - 60_000, 1.0, 0.5, 2.0, 1.0, 1],
    ]
    candles = parse_ccxt_rows(
        instrument, Timeframe.M1, rows, source="ccxt:test", now=now
    )
    assert len(candles) == 2
    assert candles[0].is_closed is True
    assert candles[1].is_closed is False
    assert candles[0].volume == 5.0
    assert candles[0].source == "ccxt:test"
    assert candles[0].symbol == "BTC/USD"
    assert candles[0].close_time <= now


def test_ccxt_provider_fetches_mapped_crypto_candles() -> None:
    created: list[FakeExchange] = []

    def factory(name: str) -> FakeExchange:
        exchange = FakeExchange(
            name, rows=rows_for(int(time.time() * 1000), 6, 900_000)
        )
        created.append(exchange)
        return exchange

    async def scenario():
        provider = CcxtProvider(exchanges=("binance", "bybit"), exchange_factory=factory)
        await provider.start()
        try:
            candles = await provider.fetch_candles(
                get_instrument("BTC/USD"), Timeframe.M15, count=6
            )
            return provider, candles, created
        finally:
            await provider.stop()

    provider, candles, created = asyncio.run(scenario())
    assert len(candles) == 6
    assert candles[0].source == "ccxt:binance"
    assert candles[0].volume is not None
    assert created[0].calls[0][0:2] == ("BTC/USDT", "15m")
    assert provider.status.feed_mode is FeedMode.LIVE
    assert provider.status.state == "stopped"  # stop() ran in finally
    assert created[0].closed is True
    assert provider.provider_symbol(get_instrument("ETH/USD")) == "ETH/USDT"
    assert provider.provider_symbol(get_instrument("EUR/USD")) is None
    assert provider.supports_ticks() is True


def test_ccxt_provider_rejects_unmapped_instrument_without_substitution() -> None:
    created: list[str] = []

    def factory(name: str) -> FakeExchange:
        created.append(name)
        return FakeExchange(name)

    async def scenario():
        provider = CcxtProvider(exchanges=("binance",), exchange_factory=factory)
        await provider.start()
        try:
            with pytest.raises(ProviderError, match="no configured mapping"):
                await provider.fetch_candles(get_instrument("EUR/USD"), Timeframe.M15)
        finally:
            await provider.stop()

    asyncio.run(scenario())
    assert created == []


def test_ccxt_provider_falls_back_to_next_exchange() -> None:
    now_ms = int(time.time() * 1000)
    calls: list[str] = []
    created: dict[str, FakeExchange] = {}

    def factory(name: str) -> FakeExchange:
        calls.append(name)
        exchange = (
            FakeExchange(name, fail=True)
            if name == "binance"
            else FakeExchange(name, rows=rows_for(now_ms, 4, 900_000))
        )
        created[name] = exchange
        return exchange

    async def scenario():
        provider = CcxtProvider(
            exchanges=("binance", "bybit", "okx"), exchange_factory=factory
        )
        await provider.start()
        try:
            first = await provider.fetch_candles(
                get_instrument("BTC/USD"), Timeframe.M15, count=4
            )
            second = await provider.fetch_candles(
                get_instrument("BTC/USD"), Timeframe.M15, count=4
            )
            return provider, first, second
        finally:
            await provider.stop()

    provider, first, second = asyncio.run(scenario())
    assert first[0].source == "ccxt:bybit"
    assert second[0].source == "ccxt:bybit"
    # Clients are created once per exchange; binance is tried once, then the
    # preferred bybit client is reused ahead of okx on the next fetch.
    assert calls == ["binance", "bybit"]
    assert len(created["binance"].calls) == 1
    assert len(created["bybit"].calls) == 2
    assert "okx" not in created


def test_ccxt_provider_reports_all_exchange_failures_and_unsupported_after_stop() -> None:
    def factory(name: str) -> FakeExchange:
        return FakeExchange(name, fail=True)

    async def scenario():
        provider = CcxtProvider(
            exchanges=("binance", "bybit"), exchange_factory=factory
        )
        await provider.start()
        try:
            with pytest.raises(ProviderError, match="every exchange"):
                await provider.fetch_candles(
                    get_instrument("ETH/USD"), Timeframe.M1, count=3
                )
            state = provider.status.state
            error = provider.status.last_error
        finally:
            await provider.stop()
        with pytest.raises(ProviderError, match="stopped"):
            await provider.fetch_candles(get_instrument("ETH/USD"), Timeframe.M1)
        return state, error

    state, error = asyncio.run(scenario())
    assert state == "error"
    assert error and "binance" in error and "bybit" in error


def test_ccxt_provider_rejects_empty_exchange_history() -> None:
    def factory(name: str) -> FakeExchange:
        return FakeExchange(name, rows=[])

    async def scenario():
        provider = CcxtProvider(exchanges=("okx",), exchange_factory=factory)
        await provider.start()
        try:
            with pytest.raises(ProviderError, match="every exchange"):
                await provider.fetch_candles(
                    get_instrument("BTC/USD"), Timeframe.M1, count=3
                )
        finally:
            await provider.stop()

    asyncio.run(scenario())


def test_ccxt_provider_paginates_when_count_exceeds_page_limit(monkeypatch) -> None:
    monkeypatch.setattr(ccxt_module, "MAX_PAGE_LIMIT", 2)
    now_ms = int(time.time() * 1000)
    rows = rows_for(now_ms, 10, 900_000)

    def factory(name: str) -> FakeExchange:
        return FakeExchange(name, rows=rows)

    async def scenario():
        provider = CcxtProvider(exchanges=("binance",), exchange_factory=factory)
        await provider.start()
        try:
            return await provider.fetch_candles(
                get_instrument("BTC/USD"), Timeframe.M15, count=5
            )
        finally:
            await provider.stop()

    candles = asyncio.run(scenario())
    assert len(candles) == 5
    assert [int(candle.open_time.timestamp() * 1000) for candle in candles] == [
        row[0] for row in rows[-5:]
    ]


def test_ccxt_provider_streams_deduped_trades_as_ticks() -> None:
    now_ms = int(time.time() * 1000)
    trades = [
        {"id": "t1", "timestamp": now_ms, "price": 100.5},
        {"id": "t2", "timestamp": now_ms + 1000, "price": 100.7},
    ]

    def factory(name: str) -> FakeExchange:
        return FakeExchange(name, rows=rows_for(now_ms, 3), trades=trades)

    async def scenario():
        provider = CcxtProvider(
            exchanges=("binance",),
            exchange_factory=factory,
            tick_poll_seconds=0.05,
        )
        await provider.start()
        stream = provider.stream_ticks([get_instrument("BTC/USD")])
        try:
            first = await asyncio.wait_for(anext(stream), timeout=2.0)
            second = await asyncio.wait_for(anext(stream), timeout=2.0)
        finally:
            await stream.aclose()
            await provider.stop()
        return first, second

    first, second = asyncio.run(scenario())
    assert first.symbol == "BTC/USD"
    assert first.quote == 100.5
    assert first.source == "ccxt:binance"
    assert second.quote == 100.7


def test_ccxt_settings_factory_and_memory_guard_toggle() -> None:
    settings = load_settings(
        {
            "POWERSIGNALS_PROVIDER": "ccxt",
            "POWERSIGNALS_CCXT_EXCHANGES": "bybit, okx, bybit",
        }
    )
    assert settings.ccxt_exchanges == ("bybit", "okx")
    assert settings.memory_guard is True
    provider = create_provider(settings)
    assert isinstance(provider, CcxtProvider)
    assert provider.exchanges == ("bybit", "okx")

    disabled = load_settings({"POWERSIGNALS_MEMORY_GUARD": "false"})
    assert disabled.memory_guard is False
    copied = settings.with_database("/tmp/x.db")
    assert copied.ccxt_exchanges == settings.ccxt_exchanges
    assert copied.memory_guard is settings.memory_guard
    with pytest.raises(ValueError):
        load_settings({"POWERSIGNALS_PROVIDER": "unknown"})
    with pytest.raises(ValueError):
        load_settings({"POWERSIGNALS_CCXT_EXCHANGES": " , "})
