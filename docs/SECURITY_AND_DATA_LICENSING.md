# Security and data licensing

Powersignals is a local, informational tool. It does not execute trades, hold broker funds or operate a server for other users. This document states the security boundary and the data-licensing position without overstating either.

## Security model

### Local by default

- The engine binds to `127.0.0.1` by default (`POWERSIGNALS_HOST`).
- CORS allows only the documented local app origins: `127.0.0.1:5173`, `localhost:5173`, `127.0.0.1:4173` and `localhost:4173`.
- There is **no user authentication** on the engine. It must not be exposed directly to a network. If you need remote access, put an authenticated TLS reverse proxy in front of it and treat the engine as an internal service.
- The app is a static Vite build. It has no server-side session, database or secret.

### No execution path

- There is no order, position, withdrawal or transfer endpoint.
- There is no broker API credential in the engine.
- The engine publishes signals and lifecycle events only.
- The extension never auto-trades. It reads a Deriv balance through a documented PAT/OTP session and displays broker labels.

### Credential handling

| Credential | Where it lives | Where it never goes |
| --- | --- | --- |
| Deriv personal access token | Extension encrypted vault, unlocked into memory for the session | Git, logs, engine, `VITE_*` variables |
| Deriv App ID | Extension configuration / user input | Committed files |
| Twelve Data API key | Engine process environment | Browser bundle, `.env.example`, logs |
| Vault passphrase | User memory, used to derive the vault key | Disk, sync, telemetry |

- The vault record is encrypted at rest in `chrome.storage.local`; plaintext credentials are not written to disk.
- `chrome.storage.local` access is restricted to trusted extension contexts where the Chromium version supports `setAccessLevel`.
- Credentials are not synced to other devices.
- The engine reads provider keys from the process environment only. It does not read `VITE_*` settings.
- Transport authentication credentials are redacted from logs; the repository does not persist the ambient environment.

### Extension privileges

- Manifest V3 with `storage` and `alarms` only.
- Host permissions are limited to Deriv, Exness (reference), the public Deriv WebSocket, and localhost engine HTTP/WS.
- The content script runs only on Deriv and Exness pages and cannot read the vault record directly; it uses the background message router.
- The extension CSP is `script-src 'self'; object-src 'self'`.
- No remote code, eval or third-party script is loaded.

### Input and boundary handling

- Provider payloads are parsed once at the adapter boundary; malformed rows are rejected, not repaired.
- API request bodies are validated with Pydantic bounds.
- Stream channels and event IDs are parsed defensively; unknown channels are ignored.
- JSON reads in the frontend and extension are bounded.
- SQLite access is parameterised; no user string is concatenated into SQL.
- Error responses avoid exposing stack traces or secrets.

### What is not protected

- The engine has no authentication, rate limiting per user or audit log of operators.
- A local process running as the same Windows user can read the SQLite file and the engine's environment.
- The extension vault protects credentials at rest, not against malware running as the same user while the vault is unlocked.
- The data providers are third parties; their availability, correctness and terms are outside this repository's control.

## Data licensing

### Deriv public market data

- Accessed through the public WebSocket endpoint without an API key.
- Intended for development and personal analysis. Deriv's current developer terms, symbol availability and endpoint behavior govern use and can change.
- Review Deriv's terms before redistributing data, running a commercial service or publishing derived feeds.
- Deriv OTC index symbols are provider trackers, not exchange cash indices. Label them accordingly.

### Twelve Data

- Optional REST-history adapter, delayed feed mode.
- Requires the user's own account and key.
- The plan determines rate limits, history depth, instrument coverage and whether real-time or delayed data is permitted.
- Twelve Data's terms may restrict caching, redistribution and commercial use. Review them for your account before deploying.
- No key was available for this repository, so live behavior and exact entitlement are unverified.

### ccxt public exchange data

- Optional crypto-only adapter using the MIT-licensed `ccxt` library (`ccxt==4.6.0`).
- Uses public exchange OHLCV and public trade endpoints without an API key, account scope or order endpoint.
- Exchange availability, rate limits and terms govern use; review the relevant exchange terms before deploying or redistributing data.
- ccxt is a dependency with transitive packages; review dependency updates before upgrading.

### Analog memory guard

- Implemented locally as pure Python (`analog_memory.py`); it makes no network calls, invokes no LLM and has no external service dependency.
- Inputs are closed candles already stored/fetched by the engine; the verdict only adds a conflict that caps the score. It cannot place, size or modify an order.
- Pattern adapted from an MIT-licensed upstream project; no upstream code was copied.

### Alpha Vantage and Polygon/Massive

- Evaluated, **not implemented**.
- Both require account-specific entitlements and licensing review. Polygon/Massive is a paid, licence-bound service.
- No adapter is shipped, so there is no hidden fallback or unlicensed use.

### Simulated data

- Generated locally and deterministic.
- Not a market observation, not a provider feed and not licensed market data.
- Always labelled `simulated`.

### No exchange or broker redistribution

The repository does not include exchange cash-index feeds, broker quotes, order books or commercial tick data. If you add a provider, you are responsible for its licence.

## Storage and retention

| Data | Location | Retention |
| --- | --- | --- |
| Candles | `backend/data/powersignals.db` | Until deleted |
| Signals, events, outcomes | Same SQLite file | Until deleted |
| Notifications | Same SQLite file | Until deleted |
| Backtests | Same SQLite file | Until deleted |
| Vault record | `chrome.storage.local` | Until reset |
| Frontend cache | Browser storage | Until cleared |

Delete `backend/data/powersignals.db` to remove local engine history. Use the extension's vault reset to remove the encrypted record. Neither action affects the provider's own records.

## Reporting a security issue

Do not open a public issue with credentials or exploit details. Use the repository's private security reporting channel if available, or contact the maintainer directly. Include the affected version, a minimal reproduction and the impact. Do not include live tokens or account data.

## Deployment checklist

- [ ] Engine bound to `127.0.0.1`, or behind authenticated TLS.
- [ ] No provider key in a `VITE_*` variable or committed file.
- [ ] `.env` and `backend/data/` ignored by Git.
- [ ] Extension host permissions reviewed for your deployment.
- [ ] Provider terms and data licence reviewed.
- [ ] No claim of profitability, guaranteed returns or live-provider verification beyond what was executed.

See [DATA_PROVIDER_CONFIGURATION.md](DATA_PROVIDER_CONFIGURATION.md) and [MARKET_DATA_ARCHITECTURE.md](MARKET_DATA_ARCHITECTURE.md).
