"""SQLite persistence.

Market candles live in their own table and are never mixed with signal state.
Signal transitions are append-only rows in ``signal_events``. The schema is
portable to PostgreSQL later, but SQLite keeps the local Windows setup small and
dependency-free.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from .models import (
    Candle,
    CandleState,
    ConfidenceBand,
    Direction,
    FeedMode,
    LifecycleEvent,
    LifecycleState,
    Market,
    ScoreComponent,
    ScoreResult,
    Signal,
    Timeframe,
    iso,
    parse_iso,
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS candles (
    symbol TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    open_time INTEGER NOT NULL,
    close_time INTEGER NOT NULL,
    open REAL NOT NULL,
    high REAL NOT NULL,
    low REAL NOT NULL,
    close REAL NOT NULL,
    volume REAL,
    tick_count INTEGER,
    source TEXT NOT NULL,
    is_closed INTEGER NOT NULL,
    received_at TEXT NOT NULL,
    PRIMARY KEY (symbol, timeframe, open_time)
);
CREATE INDEX IF NOT EXISTS idx_candles_lookup ON candles(symbol, timeframe, open_time DESC);
CREATE INDEX IF NOT EXISTS idx_candles_time ON candles(open_time);

CREATE TABLE IF NOT EXISTS signals (
    id TEXT PRIMARY KEY,
    instrument_key TEXT NOT NULL,
    market TEXT NOT NULL,
    symbol TEXT NOT NULL,
    direction TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    strategy TEXT NOT NULL,
    strategy_label TEXT NOT NULL,
    entry REAL NOT NULL,
    stop_loss REAL NOT NULL,
    tp1 REAL NOT NULL,
    tp2 REAL NOT NULL,
    tp3 REAL NOT NULL,
    precision INTEGER NOT NULL,
    confidence INTEGER NOT NULL,
    confidence_band TEXT NOT NULL,
    lifecycle_state TEXT NOT NULL,
    mode TEXT NOT NULL,
    source TEXT NOT NULL,
    session TEXT NOT NULL,
    note TEXT NOT NULL,
    published_at TEXT NOT NULL,
    published_candle_at TEXT NOT NULL,
    data_at TEXT NOT NULL,
    expires_at TEXT,
    risk_reward REAL NOT NULL,
    spread_cost REAL NOT NULL,
    atr REAL NOT NULL,
    candle_state TEXT NOT NULL,
    stale INTEGER NOT NULL,
    score_json TEXT NOT NULL,
    evidence_json TEXT NOT NULL,
    overrides_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_signals_market_created ON signals(market, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_signals_symbol ON signals(symbol, lifecycle_state);
CREATE INDEX IF NOT EXISTS idx_signals_strategy_tf ON signals(strategy, timeframe);
CREATE INDEX IF NOT EXISTS idx_signals_state ON signals(lifecycle_state);
CREATE INDEX IF NOT EXISTS idx_signals_created ON signals(created_at DESC);

CREATE TABLE IF NOT EXISTS signal_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    signal_id TEXT NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
    from_state TEXT,
    to_state TEXT NOT NULL,
    event_at TEXT NOT NULL,
    price REAL,
    reason TEXT NOT NULL,
    candle_time TEXT,
    sequence INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    UNIQUE(signal_id, to_state, event_at, sequence)
);
CREATE INDEX IF NOT EXISTS idx_signal_events_signal ON signal_events(signal_id, event_at);
CREATE INDEX IF NOT EXISTS idx_signal_events_time ON signal_events(event_at);

CREATE TABLE IF NOT EXISTS signal_outcomes (
    signal_id TEXT PRIMARY KEY REFERENCES signals(id) ON DELETE CASCADE,
    final_state TEXT NOT NULL,
    r_multiple REAL,
    resolved_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outcomes_final ON signal_outcomes(final_state, resolved_at);

CREATE TABLE IF NOT EXISTS notifications (
    key TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    signal_id TEXT,
    created_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_signal ON notifications(signal_id);

CREATE TABLE IF NOT EXISTS backtests (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    request_json TEXT NOT NULL,
    result_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_backtests_created ON backtests(created_at DESC);
"""


