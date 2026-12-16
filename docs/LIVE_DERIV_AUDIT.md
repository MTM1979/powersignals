# Live Deriv audit and clock-alignment fix

**Audit window:** 2026-12-15 22:02–22:44 UTC, measured from Deriv's server clock.
**Status:** the clock defect is fixed and verified against the live public feed. Signal-engine equivalence with SignalBots and automated order placement remain **unverified**.

> The machine that ran this audit had a host clock roughly one day fast. It displayed `2026-12-16` while Deriv and independent HTTP `Date` headers agreed on `2026-12-15`. Every timestamp in this report uses Deriv server time unless it is explicitly labelled `hostNow`. The skew is itself the main defect described below.

## 1. Scope and assumptions

The request compared "REA" and the Power signals implementation against SignalBots on identical live Deriv inputs. Only one side of that comparison was accessible.

| Item | Finding |
| --- | --- |
| Power signals implementation | `C:\Users\user\powersignals` and `MTM1979/powersignals`, Python/FastAPI engine plus React UI, version 2.0.0 |
| REA | No signal-producing REA was available. `C:\Users\user\rea` is a reverse-engineering tool and `MTM1979/rea` is not a signal engine |
| SignalBots engine | No repository, API or documentation was available. Only `https://signalbots.ai/signals/forex/latest.json?limit=50` was observable |
| Deriv credentials | No `app_id`, token or authenticated account was available |
| Order placement | The published Python engine has no execution adapter and never places, modifies or closes an order |

**ASSUMPTION A1.** "REA" in this request refers to the published Power signals engine because no other signal-producing REA could be identified. If REA is a different system, this audit does not cover it.

**ASSUMPTION A2.** "Power signals" refers to the published Python/FastAPI 2.0.0 repository, not the separate Node signal desk in `C:\Users\user\Documents\deepseek-harness\powersignals`.

**ASSUMPTION A3.** SignalBots' public signal feed is observable output only. Entry, stop, target and status values in it are not evidence of its internal logic, subscriptions or execution.

## 2. What was verified live

| Check | Result |
| --- | --- |
| Keyless public WebSocket | Connected to `wss://api.derivws.com/trading/v1/options/ws/public` |
| Server time | `{"time":1}` returned a server epoch; candle and tick epochs use the same clock |
| Candle history | `ticks_history` with `style:"candles"` returned `frxEURUSD` M1 rows |
| Tick subscription | `{"ticks":"frxEURUSD","subscribe":1}` returned live ticks with `bid`, `ask`, `quote` and `epoch` |
| Authenticated account stream | **Not tested**; no credentials |
| Order placement | **Not tested**; no credentials and no execution adapter |

## 3. Finding 1: host-clock skew broke closed-candle and staleness decisions

### Exact live condition

At Deriv server time `2026-12-15T22:17:09Z`, the engine's host clock read `2026-12-16T22:17:09Z`. The in-progress M1 candle `22:17:00–22:18:00` was stored with `is_closed_flag=True` by `parse_deriv_candles`, and `DerivProvider.status_payload()` reported `stale=True` for a tick that had just arrived.

The host offset measured immediately afterwards was **+86,340 seconds**; measurements during the live rechecks were **+86,337.3 to +86,338.1 seconds**. Independent HTTP `Date` headers from GitHub and Cloudflare agreed with Deriv, not with the host. The offset was therefore the host clock, not a Deriv anomaly.

### Root cause

`backend/powersignals_engine/providers/deriv.py` compared Deriv's server-stamped candle `close_time` with the host `utc_now()`:

```python
if candle.close_time <= at:
    candle = ... is_closed=True
```

`at` came from `datetime.now(tz=UTC)` in `models.utc_now()`. With the host a day fast, every candle in the last day satisfied that comparison. The same host clock drove:

