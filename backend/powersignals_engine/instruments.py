"""Instrument registry.

Every instrument below is mapped to the exact public symbol returned by the
configured provider. Deriv OTC index trackers are deliberately labelled as
trackers: they are not the exchange-traded cash index, and the UI must not imply
that they are. The registry is also the place where a future broker-side
contract mapping can be added without guessing.
"""

from __future__ import annotations

from .models import Instrument, Market

DERIV_NOTE = (
    "Verified against the public Deriv market-data symbol list and a live "
    "public ticks_history request. This is Deriv pricing, not an exchange feed."
)

INSTRUMENTS: tuple[Instrument, ...] = (
    Instrument(
        key="EUR/USD",
        market=Market.FOREX,
        provider="deriv",
        provider_symbol="frxEURUSD",
        display_name="EUR/USD",
        kind="spot_forex",
        precision=5,
        tick_size=0.00001,
        pip_size=0.00001,
        contract_note="Five-decimal FX quote; one pip is 0.00001 in the quoted price.",
        sessions=("asia", "london", "new_york", "overlap"),
        coverage_note=DERIV_NOTE,
    ),
    Instrument(
        key="GBP/USD",
        market=Market.FOREX,
        provider="deriv",
        provider_symbol="frxGBPUSD",
        display_name="GBP/USD",
        kind="spot_forex",
        precision=5,
        tick_size=0.00001,
        pip_size=0.00001,
        contract_note="Five-decimal FX quote; one pip is 0.00001 in the quoted price.",
        sessions=("asia", "london", "new_york", "overlap"),
        coverage_note=DERIV_NOTE,
    ),
    Instrument(
        key="USD/JPY",
        market=Market.FOREX,
        provider="deriv",
        provider_symbol="frxUSDJPY",
        display_name="USD/JPY",
        kind="spot_forex",
        precision=3,
        tick_size=0.001,
        pip_size=0.01,
        contract_note="Three-decimal quote. The pip convention is 0.01; tick size is 0.001.",
        sessions=("asia", "london", "new_york", "overlap"),
        coverage_note=DERIV_NOTE,
    ),
    Instrument(
        key="AUD/USD",
        market=Market.FOREX,
        provider="deriv",
        provider_symbol="frxAUDUSD",
        display_name="AUD/USD",
        kind="spot_forex",
        precision=5,
        tick_size=0.00001,
        pip_size=0.00001,
        contract_note="Five-decimal FX quote; one pip is 0.00001 in the quoted price.",
        sessions=("asia", "london", "new_york", "overlap"),
        coverage_note=DERIV_NOTE,
    ),
    Instrument(
        key="USD/CAD",
        market=Market.FOREX,
        provider="deriv",
        provider_symbol="frxUSDCAD",
        display_name="USD/CAD",
        kind="spot_forex",
        precision=5,
        tick_size=0.00001,
        pip_size=0.00001,
        contract_note="Five-decimal FX quote; one pip is 0.00001 in the quoted price.",
        sessions=("asia", "london", "new_york", "overlap"),
        coverage_note=DERIV_NOTE,
    ),
    Instrument(
        key="BTC/USD",
        market=Market.CRYPTO,
        provider="deriv",
        provider_symbol="cryBTCUSD",
        display_name="BTC/USD",
        kind="crypto_spot",
        precision=3,
        tick_size=0.001,
        pip_size=0.001,
        contract_note="Derivative crypto pricing; not a claim about a specific exchange's last trade.",
        sessions=("24_7",),
        coverage_note=DERIV_NOTE,
    ),
    Instrument(
        key="ETH/USD",
        market=Market.CRYPTO,
        provider="deriv",
        provider_symbol="cryETHUSD",
        display_name="ETH/USD",
        kind="crypto_spot",
        precision=5,
        tick_size=0.00001,
        pip_size=0.00001,
        contract_note="Derivative crypto pricing; not a claim about a specific exchange's last trade.",
        sessions=("24_7",),
        coverage_note=DERIV_NOTE,
    ),
    Instrument(
        key="DE40",
        market=Market.INDICES_GLOBAL,
        provider="deriv",
        provider_symbol="OTC_GDAXI",
        display_name="Germany 40 (Deriv OTC tracker)",
        kind="otc_index_tracker",
        precision=2,
        tick_size=0.01,
        pip_size=0.01,
        contract_note="Deriv OTC tracker of the Germany 40. Not the Xetra/DAX cash index and not a futures contract.",
        sessions=("london", "new_york"),
        coverage_note=(
            "Public Deriv symbol OTC_GDAXI is displayed as Germany 40. It is an "
            "OTC index tracker, so exchange hours, composition and prints differ "
            "from the cash index."
        ),
    ),
    Instrument(
        key="UK100",
        market=Market.INDICES_GLOBAL,
        provider="deriv",
        provider_symbol="OTC_FTSE",
        display_name="UK 100 (Deriv OTC tracker)",
        kind="otc_index_tracker",
        precision=2,
        tick_size=0.01,
        pip_size=0.01,
        contract_note="Deriv OTC tracker of the UK 100. Not the FTSE 100 cash index.",
        sessions=("london", "new_york"),
        coverage_note=(
            "Public Deriv symbol OTC_FTSE is displayed as UK 100. It is an OTC "
            "index tracker, not the exchange cash index."
        ),
    ),
    Instrument(
        key="JP225",
        market=Market.INDICES_GLOBAL,
        provider="deriv",
        provider_symbol="OTC_N225",
        display_name="Japan 225 (Deriv OTC tracker)",
        kind="otc_index_tracker",
        precision=2,
        tick_size=0.01,
        pip_size=0.01,
        contract_note="Deriv OTC tracker of the Japan 225. Not the Nikkei 225 cash index.",
        sessions=("asia",),
        coverage_note=(
            "Public Deriv symbol OTC_N225 is displayed as Japan 225. It is an OTC "
            "index tracker, not the exchange cash index."
        ),
    ),
    Instrument(
        key="US500",
        market=Market.INDICES_US,
        provider="deriv",
        provider_symbol="OTC_SPC",
        display_name="US 500 (Deriv OTC tracker)",
        kind="otc_index_tracker",
        precision=2,
        tick_size=0.01,
        pip_size=0.01,
        contract_note="Deriv OTC tracker of the US 500. Not the S&P 500 cash index or an ES future.",
        sessions=("new_york",),
        coverage_note=(
            "Public Deriv symbol OTC_SPC is displayed as US 500. It is an OTC "
            "index tracker, not the S&P 500 cash index."
        ),
    ),
    Instrument(
        key="US100",
        market=Market.INDICES_US,
        provider="deriv",
        provider_symbol="OTC_NDX",
        display_name="US Tech 100 (Deriv OTC tracker)",
        kind="otc_index_tracker",
        precision=2,
        tick_size=0.01,
        pip_size=0.01,
        contract_note="Deriv OTC tracker of the US Tech 100. Not the Nasdaq-100 cash index or an NQ future.",
        sessions=("new_york",),
        coverage_note=(
            "Public Deriv symbol OTC_NDX is displayed as US Tech 100. It is an OTC "
            "index tracker, not the Nasdaq-100 cash index."
        ),
    ),
    Instrument(
        key="US30",
        market=Market.INDICES_US,
        provider="deriv",
        provider_symbol="OTC_DJI",
        display_name="Wall Street 30 (Deriv OTC tracker)",
        kind="otc_index_tracker",
        precision=2,
        tick_size=0.01,
        pip_size=0.01,
        contract_note="Deriv OTC tracker of the Wall Street 30. Not the Dow Jones cash index or a YM future.",
        sessions=("new_york",),
        coverage_note=(
            "Public Deriv symbol OTC_DJI is displayed as Wall Street 30. It is an "
            "OTC index tracker, not the Dow Jones cash index."
        ),
    ),
    Instrument(
        key="XAU/USD",
        market=Market.GOLD_SILVER,
        provider="deriv",
        provider_symbol="frxXAUUSD",
        display_name="Gold/USD",
        kind="spot_metal",
        precision=2,
        tick_size=0.01,
        pip_size=0.01,
        contract_note="Deriv spot metals pricing. A broker's XAUUSD contract may differ in spread and contract size.",
        sessions=("asia", "london", "new_york", "overlap"),
        coverage_note=DERIV_NOTE,
    ),
    Instrument(
        key="XAG/USD",
        market=Market.GOLD_SILVER,
        provider="deriv",
        provider_symbol="frxXAGUSD",
        display_name="Silver/USD",
        kind="spot_metal",
        precision=4,
        tick_size=0.0001,
        pip_size=0.0001,
        contract_note="Deriv spot metals pricing. A broker's XAGUSD contract may differ in spread and contract size.",
        sessions=("asia", "london", "new_york", "overlap"),
        coverage_note=DERIV_NOTE,
    ),
)

BY_KEY: dict[str, Instrument] = {instrument.key: instrument for instrument in INSTRUMENTS}
BY_PROVIDER_SYMBOL: dict[str, Instrument] = {
    instrument.provider_symbol: instrument for instrument in INSTRUMENTS
}


def get_instrument(key: str) -> Instrument:
    try:
        return BY_KEY[key.upper()]
    except KeyError as exc:
        raise ValueError(f"Unknown instrument: {key}") from exc


def instruments_for_market(market: Market | str | None = None) -> list[Instrument]:
    if market is None:
        return [instrument for instrument in INSTRUMENTS if instrument.enabled]
    parsed = market if isinstance(market, Market) else Market.parse(str(market))
    return [
        instrument
        for instrument in INSTRUMENTS
        if instrument.enabled and instrument.market is parsed
    ]


def market_coverage() -> list[dict[str, object]]:
    result: list[dict[str, object]] = []
    for market in Market:
        items = instruments_for_market(market)
        result.append(
            {
                "key": market.value,
                "label": market.label,
                "instruments": [instrument.key for instrument in items],
                "count": len(items),
                "provider": "deriv",
                "providerCoverage": "verified public market-data symbol",
                "volumeAvailable": False,
            }
        )
    return result
