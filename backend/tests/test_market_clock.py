from __future__ import annotations

import asyncio
import time
from datetime import datetime, timedelta, timezone

from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import (
    Timeframe,
    market_clock_state,
    reset_market_clock,
    sync_market_clock,
    utc_now,
)
from powersignals_engine.providers.deriv import DerivProvider, parse_deriv_candles

UTC = timezone.utc


def test_server_sync_corrects_a_skewed_host_clock() -> None:
    host_now = datetime.now(tz=UTC)
    server_now = host_now - timedelta(days=1)

    sync_market_clock(
        server_now.timestamp(), source="test", sampled_at=host_now.timestamp()
    )

    assert abs((utc_now() - server_now).total_seconds()) <= 1.0
    state = market_clock_state()
    assert state["source"] == "test"
    assert state["samples"] == 1
    assert state["offsetSeconds"] >= 86_000


def test_in_progress_deriv_candle_stays_open_after_clock_sync() -> None:
    server_now = datetime(2026, 1, 1, 12, 0, 30, tzinfo=UTC)
    sync_market_clock(
        server_now.timestamp(), source="deriv-public", sampled_at=time.time()
    )
    instrument = get_instrument("EUR/USD")
    rows = [
        {
            "epoch": int(datetime(2026, 1, 1, 12, 0, tzinfo=UTC).timestamp()),
            "open": 1.1000,
            "high": 1.1005,
            "low": 1.0995,
            "close": 1.1002,
        }
    ]

    candles = parse_deriv_candles(instrument, Timeframe.M1, rows)

    assert len(candles) == 1
    assert candles[0].is_closed is False


def test_provider_staleness_uses_server_aligned_clock() -> None:
    host_now = datetime.now(tz=UTC)
    server_now = host_now - timedelta(days=1)
    sync_market_clock(
        server_now.timestamp(), source="test", sampled_at=host_now.timestamp()
    )
    provider = DerivProvider()

    provider.status.last_tick_at = utc_now()
    payload = provider.status_payload()
    assert payload["stale"] is False
    assert payload["clockSource"] == "test"
    assert payload["clockOffsetSeconds"] > 86_000
    assert payload["marketNow"] is not None

    provider.status.last_tick_at = utc_now() - timedelta(seconds=120)
    assert provider.status_payload()["stale"] is True


def test_deriv_sync_clock_records_provider_time(monkeypatch) -> None:
    provider = DerivProvider()

    async def fake_request(payload, *, retry=True):
        assert payload == {"time": 1}
        return {"time": 1_800_000_000, "msg_type": "time"}

    monkeypatch.setattr(provider, "_request", fake_request)

    asyncio.run(provider.sync_clock())

    state = market_clock_state()
    assert state["source"] == "deriv-public"
    assert state["samples"] == 1
    assert state["syncedAt"] is not None


def test_clock_reset_restores_host_time() -> None:
    sync_market_clock(1_800_000_000, source="test", sampled_at=1_800_000_000)
    assert market_clock_state()["source"] == "test"

    reset_market_clock()

    state = market_clock_state()
    assert state["source"] == "host"
    assert state["offsetSeconds"] == 0
    assert abs((utc_now() - datetime.now(tz=UTC)).total_seconds()) < 1.0
