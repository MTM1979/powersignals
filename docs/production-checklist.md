# Production verification checklist

This checklist separates what the repository can prove locally from what requires a real deployment, feed or broker account. Do not mark an item complete without recording the evidence.

## Release record

| Field | Value |
| --- | --- |
| Commit | `________________________________________` |
| CI run / URL | `________________________________________` |
| Build artifact | `________________________________________` |
| Deployment URL | `________________________________________` |
| Feed mode | `demo` / `delayed` / `live` / `simulated` / `historical` |
| Verification date (UTC) | `________________________________________` |
| Verifier | `________________________________________` |

## 1. Source and build

- [ ] Working tree is clean at the recorded commit.
- [ ] `npm ci` completed from the committed lockfile.
- [ ] `npm run typecheck` passed.
- [ ] `npm test` passed with the recorded test count.
- [ ] `npm run build` passed.
- [ ] Backend `pytest` passed with the recorded test count (if the engine ships).
- [ ] `npm run extension:package` passed and produced the expected archive.
- [ ] CI run passed for the same commit (record the run URL).
- [ ] No `.env`, token, password, passphrase or real account number is present in the repository or archive.

## 2. Routes

Open each route directly over HTTPS (not only by clicking inside the app):

- [ ] `/signals/forex`
- [ ] `/signals/crypto`
- [ ] `/signals/indices-global`
- [ ] `/signals/indices-us`
- [ ] `/signals/gold-silver`
- [ ] `/trading-bots/gold-silver`
- [ ] `/trading-bots/forex`
- [ ] `/` redirects to `/signals/forex`
- [ ] An unknown path redirects or falls back to the app shell without a host 404
- [ ] Exactly seven product routes exist; no extra standalone dashboard route

## 2a. Engine

- [ ] `GET /health` returns `ok: true` and the expected provider/feed mode.
- [ ] `GET /api/v1/engine` reports `liveExecution: false`, `liveSignalPublishing: false`, `confidenceIsProbability: false`, `volumeFabricated: false`, `newsFilterAvailable: false`.
- [ ] Every registry instrument maps to a provider symbol; no unverified substitution occurs.
- [ ] A closed-candle signal carries `candleState` and its declared mode.
- [ ] An incomplete candle never produces a final signal.
- [ ] A stale provider is labelled stale and the UI shows it.
- [ ] Lifecycle transitions are timestamped; a terminal signal cannot transition again.
- [ ] An ambiguous same-candle stop/target touch resolves to the stop.
- [ ] Confidence below the configured minimum is not published.
- [ ] Volume is shown unavailable for a provider without genuine volume.
- [ ] SSE and WebSocket clients receive `stream.ready`, events and heartbeats.
- [ ] A forced reconnect gap triggers a snapshot refetch.
- [ ] The stream client limit is enforced.
- [ ] A backtest reports in-sample, out-of-sample, baseline, observation counts and `profitableClaim: false`.
- [ ] No endpoint accepts a broker credential or places an order.

## 3. Dashboard

For each of the five signal desks:

- [ ] Loading skeleton appears before the feed resolves.
- [ ] A forced feed error shows the error state and the retry control retries.
- [ ] An empty feed shows the empty state, not a fabricated plan.
- [ ] Search matches symbol, plan id, note and session.
- [ ] Timeframe, direction, symbol, status and sort controls work.
- [ ] Reset filters restores the full desk.
- [ ] Every card shows symbol, direction, entry, stop loss, three engine targets or four legacy targets, timeframe, UTC publication time, status, risk/reward, age and feed label.
- [ ] A WAIT idea shows no invented entry, stop or target.
- [ ] The detail dialog opens, labels the feed mode and closes.
- [ ] Engine cards show strategy, confidence/band, candle state and stale state when present.
- [ ] The score component table, evidence, overrides and lifecycle timeline render for an engine signal.
- [ ] The confidence band matches the documented 65/75/85 thresholds.
- [ ] The demo/delayed/live/simulated/historical banner matches the configured feed.
- [ ] No status or performance figure is described as verified unless evidence exists.

## 4. Feed integrity

- [ ] The feed URL is HTTPS.
- [ ] The feed response is under 1 MB and valid JSON.
- [ ] Malformed entries are rejected with a visible warning.
- [ ] Duplicate ids/content are rejected with a visible warning.
- [ ] A future-dated signal is rejected.
- [ ] A BUY/SELL plan with an invalid stop or unordered targets is rejected.
- [ ] A WAIT idea with levels is rejected.
- [ ] A non-2xx response shows an error rather than falling back silently.
- [ ] The feed's CORS and cache headers behave as expected.
- [ ] The feed operator's demo/delayed/live claim is documented; it is not described as independently verified.

## 5. HTTPS and headers

Run `curl -I` or DevTools → Network:

- [ ] HTTP redirects to HTTPS.
- [ ] `Strict-Transport-Security` is present and intentional.
- [ ] `Content-Security-Policy` is present and has no `'unsafe-eval'`.
- [ ] `script-src` is `'self'` (no CDN or remote script).
- [ ] `connect-src` includes the exact feed origin if a remote feed is used.
- [ ] `frame-ancestors 'none'` is present.
- [ ] `X-Content-Type-Options: nosniff` is present.
- [ ] `Referrer-Policy` and `Permissions-Policy` are present.
- [ ] No mixed-content warnings appear in the console.
- [ ] `index.html` is not cached as immutable; hashed assets are.

