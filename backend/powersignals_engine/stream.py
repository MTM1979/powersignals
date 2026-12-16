"""Bounded in-process event distribution for SSE and WebSocket clients.

The broker is deliberately small: one process, bounded replay, bounded queues and
per-client channel filters. A slow client is disconnected instead of allowing an
unbounded queue to grow; it can reconnect with ``Last-Event-ID`` and the engine
snapshot endpoint to recover.
"""

from __future__ import annotations

import asyncio
import json
from collections import deque
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Iterator

from .models import iso, utc_now

CHANNELS = ("signals", "market", "lifecycle", "engine", "notifications")


class BrokerLimitError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class StreamEvent:
    id: int
    channel: str
    type: str
    at: datetime
    data: dict[str, Any]

    def to_sse(self) -> str:
        body = json.dumps(self.data, separators=(",", ":"), default=str)
        return (
            f"id: {self.id}\n"
            f"event: {self.type}\n"
            f"data: {body}\n\n"
        )

    def to_ws(self) -> str:
        return json.dumps(
            {
                "id": self.id,
                "channel": self.channel,
                "type": self.type,
                "at": iso(self.at),
                "data": self.data,
            },
            separators=(",", ":"),
            default=str,
        )


@dataclass(slots=True)
class _Subscriber:
    channels: frozenset[str]
    queue: asyncio.Queue[StreamEvent | None]
    dropped: int = 0


_CLOSE = object()


class EventBroker:
    def __init__(
        self,
        *,
        replay_size: int = 500,
        queue_size: int = 100,
        max_clients: int = 50,
        dedupe_ttl: float = 300.0,
    ) -> None:
        self.replay_size = max(10, replay_size)
        self.queue_size = max(10, queue_size)
        self.max_clients = max(1, max_clients)
        self.dedupe_ttl = dedupe_ttl
        self._buffer: deque[StreamEvent] = deque(maxlen=self.replay_size)
        self._subscribers: dict[int, _Subscriber] = {}
        self._lock = asyncio.Lock()
        self._next_id = 1
        self._next_subscriber = 1
        self._dedupe: dict[str, tuple[float, int]] = {}
        self.published = 0
        self.dropped = 0

    @property
    def clients(self) -> int:
        return len(self._subscribers)

    async def publish(
        self,
        channel: str,
        event_type: str,
        data: dict[str, Any],
        *,
        dedupe_key: str | None = None,
    ) -> StreamEvent | None:
        if channel not in CHANNELS:
            raise ValueError(f"Unknown stream channel: {channel}")
        now = utc_now()
        async with self._lock:
            if dedupe_key is not None:
                current = self._dedupe.get(dedupe_key)
                if current is not None and now.timestamp() - current[0] < self.dedupe_ttl:
                    return None
                self._dedupe[dedupe_key] = (now.timestamp(), self._next_id)
                if len(self._dedupe) > 4096:
                    cutoff = now.timestamp() - self.dedupe_ttl
                    self._dedupe = {
                        key: value
                        for key, value in self._dedupe.items()
                        if value[0] >= cutoff
                    }
            event = StreamEvent(
                id=self._next_id,
                channel=channel,
                type=event_type,
                at=now,
                data=data,
            )
            self._next_id += 1
            self._buffer.append(event)
            self.published += 1
            stale: list[int] = []
            for subscriber_id, subscriber in self._subscribers.items():
                if channel not in subscriber.channels:
                    continue
                if subscriber.queue.full():
                    # Drop the oldest queued event and record a gap. The next
                    # delivered event tells the client to refetch its snapshot.
                    try:
                        subscriber.queue.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                    subscriber.dropped += 1
                    self.dropped += 1
                    stale.append(subscriber_id)
                subscriber.queue.put_nowait(event)
            for subscriber_id in stale:
                subscriber = self._subscribers.get(subscriber_id)
                if subscriber is not None:
                    subscriber.dropped = max(1, subscriber.dropped)
            return event

    async def subscribe(
        self, channels: list[str] | tuple[str, ...], last_event_id: int | None = None
    ) -> tuple[int, _Subscriber, list[StreamEvent], int | None]:
        parsed = tuple(dict.fromkeys(channel for channel in channels if channel in CHANNELS))
        if not parsed:
            parsed = ("signals", "engine")
        async with self._lock:
            if len(self._subscribers) >= self.max_clients:
                raise BrokerLimitError(
                    f"The stream already has {self.max_clients} clients. Retry later."
                )
            subscriber_id = self._next_subscriber
            self._next_subscriber += 1
            subscriber = _Subscriber(
                channels=frozenset(parsed),
                queue=asyncio.Queue(maxsize=self.queue_size),
            )
            replay: list[StreamEvent] = []
            gap_from: int | None = None
            if last_event_id is not None:
                if self._buffer and last_event_id < self._buffer[0].id - 1:
                    gap_from = self._buffer[0].id - 1
                replay = [
                    event
                    for event in self._buffer
                    if event.id > last_event_id and event.channel in subscriber.channels
                ]
            self._subscribers[subscriber_id] = subscriber
            return subscriber_id, subscriber, replay, gap_from

    async def unsubscribe(self, subscriber_id: int) -> None:
        async with self._lock:
            self._subscribers.pop(subscriber_id, None)

    async def stream(
        self,
        channels: list[str] | tuple[str, ...],
        last_event_id: int | None = None,
        *,
        heartbeat_seconds: float = 15.0,
    ) -> "asyncio.AsyncIterator[StreamEvent | None]":
        subscriber_id, subscriber, replay, gap_from = await self.subscribe(
            channels, last_event_id
        )
        try:
            if gap_from is not None:
                yield StreamEvent(
                    id=gap_from,
                    channel="engine",
                    type="stream.gap",
                    at=utc_now(),
                    data={
                        "from": gap_from,
                        "message": "Some events are older than the replay buffer. Refetch the snapshot.",
                    },
                )
            for event in replay:
                yield event
            while True:
                try:
                    event = await asyncio.wait_for(
                        subscriber.queue.get(), timeout=heartbeat_seconds
                    )
                except asyncio.TimeoutError:
                    yield None
                    continue
                if event is None:
                    return
                if subscriber.dropped:
                    dropped = subscriber.dropped
                    subscriber.dropped = 0
                    yield StreamEvent(
                        id=event.id - 1 if event.id > 1 else 0,
                        channel="engine",
                        type="stream.gap",
                        at=utc_now(),
                        data={
                            "dropped": dropped,
                            "message": "This client fell behind. Refetch the snapshot.",
                        },
                    )
                yield event
        finally:
            await self.unsubscribe(subscriber_id)

    async def close(self) -> None:
        async with self._lock:
            for subscriber in self._subscribers.values():
                while not subscriber.queue.full():
                    try:
                        subscriber.queue.put_nowait(None)
                    except asyncio.QueueFull:
                        break
            self._subscribers.clear()

    def stats(self) -> dict[str, Any]:
        return {
            "clients": self.clients,
            "maxClients": self.max_clients,
            "published": self.published,
            "dropped": self.dropped,
            "replaySize": len(self._buffer),
            "lastEventId": self._buffer[-1].id if self._buffer else 0,
        }
