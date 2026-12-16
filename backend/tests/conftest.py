from __future__ import annotations

import math
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone

import pytest

from powersignals_engine.models import (
    Candle,
    CandleState,
    ConfidenceBand,
    Direction,
    FeedMode,
    LifecycleState,
    Market,
    ScoreComponent,
    ScoreResult,
    Signal,
    Timeframe,
    reset_market_clock,
)

UTC = timezone.utc


def make_candles(
    symbol: str,
    timeframe: Timeframe,
    *,
    count: int = 260,
    end: datetime | None = None,
    base: float = 100.0,
    drift: float = 0.05,
    amplitude: float = 1.5,
) -> list[Candle]:
    end = (end or datetime(2026, 1, 1, tzinfo=UTC)).replace(second=0, microsecond=0)
    step = timeframe.seconds
    last_open = int(end.timestamp()) // step * step - step
    candles: list[Candle] = []
    price = base
    for index in range(count):
        open_time = datetime.fromtimestamp(last_open - (count - 1 - index) * step, tz=UTC)
        wave = math.sin(index / 11.0) * amplitude
        next_wave = math.sin((index + 1) / 11.0) * amplitude
        open_price = price
        price = base + drift * index + wave
        close_price = base + drift * (index + 1) + next_wave
        high = max(open_price, close_price) + abs(wave) * 0.15 + 0.1
        low = min(open_price, close_price) - abs(wave) * 0.15 - 0.1
        candles.append(
            Candle(
                symbol=symbol,
                timeframe=timeframe,
                open_time=open_time,
                close_time=open_time + timeframe.delta,
                open=round(open_price, 4),
                high=round(high, 4),
                low=round(low, 4),
                close=round(close_price, 4),
                volume=None,
                tick_count=None,
                source="test",
                is_closed=True,
            )
        )
    return candles


def make_series(
    symbol: str,
    *,
    end: datetime | None = None,
    base: float = 100.0,
    drift: float = 0.05,
) -> dict[Timeframe, list[Candle]]:
    counts = {
        Timeframe.M1: 400,
        Timeframe.M5: 400,
        Timeframe.M15: 400,
        Timeframe.M30: 400,
        Timeframe.H1: 400,
        Timeframe.H4: 400,
        Timeframe.D1: 400,
    }
    series: dict[Timeframe, list[Candle]] = {}
    for timeframe, count in counts.items():
        # Scale drift so higher timeframes do not become implausibly steep.
        scale = max(1.0, timeframe.seconds / Timeframe.M15.seconds)
        series[timeframe] = make_candles(
            symbol,
            timeframe,
            count=count,
            end=end,
            base=base,
            drift=drift / scale,
            amplitude=base * 0.004,
        )
    # Keep the M15 close aligned with the M1/M5/M15 series end.
    for timeframe in (Timeframe.M1, Timeframe.M5, Timeframe.M15):
        series[timeframe] = series[timeframe][-400:]
    return series


def make_score(
    direction: Direction = Direction.BUY,
    confidence: int = 80,
    band: ConfidenceBand = ConfidenceBand.STRONG,
) -> ScoreResult:
    return ScoreResult(
        direction=direction,
        confidence=confidence,
        band=band,
        components=(
            ScoreComponent(
                key="trend",
                label="EMA / ADX trend",
                weight=0.22,
                score=0.8,
                group="trend",
                note="test",
            ),
        ),
        conflicts=(),
        correlation_penalty=4,
        explanation="test score",
    )


def make_signal(
    *,
    signal_id: str = "PS-TEST0000001",
    direction: Direction = Direction.BUY,
    entry: float = 100.0,
    stop: float = 99.0,
    targets: tuple[float, float, float] = (101.0, 102.0, 103.0),
    published_at: datetime | None = None,
    expires_at: datetime | None = None,
    state: LifecycleState = LifecycleState.ACTIVE,
    confidence: int = 80,
    mode: FeedMode = FeedMode.SIMULATED,
    timeframe: Timeframe = Timeframe.M1,
) -> Signal:
    at = published_at or datetime(2026, 1, 1, tzinfo=UTC)
    return Signal(
        id=signal_id,
        instrument_key="EUR/USD",
        market=Market.FOREX,
        symbol="EUR/USD",
        direction=direction,
        timeframe=timeframe,
        strategy="ema_trend",
        strategy_label="EMA trend following",
        entry=entry,
        stop_loss=stop,
        targets=targets,
        precision=2,
        confidence=confidence,
        confidence_band=ConfidenceBand.STRONG,
        lifecycle_state=state,
        mode=mode,
        source="simulated",
        session="London",
        note="test signal",
        published_at=at,
        published_candle_at=at,
        data_at=at,
        expires_at=expires_at or at + timedelta(hours=24),
        risk_reward=3.0,
        spread_cost=0.01,
        atr=0.8,
        candle_state=CandleState.CANDLE_CONFIRMED,
        stale=False,
        score=make_score(direction, confidence),
        evidence=("test evidence",),
        overrides=(),
        events=[],
        updated_at=at,
    )


@pytest.fixture()
def signal() -> Signal:
    return make_signal()


@pytest.fixture(autouse=True)
def _isolate_market_clock() -> Iterator[None]:
    """Keep server-clock synchronization from leaking between tests."""

    reset_market_clock()
    yield
    reset_market_clock()
