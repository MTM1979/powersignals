"""Durable notification decisions.

Every notification is keyed by signal and lifecycle state. SQLite's primary key
is the final idempotency guard, so an engine restart cannot re-send the same
notification. Notifications remain in-app only: no email, chat or broker
integration is attempted.
"""

from __future__ import annotations

import json
from typing import Any

from .models import ConfidenceBand, LifecycleState, Signal, iso, utc_now
from .storage import Repository
from .stream import EventBroker


class NotificationService:
    def __init__(self, repository: Repository, broker: EventBroker) -> None:
        self.repository = repository
        self.broker = broker
        self.skipped = 0

    async def signal_created(self, signal: Signal) -> bool:
        if signal.confidence < 75 or signal.confidence_band not in {
            ConfidenceBand.STRONG,
            ConfidenceBand.VERY_STRONG,
        }:
            self.skipped += 1
            return False
        return await self._emit(
            key=f"signal:{signal.id}:created",
            kind="new_signal",
            signal=signal,
            title=f"{signal.symbol} {signal.direction} {signal.confidence} {signal.confidence_band.label.lower()} signal",
            body=(
                f"{signal.strategy_label} on {signal.timeframe.value}; entry "
                f"{signal.entry} stop {signal.stop_loss}."
            ),
        )

    async def lifecycle(self, signal: Signal, state: LifecycleState, reason: str) -> bool:
        kind = {
            LifecycleState.ACTIVE: "entry",
            LifecycleState.TARGET_1_HIT: "target_1",
            LifecycleState.TARGET_2_HIT: "target_2",
            LifecycleState.TARGET_3_HIT: "target_3",
            LifecycleState.STOP_LOSS_HIT: "stop_loss",
            LifecycleState.CANCELLED: "cancelled",
            LifecycleState.EXPIRED: "expired",
        }.get(state)
        if kind is None:
            return False
        return await self._emit(
            key=f"signal:{signal.id}:{state.value}",
            kind=kind,
            signal=signal,
            title=f"{signal.symbol} {state.value.replace('_', ' ').lower()}",
            body=reason,
        )

    async def data_interruption(self, provider: str, detail: str) -> bool:
        return await self._emit(
            key=f"provider:{provider}:interruption:{utc_now():%Y%m%d%H}",
            kind="data_interruption",
            signal=None,
            title=f"{provider} market data interruption",
            body=detail,
        )

    async def _emit(
        self,
        *,
        key: str,
        kind: str,
        signal: Signal | None,
        title: str,
        body: str,
    ) -> bool:
        payload = {
            "key": key,
            "kind": kind,
            "title": title,
            "body": body,
            "at": iso(utc_now()),
            "signalId": signal.id if signal else None,
            "symbol": signal.symbol if signal else None,
            "market": signal.market.value if signal else None,
            "mode": signal.mode.value if signal else None,
        }
        inserted = self.repository.record_notification(
            key=key,
            kind=kind,
            signal_id=signal.id if signal else None,
            payload=payload,
        )
        if not inserted:
            self.skipped += 1
            return False
        await self.broker.publish(
            "notifications", "notification", payload, dedupe_key=f"notification:{key}"
        )
        return True