- `DerivProvider.status_payload()`: `utc_now() - last_tick_at > 90`;
- the engine staleness monitor, lifecycle expiry, refresh scheduling and session checks;
- signal `published_at`, `expires_at` and `updated_at`.

This violated the documented guarantee that only closed candles can produce or resolve a signal. It also made every fresh live tick look stale.

### Evidence: before the fix

The reproduction script subscribed to the public feed, requested 3 M1 candles, and printed the raw Deriv epochs. At server time `2026-12-15T22:17:09Z`:

```text
candle open=2026-12-15T22:17:00+00:00 close=2026-12-15T22:18:00+00:00
  is_closed_flag=True  truly_closed_by_deriv_time=False
fresh_tick  epoch=...  last_tick_at=...  stale=True
```

That is an observed defect, not an inference: the candle had not finished, but the engine told downstream analysis it had.

### Fix implemented

`models.py` now owns a process-wide `_MarketClock`:

- `utc_now()` returns host time corrected by the learned offset;
- `sync_market_clock(epoch, source=...)` records the offset from a provider server epoch;
- the offset is exposed as `clockOffsetSeconds`, `clockSource`, `clockSyncedAt` and `marketNow`.

`providers/deriv.py` now:

- requests `{"time":1}` before the first history fetch and whenever the last sync is older than 60 seconds;
- sends a `time` request on every tick-stream connection and treats the response as a clock sample;
- uses the send/receive midpoint of each `time` request and the middle of Deriv's whole-second epoch to reduce round-trip bias;
- uses a 0.5-second closure grace, so a candle is closed only after its close boundary has passed by a small margin;
- reports the synchronized clock in provider status;
- uses jittered exponential reconnect backoff (`1s … 30s`, 0.8–1.2× jitter) instead of a fixed ramp.

`engine.py` now resets `started_at` after bootstrap synchronizes the clock and clamps uptime at zero. Previously a pre-sync host timestamp could make uptime negative after correction.

Persisted signals whose `published_at` is more than two minutes ahead of the synchronized market clock are now cancelled with an explicit lifecycle event:

```text
Cancelled after market-clock synchronization because the stored publication
time is in the future; the record came from a skewed host clock and cannot be
resolved against closed candles.
```

The original `published_at` and `expires_at` are left untouched so the defect remains auditable; only `updated_at` moves to the corrected event time. This is the only lifecycle transition that intentionally bypasses the normal "a transition cannot predate the signal" guard.

### Evidence: after the fix

Run at host `2026-12-16T22:47:03Z` / market `2026-12-15T22:48:05Z`:

```json
{
  "clock": {
    "source": "deriv-public",
    "offsetSeconds": 86337.332
  },
  "candles": [
    {"open": "2026-12-15T22:46:00+00:00", "isClosed": true},
    {"open": "2026-12-15T22:47:00+00:00", "isClosed": true},
    {"open": "2026-12-15T22:48:00+00:00", "isClosed": false}
  ],
  "freshTick": {"stale": false},
  "agedTick": {"stale": true}
}
```

The current bucket stayed open; the prior bucket closed; a fresh tick was not stale; a 120-second-old tick was stale. The repeatable check is `backend/scripts/verify_deriv_clock.py`.

## 4. Finding 2: SignalBots entries against Deriv M1 candles

The public feed was fetched at Deriv `2026-12-15T22:31Z`. It contained nine forex signals. For each signal, the script requested four Deriv M1 candles ending one minute after the published timestamp and compared the published entry with the candle that opened at that timestamp.

Pip size follows Deriv: 0.01 for JPY pairs, 0.0001 for other forex pairs.

