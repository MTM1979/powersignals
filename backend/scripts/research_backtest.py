"""Compare the engine with and without the trade-memory gate on CSV history.

CSV layout: <dir>/<SYMBOL>/<SYMBOL>{m15,h1,h4}.csv with columns
Date,open,high,low,close,tick_volume; Date is the bar open in broker time
(New York + 7 h), prices are integer points. This is the layout of
github.com/ejtraderLabs/historical-data (Apache-2.0). Data is not committed.

M1 and M5 are absent from that set, so only H4/H1/M15 are used. Results are
therefore NOT identical to the five-timeframe live engine.
"""

from __future__ import annotations

import argparse
import csv
import json
from bisect import bisect_right
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from powersignals_engine.backtest import Backtester, BacktestRequest
from powersignals_engine.instruments import get_instrument
from powersignals_engine.memory import TradeMemory
from powersignals_engine.models import Candle, Timeframe

# Assumed full spread in ticks (research assumption, not a broker quote).
SPREADS = {"EUR/USD": 10, "GBP/USD": 14, "USD/JPY": 12, "XAU/USD": 30}
FRAMES = {Timeframe.M15: "m15", Timeframe.H1: "h1", Timeframe.H4: "h4"}
NEW_YORK = ZoneInfo("America/New_York")
WINDOW, WARMUP = 1200, 150


def load(root: Path, key: str, timeframe: Timeframe, since: datetime) -> list[Candle]:
    symbol = key.replace("/", "")
    tick = get_instrument(key).tick_size
    candles = []
    with (root / symbol / f"{symbol}{FRAMES[timeframe]}.csv").open() as handle:
        for row in csv.DictReader(handle):
            local = datetime.fromisoformat(row["Date"]) - timedelta(hours=7)
            opened = local.replace(tzinfo=NEW_YORK).astimezone(timezone.utc)
            if opened < since:
                continue
            o, h, l, c = (round(float(row[n]) * tick, 6) for n in ("open", "high", "low", "close"))
            candles.append(Candle(symbol=key, timeframe=timeframe, open_time=opened,
                                  close_time=opened + timeframe.delta,
                                  open=o, high=h, low=l, close=c))
    return candles


def summarise(values: list[float]) -> dict[str, float | int | None]:
    total = peak = drawdown = 0.0
    for value in values:
        total += value
        peak = max(peak, total)
        drawdown = max(drawdown, peak - total)
    loss = -sum(v for v in values if v <= 0)
    return {"trades": len(values),
            "winRate": round(sum(v > 0 for v in values) / len(values), 3) if values else None,
            "totalR": round(total, 1),
            "avgR": round(total / len(values), 3) if values else None,
            "profitFactor": round(sum(v for v in values if v > 0) / loss, 2) if loss else None,
            "maxDrawdownR": round(drawdown, 1)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("--instrument", default="EUR/USD", choices=sorted(SPREADS))
    parser.add_argument("--windows", type=int, default=20)
    args = parser.parse_args()
    key = args.instrument
    since = datetime(2019, 1, 1, tzinfo=timezone.utc)
    series = {t: load(args.data, key, t, since) for t in FRAMES}
    m15 = series[Timeframe.M15]
    step = WINDOW - WARMUP
    first_end = len(m15) - (args.windows - 1) * step
    if first_end < WINDOW:
        raise SystemExit("Not enough history for that many windows.")
    closes = {t: [c.close_time for c in items] for t, items in series.items()}
    result = {}
    for label, memory in (("baseline", None), ("memory", TradeMemory())):
        values: list[list[float]] = []
        vetoed = 0
        for n in range(args.windows):
            end = first_end + n * step
            as_of = m15[end - 1].close_time
            window = {t: items[: bisect_right(closes[t], as_of)] for t, items in series.items()}
            tester = Backtester(get_instrument(key),
                                BacktestRequest(instrument=key, bars=WINDOW),
                                spread_ticks=SPREADS[key], slippage_ticks=SPREADS[key] / 5,
                                required=tuple(sorted(FRAMES, key=lambda t: -t.seconds)),
                                memory=memory)
            output = tester.run(window)
            vetoed += sum(s["rejected"].get("memory", 0) for s in output["segments"])
            trades: list[float] = []
            # The public result truncates trade lists, so collect per segment.
            for segment in output["segments"]:
                assert segment["tradeSampleTruncated"] == 0, "trade sample truncated"
                trades += [t["rMultiple"] for t in segment["trades"]]
            values.append(trades)
        half = args.windows // 2
        flat = lambda part: [v for window in part for v in window]
        result[label] = {"all": summarise(flat(values)),
                         "firstHalf": summarise(flat(values[:half])),
                         "secondHalf": summarise(flat(values[half:])),
                         "vetoed": vetoed}
    result["instrument"] = key
    result["from"] = m15[first_end - WINDOW + WARMUP].open_time.date().isoformat()
    result["to"] = m15[-1].close_time.date().isoformat()
    print(json.dumps(result))


if __name__ == "__main__":
    main()
