# Open-source component assessment and signal upgrade

This document records the Sprint 1 evaluation of ten open-source components for
the Powersignals engine, the two components adopted, the integration points and
the backtest evidence. It is written for the repository's actual constraints:
Forex and Crypto can use LLM-friendly research, Deriv synthetic indices need
price-action/indicator-ML rather than LLM narration, and no runtime path may
place orders or bypass the deterministic risk gate.

## Ranked assessment (all ten candidates)

Fit is judged for the runtime signal engine (not for offline experimentation).
Tier A = adopt in Sprint 1. Tier B = useful later. Tier C = skip/defer for now.

| Rank | Component | Licence | Forex fit | Crypto fit | Deriv synthetics fit | Tier | Sprint 1 decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **ccxt** | MIT | Low (not a Forex venue) | **High** — unified public OHLCV/trades across exchanges | None | **A** | **Adopted** as optional crypto provider (`ccxt==4.6.0`). |
| 2 | **qrak/LLM_trader** memory-retrieval pattern | MIT (pattern only; no code copied) | **High** — episodic analog guard on M15 | **High** — same causal guard works on crypto M15 | **Medium** — works on any closed bars; not an LLM feature | **A** | **Adopted** as native pure-Python causal analog-memory guard. |
| 3 | **TA-Lib** (`TA-Lib/ta-lib-python`) | BSD-2-Clause wrapper, native C library | High indicator parity | High indicator parity | High indicator parity | B | Skip in Sprint 1; native build dependency not needed for current tested indicators. |
| 4 | **pandas-ta** | MIT (package metadata) | Medium-High | Medium-High | Medium-High | B | Skip: current package requires Python >=3.10,<3.14 and pulls numba; fails install on this repo's Python 3.15.2 venv. |
| 5 | **MetaTrader5** Python bridge | MIT wrapper (requires MT5 terminal) | High only when MT5/Exness is the data source | Low-Medium | None | B | Skip for now; Windows + terminal dependency is not data-stack-neutral. Revisit if MT5 becomes primary. |
| 6 | **FinRL** | MIT | Medium (research/RL) | Medium (research/RL) | Low-Medium | C | Skip as runtime: heavy RL stack, high overfitting and sim-to-real risk. |
| 7 | **FreqAI / freqtrade** | GPL-3.0 | Low | Medium (crypto ML/retraining) | Low | C | Skip: GPL-3.0 code should not be copied into this repo, and auto-retraining adds overfitting and ops scope. |
| 8 | **TradingAgents** (LLM debate) | Apache-2.0 | Medium (LLM-friendly research) | Medium (LLM-friendly research) | Low | C | Skip in runtime: multi-LLM latency, cost, hallucination and execution hazards. |
| 9 | **Microsoft RD-Agent** | MIT | Low-Medium (research automation) | Low-Medium | Low | C | Skip: experiment/code-generation framework, not a low-latency signal component. |
| 10 | **Kronos** | MIT | Medium (foundation model) | Medium (foundation model) | Low-Medium | C | Skip for now: model weights, inference hardware, latency and distribution-shift risk. |

Why the two adopted components are enough for Sprint 1:

- They are the only pair that immediately improves **crypto coverage** (real
  exchange history/ticks through ccxt) and **signal risk filtering** (a
  provider-agnostic causal memory guard) without adding an execution path, an
  LLM dependency, or a new order/risk interface.
- The other eight are either environment-blocked (pandas-ta), native-build or
  terminal-bound (TA-Lib, MetaTrader5), or heavy research stacks with
  overfitting/licence/latency costs that do not belong in the live loop.

## Per-component integration, implementation and risks

### 1. ccxt — adopted as crypto provider

- **Integration point:** `backend/powersignals_engine/providers/ccxt.py`
  implementing the existing `MarketDataProvider` protocol. Selected with
  `POWERSIGNALS_PROVIDER=ccxt`; Deriv remains the default.
- **Inputs:** mapped `Instrument` keys (`BTC/USD` → `BTC/USDT`,
  `ETH/USD` → `ETH/USDT`), `Timeframe` and candle count. Exchanges are tried in
  order (default `binance,bybit,okx`, configurable with
  `POWERSIGNALS_CCXT_EXCHANGES`) with fallback and sticky preferred exchange.
