"""Session filters with daylight-saving correctness.

Session windows are defined in each market's local timezone and converted at the
instant being tested. The London/New York overlap therefore moves automatically
when either region changes clocks. News filtering is intentionally unavailable:
no verified economic-calendar provider is configured, so the engine must not
pretend to know event risk.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from .models import Instrument, ensure_utc, utc_now

TOKYO = ZoneInfo("Asia/Tokyo")
LONDON = ZoneInfo("Europe/London")
NEW_YORK = ZoneInfo("America/New_York")


@dataclass(frozen=True, slots=True)
class SessionWindow:
    key: str
    label: str
    zone: ZoneInfo
    start: time
    end: time
    weekdays: frozenset[int] = frozenset({0, 1, 2, 3, 4})

    def contains(self, instant: datetime) -> bool:
        local = ensure_utc(instant).astimezone(self.zone)
        if local.weekday() not in self.weekdays:
            return False
        local_time = local.timetz().replace(tzinfo=None)
        if self.start <= self.end:
            return self.start <= local_time < self.end
        return local_time >= self.start or local_time < self.end


SESSION_WINDOWS: tuple[SessionWindow, ...] = (
    SessionWindow("asia", "Asia", TOKYO, time(9, 0), time(18, 0)),
    SessionWindow("london", "London", LONDON, time(8, 0), time(17, 0)),
    SessionWindow("new_york", "New York", NEW_YORK, time(8, 0), time(17, 0)),
)


def active_sessions(instant: datetime | None = None) -> list[str]:
    at = ensure_utc(instant or utc_now())
    active = [window.key for window in SESSION_WINDOWS if window.contains(at)]
    if "london" in active and "new_york" in active:
        active.append("overlap")
    return active


def session_label(instant: datetime | None = None) -> str:
    active = active_sessions(instant)
    if "overlap" in active:
        return "London / New York overlap"
    if len(active) >= 2:
        return " / ".join(item.title() for item in active if item != "overlap")
    if active:
        return active[0].replace("_", " ").title()
    return "Outside major sessions"


def _weekend(instant: datetime) -> bool:
    return ensure_utc(instant).weekday() >= 5


def is_market_open(instrument: Instrument, instant: datetime | None = None) -> bool:
    at = ensure_utc(instant or utc_now())
    if "24_7" in instrument.sessions:
        return True
    if _weekend(at):
        return False
    active = set(active_sessions(at))
    if "overlap" in active:
        active.add("london")
        active.add("new_york")
    return bool(active.intersection(instrument.sessions))


def session_quality(instrument: Instrument, instant: datetime | None = None) -> tuple[float, str]:
    at = ensure_utc(instant or utc_now())
    if "24_7" in instrument.sessions:
        return 0.72, "24/7 crypto market"
    if not is_market_open(instrument, at):
        return 0.0, "Market session closed"
    active = active_sessions(at)
    if "overlap" in active and "overlap" in instrument.sessions:
        return 0.95, "London / New York overlap"
    if "london" in active and "london" in instrument.sessions:
        return 0.88, "London session"
    if "new_york" in active and "new_york" in instrument.sessions:
        return 0.86, "New York session"
    if "asia" in active and "asia" in instrument.sessions:
        return 0.72, "Asia session"
    return 0.55, "Outside the instrument's preferred session"


@dataclass(frozen=True, slots=True)
class SessionSnapshot:
    at: datetime
    active: tuple[str, ...]
    label: str
    news_filter_available: bool = False
    news_filter_reason: str = (
        "No verified economic-calendar provider is configured. News-risk filtering is unavailable."
    )

    def to_dict(self) -> dict[str, object]:
        return {
            "at": self.at.isoformat().replace("+00:00", "Z"),
            "active": list(self.active),
            "label": self.label,
            "newsFilter": {
                "available": self.news_filter_available,
                "label": "Unavailable",
                "reason": self.news_filter_reason,
            },
            "windows": [
                {
                    "key": window.key,
                    "label": window.label,
                    "timezone": str(window.zone),
                    "localStart": window.start.strftime("%H:%M"),
                    "localEnd": window.end.strftime("%H:%M"),
                    "active": window.contains(self.at),
                }
                for window in SESSION_WINDOWS
            ],
        }


def current_sessions(instant: datetime | None = None) -> SessionSnapshot:
    at = ensure_utc(instant or utc_now())
    return SessionSnapshot(at=at, active=tuple(active_sessions(at)), label=session_label(at))


def next_session_boundary(instant: datetime | None = None) -> datetime | None:
    """Return the next local session start within the next seven days."""

    at = ensure_utc(instant or utc_now())
    candidates: list[datetime] = []
    for offset in range(0, 8):
        date = at + timedelta(days=offset)
        for window in SESSION_WINDOWS:
            local = date.astimezone(window.zone)
            if local.weekday() not in window.weekdays:
                continue
            start = local.replace(
                hour=window.start.hour,
                minute=window.start.minute,
                second=0,
                microsecond=0,
            )
            utc_start = start.astimezone(timezone.utc)
            if utc_start > at:
                candidates.append(utc_start)
    return min(candidates) if candidates else None
