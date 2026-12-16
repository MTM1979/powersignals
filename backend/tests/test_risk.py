from __future__ import annotations

from powersignals_engine.instruments import get_instrument
from powersignals_engine.models import ConfidenceBand, Direction, Timeframe
from powersignals_engine.risk import build_risk_plan, round_price
from powersignals_engine.scoring import confidence_band


def test_buy_and_sell_geometry() -> None:
    instrument = get_instrument("EUR/USD")
    buy = build_risk_plan(instrument, Direction.BUY, 1.08628, 0.00042)
    assert buy.valid
    assert buy.stop_loss < buy.entry < buy.targets[0] < buy.targets[1] < buy.targets[2]
    sell = build_risk_plan(instrument, Direction.SELL, 1.08628, 0.00042)
    assert sell.valid
    assert sell.stop_loss > sell.entry > sell.targets[0] > sell.targets[1] > sell.targets[2]
    assert buy.risk_reward == 3.0
    assert all(target > 0 for target in buy.targets)


def test_spread_rejection_and_tick_alignment() -> None:
    instrument = get_instrument("XAU/USD")
    plan = build_risk_plan(instrument, Direction.BUY, 2348.5, 0.9, spread_ticks=1000)
    assert not plan.valid
    assert any("Spread" in reason for reason in plan.reasons)
    valid = build_risk_plan(instrument, Direction.BUY, 2348.5, 0.9)
    for value in (valid.entry, valid.stop_loss, *valid.targets):
        ticks = value / instrument.tick_size
        assert abs(ticks - round(ticks)) < 1e-9


def test_round_price_uses_precision_and_tick() -> None:
    assert round_price(1.234567, 0.00001, 5) == 1.23457
    assert round_price(100.04, 0.01, 2) == 100.04


def test_confidence_bands_are_exactly_the_contract() -> None:
    assert confidence_band(100) is ConfidenceBand.VERY_STRONG
    assert confidence_band(85) is ConfidenceBand.VERY_STRONG
    assert confidence_band(84) is ConfidenceBand.STRONG
    assert confidence_band(75) is ConfidenceBand.STRONG
    assert confidence_band(74) is ConfidenceBand.MODERATE
    assert confidence_band(65) is ConfidenceBand.MODERATE
    assert confidence_band(64) is ConfidenceBand.NO_TRADE
    assert confidence_band(0) is ConfidenceBand.NO_TRADE
