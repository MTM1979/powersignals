"""Keyless Deriv public market-data provider.

The public gateway was verified from this repository with parallel
``ticks_history`` candle requests for forex, crypto, metals and OTC indices.
The adapter treats the feed as market data only. It never authenticates, reads
an account, places a contract or persists a credential.
"""

from __future__ import annotations

import asyncio
import json
import random
import time
from collections.abc import AsyncIterator
from datetime import datetime, timedelta, timezone
from typing import Any

from ..models import (
    Candle,
    FeedMode,
    Instrument,
    ProviderStatus,
    Tick,
    Timeframe,
    iso,
    market_clock_state,
    sync_market_clock,
    utc_now,
)
from .base import ProviderError

DERIV_PUBLIC_URL = "wss://api.derivws.com/trading/v1/options/ws/public"
CLOCK_RESYNC_SECONDS = 60.0
CANDLE_CLOSE_GRACE_SECONDS = 0.5
# Subscribed instruments include 24/7 crypto, so a silent socket is dead even
# when FX or OTC markets are closed. This bounds how long a half-open socket
# left behind by sleep or a network change can block the tick stream.
TICK_IDLE_TIMEOUT_SECONDS = 90.0


class DerivProvider:
    name = "deriv"

    def __init__(self, url: str = DERIV_PUBLIC_URL, timeout: float = 25.0) -> None:
        self.url = url
        self.timeout = timeout
        self.status = ProviderStatus(
            provider=self.name,
            state="idle",
            feed_mode=FeedMode.LIVE,
            note="Deriv public market-data gateway; no account or order scope.",
        )
        self._history_socket: Any = None
        self._history_lock = asyncio.Lock()
        self._tick_socket: Any = None
        self._stopped = False
        self._request_id = 0
        self._stream_task: asyncio.Task[None] | None = None
        self.tick_idle_timeout = TICK_IDLE_TIMEOUT_SECONDS

    async def start(self) -> None:
        self._stopped = False
        self.status.state = "ready"
        self.status.note = (
            "Deriv public market-data gateway. Candle history and tick subscriptions "
            "require no API key; account trading is never attempted."
        )

    async def stop(self) -> None:
        self._stopped = True
        if self._history_socket is not None:
            await self._history_socket.close()
            self._history_socket = None
        if self._tick_socket is not None:
            await self._tick_socket.close()
            self._tick_socket = None
        if self._stream_task is not None:
            self._stream_task.cancel()
            self._stream_task = None
        self.status.state = "stopped"

    async def _connect_history(self) -> None:
        from websockets.asyncio.client import connect

        self._history_socket = await asyncio.wait_for(
            connect(self.url, ping_interval=20, ping_timeout=20, max_size=2**22),
            timeout=self.timeout,
        )
        self.status.connected_at = utc_now()
        self.status.last_message_at = self.status.connected_at
        self.status.state = "connected"
        self.status.last_error = None

    def _record_server_time(
        self, payload: dict[str, Any], *, sampled_at: float | None = None
    ) -> None:
        epoch = payload.get("time")
        if isinstance(epoch, bool) or not isinstance(epoch, (int, float)):
            return
        try:
            sync_market_clock(
                float(epoch), source="deriv-public", sampled_at=sampled_at
            )
        except ValueError:
            return
        now = utc_now()
        self.status.last_message_at = now
        if self.status.connected_at is not None and self.status.connected_at > now:
            self.status.connected_at = now

    async def sync_clock(self) -> None:
        """Anchor the engine clock to Deriv's server time.

        Deriv candles and ticks are stamped with server epochs. The host clock
        is not trusted for closure or staleness decisions because a skewed
        host clock would mark an in-progress candle as closed.
        """

        sent_at = time.time()
        response = await self._request({"time": 1})
        received_at = time.time()
        # The server stamped its response somewhere between send and receive.
        # Using the midpoint removes half the round-trip as a systematic bias.
        self._record_server_time(
            response, sampled_at=(sent_at + received_at) / 2.0
        )

    async def _close_history_socket(self) -> None:
        socket = self._history_socket
        self._history_socket = None
        if socket is not None:
            try:
                await socket.close()
            except Exception:
                pass

    async def _exchange(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self._history_socket is None:
            await self._connect_history()
        self._request_id += 1
        request_id = self._request_id
        message = {**payload, "req_id": request_id}
        await self._history_socket.send(json.dumps(message))
        deadline = asyncio.get_running_loop().time() + self.timeout
        while True:
            remaining = deadline - asyncio.get_running_loop().time()
            if remaining <= 0:
                raise TimeoutError("Deriv response timed out.")
            raw = await asyncio.wait_for(self._history_socket.recv(), timeout=remaining)
            self.status.last_message_at = utc_now()
            try:
                response = json.loads(raw)
            except (TypeError, json.JSONDecodeError):
                continue
            if response.get("req_id") not in (None, request_id):
                continue
            if response.get("error"):
                raise ProviderError(
                    str(response["error"].get("message") or "Deriv returned an error.")
                )
            if response.get("req_id") == request_id:
                return response

    async def _request(self, payload: dict[str, Any], *, retry: bool = True) -> dict[str, Any]:
        # Each attempt takes the lock on its own. Retrying recursively inside
        # the lock deadlocked on asyncio.Lock and froze every history fetch
        # (and therefore the refresh loop) for the life of the process.
        attempts = 2 if retry else 1
        last_error: Exception | None = None
        for attempt in range(attempts):
            async with self._history_lock:
                if self._stopped:
                    raise ProviderError("The provider is stopping.")
                try:
                    return await self._exchange(payload)
                except Exception as exc:
                    last_error = exc
                    self.status.last_error = str(exc)
                    await self._close_history_socket()
            if self._stopped or attempt + 1 >= attempts:
                break
        raise ProviderError(f"Deriv request failed: {last_error}") from last_error

    async def fetch_candles(
        self, instrument: Instrument, timeframe: Timeframe, count: int = 260
    ) -> list[Candle]:
        clock = market_clock_state()
        synced_at = clock.get("syncedAt")
        if (
            not isinstance(synced_at, datetime)
            or (utc_now() - synced_at).total_seconds() > CLOCK_RESYNC_SECONDS
        ):
            await self.sync_clock()
        response = await self._request(
            {
                "ticks_history": instrument.provider_symbol,
                "adjust_start_time": 1,
                "count": max(1, min(5000, count)),
                "end": "latest",
                "style": "candles",
                "granularity": timeframe.seconds,
            }
        )
        rows = response.get("candles")
        if not isinstance(rows, list):
            raise ProviderError("Deriv history response did not contain candles.")
        candles = parse_deriv_candles(
            instrument,
            timeframe,
            [row for row in rows if isinstance(row, dict)],
        )
        if not candles:
            raise ProviderError("Deriv returned no usable candles.")
        return candles

    async def active_symbols(self) -> list[dict[str, object]]:
        response = await self._request({"active_symbols": "brief"})
        rows = response.get("active_symbols")
        if not isinstance(rows, list):
            return []
        return [row for row in rows if isinstance(row, dict)]

    def supports_ticks(self) -> bool:
        return True

    async def stream_ticks(self, instruments: list[Instrument]) -> AsyncIterator[Tick]:
        """Reconnect and resubscribe forever until the caller stops iterating."""

        from websockets.asyncio.client import connect

        delay = 1.0
        while not self._stopped:
            try:
                async with connect(self.url, ping_interval=20, ping_timeout=20, max_size=2**22) as socket:
                    self._tick_socket = socket
                    self.status.state = "streaming"
                    self.status.connected_at = utc_now()
                    self._request_id += 1
                    time_request_id = self._request_id
                    time_sent_at = time.time()
                    await socket.send(
                        json.dumps({"time": 1, "req_id": time_request_id})
                    )
                    for instrument in instruments:
                        self._request_id += 1
                        await socket.send(
                            json.dumps(
                                {
                                    "ticks": instrument.provider_symbol,
                                    "subscribe": 1,
                                    "req_id": self._request_id,
                                }
                            )
                        )
                    self.status.last_error = None
                    while True:
                        try:
                            raw = await asyncio.wait_for(
                                socket.recv(), timeout=self.tick_idle_timeout
                            )
                        except asyncio.TimeoutError as exc:
                            raise ProviderError(
                                "No Deriv stream message received for "
                                f"{self.tick_idle_timeout:.0f}s; reconnecting."
                            ) from exc
                        self.status.last_message_at = utc_now()
                        delay = 1.0
                        try:
                            payload = json.loads(raw)
                        except (TypeError, json.JSONDecodeError):
                            continue
                        if payload.get("msg_type") == "time" or (
                            payload.get("req_id") == time_request_id
                            and "time" in payload
                        ):
                            self._record_server_time(
                                payload,
                                sampled_at=(time_sent_at + time.time()) / 2.0,
                            )
                            continue
                        if payload.get("error"):
                            self.status.last_error = str(
                                payload["error"].get("message") or "Deriv subscription error."
                            )
                            continue
                        tick = payload.get("tick")
                        if not isinstance(tick, dict):
                            continue
                        symbol = str(payload.get("echo_req", {}).get("ticks") or tick.get("symbol") or "")
                        if not symbol:
                            continue
                        try:
                            parsed = Tick(
                                symbol=symbol,
                                epoch=datetime.fromtimestamp(float(tick["epoch"]), tz=timezone.utc),
                                quote=float(tick["quote"]),
                                source="deriv-public",
                            )
                        except (KeyError, TypeError, ValueError):
                            continue
                        self.status.last_tick_at = parsed.epoch
                        self.status.stale = False
                        yield parsed
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                if self._stopped:
                    break
                self.status.state = "reconnecting"
                self.status.last_error = str(exc)
                self.status.reconnects += 1
                self._tick_socket = None
                await asyncio.sleep(delay * random.uniform(0.8, 1.2))
                delay = min(30.0, delay * 1.8)
            finally:
                self._tick_socket = None
        self.status.state = "stopped"

    def status_payload(self) -> dict[str, object]:
        payload = self.status.to_dict()
        payload["stale"] = (
            self.status.last_tick_at is None
            or (utc_now() - self.status.last_tick_at).total_seconds() > 90
        )
        clock = market_clock_state()
        payload["clockOffsetSeconds"] = clock["offsetSeconds"]
        payload["clockSource"] = clock["source"]
        payload["clockSyncedAt"] = iso(clock["syncedAt"])
        payload["marketNow"] = iso(clock["marketNow"])
        return payload


def parse_deriv_candles(
    instrument: Instrument,
    timeframe: Timeframe,
    rows: list[dict[str, Any]],
    now: datetime | None = None,
) -> list[Candle]:
    at = now or utc_now()
    closed_before = at - timedelta(seconds=CANDLE_CLOSE_GRACE_SECONDS)
    candles = []
    for row in rows:
        try:
            candle = Candle.from_epoch(
                symbol=instrument.key,
                timeframe=timeframe,
                epoch=float(row["epoch"]),
                open=float(row["open"]),
                high=float(row["high"]),
                low=float(row["low"]),
                close=float(row["close"]),
                source="deriv-public",
                is_closed=False,
            )
        except (KeyError, TypeError, ValueError):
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
