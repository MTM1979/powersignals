"""Per-strategy edge study on public H4/H1/M15 history.

Pre-registered plan: docs/EDGE_EVALUATION_PLAN.md. Each strategy is evaluated
standalone on development (2014-2018) and holdout (2019-2020) periods, gross
and net of assumed costs, with bootstrap confidence intervals and a
random-entry benchmark using the same exits. Data is not committed.

Usage (from backend/):
    python scripts/strategy_edge_study.py <data-dir> --workers 4 \
        --output edge_raw.json --summary edge_summary.json
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
import sys
import time
from array import array
from bisect import bisect_left, bisect_right
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

BACKEND = Path(__file__).resolve().parents[1]
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from powersignals_engine.analysis import TimeframeAnalysis, analyze_market  # noqa: E402
from powersignals_engine.backtest import Backtester, BacktestRequest  # noqa: E402
from powersignals_engine.instruments import get_instrument  # noqa: E402
from powersignals_engine.models import (  # noqa: E402
    Candle,
    Direction,
    Timeframe,
    iso,
)

from fast_analysis import (  # noqa: E402
    assemble_market_analysis,
    fast_timeframe_analysis,
)
from powersignals_engine.risk import build_risk_plan  # noqa: E402
from powersignals_engine.scoring import score_decision  # noqa: E402
from powersignals_engine.sessions import session_quality  # noqa: E402
from powersignals_engine.strategies import (  # noqa: E402
    ema_trend_following,
    forex_specialist,
    gold_silver_specialist,
    momentum_breakout,
    support_resistance_reversal,
    trend_pullback,
)

UTC = timezone.utc
NEW_YORK = ZoneInfo("America/New_York")
REQUIRED = (Timeframe.H4, Timeframe.H1, Timeframe.M15)
FRAMES = {Timeframe.M15: "m15", Timeframe.H1: "h1", Timeframe.H4: "h4"}
DEV_START = datetime(2014, 1, 1, tzinfo=UTC)
DEV_END = datetime(2019, 1, 1, tzinfo=UTC)
HOLDOUT_END = datetime(2021, 1, 1, tzinfo=UTC)
PERIODS = ("dev", "holdout")
MODES = ("gross", "net")
INSTRUMENTS = ("EUR/USD", "GBP/USD", "USD/JPY", "XAU/USD")
# Assumed full spread in ticks: research assumptions, not broker quotes.
SPREADS = {"EUR/USD": 10, "GBP/USD": 14, "USD/JPY": 12, "XAU/USD": 30}
STRATEGY_FUNCTIONS = (
    ("ema_trend", ema_trend_following),
    ("momentum_breakout", momentum_breakout),
    ("trend_pullback", trend_pullback),
    ("support_resistance_reversal", support_resistance_reversal),
    ("gold_silver_specialist", gold_silver_specialist),
    ("forex_specialist", forex_specialist),
)
STRATEGY_NAMES = tuple(name for name, _ in STRATEGY_FUNCTIONS)
MAX_HOLD_BARS = 96
BASE_SEED = 1979


def load_candles(root: Path, key: str, timeframe: Timeframe) -> list[Candle]:
    symbol = key.replace("/", "")
    tick = get_instrument(key).tick_size
    path = root / symbol / f"{symbol}{FRAMES[timeframe]}.csv"
    candles: list[Candle] = []
    with path.open(newline="") as handle:
        for row in csv.DictReader(handle):
            local = datetime.fromisoformat(row["Date"]) - timedelta(hours=7)
            opened = local.replace(tzinfo=NEW_YORK).astimezone(UTC)
            o, h, low, c = (
                round(float(row[name]) * tick, 6)
                for name in ("open", "high", "low", "close")
            )
            candles.append(
                Candle(
                    symbol=key,
                    timeframe=timeframe,
                    open_time=opened,
                    close_time=opened + timeframe.delta,
                    open=o,
                    high=h,
                    low=low,
                    close=c,
                )
            )
    return candles


def period_bounds(
    close_times: list[datetime],
    start: datetime,
    end: datetime,
) -> tuple[int, int]:
    return bisect_left(close_times, start), bisect_left(close_times, end)


def summarise(values: list[float]) -> dict[str, float | int | None]:
    total = len(values)
    wins = [value for value in values if value > 0]
    losses = [value for value in values if value <= 0]
    gross_win = sum(wins)
    gross_loss = abs(sum(losses))
    cumulative = peak = drawdown = 0.0
    for value in values:
        cumulative += value
        peak = max(peak, cumulative)
        drawdown = max(drawdown, peak - cumulative)
    return {
        "trades": total,
        "wins": len(wins),
        "winRate": round(len(wins) / total, 4) if total else None,
        "totalR": round(sum(values), 4),
        "avgR": round(sum(values) / total, 4) if total else None,
        "profitFactor": round(gross_win / gross_loss, 4) if gross_loss > 0 else None,
        "maxDrawdownR": round(drawdown, 4),
    }


def bootstrap_ci(
    values: list[float],
    *,
    resamples: int = 10000,
    seed: int = BASE_SEED,
) -> tuple[float | None, float | None]:
    if not values:
        return None, None
    if len(values) == 1:
        return float(values[0]), float(values[0])
    rng = random.Random(seed)
    n = len(values)
    means: list[float] = []
    for _ in range(resamples):
        total = 0.0
        for _ in range(n):
            total += values[rng.randrange(n)]
        means.append(total / n)
    means.sort()
    low = means[int(0.025 * (resamples - 1))]
    high = means[int(0.975 * (resamples - 1))]
    return low, high


def simulate_trade_stream(
    start_idx: int,
    end_idx: int,
    signals: dict[int, tuple[Direction, int]],
    r_by_direction: dict[Direction, list[float] | array],
    exit_by_direction: dict[Direction, list[int] | array],
) -> dict[str, object]:
    values: list[float] = []
    longs = shorts = risk_rejected = 0
    index = start_idx
    while index < end_idx - 1:
        signal = signals.get(index)
        if signal is None:
            index += 1
            continue
        direction, _confidence = signal
        r_value = r_by_direction[direction][index]
        if not math.isfinite(r_value):
            risk_rejected += 1
            index += 1
            continue
        values.append(float(r_value))
        if direction is Direction.BUY:
            longs += 1
        else:
            shorts += 1
        exit_index = int(exit_by_direction[direction][index])
        index = max(index + 1, exit_index + 1)
    return {
        "rValues": values,
        "longs": longs,
        "shorts": shorts,
        "riskRejected": risk_rejected,
    }


def random_entry_means(
    buy_values: list[float],
    sell_values: list[float],
    longs: int,
    shorts: int,
    *,
    runs: int = 1000,
    seed: int = BASE_SEED,
) -> list[float]:
    total = longs + shorts
    if total == 0:
        return []
    if longs > len(buy_values) or shorts > len(sell_values):
        raise ValueError("Random schedule count exceeds available valid bars.")
    rng = random.Random(seed)
    means: list[float] = []
    for _ in range(runs):
        selected = rng.sample(buy_values, longs) if longs else []
        if shorts:
            selected.extend(rng.sample(sell_values, shorts))
        means.append(sum(selected) / total)
    return means


def p_value(actual_mean: float, random_means: list[float]) -> float:
    if not random_means:
        return 1.0
    count = sum(1 for value in random_means if value >= actual_mean)
    return (1 + count) / (1 + len(random_means))


def pool_random_means(
    trade_counts: list[int],
    means_by_instrument: list[list[float]],
    runs: int,
) -> list[float]:
    active = [
        (count, means)
        for count, means in zip(trade_counts, means_by_instrument)
        if count > 0
    ]
    if not active:
        return []
    total = sum(count for count, _ in active)
    return [
        sum(count * means[run] for count, means in active) / total
        for run in range(runs)
    ]


def _seed_for(instrument_index: int, strategy_index: int, period_index: int, mode_index: int) -> int:
    return BASE_SEED + instrument_index * 100000 + strategy_index * 1000 + period_index * 100 + mode_index * 10


def _outcome_for_bar(
    backtester: Backtester,
    instrument,
    m15: list[Candle],
    bar_index: int,
    direction: Direction,
    atr: float,
    period_end: int,
) -> tuple[float, int] | None:
    if bar_index + 1 >= period_end:
        return None
    tick = instrument.tick_size
    costs = backtester.request_costs()
    entry = m15[bar_index + 1].open + direction.sign * (
        costs["half_spread"] + costs["slippage"]
    ) * tick
    risk = build_risk_plan(
        instrument,
        direction,
        entry,
        atr,
        stop_atr=backtester.stop_atr,
        min_stop_ticks=backtester.min_stop_ticks,
        spread_ticks=backtester.spread_ticks,
    )
    if not risk.valid:
        return None
    trade = backtester._simulate(
        direction,
        risk,
        m15,
        bar_index + 1,
        min(period_end, bar_index + 1 + MAX_HOLD_BARS),
    )
    if trade is None:
        return None
    return float(trade.r_multiple), int(trade.exit_index)


def run_instrument(
    root: Path,
    key: str,
    *,
    bootstrap_resamples: int = 10000,
    random_runs: int = 1000,
    steps_per_period: int = 0,
) -> dict[str, object]:
    started = time.perf_counter()
    instrument = get_instrument(key)
    instrument_index = INSTRUMENTS.index(key)
    series = {timeframe: load_candles(root, key, timeframe) for timeframe in REQUIRED}
    m15 = series[Timeframe.M15]
    close_times = {timeframe: [c.close_time for c in items] for timeframe, items in series.items()}
    total_bars = len(m15)

    raw_bounds = {
        "dev": period_bounds(close_times[Timeframe.M15], DEV_START, DEV_END),
        "holdout": period_bounds(close_times[Timeframe.M15], DEV_END, HOLDOUT_END),
    }
    bounds: dict[str, tuple[int, int]] = {}
    for period, (start, end) in raw_bounds.items():
        if steps_per_period:
            end = min(end, start + steps_per_period + 1)
        bounds[period] = (start, end)

    backtesters = {
        "gross": Backtester(
            instrument,
            BacktestRequest(instrument=key, max_hold_bars=MAX_HOLD_BARS),
            spread_ticks=0.0,
            slippage_ticks=0.0,
            required=REQUIRED,
        ),
        "net": Backtester(
            instrument,
            BacktestRequest(instrument=key, max_hold_bars=MAX_HOLD_BARS),
            spread_ticks=float(SPREADS[key]),
            slippage_ticks=float(SPREADS[key]) / 5.0,
            required=REQUIRED,
        ),
    }

    nan = float("nan")
    outcome_r: dict[tuple[str, Direction], array] = {}
    outcome_exit: dict[tuple[str, Direction], array] = {}
    for mode in MODES:
        for direction in (Direction.BUY, Direction.SELL):
            outcome_r[(mode, direction)] = array("d", [nan]) * total_bars
            outcome_exit[(mode, direction)] = array("i", [-1]) * total_bars

    signals: dict[str, dict[str, dict[int, tuple[Direction, int]]]] = {
        period: {name: {} for name in STRATEGY_NAMES} for period in PERIODS
    }
    decision_bars: dict[str, int] = {}

    for period in PERIODS:
        p_start, p_end = bounds[period]
        decision_bars[period] = 0
        # Higher-timeframe analyses only change when a new H1/H4 candle closes;
        # cache them by the slice end index (at most 320 candles per slice).
        timeframe_cache: dict[Timeframe, tuple[int, TimeframeAnalysis | None]] = {}
        for i in range(p_start, p_end - 1):
            as_of = m15[i].close_time
            quality, _ = session_quality(instrument, as_of)
            if quality <= 0:
                continue
            end_indices: dict[Timeframe, int] = {}
            enough = True
            for timeframe in REQUIRED:
                end = bisect_right(close_times[timeframe], as_of)
                if end < 30:
                    enough = False
                    break
                end_indices[timeframe] = end
            if not enough:
                continue
            m15_end = end_indices[Timeframe.M15]
            analyses: dict[Timeframe, TimeframeAnalysis] = {}
            m15_frame = fast_timeframe_analysis(
                m15[max(0, m15_end - 320) : m15_end], Timeframe.M15
            )
            if m15_frame is None:
                continue
            analyses[Timeframe.M15] = m15_frame
            missing = False
            for timeframe in (Timeframe.H4, Timeframe.H1):
                end = end_indices[timeframe]
                cached = timeframe_cache.get(timeframe)
                if cached is None or cached[0] != end:
                    cached = (
                        end,
                        fast_timeframe_analysis(
                            series[timeframe][max(0, end - 320) : end], timeframe
                        ),
                    )
                    timeframe_cache[timeframe] = cached
                if cached[1] is None:
                    missing = True
                    break
                analyses[timeframe] = cached[1]
            if missing:
                continue
            analysis = assemble_market_analysis(instrument, analyses, REQUIRED)
            if analysis is None:
                continue
            frame = analysis.series[Timeframe.M15]
            if frame.atr is None or frame.atr <= 0:
                continue
            decision_bars[period] += 1

            for mode in MODES:
                backtester = backtesters[mode]
                for direction in (Direction.BUY, Direction.SELL):
                    outcome = _outcome_for_bar(
                        backtester,
                        instrument,
                        m15,
                        i,
                        direction,
                        frame.atr,
                        p_end,
                    )
                    if outcome is not None:
                        r_value, exit_index = outcome
                        outcome_r[(mode, direction)][i] = r_value
                        outcome_exit[(mode, direction)][i] = exit_index

            for name, strategy in STRATEGY_FUNCTIONS:
                try:
                    decision = strategy(instrument, analysis)
                except (ValueError, TypeError):
                    decision = None
                if decision is None:
                    continue
                score = score_decision(
                    analysis,
                    decision,
                    quality,
                    minimum_confidence=65,
                )
                if score.publishable and score.direction is decision.direction:
                    signals[period][name][i] = (decision.direction, score.confidence)

    strategies_result: dict[str, dict[str, dict[str, object]]] = {}
    for strategy_index, name in enumerate(STRATEGY_NAMES):
        strategies_result[name] = {}
        for period_index, period in enumerate(PERIODS):
            p_start, p_end = bounds[period]
            strategies_result[name][period] = {}
            for mode_index, mode in enumerate(MODES):
                seed = _seed_for(instrument_index, strategy_index, period_index, mode_index)
                stream = simulate_trade_stream(
                    p_start,
                    p_end,
                    signals[period][name],
                    {
                        Direction.BUY: outcome_r[(mode, Direction.BUY)],
                        Direction.SELL: outcome_r[(mode, Direction.SELL)],
                    },
                    {
                        Direction.BUY: outcome_exit[(mode, Direction.BUY)],
                        Direction.SELL: outcome_exit[(mode, Direction.SELL)],
                    },
                )
                values = stream["rValues"]
                buy_values = [
                    float(outcome_r[(mode, Direction.BUY)][idx])
                    for idx in range(p_start, p_end - 1)
                    if math.isfinite(outcome_r[(mode, Direction.BUY)][idx])
                ]
                sell_values = [
                    float(outcome_r[(mode, Direction.SELL)][idx])
                    for idx in range(p_start, p_end - 1)
                    if math.isfinite(outcome_r[(mode, Direction.SELL)][idx])
                ]
                random_means = random_entry_means(
                    buy_values,
                    sell_values,
                    int(stream["longs"]),
                    int(stream["shorts"]),
                    runs=random_runs,
                    seed=seed,
                )
                mean_r = sum(values) / len(values) if values else None
                ci_low, ci_high = bootstrap_ci(
                    values,
                    resamples=bootstrap_resamples,
                    seed=seed,
                )
                summary = summarise(values)
                summary["ciLow"] = round(ci_low, 4) if ci_low is not None else None
                summary["ciHigh"] = round(ci_high, 4) if ci_high is not None else None
                summary["randomP"] = (
                    round(p_value(mean_r, random_means), 4)
                    if mean_r is not None
                    else 1.0
                )
                summary["signals"] = len(signals[period][name])
                summary["riskRejected"] = int(stream["riskRejected"])
                strategies_result[name][period][mode] = {
                    "summary": summary,
                    "rValues": values,
                    "longs": int(stream["longs"]),
                    "shorts": int(stream["shorts"]),
                    "randomMeans": random_means,
                }

    period_meta = {}
    for period in PERIODS:
        p_start, p_end = bounds[period]
        period_meta[period] = {
            "firstDecision": iso(m15[p_start].open_time) if p_start < total_bars else None,
            "lastBar": iso(m15[p_end - 1].close_time) if p_end > 0 else None,
            "decisionBars": decision_bars[period],
        }
    return {
        "instrument": key,
        "elapsedSeconds": round(time.perf_counter() - started, 1),
        "periods": period_meta,
        "strategies": strategies_result,
    }


def _run_instrument_job(args: tuple) -> dict[str, object]:
    root, key, resamples, runs, steps = args
    return run_instrument(
        Path(root),
        key,
        bootstrap_resamples=resamples,
        random_runs=runs,
        steps_per_period=steps,
    )


def build_summary(raw: dict[str, object]) -> dict[str, object]:
    runs = int(raw["config"]["randomRuns"])
    resamples = int(raw["config"]["bootstrapResamples"])
    instruments = list(raw["instruments"].keys())
    pooled: dict[str, dict[str, dict[str, object]]] = {}
    verdicts: dict[str, dict[str, object]] = {}

    for strategy_index, name in enumerate(STRATEGY_NAMES):
        pooled[name] = {}
        for period_index, period in enumerate(PERIODS):
            pooled[name][period] = {}
            for mode_index, mode in enumerate(MODES):
                values: list[float] = []
                counts: list[int] = []
                random_lists: list[list[float]] = []
                signals = risk_rejected = 0
                for key in instruments:
                    cell = raw["instruments"][key]["strategies"][name][period][mode]
                    values.extend(cell["rValues"])
                    counts.append(len(cell["rValues"]))
                    random_lists.append(cell["randomMeans"])
                    signals += int(cell["summary"]["signals"])
                    risk_rejected += int(cell["summary"]["riskRejected"])
                random_means = pool_random_means(counts, random_lists, runs)
                mean_r = sum(values) / len(values) if values else None
                ci_low, ci_high = bootstrap_ci(
                    values,
                    resamples=resamples,
                    seed=BASE_SEED + strategy_index * 100 + period_index * 10 + mode_index,
                )
                summary = summarise(values)
                summary["ciLow"] = round(ci_low, 4) if ci_low is not None else None
                summary["ciHigh"] = round(ci_high, 4) if ci_high is not None else None
                summary["randomP"] = (
                    round(p_value(mean_r, random_means), 4) if mean_r is not None else 1.0
                )
                summary["signals"] = signals
                summary["riskRejected"] = risk_rejected
                pooled[name][period][mode] = {
                    "summary": summary,
                    "rValues": values,
                    "randomMeans": random_means,
                }

    for name in STRATEGY_NAMES:
        holdout_net = pooled[name]["holdout"]["net"]["summary"]
        dev_net = pooled[name]["dev"]["net"]["summary"]
        dev_gross = pooled[name]["dev"]["gross"]["summary"]
        holdout_gross = pooled[name]["holdout"]["gross"]["summary"]
        criteria = {
            "tradesAtLeast200": (holdout_net["trades"] or 0) >= 200,
            "netMeanPositive": (holdout_net["avgR"] or 0.0) > 0,
            "ciAboveZero": (holdout_net["ciLow"] or 0.0) > 0,
            "beatsRandom": (holdout_net["randomP"] or 1.0) < 0.05,
            "devNetPositive": (dev_net["avgR"] or 0.0) > 0,
        }
        primary_pass = all(
            criteria[key]
            for key in ("tradesAtLeast200", "netMeanPositive", "ciAboveZero", "beatsRandom")
        )
        gross_edge_both = (
            (dev_gross["avgR"] or 0.0) > 0 and (holdout_gross["avgR"] or 0.0) > 0
        )
        if primary_pass and criteria["devNetPositive"]:
            verdict = "KEEP"
        elif gross_edge_both:
            verdict = "FIX"
        else:
            verdict = "RETIRE"
        verdicts[name] = {
            "verdict": verdict,
            "criteria": criteria,
            "primaryPass": primary_pass,
            "grossEdgeBoth": gross_edge_both,
        }
    return {
        "pooled": pooled,
        "verdicts": verdicts,
    }


def _strip_summary_for_json(raw: dict[str, object], summary: dict[str, object]) -> dict[str, object]:
    """Return a compact view without bulky raw R lists for SQLite/docs."""

    compact_pooled = {}
    for name, periods in summary["pooled"].items():
        compact_pooled[name] = {}
        for period, modes in periods.items():
            compact_pooled[name][period] = {}
            for mode, cell in modes.items():
                compact_pooled[name][period][mode] = cell["summary"]
    return {
        "config": raw["config"],
        "instruments": raw["instruments"],
        "pooled": compact_pooled,
        "verdicts": summary["verdicts"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, nargs="?")
    parser.add_argument("--from-raw", type=Path)
    parser.add_argument("--instruments", default=",".join(INSTRUMENTS))
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--steps", type=int, default=0, help="smoke-test decision bars per period; 0 = full")
    parser.add_argument("--random-runs", type=int, default=1000)
    parser.add_argument("--bootstrap-resamples", type=int, default=10000)
    parser.add_argument("--output", type=Path, default=Path("edge_raw.json"))
    parser.add_argument("--summary", type=Path, default=Path("edge_summary.json"))
    parser.add_argument("--compact", type=Path, default=Path("edge_summary_compact.json"))
    args = parser.parse_args()

    if args.from_raw:
        raw = json.loads(args.from_raw.read_text())
    else:
        if args.data is None:
            parser.error("data directory is required unless --from-raw is used")
        keys = [key.strip() for key in args.instruments.split(",") if key.strip()]
        config = {
            "dataSource": "ejtraderLabs/historical-data (Apache-2.0)",
            "timeframes": [frame.value for frame in REQUIRED],
            "devStart": iso(DEV_START),
            "devEnd": iso(DEV_END),
            "holdoutEnd": iso(HOLDOUT_END),
            "spreadsTicks": SPREADS,
            "slippageFractionOfSpread": 0.2,
            "maxHoldBars": MAX_HOLD_BARS,
            "minConfidence": 65,
            "bootstrapResamples": args.bootstrap_resamples,
            "randomRuns": args.random_runs,
            "seed": BASE_SEED,
            "stepsPerPeriod": args.steps,
            "costModel": "entry/stop/time pay half spread + slippage; target pays half spread; spread>=20% of stop rejects",
        }
        started = time.perf_counter()
        jobs = [
            (str(args.data), key, args.bootstrap_resamples, args.random_runs, args.steps)
            for key in keys
        ]
        if args.workers > 1 and len(jobs) > 1:
            with ProcessPoolExecutor(max_workers=args.workers) as pool:
                results = list(pool.map(_run_instrument_job, jobs))
        else:
            results = [_run_instrument_job(job) for job in jobs]
        raw = {
            "config": config,
            "instruments": {result["instrument"]: result for result in results},
            "elapsedSeconds": round(time.perf_counter() - started, 1),
        }
        args.output.write_text(json.dumps(raw, indent=1))

    summary = build_summary(raw)
    summary["config"] = raw["config"]
    args.summary.write_text(json.dumps(summary, indent=1))
    args.compact.write_text(json.dumps(_strip_summary_for_json(raw, summary), indent=1))
    print(json.dumps(_strip_summary_for_json(raw, summary)["verdicts"], indent=1))
    print(
        json.dumps(
            {
                name: {
                    "trades": summary["pooled"][name]["holdout"]["net"]["summary"]["trades"],
                    "avgR": summary["pooled"][name]["holdout"]["net"]["summary"]["avgR"],
                    "ciLow": summary["pooled"][name]["holdout"]["net"]["summary"]["ciLow"],
                    "ciHigh": summary["pooled"][name]["holdout"]["net"]["summary"]["ciHigh"],
                    "randomP": summary["pooled"][name]["holdout"]["net"]["summary"]["randomP"],
                }
                for name in STRATEGY_NAMES
            },
            indent=1,
        )
    )


if __name__ == "__main__":
    main()
