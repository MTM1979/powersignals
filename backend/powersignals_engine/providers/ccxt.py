"""Public ccxt crypto market-data adapter.

Adds an optional exchange-sourced OHLCV feed for the crypto instruments only.
No API key, account scope or order endpoint is used, and an unmapped
instrument is rejected instead of being substituted with a similar ticker.

``ccxt`` is imported lazily so the keyless Deriv and simulated paths keep
working even when the optional dependency is absent. Exchange health is
reported per fetch: the first exchange to return usable candles becomes the
preferred source until it fails.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable, Sequence
from datetime import datetime, timedelta, timezone
from typing import Any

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

TIMEFRAMES: dict[Timeframe, str] = {
    Timeframe.M1: "1m",
    Timeframe.M5: "5m",
    Timeframe.M15: "15m",
    Timeframe.M30: "30m",
    Timeframe.H1: "1h",
    Timeframe.H4: "4h",
    Timeframe.D1: "1d",
}

DEFAULT_SYMBOLS: dict[str, str] = {
    "BTC/USD": "BTC/USDT",
    "ETH/USD": "ETH/USDT",
}

DEFAULT_EXCHANGES: tuple[str, ...] = ("binance", "bybit", "okx")
MAX_PAGE_LIMIT = 1000
MAX_COUNT = 5000
CANDLE_CLOSE_GRACE_SECONDS = 0.5
TICK_POLL_SECONDS = 2.0
MAX_SEEN_TRADES = 5000

ExchangeFactory = Callable[[str], Any]


class CcxtProvider:
    name = "ccxt"

    def __init__(
        self,
        exchanges: Sequence[str] = DEFAULT_EXCHANGES,
        *,
        timeout_ms: int = 15000,
        symbols: dict[str, str] | None = None,
        exchange_factory: ExchangeFactory | None = None,
        tick_poll_seconds: float = TICK_POLL_SECONDS,
    ) -> None:
        cleaned = tuple(
            dict.fromkeys(
                str(name).strip().lower() for name in exchanges if str(name).strip()
            )
        )
        if not cleaned:
            raise ValueError("At least one ccxt exchange is required.")
        self.exchanges = cleaned
        self.timeout_ms = max(1000, int(timeout_ms))
        self.symbols = dict(DEFAULT_SYMBOLS if symbols is None else symbols)
        self._exchange_factory = exchange_factory
        self.tick_poll_seconds = max(0.05, float(tick_poll_seconds))
        self._clients: dict[str, Any] = {}
        self._preferred: str | None = None
        self._stopped = False
        self.status = ProviderStatus(
            provider=self.name,
            state="idle",
            feed_mode=FeedMode.LIVE,
            note=(
                "Public ccxt exchange OHLCV for mapped crypto symbols; "
                "no API key, account scope or order endpoint."
            ),
        )

    # ------------------------------------------------------------------ lifecycle
    async def start(self) -> None:
        self._stopped = False
        if self._exchange_factory is None:
            # Fail early when the optional dependency is missing instead of
            # waiting for the first refresh cycle to surface the error.
            self._import_ccxt()
        self.status.state = "ready"
        self.status.note = (
            "Public ccxt exchange OHLCV and polled public trades for mapped "
            "crypto symbols; no API key, account scope or order endpoint."
        )

    async def stop(self) -> None:
        self._stopped = True
        for client in list(self._clients.values()):
            closer = getattr(client, "close", None)
            if closer is None:
                continue
            try:
                result = closer()
                if asyncio.iscoroutine(result):
                    await result
            except Exception:
                pass
        self._clients.clear()
        self.status.state = "stopped"

    def _import_ccxt(self) -> Any:
        try:
            import ccxt.async_support as async_ccxt  # type: ignore[import-not-found]
        except ImportError as exc:  # pragma: no cover - exercised without the extra
            raise ProviderError(
                "ccxt is not installed; install backend/requirements.txt or keep "
                "the Deriv provider."
            ) from exc
        return async_ccxt

    def _client_for(self, name: str) -> Any:
        existing = self._clients.get(name)
        if existing is not None:
            return existing
        if self._exchange_factory is not None:
            client = self._exchange_factory(name)
        else:
            async_ccxt = self._import_ccxt()
            exchange_class = getattr(async_ccxt, name, None)
            if exchange_class is None:
                raise ProviderError(f"Unknown ccxt exchange: {name}")
            client = exchange_class(
                {"enableRateLimit": True, "timeout": self.timeout_ms}
            )
        self._clients[name] = client
        return client

    def provider_symbol(self, instrument: Instrument) -> str | None:
        return self.symbols.get(instrument.key)

    def supports_ticks(self) -> bool:
        return True

    def status_payload(self) -> dict[str, object]:
        payload = self.status.to_dict()
        payload["exchanges"] = list(self.exchanges)
        payload["preferredExchange"] = self._preferred
        return payload

    async def active_symbols(self) -> list[dict[str, object]]:
        return [
            {
                "symbol": symbol,
                "instrument": key,
                "verified": self._exchange_factory is not None
                or self._preferred is not None,
                "note": "Configured public exchange mapping; no order scope.",
            }
            for key, symbol in sorted(self.symbols.items())
        ]

    # -------------------------------------------------------------------- candles
    async def fetch_candles(
        self, instrument: Instrument, timeframe: Timeframe, count: int = 260
    ) -> list[Candle]:
        if self._stopped:
            raise ProviderError("The ccxt provider has been stopped.")
        symbol = self.provider_symbol(instrument)
        if symbol is None:
            raise ProviderError(
                f"ccxt has no configured mapping for {instrument.key}; "
                "no substitute symbol is used."
            )
        interval = TIMEFRAMES.get(timeframe)
        if interval is None:
            raise ProviderError(f"ccxt does not support timeframe {timeframe.value}.")
        target = max(1, min(MAX_COUNT, int(count)))
        order = self._exchange_order()
        errors: list[str] = []
        for name in order:
            try:
                rows = await self._fetch_rows(name, symbol, timeframe, target)
                candles = parse_ccxt_rows(
                    instrument,
                    timeframe,
                    rows,
                    source=f"ccxt:{name}",
                )
                if not candles:
                    raise ProviderError("no usable candles returned")
            except Exception as exc:
                errors.append(f"{name}: {type(exc).__name__}: {str(exc)[:160]}")
                continue
            self._preferred = name
            self.status.state = "connected"
            self.status.connected_at = self.status.connected_at or utc_now()
            self.status.last_message_at = utc_now()
            self.status.last_error = None
            self.status.stale = False
            return candles
        message = "ccxt fetch failed on every exchange: " + "; ".join(errors)
        self.status.state = "error"
        self.status.last_error = message[:400]
        raise ProviderError(message[:400])

    def _exchange_order(self) -> list[str]:
        if self._preferred is None or self._preferred not in self.exchanges:
            return list(self.exchanges)
        return [self._preferred] + [
            name for name in self.exchanges if name != self._preferred
        ]

    async def _fetch_rows(
        self,
        name: str,
        symbol: str,
        timeframe: Timeframe,
        count: int,
    ) -> list[Sequence[Any]]:
        client = self._client_for(name)
        interval = TIMEFRAMES[timeframe]
        step_ms = timeframe.seconds * 1000
        rows_by_time: dict[int, Sequence[Any]] = {}
        page = min(MAX_PAGE_LIMIT, count)
        batch = await self._call_fetch(client, name, symbol, interval, None, page)
        self._merge_rows(rows_by_time, batch)
        guard = 0
        while rows_by_time and len(rows_by_time) < count and guard < 20:
            guard += 1
            earliest = min(rows_by_time)
            missing = count - len(rows_by_time)
            page = min(MAX_PAGE_LIMIT, missing)
            since = earliest - page * step_ms
            batch = await self._call_fetch(client, name, symbol, interval, since, page)
            before = len(rows_by_time)
            self._merge_rows(rows_by_time, batch)
            if len(rows_by_time) == before:
                # No new older timestamps: stop instead of spinning on an
                # exchange that ignores ``since`` or has no deeper history.
                break
        ordered = [rows_by_time[key] for key in sorted(rows_by_time)]
        return ordered[-count:]

    async def _call_fetch(
        self,
        client: Any,
        name: str,
        symbol: str,
        interval: str,
        since: int | None,
        limit: int,
    ) -> Sequence[Sequence[Any]]:
        try:
            fetch = client.fetch_ohlcv
            if since is None:
                batch = await fetch(symbol, interval, limit=limit)
            else:
                batch = await fetch(symbol, interval, since=since, limit=limit)
        except Exception as exc:
            raise ProviderError(
                f"fetch_ohlcv failed on {name}: {type(exc).__name__}: {str(exc)[:160]}"
            ) from exc
        if not isinstance(batch, (list, tuple)):
            raise ProviderError(f"fetch_ohlcv on {name} returned {type(batch).__name__}")
        return batch

    @staticmethod
    def _merge_rows(
        store: dict[int, Sequence[Any]], rows: Sequence[Sequence[Any]]
    ) -> None:
        for row in rows:
            stamp = _row_timestamp(row)
            if stamp is not None:
                store[stamp] = row

    # ---------------------------------------------------------------------- ticks
    async def stream_ticks(self, instruments: list[Instrument]) -> AsyncIterator[Tick]:
        mapped = [
            instrument
            for instrument in instruments
            if self.provider_symbol(instrument) is not None
        ]
        seen: dict[str, set[object]] = {}
        while not self._stopped:
            for instrument in mapped:
                if self._stopped:
                    break
                symbol = self.provider_symbol(instrument)
                if symbol is None:
                    continue
                name = self._preferred or self.exchanges[0]
                client = self._client_for(name)
                fetch_trades = getattr(client, "fetch_trades", None)
                if fetch_trades is None:
                    await asyncio.sleep(self.tick_poll_seconds)
                    continue
                try:
                    trades = await fetch_trades(symbol, limit=50)
                except Exception as exc:
                    self.status.last_error = (
                        f"{name} fetch_trades failed: {type(exc).__name__}: {str(exc)[:160]}"
                    )
                    continue
                instrument_seen = seen.setdefault(instrument.key, set())
                for trade in trades or []:
                    if not isinstance(trade, dict):
                        continue
                    timestamp = trade.get("timestamp")
                    price = trade.get("price")
                    if timestamp is None or price is None:
                        continue
                    try:
                        epoch = datetime.fromtimestamp(
                            float(timestamp) / 1000.0, tz=timezone.utc
                        )
                        quote = float(price)
                    except (TypeError, ValueError, OverflowError, OSError):
                        continue
                    trade_id = trade.get("id")
                    key: object = (
                        ("id", str(trade_id))
                        if trade_id is not None
                        else ("ts", timestamp, quote)
                    )
                    if key in instrument_seen:
                        continue
                    if len(instrument_seen) >= MAX_SEEN_TRADES:
                        instrument_seen.clear()
                    instrument_seen.add(key)
                    tick = Tick(
                        symbol=instrument.key,
                        epoch=epoch,
                        quote=quote,
                        source=f"ccxt:{name}",
                    )
                    self.status.last_tick_at = tick.epoch
                    self.status.last_message_at = utc_now()
                    self.status.stale = False
                    yield tick
            await asyncio.sleep(self.tick_poll_seconds)


def _row_timestamp(row: Any) -> int | None:
    if not isinstance(row, (list, tuple)) or not row:
        return None
    try:
        value = float(row[0])
    except (TypeError, ValueError):
        return None
    if value != value or value <= 0:  # NaN or non-positive
        return None
    return int(value)


def parse_ccxt_rows(
    instrument: Instrument,
    timeframe: Timeframe,
    rows: Sequence[Sequence[Any]],
    *,
    source: str,
    now: datetime | None = None,
) -> list[Candle]:
    at = now or utc_now()
    closed_before = at - timedelta(seconds=CANDLE_CLOSE_GRACE_SECONDS)
    candles: list[Candle] = []
    for row in rows:
        if not isinstance(row, (list, tuple)) or len(row) < 5:
            continue
        try:
            epoch = float(row[0]) / 1000.0
            open_price = float(row[1])
            high = float(row[2])
            low = float(row[3])
            close = float(row[4])
            volume: float | None = None
            if len(row) > 5 and row[5] is not None:
                volume = float(row[5])
            if volume is not None and (volume < 0 or volume != volume):
                volume = None
            candle = Candle.from_epoch(
                symbol=instrument.key,
                timeframe=timeframe,
                epoch=epoch,
                open=open_price,
                high=high,
                low=low,
                close=close,
                volume=volume,
                source=source,
                is_closed=False,
            )
        except (TypeError, ValueError, OverflowError, OSError):
            continue
        if candle.close_time <= closed_before:
            candle = Candle(
                symbol=candle.symbol,
                timeframe=candle.timeframe,
                open_time=candle.open_time,
                close_time=candle.close_time,
                open=candle.open,
                high=candle.high,
                low=candle.low,
                close=candle.close,
                volume=candle.volume,
                tick_count=candle.tick_count,
                source=candle.source,
                is_closed=True,
            )
        candles.append(candle)
    candles.sort(key=lambda item: item.open_time)
    return candles