class Repository:
    def __init__(self, path: Path | str) -> None:
        self.path = Path(path) if str(path) != ":memory:" else Path(":memory:")
        self._lock = threading.RLock()
        self._connection: sqlite3.Connection | None = None

    def initialize(self) -> None:
        if str(self.path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = self._connect()
        with self._lock:
            connection.executescript(SCHEMA)
            connection.commit()

    def _connect(self) -> sqlite3.Connection:
        if self._connection is not None:
            return self._connection
        target = ":memory:" if str(self.path) == ":memory:" else str(self.path)
        connection = sqlite3.connect(target, timeout=15, check_same_thread=False)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 15000")
        if target != ":memory:":
            connection.execute("PRAGMA journal_mode = WAL")
        self._connection = connection
        return connection

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        connection = self._connect()
        with self._lock:
            try:
                yield connection
                connection.commit()
            except Exception:
                connection.rollback()
                raise

    def close(self) -> None:
        with self._lock:
            if self._connection is not None:
                self._connection.close()
                self._connection = None

    # ------------------------------------------------------------------ candles
    def upsert_candles(self, candles: list[Candle]) -> int:
        if not candles:
            return 0
        received_at = iso(datetime.now(timezone.utc))
        rows = [
            (
                candle.symbol,
                candle.timeframe.value,
                int(candle.open_time.timestamp() * 1000),
                int(candle.close_time.timestamp() * 1000),
                candle.open,
                candle.high,
                candle.low,
                candle.close,
                candle.volume,
                candle.tick_count,
                candle.source,
                1 if candle.is_closed else 0,
                received_at,
            )
            for candle in candles
        ]
        with self.transaction() as connection:
            connection.executemany(
                """
                INSERT INTO candles (
                    symbol, timeframe, open_time, close_time, open, high, low, close,
                    volume, tick_count, source, is_closed, received_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(symbol, timeframe, open_time) DO UPDATE SET
                    close_time = excluded.close_time,
                    open = excluded.open,
                    high = excluded.high,
                    low = excluded.low,
                    close = excluded.close,
                    volume = excluded.volume,
                    tick_count = excluded.tick_count,
                    source = excluded.source,
                    is_closed = excluded.is_closed,
                    received_at = excluded.received_at
                """,
                rows,
            )
        return len(rows)

    def get_candles(self, symbol: str, timeframe: Timeframe, limit: int = 300) -> list[Candle]:
        with self._lock:
            rows = self._connect().execute(
                """
                SELECT * FROM candles
                WHERE symbol = ? AND timeframe = ?
                ORDER BY open_time DESC
                LIMIT ?
                """,
                (symbol, timeframe.value, limit),
            ).fetchall()
        return [_row_to_candle(row) for row in reversed(rows)]

    def latest_candle(self, symbol: str, timeframe: Timeframe, closed_only: bool = True) -> Candle | None:
        query = "SELECT * FROM candles WHERE symbol = ? AND timeframe = ?"
        params: list[Any] = [symbol, timeframe.value]
        if closed_only:
            query += " AND is_closed = 1"
        query += " ORDER BY open_time DESC LIMIT 1"
        with self._lock:
            row = self._connect().execute(query, params).fetchone()
        return _row_to_candle(row) if row else None

    def candle_count(self) -> int:
        with self._lock:
            row = self._connect().execute("SELECT COUNT(*) AS count FROM candles").fetchone()
        return int(row["count"]) if row else 0

    # ----------------------------------------------------------------- signals
    def save_signal(self, signal: Signal, events: list[LifecycleEvent] | None = None) -> None:
        values = _signal_values(signal)
        with self.transaction() as connection:
            connection.execute(
                """
                INSERT INTO signals (
                    id, instrument_key, market, symbol, direction, timeframe, strategy,
                    strategy_label, entry, stop_loss, tp1, tp2, tp3, precision, confidence,
                    confidence_band, lifecycle_state, mode, source, session, note,
                    published_at, published_candle_at, data_at, expires_at, risk_reward,
                    spread_cost, atr, candle_state, stale, score_json, evidence_json,
                    overrides_json, created_at, updated_at
                ) VALUES (
                    :id, :instrument_key, :market, :symbol, :direction, :timeframe, :strategy,
                    :strategy_label, :entry, :stop_loss, :tp1, :tp2, :tp3, :precision, :confidence,
                    :confidence_band, :lifecycle_state, :mode, :source, :session, :note,
                    :published_at, :published_candle_at, :data_at, :expires_at, :risk_reward,
                    :spread_cost, :atr, :candle_state, :stale, :score_json, :evidence_json,
                    :overrides_json, :created_at, :updated_at
                )
                ON CONFLICT(id) DO UPDATE SET
                    lifecycle_state = excluded.lifecycle_state,
                    updated_at = excluded.updated_at
                """,
                values,
            )
            if events:
                self._insert_events(connection, events)
            if signal.lifecycle_state.terminal:
                connection.execute(
                    """
                    INSERT INTO signal_outcomes (signal_id, final_state, r_multiple, resolved_at, payload_json)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(signal_id) DO UPDATE SET
                        final_state = excluded.final_state,
                        r_multiple = excluded.r_multiple,
                        resolved_at = excluded.resolved_at,
                        payload_json = excluded.payload_json
                    """,
                    (
                        signal.id,
                        signal.lifecycle_state.value,
                        _r_multiple(signal),
                        iso(signal.updated_at or signal.published_at),
                        json.dumps({"state": signal.lifecycle_state.value}),
                    ),
                )

    def _insert_events(self, connection: sqlite3.Connection, events: list[LifecycleEvent]) -> None:
        connection.executemany(
            """
            INSERT OR IGNORE INTO signal_events (
                signal_id, from_state, to_state, event_at, price, reason, candle_time,
                sequence, payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    event.signal_id,
                    event.from_state.value if event.from_state else None,
                    event.to_state.value,
                    iso(event.event_at),
                    event.price,
                    event.reason,
                    iso(event.candle_time),
                    event.sequence,
                    json.dumps(event.to_dict(), default=str),
                )
                for event in events
            ],
        )

    def append_events(self, signal: Signal, events: list[LifecycleEvent]) -> None:
        if not events:
            return
        with self.transaction() as connection:
            connection.execute(
                "UPDATE signals SET lifecycle_state = ?, updated_at = ? WHERE id = ?",
                (signal.lifecycle_state.value, iso(signal.updated_at or events[-1].event_at), signal.id),
            )
            self._insert_events(connection, events)
            if signal.lifecycle_state.terminal:
                connection.execute(
                    """
                    INSERT INTO signal_outcomes (signal_id, final_state, r_multiple, resolved_at, payload_json)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(signal_id) DO UPDATE SET
                        final_state = excluded.final_state,
                        r_multiple = excluded.r_multiple,
                        resolved_at = excluded.resolved_at,
                        payload_json = excluded.payload_json
                    """,
                    (
                        signal.id,
                        signal.lifecycle_state.value,
                        _r_multiple(signal),
                        iso(events[-1].event_at),
                        json.dumps({"state": signal.lifecycle_state.value}),
                    ),
                )

    def get_signal(self, signal_id: str, *, with_events: bool = True) -> Signal | None:
        with self._lock:
            row = self._connect().execute(
                "SELECT * FROM signals WHERE id = ?", (signal_id,)
            ).fetchone()
            if row is None:
                return None
            signal = _row_to_signal(row)
            if with_events:
                signal.events = self._events_for(self._connect(), signal_id)
        return signal

    def _events_for(self, connection: sqlite3.Connection, signal_id: str) -> list[LifecycleEvent]:
        rows = connection.execute(
            "SELECT * FROM signal_events WHERE signal_id = ? ORDER BY id ASC", (signal_id,)
        ).fetchall()
        return [_row_to_event(row) for row in rows]

    def list_signals(
        self,
        *,
        market: Market | None = None,
        symbol: str | None = None,
        limit: int = 200,
        active_only: bool = False,
        with_events: bool = False,
    ) -> list[Signal]:
        clauses: list[str] = []
        params: list[Any] = []
        if market is not None:
            clauses.append("market = ?")
            params.append(market.value)
        if symbol is not None:
            clauses.append("symbol = ?")
            params.append(symbol)
        if active_only:
            clauses.append("lifecycle_state IN ('NEW','VALIDATING','ACTIVE','TARGET_1_HIT','TARGET_2_HIT')")
        where = " WHERE " + " AND ".join(clauses) if clauses else ""
        params.append(max(1, min(1000, limit)))
        with self._lock:
            connection = self._connect()
            rows = connection.execute(
                f"SELECT * FROM signals{where} ORDER BY published_at DESC LIMIT ?",  # noqa: S608 - fixed fragments only
                params,
            ).fetchall()
            signals = []
            for row in rows:
                signal = _row_to_signal(row)
                if with_events:
                    signal.events = self._events_for(connection, signal.id)
                signals.append(signal)
        return signals

    def active_signals(self, symbol: str | None = None) -> list[Signal]:
        query = (
            "SELECT * FROM signals WHERE lifecycle_state IN "
            "('NEW','VALIDATING','ACTIVE','TARGET_1_HIT','TARGET_2_HIT')"
        )
        params: list[Any] = []
        if symbol:
            query += " AND symbol = ?"
            params.append(symbol)
        query += " ORDER BY published_at ASC"
        with self._lock:
            connection = self._connect()
            rows = connection.execute(query, params).fetchall()
            signals = []
            for row in rows:
                signal = _row_to_signal(row)
                signal.events = self._events_for(connection, signal.id)
                signals.append(signal)
        return signals

    def has_conflicting_active(self, symbol: str, direction: Direction) -> bool:
        with self._lock:
            row = self._connect().execute(
                """
                SELECT 1 FROM signals
                WHERE symbol = ? AND direction != ?
                  AND lifecycle_state IN ('NEW','VALIDATING','ACTIVE','TARGET_1_HIT','TARGET_2_HIT')
                LIMIT 1
                """,
                (symbol, direction.value),
            ).fetchone()
        return row is not None

    def has_active(self, symbol: str) -> bool:
        with self._lock:
            row = self._connect().execute(
                """
                SELECT 1 FROM signals
                WHERE symbol = ? AND lifecycle_state IN ('NEW','VALIDATING','ACTIVE','TARGET_1_HIT','TARGET_2_HIT')
                LIMIT 1
                """,
                (symbol,),
            ).fetchone()
        return row is not None

    def signal_exists(self, signal_id: str) -> bool:
        with self._lock:
            row = self._connect().execute(
                "SELECT 1 FROM signals WHERE id = ? LIMIT 1", (signal_id,)
            ).fetchone()
        return row is not None

    def count_signals(self, market: Market | None = None) -> int:
        query = "SELECT COUNT(*) AS count FROM signals"
        params: list[Any] = []
        if market is not None:
            query += " WHERE market = ?"
            params.append(market.value)
        with self._lock:
            row = self._connect().execute(query, params).fetchone()
        return int(row["count"]) if row else 0

    # ----------------------------------------------------------- notifications
    def record_notification(
        self, *, key: str, kind: str, signal_id: str | None, payload: dict[str, Any]
    ) -> bool:
        with self.transaction() as connection:
            cursor = connection.execute(
                """
                INSERT OR IGNORE INTO notifications (key, kind, signal_id, created_at, payload_json)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    key,
                    kind,
                    signal_id,
                    iso(datetime.now(timezone.utc)),
                    json.dumps(payload, default=str),
                ),
            )
            return cursor.rowcount > 0

    def list_notifications(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._connect().execute(
                "SELECT * FROM notifications ORDER BY created_at DESC LIMIT ?",
                (max(1, min(500, limit)),),
            ).fetchall()
        return [
            {
                "key": row["key"],
                "kind": row["kind"],
                "signalId": row["signal_id"],
                "createdAt": row["created_at"],
                **json.loads(row["payload_json"]),
            }
            for row in rows
        ]

    def save_backtest(self, backtest_id: str, request: dict[str, Any], result: dict[str, Any]) -> None:
        with self.transaction() as connection:
            connection.execute(
                """
                INSERT INTO backtests (id, created_at, request_json, result_json)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET result_json = excluded.result_json
                """,
                (
                    backtest_id,
                    iso(datetime.now(timezone.utc)),
                    json.dumps(request, default=str),
                    json.dumps(result, default=str),
                ),
            )

    def get_backtest(self, backtest_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._connect().execute(
                "SELECT * FROM backtests WHERE id = ?", (backtest_id,)
            ).fetchone()
        if row is None:
            return None
        return {
            "id": row["id"],
            "createdAt": row["created_at"],
            "request": json.loads(row["request_json"]),
            "result": json.loads(row["result_json"]),
        }

    def stats(self) -> dict[str, Any]:
        with self._lock:
            connection = self._connect()
            candles = connection.execute("SELECT COUNT(*) AS count FROM candles").fetchone()["count"]
            signals = connection.execute("SELECT COUNT(*) AS count FROM signals").fetchone()["count"]
            events = connection.execute("SELECT COUNT(*) AS count FROM signal_events").fetchone()["count"]
            active = connection.execute(
                "SELECT COUNT(*) AS count FROM signals WHERE lifecycle_state IN "
                "('NEW','VALIDATING','ACTIVE','TARGET_1_HIT','TARGET_2_HIT')"
            ).fetchone()["count"]
            notifications = connection.execute(
                "SELECT COUNT(*) AS count FROM notifications"
            ).fetchone()["count"]
        return {
            "candles": int(candles),
            "signals": int(signals),
            "events": int(events),
            "activeSignals": int(active),
            "notifications": int(notifications),
            "database": str(self.path),
        }


def _signal_values(signal: Signal) -> dict[str, Any]:
    return {
        "id": signal.id,
        "instrument_key": signal.instrument_key,
        "market": signal.market.value,
        "symbol": signal.symbol,
        "direction": signal.direction.value,
        "timeframe": signal.timeframe.value,
        "strategy": signal.strategy,
        "strategy_label": signal.strategy_label,
        "entry": signal.entry,
        "stop_loss": signal.stop_loss,
        "tp1": signal.targets[0],
        "tp2": signal.targets[1],
        "tp3": signal.targets[2],
        "precision": signal.precision,
        "confidence": signal.confidence,
        "confidence_band": signal.confidence_band.value,
        "lifecycle_state": signal.lifecycle_state.value,
        "mode": signal.mode.value,
        "source": signal.source,
        "session": signal.session,
        "note": signal.note,
        "published_at": iso(signal.published_at),
        "published_candle_at": iso(signal.published_candle_at),
        "data_at": iso(signal.data_at),
        "expires_at": iso(signal.expires_at),
        "risk_reward": signal.risk_reward,
        "spread_cost": signal.spread_cost,
        "atr": signal.atr,
        "candle_state": signal.candle_state.value,
        "stale": 1 if signal.stale else 0,
        "score_json": json.dumps(signal.score.to_dict(), default=str),
        "evidence_json": json.dumps(list(signal.evidence), default=str),
        "overrides_json": json.dumps(list(signal.overrides), default=str),
        "created_at": iso(signal.published_at),
        "updated_at": iso(signal.updated_at or signal.published_at),
    }


def _row_to_candle(row: sqlite3.Row) -> Candle:
    return Candle(
        symbol=row["symbol"],
        timeframe=Timeframe.parse(row["timeframe"]),
        open_time=datetime.fromtimestamp(row["open_time"] / 1000, tz=timezone.utc),
        close_time=datetime.fromtimestamp(row["close_time"] / 1000, tz=timezone.utc),
        open=row["open"],
        high=row["high"],
        low=row["low"],
        close=row["close"],
        volume=row["volume"],
        tick_count=row["tick_count"],
        source=row["source"],
        is_closed=bool(row["is_closed"]),
    )


def _row_to_event(row: sqlite3.Row) -> LifecycleEvent:
    return LifecycleEvent(
        signal_id=row["signal_id"],
        from_state=LifecycleState(row["from_state"]) if row["from_state"] else None,
        to_state=LifecycleState(row["to_state"]),
        event_at=parse_iso(row["event_at"]),
        price=row["price"],
        reason=row["reason"],
        candle_time=parse_iso(row["candle_time"]) if row["candle_time"] else None,
        sequence=row["sequence"],
    )


def _row_to_signal(row: sqlite3.Row) -> Signal:
    score_data = json.loads(row["score_json"])
    components = tuple(
        ScoreComponent(
            key=str(component.get("key", "")),
            label=str(component.get("label", "")),
            weight=float(component.get("weight", 0.0)),
            score=float(component.get("score", 0.0)),
            group=str(component.get("group", "")),
            note=str(component.get("note", "")),
        )
        for component in score_data.get("components", [])
        if isinstance(component, dict)
    )
    score = ScoreResult(
        direction=Direction(score_data.get("direction", row["direction"])),
        confidence=int(score_data.get("confidence", row["confidence"])),
        band=ConfidenceBand(score_data.get("band", row["confidence_band"])),
        components=components,
        conflicts=tuple(score_data.get("conflicts", [])),
        correlation_penalty=int(score_data.get("correlationPenalty", 0)),
        explanation=str(score_data.get("explanation", "")),
    )
    return Signal(
        id=row["id"],
        instrument_key=row["instrument_key"],
        market=Market(row["market"]),
        symbol=row["symbol"],
        direction=Direction(row["direction"]),
        timeframe=Timeframe(row["timeframe"]),
        strategy=row["strategy"],
        strategy_label=row["strategy_label"],
        entry=row["entry"],
        stop_loss=row["stop_loss"],
        targets=(row["tp1"], row["tp2"], row["tp3"]),
        precision=row["precision"],
        confidence=row["confidence"],
        confidence_band=ConfidenceBand(row["confidence_band"]),
        lifecycle_state=LifecycleState(row["lifecycle_state"]),
        mode=FeedMode(row["mode"]),
        source=row["source"],
        session=row["session"],
        note=row["note"],
        published_at=parse_iso(row["published_at"]),
        published_candle_at=parse_iso(row["published_candle_at"]),
        data_at=parse_iso(row["data_at"]),
        expires_at=parse_iso(row["expires_at"]) if row["expires_at"] else None,
        risk_reward=row["risk_reward"],
        spread_cost=row["spread_cost"],
        atr=row["atr"],
        candle_state=CandleState(row["candle_state"]),
        stale=bool(row["stale"]),
        score=score,
        evidence=tuple(json.loads(row["evidence_json"])),
        overrides=tuple(json.loads(row["overrides_json"])),
        events=[],
        updated_at=parse_iso(row["updated_at"]) if row["updated_at"] else None,
    )


def _r_multiple(signal: Signal) -> float | None:
    """Report only unambiguous R outcomes.

    No partial-position policy exists, so a stop after TP1/TP2 cannot be reduced
    to -1R or +1R honestly. Those cases stay unresolved (``None``) instead of
    inventing a blended result.
    """

    states = [event.to_state for event in signal.events]
    final = signal.lifecycle_state
    if final is LifecycleState.STOP_LOSS_HIT:
        prior_targets = any(
            state
            in {
                LifecycleState.TARGET_1_HIT,
                LifecycleState.TARGET_2_HIT,
                LifecycleState.TARGET_3_HIT,
            }
            for state in states
        )
        return None if prior_targets else -1.0
    if final is LifecycleState.TARGET_1_HIT:
        # If a later event exists the final state would have moved on.
        return 1.0
    if final is LifecycleState.TARGET_2_HIT:
        return 2.0
    if final is LifecycleState.TARGET_3_HIT:
        return 3.0
    return None
