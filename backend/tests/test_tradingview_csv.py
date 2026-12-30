from __future__ import annotations

from datetime import datetime, timezone

import pytest

from powersignals_engine.models import Timeframe
from powersignals_engine.tradingview_csv import (
    load_tradingview_csv,
    parse_tradingview_csv,
)

UTC = timezone.utc

CSV_TEXT = """time,open,high,low,close,Volume
1704067260,1.1005,1.1015,1.1000,1.1010,
1704067200,1.1000,1.1010,1.0990,1.1005,0
"""


def test_parse_tradingview_csv_seconds_sorts_and_marks_closed() -> None:
    candles = parse_tradingview_csv(
        CSV_TEXT, symbol="EUR/USD", timeframe=Timeframe.M1
    )
    assert len(candles) == 2
    assert candles[0].open_time == datetime(2024, 1, 1, 0, 0, tzinfo=UTC)
    assert candles[1].open_time == datetime(2024, 1, 1, 0, 1, tzinfo=UTC)
    assert all(candle.is_closed for candle in candles)
    assert all(candle.source == "tradingview-export" for candle in candles)
    assert candles[0].volume == 0.0
    assert candles[1].volume is None
    assert candles[0].timeframe is Timeframe.M1


def test_parse_tradingview_csv_accepts_milliseconds_and_iso_dates() -> None:
    millis = (
        "Time,Open,High,Low,Close\n"
        "1704067200000,1.1,1.2,1.0,1.15\n"
    )
    iso = (
        "Date,Open,High,Low,Close\n"
        "2024-01-01T00:00:00Z,1.1,1.2,1.0,1.15\n"
    )
    from_millis = parse_tradingview_csv(
        millis, symbol="EUR/USD", timeframe=Timeframe.M1
    )
    from_iso = parse_tradingview_csv(iso, symbol="EUR/USD", timeframe=Timeframe.M1)
    assert from_millis == from_iso
    assert from_millis[0].volume is None


def test_parse_tradingview_csv_rejects_bad_rows_and_duplicates() -> None:
    with pytest.raises(ValueError, match="empty"):
        parse_tradingview_csv("", symbol="EUR/USD", timeframe=Timeframe.M1)
    with pytest.raises(ValueError, match="missing columns"):
        parse_tradingview_csv(
            "time,open,high,close\n1704067200,1.1,1.2,1.15\n",
            symbol="EUR/USD",
            timeframe=Timeframe.M1,
        )
    with pytest.raises(ValueError, match="Row 2"):
        parse_tradingview_csv(
            "time,open,high,low,close\n1704067200,1.1,1.0,1.2,1.15\n",
            symbol="EUR/USD",
            timeframe=Timeframe.M1,
        )
    with pytest.raises(ValueError, match="duplicate"):
        parse_tradingview_csv(
            "time,open,high,low,close\n"
            "1704067200,1.1,1.2,1.0,1.15\n"
            "1704067200,1.1,1.2,1.0,1.15\n",
            symbol="EUR/USD",
            timeframe=Timeframe.M1,
        )
    with pytest.raises(ValueError, match="no data"):
        parse_tradingview_csv(
            "time,open,high,low,close\n", symbol="EUR/USD", timeframe=Timeframe.M1
        )


def test_load_tradingview_csv_reads_utf8_bom_file(tmp_path) -> None:
    path = tmp_path / "eurusd.csv"
    path.write_text(CSV_TEXT, encoding="utf-8-sig")
    candles = load_tradingview_csv(
        path, symbol="EUR/USD", timeframe=Timeframe.M1
    )
    assert len(candles) == 2
    assert candles[-1].close == 1.1010