| Signal | Side | Timeframe | Signal time (Z) | Entry | M1 open | M1 high | M1 low | M1 close | Entry in range | Entry − close (pips) |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| GBP/JPY | Sell | 1m | 22:15:00 | 207.836 | 207.893 | 207.918 | 207.887 | 207.898 | No | −6.20 |
| EUR/JPY | Sell | 1m | 22:05:00 | 174.149 | 174.278 | 174.278 | 174.104 | 174.123 | Yes | +2.60 |
| GBP/USD | Sell | 1h | 21:00:00 | 1.28443 | 1.28444 | 1.28462 | 1.28443 | 1.28455 | Yes | −1.20 |
| AUD/USD | Sell | 30m | 20:00:00 | 0.64434 | 0.64434 | 0.64448 | 0.64429 | 0.64448 | Yes | −1.40 |
| GBP/CHF | Buy | 4h | 18:00:00 | 1.11448 | 1.11449 | 1.11463 | 1.11442 | 1.11460 | Yes | −1.20 |
| EUR/USD | Sell | 4h | 18:00:00 | 1.07765 | 1.07765 | 1.07779 | 1.07749 | 1.07754 | Yes | +1.10 |
| USD/JPY | Sell | 1m | 16:00:00 | 161.976 | 161.978 | 161.999 | 161.958 | 161.959 | Yes | +1.70 |
| USD/CHF | Buy | 30m | 14:30:00 | 0.86792 | 0.86793 | 0.86823 | 0.86793 | 0.86823 | No | −3.10 |
| EUR/CHF | Buy | 1h | 2026-12-14 22:00:00 | 0.93124 | 0.93122 | 0.93127 | 0.93100 | 0.93113 | Yes | +1.10 |

Raw Deriv response for the 22:15 GBP/JPY comparison (echo fields trimmed):

```json
{
  "candles": [
    {"close": 207.903, "epoch": 1797372780, "high": 207.922, "low": 207.885, "open": 207.909},
    {"close": 207.907, "epoch": 1797372840, "high": 207.922, "low": 207.890, "open": 207.905},
    {"close": 207.898, "epoch": 1797372900, "high": 207.918, "low": 207.887, "open": 207.893},
    {"close": 207.902, "epoch": 1797372960, "high": 207.902, "low": 207.902, "open": 207.902}
  ],
  "echo_req": {"ticks_history": "frxGBPJPY", "end": 1797372960, "count": 4, "style": "candles", "granularity": 60},
  "msg_type": "candles",
  "pip_size": 3.0,
  "req_id": 100
}
```

### What this establishes

- SignalBots' published entries are consistent with real market prices rather than arbitrary or static values. Seven of nine fell inside the Deriv M1 range at the published minute. USD/CHF was 0.1 pip below the low. GBP/JPY was about 5.1 pips below the low.
- Entries frequently sit at or within a fraction of a pip of the M1 open (EUR/USD, GBP/USD, AUD/USD, GBP/CHF, USD/CHF). That is consistent with a signal timestamped at or near the opening of the referenced bar, but it does not prove the bar-close rule, strategy, scoring or parameter values.
- A signal that is a few pips away from the published-minute range (GBP/JPY here) can still be a real fill from another source, a different quote side, or a different timestamp. The audit cannot distinguish those without SignalBots' engine.

### What this does not establish

- That SignalBots and Power signals produce equivalent entries, stops, targets or outcomes.
- That SignalBots uses the same M1 close, bid/ask side, spread assumption or expiry rule.
- That either system is profitable, or that any published status (`tp1`, `tp4`, `stop_loss`, `active`) was verified.

## 5. Divergence matrix

