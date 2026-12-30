from __future__ import annotations

from dataclasses import replace

import pytest

from powersignals_engine.analysis import analyze_market
from powersignals_engine.analog_memory import (
    MEMORY_MIN_AGREEMENT,
    MemoryVerdict,
    compute_memory_verdict,
)
from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import Direction, StrategyDecision, Timeframe
from powersignals_engine.scoring import score_decision

from conftest import make_candles, make_series


def verdict(**overrides) -> MemoryVerdict:
    values = dict(
        samples=120,
        neighbors=15,
        long_agreement=0.70,
        short_agreement=0.30,
        mean_forward_atr=0.4,
        median_distance=0.2,
        horizon=12,
        reliable=True,
        note="test verdict",
    )
    values.update(overrides)
    return MemoryVerdict(**values)


def decision(direction: Direction = Direction.BUY, overrides: tuple[str, ...] = ()) -> StrategyDecision:
    return StrategyDecision(
        strategy="ema_trend",
        label="EMA trend following",
        direction=direction,
        setup_score=0.8,
        note="test decision",
        evidence=("test evidence",),
        components={},
        overrides=overrides,
    )


def test_memory_verdict_is_unchanged_by_future_candles() -> None:
    candles = make_candles(
        "EUR/USD", Timeframe.M15, count=190, drift=0.12, amplitude=0.8
    )
    decision_index = 120
    full_view = compute_memory_verdict(candles, index=decision_index)
    truncated_view = compute_memory_verdict(candles[: decision_index + 1])
    assert full_view is not None
    assert full_view == truncated_view
    assert full_view.reliable is True
    assert full_view.samples == decision_index - 50 - full_view.horizon + 1

    # Rewriting every candle after the decision bar must not change the result.
    rewritten = [
        candle
        if index <= decision_index
        else replace(
            candle,
            open=candle.open * 3.0,
            high=candle.high * 3.0,
            low=candle.low * 3.0,
            close=candle.close * 3.0,
        )
        for index, candle in enumerate(candles)
    ]
    assert compute_memory_verdict(rewritten, index=decision_index) == full_view


def test_memory_verdict_direction_and_determinism() -> None:
    candles = make_candles(
        "EUR/USD", Timeframe.M15, count=220, drift=0.3, amplitude=0.4
    )
    first = compute_memory_verdict(candles)
    second = compute_memory_verdict(candles)
    assert first is not None
    assert first == second
    assert first.samples >= 30
    assert first.reliable is True
    assert 0.0 <= first.long_agreement <= 1.0
    assert 0.0 <= first.short_agreement <= 1.0
    assert first.long_agreement + first.short_agreement <= 1.0 + 1e-9
    assert first.agreement(Direction.BUY) == first.long_agreement
    assert first.agreement(Direction.SELL) == first.short_agreement
    assert first.mean_forward_atr > 0
    assert first.long_agreement > first.short_agreement
    payload = first.to_dict()
    assert payload["reliable"] is True
    assert "Analog memory" in str(payload["note"])


def test_memory_flat_outcomes_count_for_neither_direction() -> None:
    # Constant closes with a non-zero high/low range keep ATR positive while
    # every forward return is exactly zero.
    flat = [
        replace(candle, open=100.0, high=101.0, low=99.0, close=100.0)
        for candle in make_candles("EUR/USD", Timeframe.M15, count=120)
    ]
    result = compute_memory_verdict(flat, horizon=4, min_samples=30)
    assert result is not None
    assert result.samples >= 30
    assert result.long_agreement == 0.0
    assert result.short_agreement == 0.0
    assert result.mean_forward_atr == 0.0


def test_memory_handles_short_series_and_invalid_arguments() -> None:
    assert compute_memory_verdict([]) is None
    short = make_candles("EUR/USD", Timeframe.M15, count=60)
    assert compute_memory_verdict(short) is None  # horizon outcome never realized
    with pytest.raises(ValueError):
        compute_memory_verdict(short, horizon=0)
    with pytest.raises(ValueError):
        compute_memory_verdict(short, neighbors=0)
    with pytest.raises(ValueError):
        compute_memory_verdict(short, min_samples=0)
    with pytest.raises(ValueError):
        compute_memory_verdict(short, index=60)
    with pytest.raises(ValueError):
        compute_memory_verdict(short, index=-1)


