from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone

import pytest

from powersignals_engine.config import load_settings
from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import FeedMode, Timeframe
from powersignals_engine.providers import ProviderError, create_provider
from powersignals_engine.providers.deriv import DerivProvider, parse_deriv_candles
from powersignals_engine.providers.simulated import SimulatedProvider
from powersignals_engine.providers.twelvedata import INTERVALS, TwelveDataProvider

UTC = timezone.utc
NOW = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)


def test_deriv_candle_parser_marks_only_finished_buckets_closed() -> None:
    instrument = get_instrument("EUR/USD")
    rows = [
        {
            "epoch": int((NOW - timedelta(minutes=3)).timestamp()),
            "open": 1.1000,
            "high": 1.1005,
            "low": 1.0995,
            "close": 1.1002,
        },
        {
            "epoch": int(NOW.timestamp()),
            "open": 1.1002,
            "high": 1.1008,
            "low": 1.0998,
            "close": 1.1006,
        },
    ]
    candles = parse_deriv_candles(instrument, Timeframe.M1, rows, now=NOW)
    assert len(candles) == 2
    assert candles[0].is_closed is True
    assert candles[0].volume is None
    assert candles[1].is_closed is False
    assert candles[0].source == "deriv-public"


def test_deriv_parser_ignores_malformed_rows() -> None:
    instrument = get_instrument("EUR/USD")
    rows = [
        {"epoch": int(NOW.timestamp()) - 120, "open": 1.1, "high": 1.0, "low": 1.2, "close": 1.1},
        {"epoch": "bad", "open": 1.1, "high": 1.2, "low": 1.0, "close": 1.1},
    ]
    assert parse_deriv_candles(instrument, Timeframe.M1, rows, now=NOW) == []


class _FakeDerivSocket:
    def __init__(self, responses):
        self.responses = list(responses)
        self.sent = []
        self.closed = False

    async def send(self, raw: str) -> None:
        self.sent.append(json.loads(raw))

    async def recv(self) -> str:
        if not self.responses:
            await asyncio.Event().wait()
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response

    async def close(self) -> None:
        self.closed = True

    def __aiter__(self):
        return self._iterate()

    async def _iterate(self):
        while True:
            yield await self.recv()


def test_deriv_request_retries_after_timeout_without_deadlocking() -> None:
    async def scenario():
        provider = DerivProvider()
        await provider.start()
        sockets = []

        async def fake_connect() -> None:
            if len(sockets) == 0:
                sockets.append(_FakeDerivSocket([asyncio.TimeoutError()]))
            else:
                request_id = len(sockets) + 1
                sockets.append(
                    _FakeDerivSocket(
                        [json.dumps({"req_id": request_id, "time": 1798530688})]
                    )
                )
            provider._history_socket = sockets[-1]

        provider._connect_history = fake_connect
        try:
            # A retry used to recurse while still holding _history_lock and
            # froze every later history request, and the refresh loop with it.
            response = await asyncio.wait_for(provider._request({"time": 1}), 1.0)
        finally:
            await provider.stop()
        return response, sockets

    response, sockets = asyncio.run(scenario())
    assert response["time"] == 1798530688
    assert len(sockets) == 2
    assert sockets[0].closed is True


def test_deriv_tick_stream_reconnects_when_socket_goes_idle(monkeypatch) -> None:
    instrument = get_instrument("ETH/USD")
    idle = _FakeDerivSocket([])
    live = _FakeDerivSocket(
        [
            json.dumps({"msg_type": "time", "time": 1798530688}),
            json.dumps(
                {
                    "tick": {"epoch": 1798530689, "quote": 1560.5},
                    "echo_req": {"ticks": "cryETHUSD"},
                }
            ),
        ]
    )
    opened = []
    sockets = [idle, live]

    class FakeConnect:
        async def __aenter__(self):
            socket = sockets[min(len(opened), len(sockets) - 1)]
            opened.append(socket)
            return socket

        async def __aexit__(self, *exc) -> bool:
            return False

    monkeypatch.setattr(
        "websockets.asyncio.client.connect", lambda *args, **kwargs: FakeConnect()
    )

    async def scenario():
        provider = DerivProvider()
        # Short idle timeout so the test does not wait for the real 90s window.
        provider.tick_idle_timeout = 0.05
        await provider.start()
        stream = provider.stream_ticks([instrument])
        try:
            tick = await asyncio.wait_for(anext(stream), timeout=2.0)
        finally:
            await stream.aclose()
            await provider.stop()
        return tick, provider

    tick, provider = asyncio.run(scenario())
    assert tick.symbol == "cryETHUSD"
    assert tick.quote == 1560.5
    assert len(opened) == 2
    assert provider.status.reconnects >= 1
    assert provider.status.stale is False


def test_twelve_data_coverage_is_explicit_and_unmapped_is_not_substituted() -> None:
    provider = TwelveDataProvider(api_key="test")
    assert provider.provider_symbol(get_instrument("EUR/USD")) == "EUR/USD"
    assert provider.provider_symbol(get_instrument("DE40")) == "DAX"
    assert INTERVALS[Timeframe.D1] == "1day"
    assert provider.status.feed_mode is FeedMode.DELAYED
    assert provider.supports_ticks() is False
    with pytest.raises(ProviderError):
        asyncio.run(provider.fetch_candles(get_instrument("EUR/USD"), Timeframe.M15))


def test_provider_factory_requires_a_key_for_twelve_data() -> None:
    settings = load_settings(
        {"POWERSIGNALS_PROVIDER": "twelvedata", "POWERSIGNALS_DATA_MODE": "auto"}
    )
    with pytest.raises(ProviderError):
        create_provider(settings)
    simulated = create_provider(
        load_settings({"POWERSIGNALS_DATA_MODE": "simulated"})
    )
    assert isinstance(simulated, SimulatedProvider)


def test_simulated_provider_is_labelled_and_deterministic() -> None:
    async def scenario():
        first = SimulatedProvider(seed=1979)
        second = SimulatedProvider(seed=1979)
        await first.start()
        await second.start()
        try:
            instrument = get_instrument("EUR/USD")
            one = await first.fetch_candles(instrument, Timeframe.M15, 40)
            two = await second.fetch_candles(instrument, Timeframe.M15, 40)
            assert first.status.feed_mode is FeedMode.SIMULATED
            assert len(one) == 40
            assert all(candle.is_closed and candle.volume is None for candle in one)
            assert [candle.close for candle in one] == [candle.close for candle in two]
            assert one[-1].close_time <= datetime.now(tz=UTC)
            assert first.status.stale is False
        finally:
            await first.stop()
            await second.stop()

    asyncio.run(scenario())


def test_simulated_provider_refuses_after_stop() -> None:
    async def scenario():
        provider = SimulatedProvider(seed=1)
        await provider.start()
        await provider.stop()
        with pytest.raises(ProviderError):
            await provider.fetch_candles(get_instrument("EUR/USD"), Timeframe.M1, 20)
        assert provider.status.state == "stopped"

    asyncio.run(scenario())