| Surface | Published Python engine | SignalBots public output | Node prototype |
| --- | --- | --- | --- |
| Authentication | Keyless public market feed; no account auth | Not observable | Real Deriv OAuth/PAT adapter; no stored credentials found |
| Market subscriptions | Candle history on demand; tick subscriptions for configured instruments | Not observable | No Deriv tick subscription for signal generation |
| Order routing | None | Not observable from `latest.json` | Execution endpoints exist; not running and not verified |
| Instruments | Registry of forex, crypto, indices and metals; audit used `frxEURUSD` | Nine forex pairs in the sampled feed | Static catalog |
| Time windows | M15 setup timeframe, M1 lifecycle resolution | 1m, 30m, 1h and 4h timestamps in the sample | Randomly selected timeframe |
| Signal logic | Six deterministic strategies, scoring model, ATR risk geometry | Proprietary/unknown | `Math.random()` plus static `basePrice` drift |
| Bar/tick timing | Server-clock aligned after this fix; before the fix an in-progress candle was misclassified | Entries align with minute/hour boundaries; internal timing unknown | Not applicable; no live feed |
| Parameter validation | Confidence threshold, risk geometry, session, stale-data and active-signal checks | Unknown | None comparable |
| Live edge cases | Reconnect jitter, staleness watchdog, clock recovery, future-signal retirement; no account errors because there is no account path | Unknown | No live path |
| Payload precision | Deriv 3-decimal JPY and 5-decimal forex quotes; ISO-8601 UTC timestamps | 3/5 decimals, ISO-8601 `Z` timestamps | Simulated floating-point prices |
| Local/GitHub parity | Verified for 2.0.0 before this change; the clock fix is published to both with this documentation | External service | Not a git repository |

### 5.1 Live edge-case audit

| Edge case | Observed behavior or evidence | Status |
| --- | --- | --- |
| Host clock skew / delays | Host was +86,340s from Deriv; GitHub and Cloudflare HTTP `Date` headers agreed with Deriv. Fixed with a provider-synchronized clock, send/receive midpoint sampling and a 0.5s closure grace | Fixed and verified live |
| Network latency | RTT midpoint reduces the systematic bias; the history request timeout bounds a stalled socket | Improved; degraded-network behavior not measured |
| Market holidays / closed sessions | Session schedules and weekend handling exist; no live holiday window occurred during the audit | Unverified live |
| Feed gaps | The tick aggregator closes the prior bucket on a skipped bucket and does not fabricate missing candles; periodic history refresh upserts provider OHLC | Covered by a regression test; not exercised with a real gap |
| Volatility | Strategy logic, ATR risk geometry and scoring were unchanged; no defect was found in the sampled live data | No change made; no profitability claim |
| Disconnects | Tick stream reconnects with jittered 1–30s exponential backoff, resubscribes and requests server time per connection | Improved; no real outage was induced |
| Rate limits | Public gateway has no documented SLA; history requests are serialized and concurrency is bounded; no rate-limit error was observed | Unverified |
| Invalid authentication | No credentials and no authenticated path in the Python engine | Not tested |
| Insufficient balance | No execution adapter and no account access | Not tested |
| Payload precision / timestamps | Deriv server epochs converted to timezone-aware UTC; ISO-8601 UTC timestamps; provider precision preserved; clock fields exposed in status | Verified on the live sample |
| Local/GitHub parity | Fix commit `897129f` and this follow-up edge-case documentation are pushed to both; local `HEAD` equals `origin/main`; CI run `49667395455` succeeded on the fix commit | Verified; CI runs the frontend/typecheck/build/extension checks, backend tests ran locally |

## 6. Changes shipped in this audit

| Change | Reason |
| --- | --- |
| Provider-synchronized `utc_now` | Candle closure, staleness, expiry and sessions must use the market clock |
| Clock sync on history and tick connections | The offset must be learned before any feed-relative decision |
| Round-trip midpoint for clock samples | Reduces round-trip latency as a systematic clock offset |
| 0.5-second closure grace | Avoid declaring a boundary candle closed at the exact boundary |
| `clockOffsetSeconds` / `clockSource` / `clockSyncedAt` / `marketNow` in provider status | Makes clock correction observable and auditable |
| Started-at reset after bootstrap | Prevents negative uptime after correction |
| Future-dated signal retirement with an explicit event | Prevents old skewed records from blocking instruments indefinitely |
| Jittered reconnect backoff | Avoids synchronized reconnect storms after a provider outage |
| `backend/scripts/verify_deriv_clock.py` | Repeatable live check of closure and staleness |
| Regression tests for clock sync, closure, staleness, and future signals | Locks the corrected behavior |

