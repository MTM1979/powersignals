"""Import TradingView-exported OHLCV rows as closed candles.

TradingView history exports are plain CSV with a header row. Depending on the
chart and export dialog the timestamp column is Unix seconds/milliseconds or an
ISO date, and the volume column may be absent or blank. Parsing is strict about
row validity and duplicate timestamps so a malformed file fails loudly instead
of silently shifting the backtest window.

These candles are labelled ``tradingview-export`` and treated as historical,
closed candles. They are never presented as live data.
"""

from __future__ import annotations

import csv
import io
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .models import Candle, Timeframe

_ALIASES = {
    "time": "time",
    "date": "time",
    "datetime": "time",
    "open": "open",
    "high": "high",
    "low": "low",
    "close": "close",
    "volume": "volume",
    "vol": "volume",
}


def _normalise_header(name: str) -> str:
    return _ALIASES.get(name.strip().lower(), name.strip().lower())


def _parse_epoch(raw: Any) -> float:
    text = str(raw).strip()
    if not text:
        raise ValueError("empty timestamp")
    try:
        numeric = float(text)
    except ValueError:
        pass
    else:
        if not math.isfinite(numeric) or numeric <= 0:
            raise ValueError(f"invalid timestamp {text!r}")
        # TradingView exports milliseconds in some builds; values above 1e11
        # cannot be Unix seconds for any realistic market history.
        return numeric / 1000.0 if numeric > 1e11 else numeric
    cleaned = text[:-1] + "+00:00" if text.endswith("Z") else text
    parsed = datetime.fromisoformat(cleaned)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).timestamp()


def _parse_number(raw: Any, field: str) -> float:
    text = str(raw).strip()
    if not text:
        raise ValueError(f"empty {field}")
    try:
        value = float(text)
    except ValueError as exc:
        raise ValueError(f"invalid {field} {text!r}") from exc
    if not math.isfinite(value) or value <= 0:
        raise ValueError(f"{field} must be finite and positive")
    return value


def parse_tradingview_csv(
    text: str,
    *,
    symbol: str,
    timeframe: Timeframe,
    source: str = "tradingview-export",
) -> list[Candle]:
    reader = csv.reader(io.StringIO(text))
    rows = [row for row in reader if any(cell.strip() for cell in row)]
    if not rows:
        raise ValueError("TradingView CSV is empty.")
    header = [_normalise_header(cell) for cell in rows[0]]
    required = {"time", "open", "high", "low", "close"}
    if not required.issubset(header):
        missing = ", ".join(sorted(required - set(header)))
        raise ValueError(f"TradingView CSV is missing columns: {missing}.")
    index_of = {name: header.index(name) for name in set(header)}
    has_volume = "volume" in index_of
    candles: list[Candle] = []
    seen_epochs: set[float] = set()
    for line_number, row in enumerate(rows[1:], start=2):
        if len(row) < len(header):
            raise ValueError(f"Row {line_number} has too few columns.")
        try:
            epoch = _parse_epoch(row[index_of["time"]])
            open_price = _parse_number(row[index_of["open"]], "open")
            high = _parse_number(row[index_of["high"]], "high")
            low = _parse_number(row[index_of["low"]], "low")
            close = _parse_number(row[index_of["close"]], "close")
            volume: float | None = None
            if has_volume:
                volume_raw = row[index_of["volume"]].strip()
                if volume_raw:
                    volume = float(volume_raw)
                    if not math.isfinite(volume) or volume < 0:
                        raise ValueError(f"invalid volume {volume_raw!r}")
            candle = Candle.from_epoch(
                symbol=symbol,
                timeframe=timeframe,
                epoch=epoch,
                open=open_price,
                high=high,
                low=low,
                close=close,
                volume=volume,
                source=source,
                is_closed=True,
            )
        except ValueError as exc:
            raise ValueError(f"Row {line_number}: {exc}") from exc
        key = candle.open_time.timestamp()
        if key in seen_epochs:
            raise ValueError(f"Row {line_number}: duplicate timestamp {row[index_of['time']]}.")
        seen_epochs.add(key)
        candles.append(candle)
    if not candles:
        raise ValueError("TradingView CSV contains no data rows.")
    candles.sort(key=lambda item: item.open_time)
    return candles


def load_tradingview_csv(
    path: Path | str,
    *,
    symbol: str,
    timeframe: Timeframe,
    source: str = "tradingview-export",
) -> list[Candle]:
    file_path = Path(path)
    text = file_path.read_text(encoding="utf-8-sig")
    return parse_tradingview_csv(
        text, symbol=symbol, timeframe=timeframe, source=source
    )