def base_analysis():
    analysis = analyze_market(
        get_instrument("EUR/USD"),
        make_series("EUR/USD", drift=0.25),
        required=(Timeframe.H4, Timeframe.H1, Timeframe.M15, Timeframe.M5, Timeframe.M1),
    )
    assert analysis is not None
    return analysis


def test_memory_guard_never_adds_score_on_agreement() -> None:
    analysis = base_analysis()
    assert analysis is not None
    baseline = score_decision(analysis, decision(), 1.0)
    agreeing = score_decision(
        analysis, decision(), 1.0, memory=verdict(long_agreement=0.8, short_agreement=0.2)
    )
    assert agreeing.confidence == baseline.confidence
    assert agreeing.band is baseline.band
    assert agreeing.conflicts == baseline.conflicts
    assert agreeing.correlation_penalty == baseline.correlation_penalty
    assert agreeing.components == baseline.components


def test_memory_guard_caps_reliable_disagreement_fail_closed() -> None:
    analysis = base_analysis()
    baseline = score_decision(analysis, decision(), 1.0)
    assert baseline.confidence >= 70
    assert baseline.conflicts == ()
    disagreeing = score_decision(
        analysis,
        decision(Direction.BUY),
        1.0,
        memory=verdict(long_agreement=0.2, short_agreement=0.8),
    )
    assert disagreeing.confidence == 64
    assert disagreeing.confidence < baseline.confidence
    assert disagreeing.band.value == "no_trade"
    assert disagreeing.publishable is False
    assert any("Analog memory disagrees" in item for item in disagreeing.conflicts)
    assert "Analog memory disagrees" in disagreeing.explanation

    # Direction-aware: the same verdict supports the opposite side.
    sell = score_decision(
        analysis,
        decision(Direction.SELL),
        1.0,
        memory=verdict(long_agreement=0.2, short_agreement=0.8),
    )
    assert not any("Analog memory disagrees" in item for item in sell.conflicts)


def test_memory_guard_ignores_unreliable_samples() -> None:
    analysis = base_analysis()
    baseline = score_decision(analysis, decision(), 1.0)
    unreliable = score_decision(
        analysis,
        decision(),
        1.0,
        memory=verdict(
            samples=12,
            reliable=False,
            long_agreement=0.0,
            short_agreement=1.0,
        ),
    )
    assert unreliable == baseline


def test_engine_run_analysis_uses_m15_causal_memory_verdict(
    tmp_path, monkeypatch
) -> None:
    from powersignals_engine import engine as engine_module
    from powersignals_engine.config import load_settings
    from powersignals_engine.engine import Engine

    instrument = get_instrument("EUR/USD")
    series = make_series("EUR/USD")
    at = series[Timeframe.M15][-1].close_time
    settings = load_settings(
        {
            "POWERSIGNALS_DATA_MODE": "simulated",
            "POWERSIGNALS_DB_PATH": str(tmp_path / "memory.db"),
            "POWERSIGNALS_INSTRUMENTS": "EUR/USD",
            "POWERSIGNALS_HISTORY_COUNT": "260",
        }
    )
    engine = Engine(settings)
    for timeframe, candles in series.items():
        engine.series[instrument.key][timeframe] = list(candles)
    calls: list[int] = []
    disagreement = verdict(long_agreement=0.0, short_agreement=1.0)

    def fake_memory(candles, **kwargs):
        calls.append(len(candles))
        return disagreement

    monkeypatch.setattr(engine_module, "compute_memory_verdict", fake_memory)
    try:
        import asyncio

        asyncio.run(engine.run_analysis(instrument, now=at, publish=False))
        score = engine.latest_scores[instrument.key]
        assert calls == [len(series[Timeframe.M15])]
        assert any("Analog memory disagrees" in item for item in score.conflicts)
        assert score.confidence <= 64
        assert engine.repository.list_signals(limit=10) == []
    finally:
        engine.repository.close()


def test_memory_guard_cannot_be_bypassed_by_strategy_override() -> None:
    analysis = base_analysis()
    overridden = score_decision(
        analysis,
        decision(Direction.BUY, overrides=("counter_trend_reversal",)),
        1.0,
        memory=verdict(long_agreement=0.1, short_agreement=0.9),
    )
    assert overridden.confidence <= 64
    assert any("Analog memory disagrees" in item for item in overridden.conflicts)
    assert "strategy override recorded" in overridden.explanation
    assert MEMORY_MIN_AGREEMENT == 0.40