- **Output:** `list[Candle]` via `Candle.from_epoch` and `Tick` objects from
  deduplicated public trades. The last, still-forming exchange candle is marked
  `is_closed=False`; only finished buckets are closed. No key, account scope or
  order method is used. `ccxt` is imported lazily; a missing dependency raises
  a clear `ProviderError`.
- **Risks/constraints:** MIT dependency with heavy transitive packages
  (`aiohttp`, `cryptography`, etc.); exchange availability/rate limits differ;
  public trade polling is not an exchange WebSocket push; unmapped instruments
  fail closed (no symbol substitution); exchange terms still govern data use.

### 2. qrak/LLM_trader memory-retrieval pattern — adopted as analog-memory guard

- **Pattern port, not a wholesale import:** no upstream code, no LLM call, no
  network dependency. Implemented in `analog_memory.py`.
- **Integration point:** `score_decision(..., memory: MemoryVerdict | None = None)`
  (keyword-only, default `None` preserves old behavior). Called from
  `Engine.run_analysis` and `Backtester._run_segment` using closed M15 candles
  up to and including the decision bar.
- **Inputs:** closed M15 candle prefix; causal features per bar (EMA20/EMA50
  distance, RSI14, ATR14-normalized 4-bar return, candle body, 20-bar range
  position). Defaults: 12-bar horizon, 15 neighbours, 30 minimum samples.
- **Output:** `MemoryVerdict` with `samples`, `neighbors`, `long_agreement`,
  `short_agreement`, `mean_forward_atr`, `median_distance`, `horizon`,
  `reliable`, `note`, and `to_dict()`. This feeds the existing scoring layer;
  the risk gate still receives the same `ScoreResult`/`Signal`/`RiskPlan`
  contract. It adds no order, size or execution information.
- **Behaviour:** fail-closed only. A reliable verdict with directional
  agreement below `0.40` appends a blocking conflict, which caps the score at
  `64` and forces `NO_TRADE`. Agreement adds **zero** points (no
  double-counting of trend/momentum). Unreliable samples (below 30) are
  ignored. Strategy override cannot bypass the memory conflict.
- **Look-ahead safety:** the function truncates to `candles[:index + 1]` before
  computing anything; an analog at `t` is eligible only when `t + horizon <=
  index`; future bars appended after the decision bar are never read.
- **Risks/constraints:** historical regime change can make analog agreement
  stale; 30 samples is a small threshold; the guard is a filter, not a
  profitability model; it does not retrain or mutate memory. Counterfactual
  backtests show it can remove winners as well as losers.

### 3–10. Evaluated but not adopted

| Component | What integration would require | Why skipped / deferred | Main risk if adopted blindly |
| --- | --- | --- | --- |
| TA-Lib | Native library + Python wrapper as an alternate indicator backend | Pure-Python indicators are already tested; adds C build/install burden | Environment-specific build failures and parity drift between indicator backends |
| pandas-ta | Pandas DataFrame indicator layer | Current package pins Python <3.14 and depends on numba; install failed on Python 3.15.2 | Dependency pin conflict; hidden indicator parity changes |
| MetaTrader5 | Provider adapter using terminal `copy_rates_from_pos` / tick polling; broker contract specs from `symbol_info` | Windows terminal lock-in; not required by current Deriv stack | Host-specific availability and broker-spec leakage into signal code |
| FinRL | RL environment, policy training and inference gateway | Heavy ML stack, no audited walk-forward pipeline | Overfitting and sim-to-real transfer failure |
| FreqAI / freqtrade | Retraining loop, feature store and exchange bot integration | GPL-3.0 reuse risk; auto-retraining scope is out of Sprint 1 | Self-retraining drift, leaked test windows, licence contamination |
| TradingAgents | LLM debate sidecar producing a bounded advisory verdict | Latency/cost and execution-safety concerns; not for synthetics | Hallucinated trade instructions or execution bypass if given tools |
| Microsoft RD-Agent | Offline research automation for generating experiments/code | Not a runtime component; broad autonomy | Unreviewed code/experiment changes, overfitting |
| Kronos | Pretrained model weights and inference service on OHLC windows | Hardware/latency burden and uncertain distribution fit | Foundation-model drift and unverified inference on synthetic indices |

## Minimum phased adoption and interface impact

**Phase 1 (delivered on this branch):** ccxt provider + analog memory guard +
TradingView CSV import helper + comparison script + tests.

**Phase 2 (only when evidence demands it):** TradingView-exported or longer
broker history for multi-month walk-forward tests; synthetic-index registration
and contract-spec ingestion; TA-Lib parity benchmark or ML sidecar only behind
the deterministic risk gate.

