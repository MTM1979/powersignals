"""Powersignals quantitative market-intelligence engine.

The package is intentionally runnable without an API key. The default provider is
the public Deriv market-data gateway, which was verified for active symbols and
candle history. No account, order or broker credential is ever read here.
"""

from .models import (
    Candle,
    CandleState,
    ConfidenceBand,
    Direction,
    FeedMode,
    Instrument,
    LifecycleEvent,
    LifecycleState,
    Market,
    ProviderStatus,
    RiskPlan,
    ScoreResult,
    Signal,
    Tick,
    Timeframe,
    iso,
    utc_now,
)

__all__ = [
    "Candle",
    "CandleState",
    "ConfidenceBand",
    "Direction",
    "FeedMode",
    "Instrument",
    "LifecycleEvent",
    "LifecycleState",
    "Market",
    "ProviderStatus",
    "RiskPlan",
    "ScoreResult",
    "Signal",
    "Tick",
    "Timeframe",
    "iso",
    "utc_now",
]

__version__ = "2.0.0"
