"""Provider registry and factory."""

from __future__ import annotations

from ..config import Settings
from .base import MarketDataProvider, ProviderError
from .ccxt import CcxtProvider
from .deriv import DerivProvider
from .simulated import SimulatedProvider
from .twelvedata import TwelveDataProvider


def create_provider(settings: Settings) -> MarketDataProvider:
    if settings.provider == "simulated" or settings.data_mode == "simulated":
        return SimulatedProvider(seed=settings.simulated_seed)
    if settings.provider == "twelvedata":
        if not settings.twelve_data_api_key:
            raise ProviderError(
                "TWELVE_DATA_API_KEY is required for the Twelve Data provider. "
                "Use the keyless Deriv provider or simulated mode instead."
            )
        return TwelveDataProvider(
            api_key=settings.twelve_data_api_key,
            base_url=settings.twelve_data_base_url,
        )
    if settings.provider == "ccxt":
        return CcxtProvider(exchanges=settings.ccxt_exchanges)
    if settings.provider == "deriv":
        return DerivProvider()
    raise ProviderError(f"Unsupported provider: {settings.provider}")


__all__ = [
    "MarketDataProvider",
    "ProviderError",
    "CcxtProvider",
    "DerivProvider",
    "SimulatedProvider",
    "TwelveDataProvider",
    "create_provider",
]
