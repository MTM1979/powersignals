"""Domain models shared by the Powersignals quantitative engine.

The frontend contract is intentionally unchanged for legacy demo signals. Engine
signals add optional quantitative fields, carry a three-target risk plan and
always expose whether they are live, delayed, simulated or historical.
"""

from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Any

UTC = timezone.utc


class _MarketClock:
    """UTC clock corrected to the market-data provider's server time.

    Host clocks drift and may be wrong by hours. Deriv timestamps are server
    epochs, so comparing them with an unadjusted host clock can mark an
    in-progress candle as closed and a fresh tick as stale. The offset is
    learned from the provider's ``time`` response; ``utc_now`` then returns
    server-aligned UTC for market, signal and lifecycle timestamps.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._offset_seconds = 0.0
        self._synced_at: datetime | None = None
        self._source = "host"
        self._samples = 0

    def now(self) -> datetime:
        with self._lock:
            offset = self._offset_seconds
        return datetime.fromtimestamp(time.time() - offset, tz=UTC)

    def sync(
        self,
        server_epoch: float,
        *,
        source: str,
        sampled_at: float | None = None,
    ) -> None:
        sampled = time.time() if sampled_at is None else float(sampled_at)
        server_epoch = float(server_epoch)
        if not math.isfinite(server_epoch):
            raise ValueError("Market clock epoch must be finite.")
        # Deriv's ``time`` value has whole-second precision. Use the midpoint
        # of that second to avoid a systematic half-second bias.
        observed_server = server_epoch + 0.5
        offset = sampled - observed_server
        with self._lock:
            self._offset_seconds = offset
            self._synced_at = datetime.fromtimestamp(observed_server, tz=UTC)
            self._source = source
            self._samples += 1

    def reset(self) -> None:
        with self._lock:
            self._offset_seconds = 0.0
            self._synced_at = None
            self._source = "host"
            self._samples = 0

    def state(self) -> dict[str, Any]:
        with self._lock:
            offset = self._offset_seconds
            synced_at = self._synced_at
            source = self._source
            samples = self._samples
        now = datetime.fromtimestamp(time.time() - offset, tz=UTC)
        return {
            "offsetSeconds": round(offset, 3),
            "syncedAt": synced_at,
            "source": source,
            "samples": samples,
            "marketNow": now,
        }


_MARKET_CLOCK = _MarketClock()


def utc_now() -> datetime:
    return _MARKET_CLOCK.now()


def sync_market_clock(
    server_epoch: float,
    *,
    source: str = "provider",
    sampled_at: float | None = None,
) -> None:
    _MARKET_CLOCK.sync(server_epoch, source=source, sampled_at=sampled_at)


def market_clock_state() -> dict[str, Any]:
    return _MARKET_CLOCK.state()


def reset_market_clock() -> None:
    _MARKET_CLOCK.reset()


def ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return ensure_utc(value).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_iso(value: str) -> datetime:
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    return ensure_utc(datetime.fromisoformat(text))


def finite(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


class Timeframe(str, Enum):
    M1 = "1m"
    M5 = "5m"
    M15 = "15m"
    M30 = "30m"
    H1 = "1h"
    H4 = "4h"
    D1 = "1d"

    @property
    def seconds(self) -> int:
        return {
            Timeframe.M1: 60,
            Timeframe.M5: 300,
            Timeframe.M15: 900,
            Timeframe.M30: 1800,
            Timeframe.H1: 3600,
            Timeframe.H4: 14400,
            Timeframe.D1: 86400,
        }[self]

    @property
    def delta(self) -> timedelta:
        return timedelta(seconds=self.seconds)

    @classmethod
    def parse(cls, value: str) -> "Timeframe":
        try:
            return cls(value)
        except ValueError as exc:
            raise ValueError(f"Unsupported timeframe: {value}") from exc


class Market(str, Enum):
    FOREX = "forex"
    CRYPTO = "crypto"
    INDICES_GLOBAL = "indices-global"
    INDICES_US = "indices-us"
    GOLD_SILVER = "gold-silver"

    @property
    def label(self) -> str:
        return {
            Market.FOREX: "Forex",
            Market.CRYPTO: "Crypto",
            Market.INDICES_GLOBAL: "Global indices",
            Market.INDICES_US: "US indices",
            Market.GOLD_SILVER: "Gold & silver",
        }[self]

    @classmethod
    def parse(cls, value: str) -> "Market":
        try:
            return cls(value)
        except ValueError as exc:
            raise ValueError(f"Unknown market: {value}") from exc


class Direction(str, Enum):
    BUY = "BUY"
    SELL = "SELL"

    @property
    def sign(self) -> int:
        return 1 if self is Direction.BUY else -1


class FeedMode(str, Enum):
    LIVE = "live"
    DELAYED = "delayed"
    SIMULATED = "simulated"
    HISTORICAL = "historical"

    @property
    def ui_mode(self) -> str:
        return self.value

    @property
    def label(self) -> str:
        return {
            FeedMode.LIVE: "Live",
            FeedMode.DELAYED: "Delayed",
            FeedMode.SIMULATED: "Simulated",
            FeedMode.HISTORICAL: "Historical",
        }[self]


class CandleState(str, Enum):
    INTRABAR = "intrabar"
    CANDLE_CONFIRMED = "candle_confirmed"
    HIGHER_TIMEFRAME_CONFIRMED = "higher_timeframe_confirmed"

    @property
    def label(self) -> str:
        return {
            CandleState.INTRABAR: "Intrabar",
            CandleState.CANDLE_CONFIRMED: "Candle confirmed",
            CandleState.HIGHER_TIMEFRAME_CONFIRMED: "Higher-timeframe confirmed",
        }[self]


class LifecycleState(str, Enum):
    NEW = "NEW"
    VALIDATING = "VALIDATING"
    ACTIVE = "ACTIVE"
    TARGET_1_HIT = "TARGET_1_HIT"
    TARGET_2_HIT = "TARGET_2_HIT"
    TARGET_3_HIT = "TARGET_3_HIT"
    STOP_LOSS_HIT = "STOP_LOSS_HIT"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"

    @property
    def terminal(self) -> bool:
        return self in {
            LifecycleState.TARGET_3_HIT,
            LifecycleState.STOP_LOSS_HIT,
            LifecycleState.EXPIRED,
            LifecycleState.CANCELLED,
        }

    @property
    def active(self) -> bool:
        return not self.terminal

    @property
    def ui_status(self) -> str:
        return {
            LifecycleState.NEW: "active",
            LifecycleState.VALIDATING: "active",
            LifecycleState.ACTIVE: "active",
            LifecycleState.TARGET_1_HIT: "tp1",
            LifecycleState.TARGET_2_HIT: "tp2",
            LifecycleState.TARGET_3_HIT: "tp3",
            LifecycleState.STOP_LOSS_HIT: "sl",
            LifecycleState.EXPIRED: "expired",
            LifecycleState.CANCELLED: "cancelled",
        }[self]


class ConfidenceBand(str, Enum):
    VERY_STRONG = "very_strong"
    STRONG = "strong"
    MODERATE = "moderate"
    NO_TRADE = "no_trade"

    @property
    def label(self) -> str:
        return {
            ConfidenceBand.VERY_STRONG: "Very strong",
            ConfidenceBand.STRONG: "Strong",
            ConfidenceBand.MODERATE: "Moderate",
            ConfidenceBand.NO_TRADE: "No trade",
        }[self]


@dataclass(frozen=True, slots=True)
class Candle:
    symbol: str
    timeframe: Timeframe
    open_time: datetime
    close_time: datetime
    open: float
    high: float
    low: float
    close: float
    volume: float | None = None
    tick_count: int | None = None
    source: str = "unknown"
    is_closed: bool = True

    def __post_init__(self) -> None:
        object.__setattr__(self, "open_time", ensure_utc(self.open_time))
        object.__setattr__(self, "close_time", ensure_utc(self.close_time))
        values = (self.open, self.high, self.low, self.close)
        if not all(finite(value) and float(value) > 0 for value in values):
            raise ValueError("Candle prices must be finite and positive.")
        if self.high < max(self.open, self.close, self.low):
            raise ValueError("Candle high is inconsistent.")
        if self.low > min(self.open, self.close, self.high):
            raise ValueError("Candle low is inconsistent.")
        expected = self.open_time + self.timeframe.delta
        if abs((self.close_time - expected).total_seconds()) > 1:
            raise ValueError("Candle close time does not match its timeframe.")
        if self.volume is not None and (not finite(self.volume) or self.volume < 0):
            raise ValueError("Candle volume must be a non-negative number.")
        if self.tick_count is not None and self.tick_count < 0:
            raise ValueError("Candle tick count must not be negative.")

    @classmethod
    def from_epoch(
        cls,
        *,
        symbol: str,
        timeframe: Timeframe,
        epoch: int | float,
        open: float,
        high: float,
        low: float,
        close: float,
        volume: float | None = None,
        tick_count: int | None = None,
        source: str = "unknown",
        is_closed: bool = True,
    ) -> "Candle":
        open_time = datetime.fromtimestamp(float(epoch), tz=UTC)
        open_time = open_time.replace(second=0, microsecond=0)
        return cls(
            symbol=symbol,
            timeframe=timeframe,
            open_time=open_time,
            close_time=open_time + timeframe.delta,
            open=float(open),
            high=float(high),
            low=float(low),
            close=float(close),
            volume=volume,
            tick_count=tick_count,
            source=source,
            is_closed=is_closed,
        )

    @property
    def key(self) -> tuple[str, str, int]:
        return (self.symbol, self.timeframe.value, int(self.open_time.timestamp() * 1000))

    def to_dict(self) -> dict[str, Any]:
        return {
            "symbol": self.symbol,
            "timeframe": self.timeframe.value,
            "openTime": iso(self.open_time),
            "closeTime": iso(self.close_time),
            "open": self.open,
            "high": self.high,
            "low": self.low,
            "close": self.close,
            "volume": self.volume,
            "tickCount": self.tick_count,
            "volumeAvailable": self.volume is not None,
            "source": self.source,
            "isClosed": self.is_closed,
        }


@dataclass(frozen=True, slots=True)
class Tick:
    symbol: str
    epoch: datetime
    quote: float
    source: str = "unknown"

    def __post_init__(self) -> None:
        object.__setattr__(self, "epoch", ensure_utc(self.epoch))
        if not finite(self.quote) or self.quote <= 0:
            raise ValueError("Tick quote must be finite and positive.")

    @property
    def key(self) -> tuple[str, int, float]:
        return (self.symbol, int(self.epoch.timestamp() * 1000), self.quote)


@dataclass(frozen=True, slots=True)
class Instrument:
    key: str
    market: Market
    provider: str
    provider_symbol: str
    display_name: str
    kind: str
    precision: int
    tick_size: float
    pip_size: float
    contract_note: str
    sessions: tuple[str, ...]
    coverage_note: str
    enabled: bool = True

    @property
    def pip_digits(self) -> int:
        return max(0, -int(math.floor(math.log10(self.pip_size))))

    def to_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "market": self.market.value,
            "marketLabel": self.market.label,
            "provider": self.provider,
            "providerSymbol": self.provider_symbol,
            "displayName": self.display_name,
            "kind": self.kind,
            "precision": self.precision,
            "tickSize": self.tick_size,
            "pipSize": self.pip_size,
            "contractNote": self.contract_note,
            "coverageNote": self.coverage_note,
            "sessions": list(self.sessions),
            "volumeAvailable": False,
            "volumeNote": "The public Deriv candle feed does not supply traded volume; volume indicators are unavailable.",
            "enabled": self.enabled,
        }


@dataclass(slots=True)
class ProviderStatus:
    provider: str
    state: str = "disconnected"
    feed_mode: FeedMode = FeedMode.SIMULATED
    connected_at: datetime | None = None
    last_message_at: datetime | None = None
    last_tick_at: datetime | None = None
    last_error: str | None = None
    reconnects: int = 0
    stale: bool = True
    note: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "provider": self.provider,
            "state": self.state,
            "feedMode": self.feed_mode.value,
            "feedLabel": self.feed_mode.label,
            "connectedAt": iso(self.connected_at),
            "lastMessageAt": iso(self.last_message_at),
            "lastTickAt": iso(self.last_tick_at),
            "lastError": self.last_error,
            "reconnects": self.reconnects,
            "stale": self.stale,
            "note": self.note,
        }


@dataclass(frozen=True, slots=True)
class RiskPlan:
    entry: float
    stop_loss: float
    targets: tuple[float, float, float]
    stop_distance: float
    atr: float
    spread_cost: float
    risk_reward: float
    precision: int
    tick_size: float
    valid: bool
    reasons: tuple[str, ...] = ()
    cost_note: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "entry": self.entry,
            "stopLoss": self.stop_loss,
            "takeProfits": list(self.targets),
            "stopDistance": self.stop_distance,
            "atr": self.atr,
            "spreadCost": self.spread_cost,
            "riskReward": self.risk_reward,
            "precision": self.precision,
            "tickSize": self.tick_size,
            "valid": self.valid,
            "reasons": list(self.reasons),
            "costNote": self.cost_note,
        }


@dataclass(frozen=True, slots=True)
class ScoreComponent:
    key: str
    label: str
    weight: float
    score: float
    group: str
    note: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "label": self.label,
            "weight": self.weight,
            "score": round(self.score, 4),
            "weighted": round(self.score * self.weight, 4),
            "group": self.group,
            "note": self.note,
        }


@dataclass(frozen=True, slots=True)
class ScoreResult:
    direction: Direction
    confidence: int
    band: ConfidenceBand
    components: tuple[ScoreComponent, ...]
    conflicts: tuple[str, ...] = ()
    correlation_penalty: int = 0
    explanation: str = ""

    @property
    def publishable(self) -> bool:
        return self.band is not ConfidenceBand.NO_TRADE

    def to_dict(self) -> dict[str, Any]:
        return {
            "direction": self.direction.value,
            "confidence": self.confidence,
            "band": self.band.value,
            "bandLabel": self.band.label,
            "publishable": self.publishable,
            "components": [component.to_dict() for component in self.components],
            "conflicts": list(self.conflicts),
            "correlationPenalty": self.correlation_penalty,
            "explanation": self.explanation,
            "disclaimer": "Confidence is a deterministic setup score, not a win probability.",
        }


@dataclass(frozen=True, slots=True)
class StrategyDecision:
    strategy: str
    label: str
    direction: Direction
    setup_score: float
    note: str
    evidence: tuple[str, ...]
    components: dict[str, float]
    overrides: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class CandidateSignal:
    instrument: Instrument
    strategy: str
    strategy_label: str
    direction: Direction
    timeframe: Timeframe
    entry: float
    risk: RiskPlan
    score: ScoreResult
    session: str
    published_at: datetime
    published_candle_at: datetime
    data_at: datetime
    candle_state: CandleState
    note: str
    evidence: tuple[str, ...]
    mode: FeedMode
    stale: bool = False
    overrides: tuple[str, ...] = ()


@dataclass(slots=True)
class Signal:
    id: str
    instrument_key: str
    market: Market
    symbol: str
    direction: Direction
    timeframe: Timeframe
    strategy: str
    strategy_label: str
    entry: float
    stop_loss: float
    targets: tuple[float, float, float]
    precision: int
    confidence: int
    confidence_band: ConfidenceBand
    lifecycle_state: LifecycleState
    mode: FeedMode
    source: str
    session: str
    note: str
    published_at: datetime
    published_candle_at: datetime
    data_at: datetime
    expires_at: datetime | None
    risk_reward: float
    spread_cost: float
    atr: float
    candle_state: CandleState
    stale: bool
    score: ScoreResult
    evidence: tuple[str, ...]
    overrides: tuple[str, ...] = ()
    events: list["LifecycleEvent"] = field(default_factory=list)
    updated_at: datetime | None = None

    @property
    def active(self) -> bool:
        return self.lifecycle_state.active

    @property
    def ui_status(self) -> str:
        return self.lifecycle_state.ui_status

    def to_frontend(self) -> dict[str, Any]:
        """Return the canonical frontend contract plus optional engine detail."""

        return {
            "id": self.id,
            "market": self.market.value,
            "symbol": self.symbol,
            "direction": self.direction.value,
            "timeframe": self.timeframe.value,
            "entry": self.entry,
            "stopLoss": self.stop_loss,
            "takeProfits": list(self.targets),
            "precision": self.precision,
            "status": self.ui_status,
            "publishedAt": iso(self.published_at),
            "riskReward": self.risk_reward,
            "mode": self.mode.ui_mode,
            "source": self.source,
            "session": self.session,
            "note": self.note,
            "engine": {
                "strategy": self.strategy,
                "strategyLabel": self.strategy_label,
                "confidence": self.confidence,
                "confidenceBand": self.confidence_band.value,
                "confidenceLabel": self.confidence_band.label,
                "lifecycleState": self.lifecycle_state.value,
                "candleState": self.candle_state.value,
                "candleStateLabel": self.candle_state.label,
                "feedMode": self.mode.value,
                "feedLabel": self.mode.label,
                "dataAt": iso(self.data_at),
                "publishedCandleAt": iso(self.published_candle_at),
                "expiresAt": iso(self.expires_at),
                "updatedAt": iso(self.updated_at or self.published_at),
                "stale": self.stale,
                "atr": self.atr,
                "spreadCost": self.spread_cost,
                "instrumentKey": self.instrument_key,
                "evidence": list(self.evidence),
                "overrides": list(self.overrides),
                "score": self.score.to_dict(),
                "events": [event.to_dict() for event in self.events],
            },
        }

    def to_summary(self) -> dict[str, Any]:
        payload = self.to_frontend()
        engine = payload.pop("engine")
        payload["engine"] = {
            key: engine[key]
            for key in (
                "strategy",
                "strategyLabel",
                "confidence",
                "confidenceBand",
                "confidenceLabel",
                "lifecycleState",
                "candleState",
                "candleStateLabel",
                "feedMode",
                "feedLabel",
                "dataAt",
                "updatedAt",
                "stale",
            )
        }
        return payload


@dataclass(frozen=True, slots=True)
class LifecycleEvent:
    signal_id: str
    from_state: LifecycleState | None
    to_state: LifecycleState
    event_at: datetime
    price: float | None
    reason: str
    candle_time: datetime | None = None
    sequence: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "signalId": self.signal_id,
            "from": self.from_state.value if self.from_state else None,
            "to": self.to_state.value,
            "at": iso(self.event_at),
            "price": self.price,
            "reason": self.reason,
            "candleTime": iso(self.candle_time),
            "sequence": self.sequence,
        }


@dataclass(frozen=True, slots=True)
class TradeResult:
    direction: Direction
    entry_at: datetime
    exit_at: datetime
    entry: float
    exit: float
    r_multiple: float
    bars_held: int
    outcome: str
    ambiguous: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "direction": self.direction.value,
            "entryAt": iso(self.entry_at),
            "exitAt": iso(self.exit_at),
            "entry": self.entry,
            "exit": self.exit,
            "rMultiple": round(self.r_multiple, 4),
            "barsHeld": self.bars_held,
            "outcome": self.outcome,
            "ambiguous": self.ambiguous,
        }
