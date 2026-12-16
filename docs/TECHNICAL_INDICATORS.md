# Technical indicators

All indicators are implemented in `backend/powersignals_engine/indicators.py` and consumed by `analysis.py`. They are causal: the value at index *i* uses only data up to and including bar *i*. The test suite asserts causality for EMA and RSI by comparing a full series with a truncated series.

Warm-up periods return `None`, never `0` or a fabricated value. A strategy that requires an indicator with insufficient history returns no setup rather than guessing.

## Price and trend

| Indicator | Function | Parameters | Notes |
| --- | --- | --- | --- |
| Simple moving average | `sma` | 3 in tests, caller-defined | Arithmetic mean; `None` before `period` values |
| Exponential moving average | `ema` | 20, 50, 200 in analysis | SMA-seeded; multiplier `2/(period+1)` |
| True range / ATR | `true_ranges`, `atr` | 14 in analysis | Wilder smoothing; used for stops and volatility |
| ADX / +DI / -DI | `adx` | 14 | Wilder directional movement; ADX below the strategy threshold blocks trend setups |
| Donchian channel | `donchian` | 20 | Prior-N high/low **excluding the current bar**, so a close beyond the channel is a genuine breakout |
| Keltner channel | `keltner` | 20 EMA, 20 ATR, 2.0 multiplier | EMA centre with ATR bands; `None` until both are available |

## Momentum

| Indicator | Function | Parameters | Notes |
| --- | --- | --- | --- |
| RSI | `rsi` | 14 | Wilder smoothing; used as an overextension guard |
| MACD | `macd` | 12, 26, 9 | Line, signal, histogram; histogram sign feeds momentum |
| Stochastic | `stochastic` | 14, 3 | Raw %K and smoothed %D |
| Rate of change | `roc` | 10 | Percentage change over the window |
| Momentum score | `analysis._momentum` | — | Blend of RSI, MACD histogram and stochastic used by scoring |
| Money Flow Index | `money_flow_index` | 14 | Requires genuine volume; returns `None` without it |

## Volatility

| Indicator | Function | Parameters | Notes |
| --- | --- | --- | --- |
| ATR | `atr` | 14 | Primary volatility measure |
| ATR percentile | `analysis._atr_percentile` | lookback 100 | 0–1 rank of current ATR; moderate expansion (near 0.6) scores best |
| Bollinger Bands | `bollinger` | 20, 2.0 | Population standard deviation; middle/upper/lower |
| Historical volatility | `historical_volatility` | 20 | Rolling standard deviation of log returns; no annualization by default |
| Keltner channel | `keltner` | 20, 20, 2.0 | ATR-based envelope |

## Volume

| Indicator | Function | Parameters | Notes |
| --- | --- | --- | --- |
| Volume SMA | `volume_sma` | 20 | A window containing any missing volume returns `None` |
| OBV | `obv` | — | On-balance volume with directional volume; `None` where volume is missing |
| VWAP | `vwap` | 20 | Rolling volume-weighted typical price |
| MFI | `money_flow_index` | 14 | Money Flow Index from typical price and volume |

**Volume is unavailable for the shipped live source.** Deriv spot forex, OTC index trackers and synthetic instruments do not provide genuine centralized traded volume. The simulated provider also emits `volume=None`. Twelve Data may return volume for some instruments, but the adapter does not claim it is exchange consolidated volume for forex.

When volume is unavailable:

- `TimeframeAnalysis.volume_available` is `False`;
- every volume indicator is `None`;
- `volumeNote` explains why;
- the UI marks volume as unavailable instead of drawing a zero line.

The engine never substitutes tick count for volume or estimates volume from price action.

## Candlestick patterns

`analysis.detect_patterns` returns at most four patterns from the most recent closed candles:

- bullish/bearish engulfing;
- inside-bar breakout/breakdown;
- morning star / evening star;
- three white soldiers / three black crows;
- bullish/bearish pin bar.

Each pattern carries a direction (`1`, `-1`, `0`) and a human-readable note. Scoring counts aligned patterns but does not treat a pattern as a guarantee.

## Support and resistance

`analysis.find_levels` derives pivots with a configurable lookback and width, clusters nearby prices within an ATR-scaled tolerance, and labels each cluster `support` or `resistance` relative to the current close.

The levels feed:

- the `levels` score component (distance to support for buys, distance to resistance for sells, plus room to the opposite side);
- the support/resistance reversal strategy;
- the detail panel, which shows the cluster prices.

## Warm-up and data requirements

- `analyze_timeframe` returns `None` below 20 candles.
- EMA200 and ADX warm-ups are longer; strategies that need them return no decision until available.
- The engine requests 260 candles per timeframe by default (`POWERSIGNALS_HISTORY_COUNT`).
- Backtests require at least 220 bars.

## Determinism

Every indicator is a pure function of its inputs. There is no randomness, no wall-clock dependency and no hidden state between calls. This is what allows reproducible backtests and causal tests.

See [QUANTITATIVE_STRATEGIES.md](QUANTITATIVE_STRATEGIES.md) and [SIGNAL_SCORING_MODEL.md](SIGNAL_SCORING_MODEL.md).
