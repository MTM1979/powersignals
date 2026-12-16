"""Optional Twelve Data REST adapter.

This adapter implements historical candles only. It never claims live market
data or WebSocket ticks: the account plan's entitlement and delay are not
verified by the engine. Every candle is therefore labelled ``delayed`` through
the provider status and the signal feed mode.

Coverage mapping is explicit. A symbol that is not mapped is reported as
unsupported instead of being replaced with a similar-looking instrument.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import datetime, timezone

import httpx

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

INTERVALS: dict[Timeframe, str] = {
    Timeframe.M1: "1min",
    Timeframe.M5: "5min",
    Timeframe.M15: "15min",
    Timeframe.M30: "30min",
    Timeframe.H1: "1h",
    Timeframe.H4: "4h",
    Timeframe.D1: "1day",
}

# Twelve Data symbol names are not interchangeable with Deriv symbols. Only the
# mappings below are sent. Index mappings are unverified until a keyed account
# confirms the entitlement; they are labelled as such in coverage notes.
SYMBOLS: dict[str, str] = {
    "EUR/USD": "EUR/USD",
    "GBP/USD": "GBP/USD",
    "USD/JPY": "USD/JPY",
    "AUD/USD": "AUD/USD",
    "USD/CAD": "USD/CAD",
    "BTC/USD": "BTC/USD",
    "ETH/USD": "ETH/USD",
    "XAU/USD": "XAU/USD",
    "XAG/USD": "XAG/USD",
    "US500": "SPX",
    "US100": "NDX",
    "US30": "DJI",
    "DE40": "DAX",
    "UK100": "FTSE",
    "JP225": "N225",
}

VOLUME_MARKETS = {"crypto", "indices-global", "indices-us"}


class TwelveDataProvider:
    name = "twelvedata"

    def __init__(
        self,
        *,
        api_key: str,
        base_url: str = "https://api.twelvedata.com",
        timeout: float = 25.0,
    ) -> None:
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.status = ProviderStatus(
            provider=self.name,
            state="idle",
            feed_mode=FeedMode.DELAYED,
            note=(
                "Historical REST candles only. Live WebSocket data and the plan's "
                "delay entitlement are not verified, so every signal is labelled delayed."
            ),
        )
        self._client: httpx.AsyncClient | None = None
        self._stopped = False

    async def start(self) -> None:
        self._stopped = False
        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            timeout=self.timeout,
            headers={"Accept": "application/json"},
        )
        self.status.state = "ready"
        self.status.connected_at = utc_now()
        self.status.note = (
            "Twelve Data REST history configured. Live ticks are unsupported and "
            "the plan delay is unverified; signals are labelled delayed."
        )

    async def stop(self) -> None:
        self._stopped = True
        if self._client is not None:
            await self._client.aclose()
            self._client = None
        self.status.state = "stopped"

    def supports_ticks(self) -> bool:
        return False

    def provider_symbol(self, instrument: Instrument) -> str | None:
        return SYMBOLS.get(instrument.key)

    async def active_symbols(self) -> list[dict[str, object]]:
        return [
            {
                "symbol": symbol,
                "instrument": instrument.key,
                "verified": False,
                "note": "Configured mapping; account entitlement is not verified.",
            }
            for instrument in INSTRUMENTS
            if (symbol := self.provider_symbol(instrument)) is not None
        ]

    async def fetch_candles(
        self, instrument: Instrument, timeframe: Timeframe, count: int = 260
    ) -> list[Candle]:
        symbol = self.provider_symbol(instrument)
        if symbol is None:
            raise ProviderError(
                f"Twelve Data has no configured mapping for {instrument.key}; "
                "no substitute symbol is used."
            )
        if self._client is None:
            raise ProviderError("The Twelve Data provider has not been started.")
        try:
            response = await self._client.get(
                "/time_series",
                params={
                    "symbol": symbol,
                    "interval": INTERVALS[timeframe],
                    "outputsize": max(1, min(5000, count)),
                    "timezone": "UTC",
                    "apikey": self.api_key,
                    "format": "JSON",
                },
            )
        except httpx.HTTPError as exc:
            self.status.last_error = str(exc)
            raise ProviderError(f"Twelve Data request failed: {exc}") from exc
        self.status.last_message_at = utc_now()
        if response.status_code != 200:
            self.status.last_error = f"HTTP {response.status_code}"
            raise ProviderError(f"Twelve Data returned HTTP {response.status_code}.")
        payload = response.json()
        if payload.get("status") == "error" or payload.get("code"):
            message = str(payload.get("message") or "Twelve Data returned an error.")
            self.status.last_error = message
            raise ProviderError(message)
        values = payload.get("values")
        if not isinstance(values, list) or not values:
            raise ProviderError("Twelve Data returned no candle values.")

        now = utc_now()
        candles: list[Candle] = []
        for row in values:
            if not isinstance(row, dict):
                continue
            try:
                start = _parse_time(str(row["datetime"]))
                close = start + timeframe.delta
                volume = None
                if instrument.market.value in VOLUME_MARKETS and row.get("volume") not in (None, ""):
                    volume = float(row["volume"])
                candle = Candle(
                    symbol=instrument.key,
                    timeframe=timeframe,
                    open_time=start,
                    close_time=close,
                    open=float(row["open"]),
                    high=float(row["high"]),
                    low=float(row["low"]),
                    close=float(row["close"]),
                    volume=volume,
                    source="twelvedata-rest",
                    is_closed=close <= now,
                )
            except (KeyError, TypeError, ValueError):
                continue
            candles.append(candle)
        if not candles:
            raise ProviderError("Twelve Data returned no usable candles.")
        candles.sort(key=lambda candle: candle.open_time)
        return candles

    async def stream_ticks(self, instruments: list[Instrument]) -> AsyncIterator[Tick]:
        # Keep the method an async generator so the interface is uniform while
        # never claiming unverified streaming support.
        if False:  # pragma: no cover - intentional empty async iterator
            yield Tick(symbol="", epoch=utc_now(), quote=1.0)
        raise ProviderError("Twelve Data streaming is not implemented or verified.")

    def status_payload(self) -> dict[str, object]:
        payload = self.status.to_dict()
        payload["stale"] = self.status.last_message_at is None
        payload["ticksSupported"] = False
        return payload


def _parse_time(value: str) -> datetime:
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    parsed = datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)
