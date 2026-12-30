"""Environment-backed settings for the local engine.

Only market-data provider keys are read from the environment. Broker
credentials are never read or stored by this backend. A missing key simply
selects the keyless Deriv public feed (or simulated mode when configured).
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from .models import Timeframe

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_DIR = BACKEND_DIR.parent


def _bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _int(value: str | None, default: int, minimum: int = 0, maximum: int = 100000) -> int:
    if value is None or value.strip() == "":
        return default
    try:
        parsed = int(value)
    except ValueError as exc:
        raise ValueError(f"Expected an integer, got {value!r}") from exc
    if parsed < minimum or parsed > maximum:
        raise ValueError(f"Integer {parsed} is outside {minimum}..{maximum}")
    return parsed


def _float(value: str | None, default: float, minimum: float = 0.0) -> float:
    if value is None or value.strip() == "":
        return default
    try:
        parsed = float(value)
    except ValueError as exc:
        raise ValueError(f"Expected a number, got {value!r}") from exc
    if parsed < minimum:
        raise ValueError(f"Number {parsed} must be at least {minimum}")
    return parsed


@dataclass(frozen=True, slots=True)
class Settings:
    data_mode: str = "auto"
    provider: str = "deriv"
    database_path: Path = field(default_factory=lambda: BACKEND_DIR / "data" / "powersignals.db")
    host: str = "127.0.0.1"
    port: int = 8000
    cors_origins: tuple[str, ...] = (
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:4173",
        "http://localhost:4173",
    )
    analysis_interval_seconds: int = 60
    history_count: int = 260
    history_concurrency: int = 3
    max_signals_per_market: int = 3
    min_confidence: int = 65
    spread_ticks: float = 1.0
    slippage_ticks: float = 0.5
    stop_atr: float = 1.5
    min_stop_ticks: int = 8
    signal_max_age_hours: int = 24
    stale_seconds: int = 180
    simulated_seed: int = 1979
    twelve_data_api_key: str = ""
    twelve_data_base_url: str = "https://api.twelvedata.com"
    ccxt_exchanges: tuple[str, ...] = ("binance", "bybit", "okx")
    memory_guard: bool = True
    stream_replay_size: int = 500
    stream_queue_size: int = 100
    max_stream_clients: int = 50
    allowed_instruments: tuple[str, ...] = ()
    version: str = "2.0.0"

    @property
    def analysis_timeframes(self) -> tuple[Timeframe, ...]:
        return (Timeframe.M1, Timeframe.M5, Timeframe.M15, Timeframe.M30, Timeframe.H1, Timeframe.H4, Timeframe.D1)

    @property
    def primary_timeframe(self) -> Timeframe:
        return Timeframe.M15

    def with_database(self, path: Path | str) -> "Settings":
        return Settings(
            data_mode=self.data_mode,
            provider=self.provider,
            database_path=Path(path),
            host=self.host,
            port=self.port,
            cors_origins=self.cors_origins,
            analysis_interval_seconds=self.analysis_interval_seconds,
            history_count=self.history_count,
            history_concurrency=self.history_concurrency,
            max_signals_per_market=self.max_signals_per_market,
            min_confidence=self.min_confidence,
            spread_ticks=self.spread_ticks,
            slippage_ticks=self.slippage_ticks,
            stop_atr=self.stop_atr,
            min_stop_ticks=self.min_stop_ticks,
            signal_max_age_hours=self.signal_max_age_hours,
            stale_seconds=self.stale_seconds,
            simulated_seed=self.simulated_seed,
            twelve_data_api_key=self.twelve_data_api_key,
            twelve_data_base_url=self.twelve_data_base_url,
            ccxt_exchanges=self.ccxt_exchanges,
            memory_guard=self.memory_guard,
            stream_replay_size=self.stream_replay_size,
            stream_queue_size=self.stream_queue_size,
            max_stream_clients=self.max_stream_clients,
            allowed_instruments=self.allowed_instruments,
            version=self.version,
        )


def load_settings(env: dict[str, str] | None = None) -> Settings:
    values = os.environ if env is None else env
    raw_mode = (values.get("POWERSIGNALS_DATA_MODE") or "auto").strip().lower()
    if raw_mode not in {"auto", "live", "simulated"}:
        raise ValueError("POWERSIGNALS_DATA_MODE must be auto, live or simulated.")
    raw_provider = (values.get("POWERSIGNALS_PROVIDER") or "deriv").strip().lower()
    if raw_provider not in {"deriv", "ccxt", "twelvedata", "simulated"}:
        raise ValueError(
            "POWERSIGNALS_PROVIDER must be deriv, ccxt, twelvedata or simulated."
        )
    raw_ccxt = (
        values.get("POWERSIGNALS_CCXT_EXCHANGES") or "binance,bybit,okx"
    ).strip().lower()
    ccxt_exchanges = tuple(
        dict.fromkeys(item.strip() for item in raw_ccxt.split(",") if item.strip())
    )
    if not ccxt_exchanges:
        raise ValueError("POWERSIGNALS_CCXT_EXCHANGES must name at least one exchange.")

    origins = tuple(
        item.strip()
        for item in (values.get("POWERSIGNALS_CORS_ORIGINS") or "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173,http://localhost:4173").split(",")
        if item.strip()
    )
    raw_instruments = tuple(
        item.strip().upper()
        for item in (values.get("POWERSIGNALS_INSTRUMENTS") or "").split(",")
        if item.strip()
    )
    raw_db = (values.get("POWERSIGNALS_DB_PATH") or "").strip()
    database_path = Path(raw_db) if raw_db else BACKEND_DIR / "data" / "powersignals.db"
    if not database_path.is_absolute():
        database_path = PROJECT_DIR / database_path

    return Settings(
        data_mode=raw_mode,
        provider=raw_provider,
        database_path=database_path,
        host=(values.get("POWERSIGNALS_HOST") or "127.0.0.1").strip(),
        port=_int(values.get("POWERSIGNALS_PORT"), 8000, 1, 65535),
        cors_origins=origins,
        analysis_interval_seconds=_int(values.get("POWERSIGNALS_ANALYSIS_INTERVAL"), 60, 10, 3600),
        history_count=_int(values.get("POWERSIGNALS_HISTORY_COUNT"), 260, 220, 5000),
        history_concurrency=_int(values.get("POWERSIGNALS_HISTORY_CONCURRENCY"), 3, 1, 12),
        max_signals_per_market=_int(values.get("POWERSIGNALS_MAX_SIGNALS_PER_MARKET"), 3, 1, 20),
        min_confidence=_int(values.get("POWERSIGNALS_MIN_CONFIDENCE"), 65, 0, 100),
        spread_ticks=_float(values.get("POWERSIGNALS_SPREAD_TICKS"), 1.0),
        slippage_ticks=_float(values.get("POWERSIGNALS_SLIPPAGE_TICKS"), 0.5),
        stop_atr=_float(values.get("POWERSIGNALS_STOP_ATR"), 1.5, 0.2),
        min_stop_ticks=_int(values.get("POWERSIGNALS_MIN_STOP_TICKS"), 8, 1, 1000),
        signal_max_age_hours=_int(values.get("POWERSIGNALS_SIGNAL_MAX_AGE_HOURS"), 24, 1, 720),
        stale_seconds=_int(values.get("POWERSIGNALS_STALE_SECONDS"), 180, 10, 86400),
        simulated_seed=_int(values.get("POWERSIGNALS_SIMULATED_SEED"), 1979, 0, 2**31 - 1),
        twelve_data_api_key=(values.get("TWELVE_DATA_API_KEY") or "").strip(),
        twelve_data_base_url=(values.get("TWELVE_DATA_BASE_URL") or "https://api.twelvedata.com").rstrip("/"),
        ccxt_exchanges=ccxt_exchanges,
        memory_guard=_bool(values.get("POWERSIGNALS_MEMORY_GUARD"), True),
        stream_replay_size=_int(values.get("POWERSIGNALS_STREAM_REPLAY"), 500, 10, 10000),
        stream_queue_size=_int(values.get("POWERSIGNALS_STREAM_QUEUE"), 100, 10, 10000),
        max_stream_clients=_int(values.get("POWERSIGNALS_MAX_STREAM_CLIENTS"), 50, 1, 1000),
        allowed_instruments=raw_instruments,
        version=(values.get("POWERSIGNALS_VERSION") or "2.0.0").strip(),
    )