Existing interfaces kept unchanged:

- `Signal`, `RiskPlan`, lifecycle, API signal payloads and order endpoints (there
  is no order endpoint) are untouched.
- `score_decision` gains only the optional keyword-only `memory=None`; default
  calls behave exactly as before.
- `Backtester` gains only optional `memory_guard=True`; `POST /api/v1/backtests`
  request schema is unchanged. `POWERSIGNALS_MEMORY_GUARD=false` disables the
  guard for both live and API backtests and records the flag in
  `request.memoryGuard`.
- `POWERSIGNALS_PROVIDER` allowlist adds `ccxt`; `POWERSIGNALS_CCXT_EXCHANGES`
  configures the exchange order. Deriv remains the default.
- `tradingview_csv.py` is an import helper, not a live provider; candles are
  labelled `tradingview-export` and returned only as closed historical bars.

## Look-ahead, overfitting and LLM-execution guards

| Hazard | Guard in code / process |
| --- | --- |
| Look-ahead in memory | Prefix truncation before computation; analog outcome requires `t + horizon <= index`; test rewrites all future bars and asserts identical verdict. |
| Look-ahead in live/backtest | Engine stores closed candles only; ccxt marks the still-forming bucket open; backtester filters closed candles, enters next bar open, uses stop-first and gap-aware fills. |
| Double counting | Memory agreement adds no score; only disagreement caps at 64. Test asserts agreeing verdict leaves score/components byte-for-byte unchanged. |
| Self-retraining overfitting | Analog memory has no trainable weights and does not update from realized outcomes; deterministic tie-breaking; 30-sample reliability floor. Backtest remains chronological 70/30 with explicit warnings. |
| LLM execution hazard | No LLM/network call or order tool in the runtime path; engine has no execution endpoint; only the pattern is ported. Any future LLM use must be an offline/advisory sidecar whose schema-checked output cannot override risk geometry. |
| Provider failure | Unmapped ccxt instruments, unsupported timeframes, stopped provider and all-exchange failure raise `ProviderError` and set status error; no silent substitution. |
| Provider/data depth mismatch | Backtester counts insufficient `M1` history in `rejected.insufficient_history` instead of borrowing later bars or fabricating data. |

## Latency budgets by asset class

| Asset class | Decision cadence | Provider budget | Analysis + memory budget | LLM allowed? |
| --- | --- | --- | --- | --- |
| Forex (Deriv WS) | Closed M15 bar; live refresh default 60s; stale limit 180s | Public WS ticks sub-second/seconds; history fetch target ≤5s per refresh | Full 7-timeframe analysis target ≤10s/instrument; analog guard measured **3.0 ms** for 260 M15 bars, **6.0 ms** for 500, **11.3 ms** for 900 | Not in runtime; optional offline research only |
| Crypto (ccxt REST + trade polling) | Closed M15 bar; 24/7 | Live `history_count` 260 per timeframe; observed 5,000 M1 pagination ≈8–10s, other timeframes ≈0.4–3.5s; tick poll default 2s | Same analysis budget; analog guard ≤6 ms for 500 M15 bars | Not in runtime |
| Deriv synthetics (future registration) | Tick-driven, sub-second/short-horizon | Must use Deriv WS tick stream, not REST poll | Requires tick-to-candle aggregation and sub-10 ms guard; no LLM latency in loop | No — price-action/indicator-ML only |

The current engine's `POWERSIGNALS_ANALYSIS_INTERVAL=60` and
`POWERSIGNALS_STALE_SECONDS=180` are unchanged. The measurement above is the
guard's local compute cost; end-to-end live latency also includes provider
fetch and the existing analysis.

## Data-stack neutrality and where the stack changes the recommendation

The memory guard and backtester are provider-agnostic: they consume closed
candles and `MarketDataProvider` is a small protocol (`fetch_candles`,
`stream_ticks`, `supports_ticks`).

- **Deriv WS (current default):** supports Forex, metals, crypto CFDs and
  synthetics; already provides tick streams and server-clock alignment.
  Recommendation: keep Deriv as default for FX/XAU. Deriv returned roughly 2,000
  M1 candles and ~600 M15 candles for a 5,000/900 request during testing, so
  long M15 walk-forward windows hit `insufficient_history` unless another
  history source is supplied.
