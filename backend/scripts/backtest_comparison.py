"""Compare backtest results with and without the analog-memory guard.

Research helper only. It fetches public history through the same provider
adapters the engine uses, runs the deterministic backtester twice on the same
candles, and prints (optionally saves) a JSON comparison. Results are historical
observations, never a profitability claim.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from powersignals_engine.backtest import BacktestRequest, Backtester
from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import Timeframe
from powersignals_engine.providers.ccxt import CcxtProvider
from powersignals_engine.providers.deriv import DerivProvider

REQUIRED = (
    Timeframe.M1,
    Timeframe.M5,
    Timeframe.M15,
    Timeframe.H1,
    Timeframe.H4,
    Timeframe.D1,
)
DEFAULT_COUNTS = {
    Timeframe.M1: 5000,
    Timeframe.M5: 3000,
    Timeframe.M15: 900,
    Timeframe.H1: 600,
    Timeframe.H4: 400,
    Timeframe.D1: 200,
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", choices=("ccxt", "deriv"), required=True)
    parser.add_argument("--instrument", required=True)
    parser.add_argument("--bars", type=int, default=600)
    parser.add_argument("--max-hold-bars", type=int, default=96)
    parser.add_argument("--walk-forward", type=float, default=0.7)
    parser.add_argument("--min-confidence", type=int, default=65)
    parser.add_argument("--spread-ticks", type=float, default=1.0)
    parser.add_argument("--slippage-ticks", type=float, default=0.5)
    parser.add_argument("--output", type=Path)
    return parser.parse_args()


def build_provider(kind: str):
    if kind == "ccxt":
        return CcxtProvider(exchanges=("binance", "bybit", "okx"))
    return DerivProvider(timeout=30)


def compact(result: dict[str, Any]) -> dict[str, Any]:
    metrics = result["overall"]["metrics"]
    baseline = result["overall"]["baseline"]
    keys = (
        "trades",
        "setups",
        "winRate",
        "totalR",
        "averageR",
        "profitFactor",
        "maxDrawdownR",
        "ambiguousStops",
        "rejected",
    )
    return {
        "request": result["request"],
        "overall": {
            "metrics": {key: metrics[key] for key in keys},
            "baseline": {
                key: baseline[key]
                for key in ("trades", "winRate", "totalR", "maxDrawdownR")
            },
        },
        "segments": [
            {
                "label": segment["label"],
                "barsExamined": segment["barsExamined"],
                "setups": segment["setups"],
                "metrics": {
                    key: segment["metrics"][key] for key in keys
                },
                "baseline": {
                    key: segment["baseline"][key]
                    for key in ("trades", "winRate", "totalR", "maxDrawdownR")
                },
            }
            for segment in result["segments"]
        ],
        "sampleSizes": result["sampleSizes"],
        "warnings": result["warnings"],
    }


async def run(args: argparse.Namespace) -> dict[str, Any]:
    instrument = get_instrument(args.instrument)
    provider = build_provider(args.provider)
    await provider.start()
    try:
        series = {}
        source: dict[str, Any] = {}
        for timeframe in REQUIRED:
            started = time.perf_counter()
            candles = await provider.fetch_candles(
                instrument, timeframe, DEFAULT_COUNTS[timeframe]
            )
            series[timeframe] = candles
            closed = [candle for candle in candles if candle.is_closed]
            source[timeframe.value] = {
                "fetched": len(candles),
                "closed": len(closed),
                "first": closed[0].open_time.isoformat() if closed else None,
                "last": closed[-1].close_time.isoformat() if closed else None,
                "seconds": round(time.perf_counter() - started, 2),
            }
            print(
                f"fetched {timeframe.value}: {len(candles)} "
                f"({len(closed)} closed) in {source[timeframe.value]['seconds']}s",
                file=sys.stderr,
            )
        request = BacktestRequest(
            instrument=instrument.key,
            bars=args.bars,
            max_hold_bars=args.max_hold_bars,
            walk_forward=args.walk_forward,
            min_confidence=args.min_confidence,
        )
        runs: dict[str, Any] = {}
        for guard in (True, False):
            started = time.perf_counter()
            result = Backtester(
                instrument,
                request,
                spread_ticks=args.spread_ticks,
                slippage_ticks=args.slippage_ticks,
                memory_guard=guard,
            ).run(series)
            runs["withGuard" if guard else "withoutGuard"] = compact(result)
            summary = runs["withGuard" if guard else "withoutGuard"]["overall"]
            print(
                f"guard={guard} in {time.perf_counter() - started:.1f}s "
                f"trades={summary['metrics']['trades']} "
                f"totalR={summary['metrics']['totalR']}",
                file=sys.stderr,
            )
        return {
            "generated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "provider": args.provider,
            "instrument": instrument.key,
            "source": source,
            "runs": runs,
            "noLookAhead": True,
            "profitableClaim": False,
        }
    finally:
        await provider.stop()


def main() -> None:
    args = parse_args()
    payload = asyncio.run(run(args))
    text = json.dumps(payload, indent=2, default=str)
    if args.output:
        args.output.write_text(text, encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
