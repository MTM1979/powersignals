# Quantitative strategies

The engine ships six deterministic strategy evaluators in `backend/powersignals_engine/strategies.py`. Each one is a pure function of already-closed candles and the derived market analysis. None of them places orders, sizes positions or estimates a win probability.

## Shared rules

- **Closed candles only.** Strategies read the last closed candle on each timeframe. The engine never generates a final signal from an incomplete candle.
- **Higher-timeframe alignment.** The H4/H1 blend defines the directional bias. A strategy that disagrees must record an explicit override, and the scoring layer still penalises the disagreement.
- **One best setup per direction.** `evaluate_strategies` keeps the highest `setup_score` for each direction. The engine then applies scoring, session, risk and active-signal gates.
- **Fail closed.** Missing indicators, insufficient history or malformed analysis return `None`. The engine records a rejection reason rather than inventing a setup.

The declared setup timeframe is **M15**. H4 supplies the bias, H1 the trend filter, M15 the setup, M5 the refinement and M1 the entry timing.

## 1. EMA trend following (`ema_trend`)

| Condition | Rule |
| --- | --- |
| Direction | Requires an H4/H1 bias |
| Trend | H1 EMA20/50/200 stacked in the signal direction |
| Strength | H1 ADX ≥ 18 |
| Confirmation | M15 close beyond H1 EMA50 in the trend direction |
| Overextension guard | H1 RSI < 82 for buys, > 18 for sells |

Setup score starts at 0.60, adds up to 0.20 for ADX strength and 0.08 for an aligned M15 MACD histogram.

## 2. Momentum breakout (`momentum_breakout`)

| Condition | Rule |
| --- | --- |
| Direction | Requires an H4/H1 bias |
| Breakout | M15 close beyond the prior 20-bar Donchian channel |
| Momentum | MACD histogram and momentum score agree with the direction |
| Exhaustion guard | Extension above 1.6 ATR is rejected |
| Trend guard | H1 ADX ≥ 15 when available |

Setup score starts at 0.66 and decreases as the breakout becomes more extended. This deliberately avoids chasing a move that has already exhausted itself.

## 3. Trend pullback (`trend_pullback`)

| Condition | Rule |
| --- | --- |
| Direction | H1 trend agreement ≥ 0.25 in the signal direction |
| Touch | M15 low/high tests the EMA20 within 0.2 ATR |
| Reclaim | M15 close back on the trend side of the EMA20 |
| Momentum | Not strongly opposed to the trend |

Setup score starts at 0.61 and adds credit for an aligned candlestick pattern and H1 trend strength. This is the preferred continuation entry when price has not broken out.

## 4. Support/resistance reversal (`support_resistance_reversal`)

| Condition | Rule |
| --- | --- |
| Level | Nearest M15 support or resistance within 0.65 ATR |
| Trigger | A directional candlestick pattern at that level |
| Trend veto | H1 trend strongly against the reversal (< -0.45) blocks it |
| Override | A counter-trend reversal records `counter_trend_reversal` |

The override is visible in the signal detail panel. It relaxes the bias conflict block but does not hide the disagreement: the multi-timeframe component still scores the opposition, and the correlation penalty still applies.

## 5. Gold & silver specialist (`gold_silver_specialist`)

| Condition | Rule |
| --- | --- |
| Market | Only `XAU/USD` and `XAG/USD` |
| Direction | Requires an H4/H1 bias |
| Trend | H1 ADX ≥ 20 |
| Volatility | M15 ATR percentile ≥ 0.30 |
| Extension guard | Price not more than 0.9 ATR against the trend from the EMA20 |

Setup score starts at 0.63, adds up to 0.15 for ADX and 0.04 when the ATR percentile is above 0.75. Metals are priced on Deriv spot data; a broker's contract specifications may differ. No volume indicator is used.

## 6. Forex specialist (`forex_specialist`)

| Condition | Rule |
| --- | --- |
| Market | Only forex pairs |
| Direction | Requires an H4/H1 bias |
| Trend | H1 ADX ≥ 20 |
| Entry | M15 EMA20 pullback within 0.25 ATR and a close back in the trend direction |
| Session preference | London or the London/New York overlap |

Setup score starts at 0.60 and adds up to 0.16 for ADX strength. Spread and slippage are configured assumptions; the broker quote is not ingested.

## Session filters

`backend/powersignals_engine/sessions.py` computes the Asian, London, New York and London/New York overlap sessions with `zoneinfo`, so daylight-saving transitions follow the IANA database rather than fixed offsets.

- Session quality is a 0–1 value used by the `session` score component.
- The engine does not silently drop signals outside preferred sessions; it reports the session and reduces the score.
- Metals and forex strategies state their session preference in their evidence.
- Crypto trades continuously, so the session component carries less weight in practice but is still computed.

A verified economic calendar is not available. The engine and UI show **news filtering unavailable** rather than pretending to avoid news events.

## Analog memory guard

`backend/powersignals_engine/analog_memory.py` adds a causal, provider-agnostic filter around the scoring layer. It retrieves past M15 setups with similar causal features (EMA20/EMA50 distance, RSI14, ATR14-normalized 4-bar return, candle body and 20-bar range position) and measures their realized forward outcomes over a 12-bar horizon.

- Only candles at or before the decision bar are read; an analog is eligible only when `t + horizon <= decision`.
- A verdict is reliable only with at least 30 realized analogs. Reliable agreement below 0.40 in the signal direction adds a blocking conflict, capping the score at 64 (no trade).
- Agreement never adds score: this avoids double-counting the trend, momentum and multi-timeframe components.
- The guard is on by default (`POWERSIGNALS_MEMORY_GUARD=true`) and can be disabled for comparison.
- It is a pure pattern port of episodic memory retrieval; it does not call an LLM, mutate memory, retrain or place orders.

## What the strategies do not do

- They do not place, modify or close orders.
- They do not choose lot size, leverage or portfolio allocation.
- They do not claim a win rate.
- They do not override the risk, cost or lifecycle gates.
- They do not use future candles or intrabar final prints.

See [SIGNAL_SCORING_MODEL.md](SIGNAL_SCORING_MODEL.md), [SIGNAL_LIFECYCLE.md](SIGNAL_LIFECYCLE.md) and [BACKTESTING_GUIDE.md](BACKTESTING_GUIDE.md).
