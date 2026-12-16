# Known limitations

This page records what the delivered 2.0.0 platform does not do or has not verified. It is intentionally conservative.

## Data and providers

- **One live source was verified.** Deriv public WebSocket data returned a real `frxEURUSD` tick, a closed M1 candle aggregated from ticks, and a synchronized server clock. The live audit found and fixed a host-clock defect that misclassified the in-progress candle as closed and fresh ticks as stale. Long-run stability, reconnection under network failure, multi-day uptime and rate behavior were not verified. See [LIVE_DERIV_AUDIT.md](LIVE_DERIV_AUDIT.md).
- **No SignalBots engine access.** Only the public signal feed was observable. Entry prices were compared with Deriv candles as output-level evidence; equivalence of signal logic, parameters or execution is not established.
- **No paid keys were available.** Twelve Data is implemented as a delayed REST-history adapter but was not exercised against a real key. Its symbol mappings, entitlements and delay are unverified.
- **Alpha Vantage and Polygon/Massive are not implemented.** They were evaluated only. There is no hidden fallback.
- **Deriv OTC index symbols are provider trackers**, not exchange-traded cash indices. They are labelled as such.
- **No consolidated volume.** Spot forex, OTC trackers and synthetic instruments do not supply genuine traded volume. Volume indicators remain `None`; the UI says unavailable.
- **No economic calendar.** News filtering is reported as unavailable. The engine does not guess event times.
- **No broker quotes.** Spread and slippage are configured assumptions, not live broker prices or commissions.
- **No tick-level history.** Lifecycle resolution aggregates live M1 candles; historical sub-minute fills are not reconstructed.

## Analysis

- Indicators are standard implementations, not proprietary or academically validated alpha.
- Support/resistance clustering is ATR-based and heuristic.
- Candlestick patterns are simplified rules, not a complete taxonomy.
- The six strategies are deterministic and configurable only through the built-in parameter defaults and environment-level risk/score settings. There is no strategy parameter UI.
- Session quality is a liquidity proxy, not a measured liquidity estimate.
- The score is a weighted setup score, not a probability, expected value or win rate.
- No machine learning, sentiment, order-flow or intermarket model is included.

## Lifecycle and execution

- The engine never places, modifies or closes an order. There is no execution adapter.
- There is no position sizing, portfolio allocation, margin, swap or commission model.
- Ambiguous same-candle stop/target touches resolve to the stop. This is conservative but may understate some outcomes.
- Partial-position management is not modelled. Targets reached before a stop are reported, but R is not blended as if partial exits occurred.
- The engine permits one active signal per instrument and up to three per market; this is a product policy, not a market truth.
- Notifications are local records and stream events. There are no email, SMS, push, webhook or mobile integrations.

## Backtesting

- Results are historical measurements, not profitability claims.
- Costs are configured assumptions, not broker-specific.
- Gaps are handled conservatively, but real fills, requotes, liquidity and latency are not modelled.
- The out-of-sample split is a single chronological holdout, not a full walk-forward optimization with repeated re-fitting.
- The baseline is a deterministic long-only interval entry, not a comprehensive factor benchmark.
- Small samples are reported as small; they are not statistically powered.
- Simulated-provider backtests validate code paths, not market behavior.

## Product and operations

- The engine has no authentication, per-user rate limiting, audit log or multi-user support.
- It binds to localhost; remote deployment requires an authenticated TLS proxy.
- Storage is SQLite. PostgreSQL is not implemented, though the schema is portable in principle.
- There is no Redis, message queue or horizontal scaling.
- The stream broker is in-process and single-node; a restart loses the replay buffer.
- The frontend is a client-side SPA and needs a host rewrite for deep links.
- The extension is unpacked/manual. There is no Chrome Web Store listing, update channel or signing policy.
- Exness remains an unverified local reference. No Exness API call is made.
- The Deriv account link reads the account list and subscribes to balance. It does not read positions, statements or trade history, and it cannot trade.
- No authenticated Deriv request was exercised. `authorize`, account streams, proposal, buy, sell and cancellation remain unverified.
- A host clock that is wrong can still affect tools outside the engine. The engine corrects feed-relative decisions from Deriv's server time, but the host clock should be fixed for logs and unrelated software.
- No deployment URL, commercial licence or paid data subscription is included.

## Claims this project does not make

- That any strategy is profitable.
- That confidence equals win probability.
- That a backtest predicts future returns.
- That a provider feed is complete, uninterrupted or licensed for redistribution.
- That the platform is ready to manage real money.
- That live-provider behavior was verified beyond the short Deriv checks described above.
- That Power signals produces the same signals as SignalBots on identical inputs.
- That the platform can place, modify or close a Deriv order.