Not changed: strategy logic, scoring, risk geometry, feed mode labels, the no-execution policy, frontend behavior, extension behavior and SQLite schema.

## 7. Deriv demo/live setup

The public market-data path needs no credentials. The steps below are for the authenticated account path, which the published Python engine does **not** use. Do not send tokens to the engine, the frontend or a `VITE_*` variable.

### 7.1 Create the accounts

1. Sign in at `https://deriv.com`.
2. Create or switch to a **demo** account first. Record the demo login ID.
3. Keep a live account separate. Do not use the live account for initial verification.

### 7.2 Register an application

1. Sign in at `https://deriv.com` and open the Deriv API dashboard's **Registered apps** area. The public entry point is `https://api.deriv.com`; the dashboard link and labels can change.
2. Register an application. The App ID (`Deriv-App-ID`) and the OAuth `client_id` are the same identifier.
3. Register the exact redirect URI you control, for example `http://127.0.0.1:8000/deriv/callback`. Scheme, host, port and trailing slash must match.
4. Select the scopes the application may request. `trade` is required for the account-list and OTP endpoints used by the extension. Add `payment`, `account_manage` or `application_read` only for a documented need.
5. Record the App ID. Do not store it together with a token in source control.

The exact dashboard labels can change. Confirm the current app-registration flow in the Deriv dashboard; this repository does not automate it.

### 7.3 Create a credential

There are two supported paths. The extension uses a Personal Access Token; a future backend execution adapter should use OAuth 2.0 with PKCE.

**Personal Access Token (PAT):**

1. In the Deriv account settings, create an API token for the registered app.
2. Request `trade`. The account-list and OTP endpoints declare that scope even though the extension only reads the account and balance.
3. Send the token as `Authorization: Bearer <token>` and the App ID as `Deriv-App-ID: <app id>`. PAT authentication requires both headers.
4. Use a demo-account token for initial verification. A live token is a separate, higher-risk credential.

**OAuth 2.0 Authorization Code + PKCE:**

1. Authorization endpoint: `https://auth.deriv.com/oauth2/auth`.
2. Token endpoint: `https://auth.deriv.com/oauth2/token`.
3. Use the App ID as `client_id`, request `scope=trade` (a subset of the scopes registered for the app), and exchange the single-use code on the backend.
4. OAuth Bearer tokens do not need the `Deriv-App-ID` header.
5. There is no refresh token. Read `expires_in`, store the expiry, and send the user through authorization again when it expires or a call returns `401`.

Never commit a token, paste it into documentation, or place it in `.env.example` or a `VITE_*` variable.

### 7.4 Endpoints

| Purpose | Endpoint | Authentication | Status in this repository |
| --- | --- | --- | --- |
| Public market data | `wss://api.derivws.com/trading/v1/options/ws/public` | None | **Verified live** |
| Account list (extension) | `GET https://api.derivws.com/trading/v1/options/accounts` | Bearer token; `Deriv-App-ID` for PAT; scope `trade` | Documented in the repository; **not verified** live |
| Account OTP (extension) | `POST https://api.derivws.com/trading/v1/options/accounts/{accountId}/otp` | Bearer token; `Deriv-App-ID` for PAT; scope `trade` | Documented; **not verified** live |
| Authenticated WebSocket (extension) | `wss://api.derivws.com/trading/v1/options/ws/{demo|real}?otp=...` | OTP embedded in the URL | Documented; **not verified** live |
| OAuth authorization | `https://auth.deriv.com/oauth2/auth` | PKCE, `client_id` = App ID | Documented; not exercised |
| OAuth token exchange | `https://auth.deriv.com/oauth2/token` | PKCE code exchange | Documented; not exercised |
| Legacy WebSocket | `wss://ws.derivws.com/websockets/v3?app_id=<app_id>` | `app_id` | Historical form; not exercised here |

