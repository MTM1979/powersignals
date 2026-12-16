"""Read-only live check of the Deriv server clock and candle closure.

The host clock is not trusted: Deriv candles and ticks are stamped with server
epochs, so the engine anchors ``utc_now`` to Deriv's ``time`` response. This
script exercises that production path against the public feed. It requires no
credentials and places no orders.

Run from the repository root:

    backend\\.venv\\Scripts\\python.exe backend\\scripts\\verify_deriv_clock.py

Exit code 0 means the newest fetched M1 candle stayed open and a fresh tick was
classified as not stale.
"""

from __future__ import annotations

import asyncio
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import Timeframe, market_clock_state, utc_now
from powersignals_engine.providers.deriv import DerivProvider

UTC = timezone.utc


async def main() -> int:
    provider = DerivProvider()
    await provider.start()
    try:
        instrument = get_instrument("EUR/USD")
        candles = await provider.fetch_candles(instrument, Timeframe.M1, 4)
        clock = market_clock_state()

        provider.status.last_tick_at = utc_now()
        fresh = provider.status_payload()
        provider.status.last_tick_at = utc_now() - timedelta(seconds=120)
        aged = provider.status_payload()

        report = {
            "hostNow": datetime.now(tz=UTC).isoformat(timespec="seconds"),
            "marketNow": clock["marketNow"].isoformat(timespec="seconds"),
            "clock": {
                "source": clock["source"],
                "samples": clock["samples"],
                "offsetSeconds": clock["offsetSeconds"],
                "syncedAt": clock["syncedAt"].isoformat(timespec="milliseconds")
                if clock["syncedAt"]
                else None,
            },
            "instrument": instrument.key,
            "providerSymbol": instrument.provider_symbol,
            "timeframe": Timeframe.M1.value,
            "candles": [
                {
                    "open": candle.open_time.isoformat(timespec="seconds"),
                    "close": candle.close_time.isoformat(timespec="seconds"),
                    "isClosed": candle.is_closed,
                }
                for candle in candles
            ],
            "freshTick": {
                "stale": fresh["stale"],
                "clockSource": fresh["clockSource"],
                "marketNow": fresh["marketNow"],
            },
            "tickAgedSeconds": 120,
            "agedTick": {"stale": aged["stale"]},
        }
        print(json.dumps(report, indent=2))

        assert candles[-1].is_closed is False, "in-progress candle must remain open"
        assert candles[-2].is_closed is True, "completed candle must be closed"
        assert fresh["stale"] is False, "a fresh tick must not be stale"
        assert aged["stale"] is True, "a 120s-old tick must be stale"
        print("live_deriv_clock_check=OK")
        return 0
    finally:
        await provider.stop()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
