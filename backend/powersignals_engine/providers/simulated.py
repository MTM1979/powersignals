"""Deterministic simulated provider for local development and tests.

The provider never masquerades as live data. Its status and every candle are
labelled simulated, and it generates closed candles only. It exists so the
engine, UI and lifecycle can be exercised without network access.
"""

from __future__ import annotations

import math
import random
import zlib
from collections.abc import AsyncIterator
from datetime import datetime, timezone

from ..instruments import INSTRUMENTS
from ..models import (
    Candle,
    FeedMode,
    Instrument,
    ProviderStatus,
    Tick,
    Timeframe,
    utc_now,
)
from .base import ProviderError

BASE_PRICES: dict[str, float] = {
    "EUR/USD": 1.0842,
    "GBP/USD": 1.2715,
    "USD/JPY": 155.42,
    "AUD/USD": 0.6618,
    "USD/CAD": 1.3624,
    "BTC/USD": 96420.0,
    "ETH/USD": 3412.5,
    "DE40": 18480.0,
    "UK100": 7612.0,
    "JP225": 39120.0,
    "US500": 5218.0,
    "US100": 18240.0,
    "US30": 39080.0,
    "XAU/USD": 2348.5,
    "XAG/USD": 30.42,
}

VOLATILITY_PER_SECOND: dict[str, float] = {
    "forex": 0.000035,
    "crypto": 0.00022,
    "indices-global": 0.00009,
    "indices-us": 0.00009,
    "gold-silver": 0.00012,
}


def _seed_for(symbol: str, timeframe: Timeframe, seed: int) -> int:
    return zlib.crc32(f"{symbol}:{timeframe.value}:{seed}".encode("utf-8"))


class SimulatedProvider:
    name = "simulated"

    def __init__(self, seed: int = 1979) -> None:
        self.seed = seed
        self.status = ProviderStatus(
            provider=self.name,
            state="idle",
            feed_mode=FeedMode.SIMULATED,
            note="Deterministic synthetic candles. Not market data and not a performance record.",
        )
        self._stopped = False

    async def start(self) -> None:
        self._stopped = False
        self.status.state = "ready"
        self.status.connected_at = utc_now()
        self.status.last_error = None

    async def stop(self) -> None:
        self._stopped = True
        self.status.state = "stopped"

    def supports_ticks(self) -> bool:
        return False

    async def active_symbols(self) -> list[dict[str, object]]:
        return [
            {
                "symbol": instrument.provider_symbol,
                "instrument": instrument.key,
                "simulated": True,
            }
            for instrument in INSTRUMENTS
        ]

    async def fetch_candles(
        self, instrument: Instrument, timeframe: Timeframe, count: int = 260
    ) -> list[Candle]:
        if self._stopped:
            raise ProviderError("The simulated provider is stopped.")
        count = max(20, min(5000, count))
        base = BASE_PRICES.get(instrument.key)
        if base is None:
            raise ProviderError(f"No simulated base price for {instrument.key}.")
        now = utc_now()
        size = timeframe.seconds
        last_start = int(now.timestamp()) // size * size - size
        rng = random.Random(_seed_for(instrument.key, timeframe, self.seed))
        scale = VOLATILITY_PER_SECOND[instrument.market.value] * math.sqrt(size)
        closes: list[float] = []
        price = base
        for _ in range(count * 2 + 50):
            drift = math.sin(len(closes) / 37.0) * scale * 0.35
            price *= 1.0 + rng.gauss(drift, scale)
            price = max(price, base * 0.35)
            closes.append(price)
        # Use the tail so the visible series ends at the latest closed bucket.
        closes = closes[-(count + 1):]
        candles: list[Candle] = []
        for offset in range(count):
            open_price = closes[offset]
            close_price = closes[offset + 1]
            spread = abs(close_price - open_price)
            wick = max(spread * rng.uniform(0.15, 0.95), base * scale * 0.08)
            high = max(open_price, close_price) + wick * rng.uniform(0.2, 1.0)
            low = min(open_price, close_price) - wick * rng.uniform(0.2, 1.0)
            start_epoch = last_start - (count - 1 - offset) * size
            start = datetime.fromtimestamp(start_epoch, tz=timezone.utc)
            candles.append(
                Candle(
                    symbol=instrument.key,
                    timeframe=timeframe,
                    open_time=start,
                    close_time=start + timeframe.delta,
                    open=round(open_price, instrument.precision),
                    high=round(high, instrument.precision),
                    low=round(low, instrument.precision),
                    close=round(close_price, instrument.precision),
                    volume=None,
                    tick_count=None,
                    source="simulated",
                    is_closed=True,
                )
            )
        self.status.last_message_at = utc_now()
        self.status.stale = False
        return candles

    async def stream_ticks(self, instruments: list[Instrument]) -> AsyncIterator[Tick]:
        if False:  # pragma: no cover - empty async iterator
            yield Tick(symbol="", epoch=utc_now(), quote=1.0)

    def status_payload(self) -> dict[str, object]:
        payload = self.status.to_dict()
        payload["stale"] = False if self.status.state == "ready" else True
        payload["ticksSupported"] = False
        return payload