- **MetaTrader5 Python (`mt5`):** if a Windows MT5 terminal/Exness account is
  the source of truth, implement an MT5 `MarketDataProvider` and read
  `symbol_info` (contract size, tick value, volume min/step, spread) to feed
  broker-specific cost assumptions. Under that stack MetaTrader5 rises from
  rank 5 to Tier A/B; currently it stays skipped because the repo is
  Deriv-first and the adapter would be terminal-locked.
- **CCXT:** best fit for Crypto only. Do not use it as a Forex adapter unless a
  specific exchange/venue is validated. Under a crypto-only deployment,
  `POWERSIGNALS_PROVIDER=ccxt` can replace Deriv for crypto desks; FX desks
  still need Deriv/MT5/Twelve Data.
- **Exness:** the repo has no verified Exness retail API integration. Spread,
  commission, swap, leverage and contract specs are not ingested; the
  backtester uses configured spread/slippage ticks and ATR stops, not lot
  sizing. Any Exness deployment must add contract-spec and spread modelling
  before claiming broker-like costs.

## Backtest results (live-fetched history, 2026-12-30 UTC)

Method: `backend/scripts/backtest_comparison.py` fetches public history through
the same adapters, then runs `Backtester` twice on identical closed candles
(guard on vs off). Defaults: `max_hold_bars=96`, `walk_forward=0.7`,
`min_confidence=65`, spread `1.0` tick, slippage `0.5` tick, stop `1.5 ATR`,
minimum stop `8` ticks. Every run reported `noLookAhead: true`,
`profitableClaim: false`, and 0 ambiguous stops.

### BTC/USD — ccxt (binance)

| Run | Bars | Trades | Win rate | Total R | Avg R | Profit factor | Max DD R | Rejected (score) | Baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 500 bars, guard on | 500 | 7 | 14.29% | -5.9375 | -0.8482 | 0.0104 | 6.00 | 64 | 13 trades, -3.9375R |
| 500 bars, guard off | 500 | 10 | 30.00% | -0.9375 | -0.0938 | 0.8661 | 5.00 | 58 | 13 trades, -3.9375R |
| 700 bars, guard on | 700 | 9 | 33.33% | -2.4169 | -0.2685 | 0.5972 | 5.4794 | 55 | 17 trades, -1.5272R |
| 700 bars, guard off | 700 | 10 | 40.00% | +0.5831 | +0.0583 | 1.0972 | 3.4794 | 59 | 17 trades, -1.5272R |

Segment detail for the 500-bar run:

- guard on: in-sample 3 trades, -3.0R; out-of-sample 4 trades, -2.9375R.
- guard off: in-sample 5 trades, -1.0R; out-of-sample 5 trades, +0.0625R.

Segment detail for the 700-bar run:

- in-sample was identical for both (4 trades, +1.5206R) because the guard did
  not change those decisions; out-of-sample was 5 trades / -3.9375R with guard
  and 6 trades / -0.9375R without guard.

### EUR/USD — Deriv (public WS)

Source fetched: 2,000 M1, 1,114 M5, 606 M15, 399 H1, 280 H4, 143 D1 bars.

| Run | Bars | Trades | Win rate | Total R | Avg R | Profit factor | Max DD R | Rejected (score) | Baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Guard on | 500 | 7 | 28.57% | +1.6941 | +0.2420 | 1.3934 | 3.00 | 18 | 15 trades, +0.3812R |
| Guard off | 500 | 7 | 28.57% | +1.6941 | +0.2420 | 1.3934 | 3.00 | 16 | 15 trades, +0.3812R |

Both runs had 0 in-sample trades and 7 out-of-sample trades; the M1 history
returned by Deriv covered only the recent part of the 500-bar M15 window (199
in-sample bars rejected as `insufficient_history`). The guard added two score
rejections but did not change the executed trades in this sample.

### XAU/USD — Deriv (public WS)

Source fetched: 1,941 M1, 1,039 M5, 573 M15, 382 H1, 277 H4, 143 D1 bars.

| Run | Bars | Trades | Win rate | Total R | Avg R | Profit factor | Max DD R | Rejected (score) | Baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Guard on | 500 | 3 | 66.67% | +5.0000 | +1.6667 | 6.0000 | 1.00 | 17 | 15 trades, -1.3369R |
| Guard off | 500 | 3 | 66.67% | +5.0000 | +1.6667 | 6.0000 | 1.00 | 16 | 15 trades, -1.3369R |

