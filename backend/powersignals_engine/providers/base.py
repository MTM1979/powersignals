"""Provider contracts."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Protocol

from ..models import Candle, Instrument, ProviderStatus, Tick, Timeframe


class ProviderError(RuntimeError):
    pass


class MarketDataProvider(Protocol):
    name: str
    status: ProviderStatus

    async def start(self) -> None: ...

    async def stop(self) -> None: ...

    async def fetch_candles(
        self, instrument: Instrument, timeframe: Timeframe, count: int
    ) -> list[Candle]: ...

    def stream_ticks(self, instruments: list[Instrument]) -> AsyncIterator[Tick]: ...

    async def active_symbols(self) -> list[dict[str, object]]: ...

    def supports_ticks(self) -> bool: ...