## 6. Extension package

- [ ] Manifest V3 is present.
- [ ] Permissions are only `storage` and `alarms`.
- [ ] Host permissions are limited to Deriv, Exness, `https://api.derivws.com/*` and the configured local engine HTTP/WS origins; no other insecure host is allowed.
- [ ] Extension-page CSP is `script-src 'self'; object-src 'self'`.
- [ ] No `eval`, `new Function`, remote script or runtime dependency is present.
- [ ] No `chrome.storage.sync` call is present.
- [ ] The package references only files that exist.
- [ ] `APP_URL` points at the verified deployment origin.
- [ ] `ENGINE_URL` and `ENGINE_STREAM_URL` point at the intended engine, or the engine is intentionally left offline.
- [ ] The archive hash is recorded: `________________________________`.

## 7. Extension manual flow

- [ ] Load the extension unpacked from the verified package.
- [ ] A short passphrase is rejected.
- [ ] A vault can be created and unlocked.
- [ ] The stored record contains only `version`, `kdf`, `cipher` and `updatedAt`.
- [ ] The record contains no plaintext passphrase, account id or Deriv token.
- [ ] Wrong passphrase and tampered record are rejected.
- [ ] Locking drops account details; unlocking restores them.
- [ ] The 30-minute auto-lock alarm is scheduled and fires in a controlled test.
- [ ] Stopping the service worker locks the vault and drops the Deriv session.
- [ ] Reset removes the record and returns to **No vault**.
- [ ] An Exness reference is saved as **Unverified** and makes no network request.
- [ ] The Deriv form asks for an App ID and a PAT; no App ID is prefilled.
- [ ] A valid App ID and PAT link an account and show **API verified**.
- [ ] The token field is cleared after linking; the App ID is not written to the vault or status.
- [ ] The session panel shows **Read-only** and never shows a trade control.
- [ ] The account-list balance appears, then a subscription update replaces it. A rejected balance shows the provider error instead of an amount.
- [ ] Disconnect closes the session and drops the PAT and OTP URL.
- [ ] Reconnect requires the App ID and PAT again after disconnect or worker restart.
- [ ] An unexpected close retries a bounded number of times with a fresh OTP and then shows an error.
- [ ] A content script cannot read vault state or change a broker link.
- [ ] The broker-page overlay renders, collapses and closes without blocking broker controls.
- [ ] With the engine running, the popup shows engine plans with strategy/confidence and the engine feed label.
- [ ] With the engine stopped, the popup falls back to the demo snapshot and labels it demo.
- [ ] A malformed engine signal (wrong target count, bad mode, bad geometry) is dropped rather than displayed.
- [ ] A stream gap triggers a snapshot refetch and no duplicate plans appear.

## 8. Broker verification limits

Record what was actually verified and what was not:

- [ ] Deriv App ID source (own registered application): `________________________________`
- [ ] Deriv App ID accepted by the live REST endpoint on the verification date: yes / no / not tested
- [ ] Deriv PAT scope used: `________________________________`
- [ ] Deriv account lookup result: `________________________________`
- [ ] Deriv OTP WebSocket opened: yes / no / not tested
- [ ] Deriv balance authorization result: `________________________________`
- [ ] Deriv reconnection observed against the live endpoint: yes / no / not tested
- [ ] Exness API behavior: **not integrated; no claim made**
- [ ] No order, position, transfer or withdrawal request was sent
- [ ] No real funds or live trading account were used in testing

If any broker item was not tested, say so explicitly. A successful unit test with a fake socket is not live-provider verification.

## 9. Accessibility and responsive checks

- [ ] Keyboard-only navigation reaches the dashboard controls and dialog.
- [ ] The dialog traps focus and closes with Escape.
- [ ] Status and error messages are announced (`role="status"` / `role="alert"`).
- [ ] Colour is not the only way to distinguish direction or status.
- [ ] The seven pages remain usable at 320 px, 768 px and desktop widths.
- [ ] Reduced-motion preferences do not hide essential information.

## 10. Honesty review

- [ ] Demo data is labelled demo everywhere it appears.
- [ ] A delayed, live or simulated label is attributed to the engine/provider, not guessed by the app.
- [ ] Confidence is never described as a win probability.
- [ ] Backtest results are never described as guaranteed or future profitability.
- [ ] Deriv OTC index trackers are not described as exchange cash indices.
- [ ] Volume unavailability and news-filter unavailability are visible where relevant.
- [ ] No fabricated performance, fill, balance or broker permission is shown.
- [ ] The risk statement and "not financial advice" text are present.
- [ ] Exness is never described as connected or verified.
- [ ] The extension is never described as able to trade.
- [ ] Documentation matches the deployed behavior and known limitations.

## Sign-off

| Role | Name | Date (UTC) | Notes |
| --- | --- | --- | --- |
| Build/verification | | | |
| Deployment | | | |
| Security review | | | Not a third-party audit unless separately contracted |

Passing this checklist is a release record, not a guarantee of profitability, broker availability or security. See [the security policy](../SECURITY.md) and [deployment](deployment.md).
