# Signal scoring model

The confidence score is a **deterministic weighted setup score from 0 to 100**. It is not a probability, not a win rate and not an expected return. The API and UI state this explicitly (`confidenceIsProbability: false`), and the score card labels every component.

Implementation: `backend/powersignals_engine/scoring.py`. Contract: `Settings.min_confidence`, `SignalScore` in the frontend types.

## Weights

| Component | Weight | Source |
| --- | --- | --- |
| Trend | 0.22 | H4 trend × 0.4 + H1 trend × 0.6, made direction-aware |
| Momentum | 0.16 | M15 momentum score |
| Volatility | 0.08 | M15 ATR percentile, preferring moderate expansion near 0.6 |
| Price action | 0.14 | 55% candlestick pattern score + 45% strategy setup score |
| Levels | 0.12 | Distance to the nearest support/resistance cluster scaled by ATR, plus room to the opposite side |
| Multi-timeframe | 0.22 | H4/H1/M15/M5/M1 alignment for the signal direction |
| Session | 0.06 | Session liquidity quality |

Weights sum to 1.00.

## Direction-aware scoring

Trend and momentum are raw signed values in roughly `[-1, 1]`. They are converted with:

```text
directional = clamp((raw * direction_sign + 1) / 2)
```

A strongly aligned value maps near 1.0; a strongly opposed value maps near 0.0. The same market observation therefore scores differently for a buy and a sell.

## Correlation penalty

Trend and multi-timeframe evidence overlap: both are built from the same moving averages and higher-timeframe structure. Counting them separately would double-count the same signal.

```text
overlap = max(0, trend_component + mtf_component - 1.2)
penalty = round(overlap * 8)
score   = round(weighted_sum * 100) - penalty
```

The penalty is bounded at 8 points. The final score is clamped to `[0, 97]`; a perfect 100 is never presented.

## Bands

| Score | Band | Meaning |
| --- | --- | --- |
| 85–100 | Very strong | Highest-conviction setup the engine can publish |
| 75–84 | Strong | Tradeable setup with meaningful confluence |
| 65–74 | Moderate | Acceptable only above the configured minimum |
| Below 65 | No trade | Rejected by default |

The minimum confidence is configurable (`POWERSIGNALS_MIN_CONFIDENCE`, default 65). A score below the configured minimum is forcibly labelled no-trade even if it would otherwise fall in a higher band.

## Conflict handling

The scoring layer collects conflicts:

- higher-timeframe bias opposed to the direction;
- multi-timeframe alignment below 0.08;
- opposing alignment above 0.38;
- any conflicts recorded by the analysis layer;
- reliable analog-memory disagreement below 0.40 agreement for the chosen direction.

Any blocking conflict caps the score at **64**, which forces the no-trade band. The one exception is a support/resistance reversal with the recorded `counter_trend_reversal` override: the bias conflict is removed from the blocking set, but the multi-timeframe component and correlation penalty still reduce the score. The override is shown in the signal detail, never hidden.

### Analog memory guard

`score_decision(..., memory: MemoryVerdict | None = None)` is an optional keyword-only input. When `memory.reliable` is true and `memory.agreement(direction) < 0.40`, the scoring layer appends a blocking analog-memory conflict and therefore caps the score at 64. When memory agrees, or is unreliable, the score is unchanged: memory never adds points, so it cannot double-count trend/momentum evidence. The guard cannot be bypassed by a strategy override, and disabling it (`POWERSIGNALS_MEMORY_GUARD=false`) restores the pre-memory behavior exactly.

## Score explanation

Each signal carries:

- `score.value` — final integer;
- `score.band` — band label;
- `score.components[]` — key, label, weight, 0–1 score, group and a human-readable note;
- `score.conflicts[]` — reasons the score was capped or rejected;
- `score.explanation` — weighted sum, correlation penalty and final band;
- `score.isProbability: false` and `score.disclaimer`.

The dashboard shows the band distribution. The signal dialog shows the component table so an analyst can see *why* a setup scored as it did.

## Why this is not a probability

A 78/100 score does not mean a 78% chance of success. It means the weighted evidence for this setup, under these deterministic rules, reached 78 points. Historical win rates must come from out-of-sample backtests with costs, and even then they are historical sample estimates, not predictions.

The engine never converts confidence into a position size, a risk percentage or a promised return.