Again 0 in-sample trades and 3 out-of-sample trades; one extra score rejection
with the guard, no change in executed trades.

### Interpretation and limits

- These samples are **tiny** (3–10 trades per run). They are software
  observations, not evidence of edge or profitability, and the baseline/strategy
  comparison is noise-dominated. The 500-bar crypto in-sample/out-of-sample
  split had only 18 bars rejected at the start; the 700-bar run rejected 218
  in-sample bars because 5,000 M1 minutes (~83 hours) covers less than 700 M15
  bars (~175 hours).
- The guard did **not** improve returns in these samples: in crypto it reduced
  trade count and removed both losing and winning trades; in Forex/metals it
  only added rejections. Its intended property is fail-closed risk reduction,
  not guaranteed return improvement.
- No TradingView-exported OHLCV files were present in the workspace. A CSV
  importer (`tradingview_csv.py`) was added so user-exported history can be
  backtested directly; see the backtesting guide. Re-run with TradingView data
  and longer history before making any strategy claim.
- Deriv's corporate-action/OTC/synthetic specifics are not fully modelled:
  synthetic indices are absent from the instrument registry (Deriv's public
  symbol list exposes 52 `synthetic_index` symbols such as `1HZ*`, `R_*`,
  `BOOM*`/`CRASH*`, but `Market`/registry do not register them); lots, contract
  size, margin, swap, commission and Exness-specific spreads are not ingested.
  The backtester uses configured spread/slippage ticks and ATR stop geometry.

## Errors found and fixes applied

| Error / discovery | Fix |
| --- | --- |
| pandas-ta couldn't install on this Python 3.15.2 venv (numba build/policy failure; package pins Python <3.14). | Excluded it from requirements; kept pure-Python indicators and documented the skip. |
| ccxt returns the in-progress candle as the last OHLCV row. | `parse_ccxt_rows` marks only buckets whose close time is at least 0.5s in the past as closed; backtester/engine already filter closed bars. |
| ccxt pagination could loop if an exchange ignores `since` or returns no older rows. | Break when a page produces no new timestamps; covered by a pagination test with a page cap. |
| API backtests bypassed the `POWERSIGNALS_MEMORY_GUARD` setting. | Passed `memory_guard=resolved.memory_guard` into `Backtester`; API test asserts `request.memoryGuard`. |
| Initial memory-guard test fixture had opposed H4/H1 bias, masking the cap assertion (baseline 62 not >64). | Use a coherent positive-drift baseline (76) and assert guard caps to 64; separate test asserts agreement is byte-for-byte unchanged. |
| Deriv returned fewer M1/M15 bars than requested (≈2,000/600), causing in-sample bars to fail `insufficient_history`. | Fail-closed rejection rather than borrowing future data; documented as a history-depth limit and a reason to use TradingView/exchange exports for longer walk-forward tests. |

## First-sprint checklist

- [x] Branch created from `main`; unrelated nested `powersignals/` folder left
      untracked and untouched.
- [x] ccxt pinned (`ccxt==4.6.0`), optional provider implemented with exchange
      fallback, closed-candle marking, tick polling, clear errors and tests.
- [x] Causal analog-memory guard implemented as native pure Python, wired into
      live scoring and backtests, toggleable, fail-closed, no bonus points.
- [x] TradingView CSV importer added with strict validation and tests.
- [x] Look-ahead test (future bars rewritten → identical verdict; analog
      eligibility) and double-counting/edge-case tests added.
- [x] Backtest comparison script added and run on live ccxt BTC/USD and Deriv
      EUR/USD/XAU/USD history.
- [x] Full backend pytest suite passing; docs updated.
- [ ] Follow-up: run TradingView-exported FX/metals history for longer
      walk-forward samples; add synthetic-index registry + contract specs;
      decide whether MT5 or Deriv WS is primary for Exness deployment; consider
      TA-Lib only as a parity benchmark.

See [BACKTESTING_GUIDE.md](BACKTESTING_GUIDE.md),
[QUANTITATIVE_STRATEGIES.md](QUANTITATIVE_STRATEGIES.md),
[SIGNAL_SCORING_MODEL.md](SIGNAL_SCORING_MODEL.md),
[DATA_PROVIDER_CONFIGURATION.md](DATA_PROVIDER_CONFIGURATION.md) and
[SECURITY_AND_DATA_LICENSING.md](SECURITY_AND_DATA_LICENSING.md).
