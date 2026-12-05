# Security policy

## Supported versions

This repository is a demonstration project. Security fixes are applied to the current `main` branch. There are no long-term support branches or signed store releases.

## Reporting a vulnerability

Please do not open a public issue for a suspected credential exposure, vault bypass, cross-site scripting path, broker-token leak or feed-injection issue. Use GitHub's **Security → Report a vulnerability** flow on the repository so the report stays private. Include:

- The affected file, route or extension surface
- Reproduction steps and browser/extension version
- What data could be exposed
- Whether a real broker credential was involved

If private advisories are unavailable, contact the repository owner through their GitHub profile. Do not include live tokens or passwords in a report. Rotate any credential that may have been exposed before reporting.

## Scope and trust boundaries

| Boundary | Trust level | Notes |
| --- | --- | --- |
| Web app source and bundled demo data | Repository code | No backend, no authentication, no server session |
| Remote signal feed | Untrusted input | Parsed, validated and rendered as text; a feed can still publish false claims |
| `localStorage` signal cache | Untrusted input | Revalidated on every read; corrupt records are ignored |
| Extension popup | Extension page | Allowed to request vault and broker actions |
| Extension content script | Restricted | Can request the demo feed only; cannot read the vault or change broker links |
| Broker page DOM | Untrusted | The overlay uses a shadow root and never scrapes or clicks broker controls |
| Deriv REST and WebSocket responses | Untrusted input | Size-limited, parsed as JSON, never evaluated; provider messages are redacted and length-limited |
| Exness reference | User-supplied label | Never verified online |

The project has **no backend, no server-side session mediation, no database and no authentication service**. Do not deploy it as though it had one.

## Extension vault

- PBKDF2-SHA-256 with 310,000 iterations and a random 16-byte salt
- AES-256-GCM with a fresh 12-byte IV on every save
- Salt, IV and ciphertext only in `chrome.storage.local`
- Passphrase and derived key never persisted
- 30-minute best-effort auto-lock alarm while unlocked
- Key is lost when the background service worker stops
- `setAccessLevel("TRUSTED_CONTEXTS")` is applied where supported so content scripts cannot read the record
- Vault and broker messages are rejected when they come from a tab (content script) or a foreign extension id

The vault protects data at rest. It does **not** protect an unlocked session from malware, a compromised browser process, a malicious profile-level actor or someone with access to the unlocked profile. Browser-local encryption cannot defeat a compromised endpoint.

## Broker data and session handling

### Deriv

- The PAT and the user's App ID are shape-validated before any request. The PAT is sent only as `Authorization: Bearer` to `https://api.derivws.com`; the App ID is sent as `Deriv-App-ID`. Both stay in the background worker's memory while the session is active.
- The token is not written to the vault, `localStorage`, logs, popup state or message responses. A failed first link drops it immediately; a transient failure after an established session retains it for manual retry until disconnect or lock.
- The account-list response is size-limited and shape-validated. If several accounts are active, an active demo account is preferred, then an active real account, in stable account-id order. Automatic reconnects stay pinned to the originally linked account.
- The OTP request returns a single-use WebSocket URL. Its host, path and `otp` parameter are validated exactly; it is opened directly, never stored or rendered, and redacted from provider errors. Every reconnect requests a fresh OTP.
- Only the returned account label, currency, account type and timestamp are sealed into the encrypted vault. The App ID and OTP URL are not stored.
- The session subscribes to `balance` only. It sends no order, position, transfer, withdrawal or statement request.
- The accounts, OTP and balance endpoints declare the `trade` scope, so the PAT must carry it. The extension does not claim a narrower read-only token scope exists for this flow; a failed balance read never implies trading permission.
- Unexpected closes retry after 1 s, 3 s and 8 s with a fresh account lookup and OTP. Exhausting the retries puts the session in `error` and offers a manual retry while the token remains in worker memory. The token is still dropped on disconnect, vault lock or worker restart.
- A successful account list and OTP session prove that Deriv accepted the PAT and App ID. They do not prove account ownership, token scope safety or production API availability.

