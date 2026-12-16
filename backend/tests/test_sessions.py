from __future__ import annotations

from datetime import datetime, timezone

from powersignals_engine.sessions import (
    active_sessions,
    current_sessions,
    is_market_open,
    next_session_boundary,
    session_quality,
)
from powersignals_engine.instruments import get_instrument

UTC = timezone.utc


def test_london_dst_boundary() -> None:
    winter = datetime(2026, 1, 15, 7, 30, tzinfo=UTC)
    summer = datetime(2026, 7, 15, 7, 30, tzinfo=UTC)
    assert "london" not in active_sessions(winter)
    assert "london" in active_sessions(summer)


def test_new_york_dst_overlap_boundary() -> None:
    winter = datetime(2026, 1, 15, 12, 30, tzinfo=UTC)
    summer = datetime(2026, 7, 15, 12, 30, tzinfo=UTC)
    assert "new_york" not in active_sessions(winter)
    assert "overlap" not in active_sessions(winter)
    assert "new_york" in active_sessions(summer)
    assert "overlap" in active_sessions(summer)


def test_weekend_and_crypto() -> None:
    saturday = datetime(2026, 1, 17, 12, 0, tzinfo=UTC)
    crypto = get_instrument("BTC/USD")
    forex = get_instrument("EUR/USD")
    assert not is_market_open(forex, saturday)
    assert is_market_open(crypto, saturday)
    assert session_quality(crypto, saturday)[0] > 0


def test_news_filter_is_explicitly_unavailable() -> None:
    payload = current_sessions(datetime(2026, 1, 15, 13, 30, tzinfo=UTC)).to_dict()
    assert payload["newsFilter"]["available"] is False
    assert "No verified" in payload["newsFilter"]["reason"]


def test_next_boundary_is_in_the_future() -> None:
    at = datetime(2026, 1, 15, 20, 0, tzinfo=UTC)
    boundary = next_session_boundary(at)
    assert boundary is not None and boundary > at
