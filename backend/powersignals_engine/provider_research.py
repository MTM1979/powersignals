"""Market-data provider evaluation recorded for the current release.

Only claims that were actually checked in this repository are marked verified.
No paid key was available, so Alpha Vantage, Polygon/Massive and the Twelve Data
live/WebSocket entitlement are explicitly unverified. Pricing and licensing
change; the linked operator pages remain the authority.
"""

from __future__ import annotations

from typing import Any

EVALUATION_DATE = "2026-12-08"

PROVIDERS: tuple[dict[str, Any], ...] = (
    {
        "id": "deriv-public",
        "name": "Deriv public market data",
        "implemented": True,
        "selectedByDefault": True,
        "authentication": "None for the public market-data gateway.",
        "transport": ["WebSocket", "ticks_history candles", "active_symbols"],
        "live": {
            "status": "live public pricing",
            "verified": True,
            "note": (
                "Active symbols and 1-hour candle history were verified from this "
                "repository; a real tick subscription is verified by the engine "
                "integration check recorded in the release notes."
            ),
        },
        "history": {"status": "verified", "note": "OHLC candles via ticks_history."},
        "volume": {
            "status": "unavailable",
            "note": "The public candle payload contains no traded volume.",
        },
        "coverage": {
            "forex": ["frxEURUSD", "frxGBPUSD", "frxUSDJPY", "frxAUDUSD", "frxUSDCAD"],
            "crypto": ["cryBTCUSD", "cryETHUSD"],
            "indices": ["OTC_SPC", "OTC_NDX", "OTC_DJI", "OTC_GDAXI", "OTC_FTSE", "OTC_N225"],
            "metals": ["frxXAUUSD", "frxXAGUSD"],
            "caveat": (
                "OTC index symbols are Deriv trackers, not the exchange cash indices. "
                "They are labelled as trackers throughout the API and UI."
            ),
        },
        "licensing": (
            "Use is subject to Deriv's terms. Public display or redistribution must "
            "be reviewed with Deriv; this repository does not grant redistribution rights."
        ),
        "limits": "Public gateway; no documented SLA. The engine bounds concurrency and watches staleness.",
        "reliability": (
            "The public gateway is a single point of failure. Reconnection and stale-data "
            "handling are implemented; no uptime guarantee is claimed."
        ),
        "timestamps": "UTC epoch seconds; normalized to UTC internally.",
    },
    {
        "id": "twelve-data",
        "name": "Twelve Data",
        "implemented": True,
        "selectedByDefault": False,
        "authentication": "API key in TWELVE_DATA_API_KEY. Never sent to the browser.",
        "transport": ["REST time_series"],
        "live": {
            "status": "not claimed",
            "verified": False,
            "note": (
                "No keyed account was available. The adapter labels all candles delayed "
                "and does not implement streaming."
            ),
        },
        "history": {"status": "adapter implemented, unverified", "note": "REST only."},
        "volume": {
            "status": "asset-dependent",
            "note": "Volume is accepted only for crypto and index mappings; FX/metals stay unavailable.",
        },
        "coverage": {
            "forex": ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD"],
            "crypto": ["BTC/USD", "ETH/USD"],
            "indices": ["SPX", "NDX", "DJI", "DAX", "FTSE", "N225"],
            "metals": ["XAU/USD", "XAG/USD"],
            "caveat": (
                "Index symbol entitlements differ by plan. Unsupported mappings are reported, "
                "not silently substituted."
            ),
        },
        "licensing": (
            "Individual plans are documented for personal/internal use. Public or commercial "
            "display requires a business plan; verify with Twelve Data before redistribution."
        ),
        "limits": "Plan-dependent request limits; not tested here.",
        "reliability": "No keyed availability test was performed.",
        "timestamps": "UTC when requested; the adapter also normalizes timezone-naive values to UTC.",
    },
    {
        "id": "alpha-vantage",
        "name": "Alpha Vantage",
        "implemented": False,
        "selectedByDefault": False,
        "authentication": "API key required.",
        "transport": ["REST"],
        "live": {"status": "not implemented", "verified": False, "note": "No key available."},
        "history": {"status": "evaluated only", "verified": False},
        "volume": {"status": "asset-dependent", "note": "Not evaluated with a key."},
        "coverage": {
            "forex": "FX endpoints",
            "crypto": "Digital currency endpoints",
            "indices": "Limited / product-dependent",
            "metals": "Limited",
        },
        "licensing": "Verify current terms before public display or redistribution.",
        "limits": "The free tier is commonly documented as 25 requests/day; confirm current terms.",
        "reliability": "Not tested.",
        "timestamps": "Provider-defined; would require explicit normalization.",
    },
    {
        "id": "polygon-massive",
        "name": "Polygon.io / Massive",
        "implemented": False,
        "selectedByDefault": False,
        "authentication": "API key required.",
        "transport": ["REST", "WebSocket (plan-dependent)"],
        "live": {"status": "not implemented", "verified": False, "note": "No key available."},
        "history": {"status": "evaluated only", "verified": False},
        "volume": {"status": "available for supported asset classes", "note": "Not tested."},
        "coverage": {
            "forex": "Plan-dependent",
            "crypto": "Plan-dependent",
            "indices": "Plan-dependent",
            "metals": "Not a core venue product",
        },
        "licensing": "Commercial licensing and redistribution terms must be reviewed per plan.",
        "limits": "Plan-dependent; not tested.",
        "reliability": "Not tested.",
        "timestamps": "Provider-defined; would require explicit normalization.",
    },
)

PROVIDER_RESEARCH = {
    "evaluatedAt": EVALUATION_DATE,
    "providers": list(PROVIDERS),
    "verifiedInThisRepository": ["deriv-public history and symbols"],
    "notVerified": [
        "real Deriv tick stability over a long run",
        "Twelve Data keyed coverage, delay and limits",
        "Alpha Vantage keyed coverage and limits",
        "Polygon/Massive keyed coverage, limits and licensing",
        "commercial redistribution rights for any provider",
    ],
    "selection": (
        "Deriv public market data is the default because it is keyless and its symbols "
        "and candle history were verified. Twelve Data remains an optional delayed REST "
        "adapter. No paid provider was tested."
    ),
    "volumePolicy": (
        "No volume is invented. When the selected provider omits volume, volume-based "
        "indicators are unavailable and the UI/API say so."
    ),
}
