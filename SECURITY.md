# Security policy

## Supported versions

This repository is a demonstration project. Security fixes are applied to the current `main` branch. There are no long-term support branches or signed store releases.

## Reporting a vulnerability

Please do not open a public issue for a suspected credential exposure, vault bypass, cross-site scripting path or broker-token leak. Use GitHub's **Security → Report a vulnerability** flow on the repository so the report stays private. Include:

- The affected file or route
- Reproduction steps and browser/extension version
- What data could be exposed
- Whether a real broker credential was involved

If private advisories are unavailable, contact the repository owner through their GitHub profile. Do not include live tokens or passwords in a report. Rotate any credential that may have been exposed before reporting.

## Security model

### Vault

- PBKDF2-SHA-256 with 310,000 iterations and a random 16-byte salt
- AES-256-GCM with a fresh 12-byte IV on every save
- Salt, IV and ciphertext only in `chrome.storage.local`
- Passphrase and derived key never persisted
- 30-minute best-effort auto-lock alarm while unlocked
- Key is lost when the background service worker stops
- `setAccessLevel("TRUSTED_CONTEXTS")` is applied where supported so content scripts cannot read the record

### Broker data

- Deriv API token is used once for `authorize`, then discarded
- Only the returned account label, currency, account type and timestamp are sealed
- Exness stores a local reference only and is always labelled unverified
- No password field, balance query, position query or order-entry code exists

### Extension surface

- Manifest V3 with `storage` and `alarms` permissions only
- Host permissions limited to Deriv, Exness and the Deriv WebSocket endpoint
- Content script runs in the top frame at `document_idle`
- Overlay uses a shadow root and appends its own host; it does not scrape or click the broker UI
- Content script can request the demo feed but cannot read the vault

## Known limitations

- **Not independently audited.** The cryptographic construction is conventional, but the implementation has not had a third-party security review.
- **Unlocked-session exposure.** Malware, a compromised browser process or someone with access to an unlocked profile can read what the popup can read. The vault protects data at rest, not a hostile endpoint.
- **Offline guessing.** An attacker who copies the encrypted record can attempt passphrase guesses offline. PBKDF2 raises the cost but cannot rescue a weak passphrase. Use a long, unique phrase.
- **Passphrase loss is permanent.** There is no recovery key or server-side reset.
- **Deriv token scope.** The extension does not inspect scopes. A trading-enabled token would be accepted by Deriv and temporarily held in memory, although the extension never uses trading capabilities. Prefer read-only tokens and revoke them.
- **Deriv API unverified.** The public app ID and endpoint may change or be restricted. The extension is not a production brokerage integration.
- **Exness not integrated.** The local reference proves nothing about the account.
- **Demo data.** Signals and performance figures are illustrative and are not a security or financial guarantee.
- **Unpacked distribution.** Users are responsible for reviewing the code and loading it from a trusted checkout. There is no store signature.

## Handling secrets

- Never commit a broker token, password, passphrase, API key or `.env` file.
- The project requires no secrets to build or test.
- Do not paste real credentials into issues, pull requests, logs or screenshots.
- If a token is exposed, revoke it with the broker immediately.
- Test with demo accounts and synthetic tokens wherever possible.

## Dependency and build hygiene

- `npm ci` installs from the committed lockfile.
- The extension has no runtime dependencies and no build step.
- `npm run extension:package` validates manifest references and rejects extension JavaScript that calls `chrome.storage.sync`.
- Release archives should be produced from a clean checkout with `npm ci && npm run check && npm run extension:package`.
