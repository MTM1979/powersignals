from __future__ import annotations

import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import strategy_edge_study as study  # noqa: E402

from powersignals_engine.models import Direction  # noqa: E402

UTC = timezone.utc


def test_summarise_reports_r_metrics_and_drawdown() -> None:
    summary = study.summarise([1.0, -1.0, 3.0, -0.5])
    assert summary["trades"] == 4
    assert summary["wins"] == 2
    assert summary["winRate"] == pytest.approx(0.5)
    assert summary["totalR"] == pytest.approx(2.5)
    assert summary["avgR"] == pytest.approx(0.625)
    assert summary["profitFactor"] == pytest.approx(round(4.0 / 1.5, 4))
    # Cumulative: 1, 0, 3, 2.5 -> largest peak-to-trough fall is 1 -> 0.
    assert summary["maxDrawdownR"] == pytest.approx(1.0)


def test_summarise_handles_empty_and_no_losses() -> None:
    empty = study.summarise([])
    assert empty["trades"] == 0
    assert empty["avgR"] is None
    assert empty["profitFactor"] is None
    wins = study.summarise([1.0, 2.0])
    assert wins["profitFactor"] is None
    assert wins["maxDrawdownR"] == 0.0


def test_bootstrap_ci_is_deterministic_and_brackets_mean() -> None:
    values = [float(index) for index in range(1, 21)]
    low_a, high_a = study.bootstrap_ci(values, resamples=500, seed=1979)
    low_b, high_b = study.bootstrap_ci(values, resamples=500, seed=1979)
    assert (low_a, high_a) == (low_b, high_b)
    assert low_a is not None and high_a is not None
    assert low_a < sum(values) / len(values) < high_a
    assert study.bootstrap_ci([], resamples=500) == (None, None)
    assert study.bootstrap_ci([1.0], resamples=500) == (1.0, 1.0)


def test_period_bounds_use_close_time_half_open_intervals() -> None:
    base = datetime(2020, 1, 1, tzinfo=UTC)
    closes = [base + timedelta(minutes=15 * index) for index in range(10)]
    start = base + timedelta(minutes=30)
    end = base + timedelta(minutes=75)
    assert study.period_bounds(closes, start, end) == (2, 5)


def test_trade_stream_skips_overlaps_and_counts_risk_rejections() -> None:
    n = 20
    signals = {
        1: (Direction.BUY, 70),
        2: (Direction.BUY, 75),  # skipped because trade from 1 exits at 5
        6: (Direction.SELL, 80),
        12: (Direction.BUY, 90),  # risk rejected, then next bar can fire
        13: (Direction.BUY, 90),
    }
    r = {
        Direction.BUY: [math.nan] * n,
        Direction.SELL: [math.nan] * n,
    }
    exit_index = {
        Direction.BUY: [-1] * n,
        Direction.SELL: [-1] * n,
    }
    r[Direction.BUY][1] = 2.0
    exit_index[Direction.BUY][1] = 5
    r[Direction.SELL][6] = -1.0
    exit_index[Direction.SELL][6] = 11
    # Bar 12 BUY is invalid (nan). Bar 13 BUY is valid and fires.
    r[Direction.BUY][13] = 1.0
    exit_index[Direction.BUY][13] = 14

    result = study.simulate_trade_stream(
        start_idx=0,
        end_idx=len(r[Direction.BUY]) - 1,
        signals=signals,
        r_by_direction=r,
        exit_by_direction=exit_index,
    )
    assert result["rValues"] == [2.0, -1.0, 1.0]
    assert result["longs"] == 2
    assert result["shorts"] == 1
    assert result["riskRejected"] == 1


def test_trade_stream_ignores_signal_at_last_bar() -> None:
    n = 5
    signals = {4: (Direction.BUY, 90)}
    r = {Direction.BUY: [math.nan] * n, Direction.SELL: [math.nan] * n}
    exits = {Direction.BUY: [-1] * n, Direction.SELL: [-1] * n}
    r[Direction.BUY][4] = 1.0
    result = study.simulate_trade_stream(0, n, signals, r, exits)
    assert result["rValues"] == []


def test_random_entry_means_match_directory_mix_and_p_value() -> None:
    buy_values = [1.0, 2.0, 3.0, 4.0]
    sell_values = [-1.0, -2.0]
    means = study.random_entry_means(
        buy_values,
        sell_values,
        longs=4,
        shorts=2,
        runs=50,
        seed=1979,
    )
    assert len(means) == 50
    expected = (sum(buy_values) + sum(sell_values)) / 6.0
    assert all(value == pytest.approx(expected) for value in means)
    assert study.p_value(actual_mean=1.0, random_means=means) == pytest.approx(
        (1 + sum(value >= 1.0 for value in means)) / 51.0
    )
    assert study.p_value(actual_mean=10.0, random_means=[]) == 1.0


def test_random_entry_means_are_deterministic_per_seed() -> None:
    a = study.random_entry_means([1.0, -1.0, 2.0], [-2.0, 0.5], 2, 1, runs=10, seed=7)
    b = study.random_entry_means([1.0, -1.0, 2.0], [-2.0, 0.5], 2, 1, runs=10, seed=7)
    assert a == b


def test_pool_random_means_weights_by_trade_count() -> None:
    pooled = study.pool_random_means(
        [2, 3],
        [[1.0, 2.0], [10.0, 20.0]],
        runs=2,
    )
    assert pooled == pytest.approx([(2 * 1.0 + 3 * 10.0) / 5, (2 * 2.0 + 3 * 20.0) / 5])
    assert study.pool_random_means([0, 0], [[1.0], [2.0]], runs=2) == []