### Exness

- Stores a local reference only, with `mode: "local-reference"` and `verified: false`.
- Makes no network request and does not claim an API connection.
- No password, investor password, one-time code or API key is requested.

## Extension surface

- Manifest V3 with `storage` and `alarms` permissions only
- Host permissions limited to Deriv, Exness and `https://api.derivws.com/*` for the REST calls
- Extension-page CSP: `script-src 'self'; object-src 'self'`
- No `eval`, `new Function`, remote script imports or runtime dependencies
- Content script runs in the top frame at `document_idle`
- Overlay uses a shadow root and appends its own host; it does not scrape or click the broker UI
- Content script can request the demo feed but cannot read the vault or change broker links

## Web app and feed handling

- No secret is required to build, test or run the demo. Vite inlines `VITE_*` values into the public bundle; they must never contain credentials.
- The optional feed must use HTTPS outside local development. It is fetched with `credentials: "omit"`, `cache: "no-store"`, a 1 MB limit and `Accept: application/json`.
- Feed payloads are parsed as JSON and validated field by field. Unknown keys are dropped. Invalid and duplicate entries are reported, not repaired.
- React renders signal text as text nodes. A feed cannot inject HTML through a symbol, note or source field.
- A remote feed can still publish false, stale or misleading claims. The demo/delayed/live label records the operator's declaration, not independent verification.
- Local cache records are versioned and revalidated; corrupt or unsupported records are ignored with a visible warning.
- The app has no order-entry code and no broker API client. Broker linking exists only in the extension.

## Known limitations

- **Not independently audited.** The cryptographic construction is conventional, but the implementation has not had a third-party security review.
- **Unlocked-session exposure.** Malware, a compromised browser process or someone with access to an unlocked profile can read what the popup can read.
- **Offline guessing.** An attacker who copies the encrypted record can attempt passphrase guesses offline. PBKDF2 raises the cost but cannot rescue a weak passphrase. Use a long, unique phrase.
- **Passphrase loss is permanent.** There is no recovery key or server-side reset.
- **Token scope.** The documented account, OTP and balance endpoints declare the `trade` scope, so the PAT is not inherently read-only at Deriv even though the extension never sends a trade request. Use a dedicated token and revoke it when finished.
- **Deriv API unverified.** App ID registration and approval, PAT acceptance, account selection, OTP issuance and WebSocket connectivity are not verified against the live service. Endpoints and terms may change.
- **WebSocket host permission.** Chrome match patterns do not describe `wss://`. The manifest declares `https://api.derivws.com/*` for REST only; Chrome's WebSocket extension sample declares no host permission for its socket. Live socket connectivity is unverified.
- **Exness not integrated.** The local reference proves nothing about the account.
- **Demo data.** Bundled signals and performance figures are illustrative and are not a security or financial guarantee.
- **Remote feed trust.** A configured feed is trusted to be honest about its own mode and data. The app cannot verify authorship, freshness or performance.
- **Unpacked distribution.** Users are responsible for reviewing the code and loading it from a trusted checkout. There is no store signature.
- **No HTTP security headers by default.** Static hosts must add HTTPS, HSTS, CSP and related headers. See [HTTPS and security headers](docs/https-security-headers.md).

## Handling secrets

- Never commit a broker token, password, passphrase, API key or `.env` file.
- The project requires no secrets to build or test.
- Do not paste real credentials into issues, pull requests, logs or screenshots.
- If a token is exposed, revoke it with the broker immediately.
- Test with demo accounts and synthetic tokens wherever possible.

## Dependency and build hygiene

- `npm ci` installs from the committed lockfile.
- The extension has no runtime dependencies and no build step.
- `npm run extension:package` validates manifest references, rejects `chrome.storage.sync`, and rejects `eval`/`new Function` in extension JavaScript.
- Release archives should be produced from a clean checkout with `npm ci && npm run check && npm run extension:package`.
- CI runs typecheck, tests, build and extension packaging. CI passing does not establish real-provider behavior or a third-party security review.