Do not infer that the public endpoint accepts account calls. It does not. The account-list and OTP endpoints declare the `trade` scope; a token without it is rejected even for a read-only session. The extension's PAT + OTP flow reads the account list and subscribes to balance only; it sends no order. Confirm the current endpoint and scope requirements in the Deriv dashboard before use.

### 7.5 Environment switching

The published engine selects the public feed with:

```powershell
$env:POWERSIGNALS_PROVIDER = "deriv"
$env:POWERSIGNALS_DATA_MODE = "live"   # or "auto"
npm run engine
```

`POWERSIGNALS_DATA_MODE=live` rejects a provider whose declared feed mode is not `live`. The Deriv public adapter declares `live`.

The extension uses the App ID and PAT you enter in its account form. It selects the account from the returned account list and connects to the OTP URL Deriv issues for that account. Choose the **demo** account ID for initial verification; the OTP URL's `/demo` or `/real` path follows the selected account.

For a future execution adapter, the safe shape would be:

```text
DERIV_APP_ID=<app id>                 # backend process only
DERIV_API_TOKEN=<demo token>          # backend process only
DERIV_ACCOUNT_MODE=demo               # explicit; never inferred
POWERSIGNALS_EXECUTION=disabled       # default; live requires explicit opt-in
```

Those execution variables are **not implemented**. They describe the boundary a future change must respect; do not set them and assume orders will be placed.

### 7.6 Verify the connection

```powershell
npm run engine
Invoke-RestMethod http://127.0.0.1:8000/api/v1/engine
backend\.venv\Scripts\python.exe backend\scripts\verify_deriv_clock.py
```

In `/api/v1/engine`, inspect `providerStatus`:

- `state` should move from `ready` to `connected`/`streaming`;
- `clockSource` should be `deriv-public`;
- `clockOffsetSeconds` should be close to the measured host error;
- `marketNow` should track Deriv, not the host;
- `stale` should be `false` while ticks arrive;
- `reconnects` should remain stable during a healthy run.

### 7.7 What remains before automated trading

1. A Deriv demo `app_id` and demo token.
2. An explicit decision to change the published no-execution policy.
3. An execution adapter that authorizes, reads the account, sizes the order, places it, confirms the contract and handles rejections.
4. Tests for invalid auth, insufficient balance, rate limits, disconnects, duplicate submissions and partial fills.
5. A live audit that compares intended and actual orders, with the account ID redacted.

Until those exist, "automated trading against Deriv" is **not** a capability of this repository.

## 8. Reproduction

```powershell
# Backend checks
cd backend
.\.venv\Scripts\python.exe -m pytest

# Live clock and closure check (no credentials)
cd ..
backend\.venv\Scripts\python.exe backend\scripts\verify_deriv_clock.py

# Typecheck, frontend tests and production build
npm run check
```

The SignalBots comparison was an external read-only probe. It used the public `latest.json` feed and the public Deriv WebSocket, mapped each signal to its `frx*` symbol, requested four M1 candles ending one minute after the signal time, and compared the entry with the candle at that minute. It is not part of the repository test suite because it depends on a third-party feed and live availability.

## 9. Remaining unverified scope

- SignalBots' signal engine, parameters, subscriptions, fill assumptions and account path.
- Any authenticated Deriv request, including `authorize`, balance, proposal, buy, sell and cancellation.
- Order routing, rejected orders, insufficient balance, rate limits and reconnect during an open contract.
- Long-run live stability, multi-day uptime and behavior across market holidays or gaps.
- Whether "REA" is a different system.
- Whether SignalBots and Power signals would agree on identical historical inputs.

See [TESTING_AND_VALIDATION.md](TESTING_AND_VALIDATION.md), [limitations.md](limitations.md), and [broker-integrations.md](broker-integrations.md).