def _synthetic_candles(count: int, timeframe, seed: int = 7):
    import random
    from powersignals_engine.models import Candle, Timeframe

    rng = random.Random(seed)
    start = datetime(2020, 1, 1, tzinfo=UTC)
    price = 100.0
    candles = []
    step = timeframe.delta
    for index in range(count):
        opened = start + step * index
        drift = rng.gauss(0.0, 0.8)
        close = max(1.0, price + drift)
        high = max(price, close) + abs(rng.gauss(0.0, 0.5))
        low = max(0.5, min(price, close) - abs(rng.gauss(0.0, 0.5)))
        candles.append(
            Candle(
                symbol="TEST",
                timeframe=timeframe,
                open_time=opened,
                close_time=opened + step,
                open=price,
                high=high,
                low=low,
                close=close,
            )
        )
        price = close
    return candles


def test_fast_timeframe_analysis_matches_live_analysis() -> None:
    from powersignals_engine.analysis import analyze_timeframe
    from powersignals_engine.models import Timeframe

    fast_analysis = __import__("fast_analysis")
    for timeframe in (Timeframe.M15, Timeframe.H1, Timeframe.H4):
        for count in (25, 61, 215, 320):
            candles = _synthetic_candles(count, timeframe)
            expected = analyze_timeframe(candles, timeframe)
            actual = fast_analysis.fast_timeframe_analysis(candles, timeframe)
            assert actual is not None and expected is not None
            for field in expected.__dataclass_fields__:
                left = getattr(expected, field)
                right = getattr(actual, field)
                if isinstance(left, float) and isinstance(right, float):
                    assert right == pytest.approx(left, rel=1e-12, abs=1e-12), field
                else:
                    assert right == left, field


def test_fast_analysis_returns_none_below_twenty_candles() -> None:
    from powersignals_engine.models import Timeframe

    fast_analysis = __import__("fast_analysis")
    candles = _synthetic_candles(19, Timeframe.M15)
    assert fast_analysis.fast_timeframe_analysis(candles, Timeframe.M15) is None


def _fake_raw_cell(values: list[float], runs: int = 4) -> dict[str, object]:
    mean = sum(values) / len(values) if values else 0.0
    return {
        "summary": {"signals": len(values), "riskRejected": 0},
        "rValues": list(values),
        "randomMeans": [0.0] * runs,
    }


def _fake_raw(strategy_values: dict[str, dict[str, dict[str, list[float]]]]) -> dict[str, object]:
    instruments = list(study.INSTRUMENTS)
    runs = 24
    raw_instruments: dict[str, object] = {}
    for key in instruments:
        strategies: dict[str, object] = {}
        for name in study.STRATEGY_NAMES:
            strategies[name] = {}
            for period in study.PERIODS:
                strategies[name][period] = {}
                for mode in study.MODES:
                    values = strategy_values.get(name, {}).get(period, {}).get(mode, [])
                    strategies[name][period][mode] = _fake_raw_cell(values, runs)
        raw_instruments[key] = {"strategies": strategies}
    return {
        "config": {"randomRuns": runs, "bootstrapResamples": 20},
        "instruments": raw_instruments,
    }


def test_build_summary_keep_fix_retire_rules() -> None:
    # 50 trades per instrument x 4 instruments = 200 trades.
    edge = [1.0] * 50
    loss = [-1.0] * 50
    raw = _fake_raw(
        {
            "ema_trend": {
                "dev": {"gross": edge, "net": edge},
                "holdout": {"gross": edge, "net": edge},
            },
            "momentum_breakout": {
                "dev": {"gross": edge, "net": loss},
                "holdout": {"gross": edge, "net": loss},
            },
            "trend_pullback": {
                "dev": {"gross": loss, "net": loss},
                "holdout": {"gross": loss, "net": loss},
            },
        }
    )
    summary = study.build_summary(raw)
    assert summary["verdicts"]["ema_trend"]["verdict"] == "KEEP"
    assert summary["verdicts"]["momentum_breakout"]["verdict"] == "FIX"
    assert summary["verdicts"]["trend_pullback"]["verdict"] == "RETIRE"
    # No edge: 200 trades all losing cannot pass the trade-count test for KEEP.
    raw_small = _fake_raw({})
    summary_small = study.build_summary(raw_small)
    assert summary_small["verdicts"]["ema_trend"]["verdict"] == "RETIRE"
    assert summary_small["verdicts"]["ema_trend"]["criteria"]["tradesAtLeast200"] is False


def test_assemble_market_analysis_matches_live() -> None:
    from powersignals_engine.analysis import analyze_market
    from powersignals_engine.instruments import get_instrument
    from powersignals_engine.models import Timeframe

    fast_analysis = __import__("fast_analysis")
    instrument = get_instrument("EUR/USD")
    series = {
        timeframe: _synthetic_candles(220, timeframe, seed=index + 1)
        for index, timeframe in enumerate(study.REQUIRED)
    }
    expected = analyze_market(instrument, series, required=study.REQUIRED)
    assembled = fast_analysis.assemble_market_analysis(
        instrument,
        {
            timeframe: fast_analysis.fast_timeframe_analysis(candles, timeframe)
            for timeframe, candles in series.items()
        },
        study.REQUIRED,
    )
    assert expected is not None and assembled is not None
    assert assembled.bias is expected.bias
    assert assembled.confluence is expected.confluence
    assert assembled.confluence_score == pytest.approx(expected.confluence_score)
    assert assembled.conflicts == expected.conflicts
    assert assembled.summary == expected.summary
    assert set(assembled.series) == set(expected.series)
