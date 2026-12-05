# Powersignals

Powersignals is an original seven-page signal desk and a privacy-first Chromium companion for Deriv and Exness. It is built with Vite, React, TypeScript and plain Manifest V3 extension code. No third-party artwork, logos, templates or page copy are bundled.

> **Demo project.** Every signal, status and performance figure is illustrative sample data unless you configure and verify your own feed. This is not a live signal service, a brokerage, an execution system or financial advice.

The web app and extension are deliberately separate:

- The **web app** presents five market desks and two browser-bot pages with a consistent navigation shell. Each signal desk embeds an interactive dashboard with search, filters, sort, risk/reward, UTC age, status, direction and an explicit demo/delayed/live label.
- The **extension** sits beside Deriv or Exness in Chromium browsers. It stores broker labels in a local encrypted vault, opens a read-only Deriv session when a personal access token and App ID are supplied, shows the bundled demo plans, and copies a complete plan. It never places an order.

---

## Requirements

- Node.js **22.22.2+**, **24.15+** or **26+** and npm 10+ (the pinned version is in `.nvmrc`)
- A Chromium browser (Chrome, Edge, Brave or Opera) for the extension
- No broker account is required to run the app or the extension

## Quick start

```bash
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The root route redirects to the forex desk.

Production build:

```bash
npm run build
npm run preview
```

The built app is written to `dist/`. It uses client-side routing, so a static host must rewrite unknown paths to `index.html`. See [deployment](docs/deployment.md).

## The seven pages

| Route | Page |
| --- | --- |
| `/signals/forex` | Forex signal desk |
| `/signals/crypto` | Crypto signal desk |
| `/signals/indices-global` | Global index signal desk |
| `/signals/indices-us` | US index signal desk |
| `/signals/gold-silver` | Gold and silver signal desk |
| `/trading-bots/gold-silver` | Metals browser companion |
| `/trading-bots/forex` | Forex browser companion |

There are no additional product routes. `/` and unknown paths redirect to `/signals/forex`. Dashboard functionality is embedded in the five signal desks, not added as an eighth page.

## Signals and dashboard

Every surfaced signal has one canonical shape:

- Symbol and market desk
- Direction: `BUY`, `SELL` or `WAIT`
- Entry, explicit stop loss and four ordered take-profit levels for directional plans
- No invented levels for a `WAIT` idea
- Timeframe, UTC publication time and live age
- Status: `active`, `tp1`–`tp4`, `sl`, `closed`, `cancelled` or `expired`
- Risk/reward, source, note and a demo/delayed/live feed label

The dashboard adds KPI counts, search, timeframe/direction/symbol/status filters, sorting, loading/error/empty states and a detail dialog. Invalid or duplicate feed entries are rejected with a reason rather than repaired silently.

Without configuration the app uses a deterministic **demo** feed. To use your own static JSON feed, copy `.env.example` and set `VITE_SIGNAL_FEED_URL` plus `VITE_SIGNAL_FEED_MODE`. A remote feed must be HTTPS and is limited to 1 MB. Vite inlines these values into the public bundle, so never put a secret in a `VITE_*` variable.

Full contract and rules: [`docs/signal-feed.md`](docs/signal-feed.md).

## Browser companion

### Load the extension

1. Run `npm run dev` so the app is available at `http://127.0.0.1:5173`, or change `APP_URL` in [`extension/lib/config.js`](extension/lib/config.js) to your deployed origin.
2. Open `chrome://extensions` (or the equivalent page in Edge, Brave or Opera).
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select the [`extension/`](extension) folder.
5. Pin Powersignals to the toolbar.

There is no extension build step. The folder is the loadable extension. Reload it from the extensions page after changing extension files.

To produce a distributable archive:

```bash
npm run extension:package
```

The zip is written to `dist-extension/`. It is a source archive for manual installation or review, not a Chrome Web Store listing.

### Connect a broker

| Broker | What happens | Stored in the vault | Verification |
| --- | --- | --- | --- |
| **Deriv** | A pasted personal access token and App ID are used against the documented REST account endpoint. The worker selects an active account, requests a single-use OTP, opens the OTP WebSocket directly and subscribes to balance. The token, App ID and OTP URL stay in the background worker's memory only. The account label is sealed in the vault. Unexpected disconnects retry a bounded number of times with a fresh account lookup and OTP. | Account label, currency, account type and verification timestamp | API-verified when the account list and OTP session succeed |
| **Exness** | An account number and optional server label are validated locally. No network request is made. | Account number and server label | **Unverified local reference only** |

The popup and overlay label the two paths differently. Exness is never presented as API-connected.

### What the extension cannot do

- Place, modify, close, copy or size an order
- Transfer funds, request withdrawals or request a broker password
- Read positions, statements, trade history or account settings
- Automatically trade or run a strategy without a manual confirmation
- Verify an Exness account or authenticate with Exness
- Prove that a token belongs to the person using the extension
- Provide a production guarantee for any broker API

The extension has no order-entry code. It uses the documented account-list and balance requests; it never assumes trading permission from a successful link.

## Security model

- **Local-only storage.** The vault record is written to `chrome.storage.local`. The extension never calls `chrome.storage.sync`.
- **Encryption at rest.** PBKDF2-SHA-256 with 310,000 iterations derives an AES-256 key; AES-256-GCM encrypts the vault payload with a fresh 96-bit IV on every save.
- **No stored secrets.** The passphrase, derived key, Deriv PAT, App ID and OTP WebSocket URL are never written to storage. The key exists only in the background service worker's memory and is dropped on lock, worker suspension or browser exit. The PAT is dropped on disconnect, lock, worker restart or a failed authentication.
- **Read-only session behavior.** The extension reads the Deriv account list and subscribes to `balance`. It has no order, position, transfer or withdrawal request. The token itself may still carry the provider's trade scope.
- **Separate session boundary.** The popup asks the background worker for state; it never reads the encrypted record directly. Vault and broker messages are accepted only from extension pages, not from broker-page content scripts or foreign senders.
- **Restricted storage access.** Where supported, `chrome.storage.local.setAccessLevel` limits the vault to trusted extension contexts so content scripts cannot read it.
- **No remote code.** Manifest V3, a self-only extension-page CSP, no `eval`/`new Function`, no remote script imports and no runtime dependencies.
- **Explicit reset.** Forgetting the passphrase makes the encrypted entries unrecoverable. Reset deletes the local vault and requires relinking.

These measures protect data at rest in the extension profile. They do not protect against a compromised browser, malware, a malicious profile-level actor or a user who leaves the vault unlocked. Browser-local encryption cannot defeat a compromised profile.

See [`SECURITY.md`](SECURITY.md) and [`docs/extension.md`](docs/extension.md).

## Broker API caveats

### Deriv

The extension uses the documented PAT flow:

```text
GET  https://api.derivws.com/trading/v1/options/accounts
POST https://api.derivws.com/trading/v1/options/accounts/{accountId}/otp
WS   wss://api.derivws.com/trading/v1/options/ws/{demo|real}?otp=...
```

PAT authentication requires the App ID from a registered Deriv application. There is no default or demo App ID in this project. The accounts, OTP and balance endpoints declare the `trade` scope, so the token must carry it; the extension still never sends an order, position, transfer or withdrawal request. A token that carries trading authority is sensitive: use a dedicated token, start with a demo account and revoke it when finished. Never paste a Deriv password.

The manifest requests `https://api.derivws.com/*` for the REST calls. Chrome match patterns do not describe `wss://`, so the OTP WebSocket has no separate host permission; Chrome's WebSocket sample declares none either. Production availability, App ID approval, rate limits, OTP behavior and WebSocket connectivity are **not verified**. Deriv can change or reject any endpoint at any time.

### Exness

No verified public retail API is assumed for this use case. The Exness flow is a local account label, not an integration. The extension cannot confirm that the account exists, belongs to the user or is connected to Exness. All Exness surfaces are marked **unverified**.

Full details: [`docs/broker-integrations.md`](docs/broker-integrations.md).

## Documentation

- [Signal feed and dashboard contract](docs/signal-feed.md)
- [Browser companion architecture](docs/extension.md)
- [Deriv and Exness integration limits](docs/broker-integrations.md)
- [Security policy and known limitations](SECURITY.md)
- [Deployment](docs/deployment.md)
- [Windows 10 setup](docs/windows-10-setup.md)
- [HTTPS and security headers](docs/https-security-headers.md)
- [Production verification checklist](docs/production-checklist.md)
- [Contributing](CONTRIBUTING.md)

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite dev server at `127.0.0.1:5173` |
| `npm run build` | Type-safe production build into `dist/` |
| `npm run preview` | Preview the production build at `127.0.0.1:4173` |
| `npm test` | Run app and extension tests |
| `npm run test:watch` | Run tests in watch mode |
| `npm run typecheck` | Type-check the app and build configuration |
| `npm run check` | Typecheck, test and build |
| `npm run extension:icons` | Regenerate the extension PNG icons |
| `npm run extension:package` | Validate the manifest and create `dist-extension/*.zip` |

## Tests

```bash
npm test
```

The suite covers:

- Rendering and navigation for all seven routes
- The integrated dashboard: loading, error, empty, search, filters, sort, WAIT cards and the detail dialog
- The canonical signal schema: malformed values, invalid geometry, duplicate ids/content, batch limits and future timestamps
- Demo generation, remote feed success/failure, local cache revalidation and feed labels
- Vault encryption, wrong-passphrase rejection, tamper detection and resealing
- The background message flow, locked-state enforcement, sender restrictions and auto-lock
- Deriv PAT + App ID headers, account selection, OTP URL validation, provider errors, timeouts, malformed input, balance errors, disconnect, bounded reconnection with a fresh OTP and retry-limit handling
- Exness local-reference validation and unverified labelling
- Demo signal shape, filtering and plan formatting
- Popup vault gating, broker-session rendering and account-state rendering
- The content-script shadow-DOM overlay
- Manifest references, minimal permissions, CSP and a guard against synced storage or string-evaluated code

Real Deriv network behavior is not exercised by the test suite. Provider availability, real App ID acceptance, PAT scope behavior, OTP WebSocket connectivity and production API terms remain unverified.

## Project structure

```text
src/
  components/        Shared app and signal UI
  config/            Build-time environment parsing
  data/              Desk copy and deterministic demo specs
  pages/             The seven product pages
  signals/           Schema, generation, storage, feed and hook layers
  styles/            Design system and responsive rules
extension/           Loadable Manifest V3 extension
  lib/               Vault, storage, broker session and demo-feed modules
  popup.html/js/css  Toolbar popup
  content.js         Shadow-DOM overlay on broker pages
  background.js      Message router, vault session, Deriv session and auto-lock
scripts/             Icon generation, packaging and extension validation
tests/extension/     Node/jsdom tests for extension internals
docs/                Feed, broker, deployment, security and setup documentation
```

## Data and visual assets

- All bundled signal plans, performance series and status outcomes are generated sample data. The demo feed is deterministic for a given generation instant.
- The optional remote feed is supplied by the operator. Its mode label is declared by that operator and is not independently verified by this app.
- Charts, diagrams, logos and icons are original SVG/CSS work in this repository.
- Broker names are used descriptively. No broker logo or brand asset is included.
- The extension includes a small bundled demo snapshot, not a live feed.

## Risk statement

Trading foreign exchange, cryptocurrencies, indices and metals on margin carries a high level of risk. You can lose more than your initial deposit. Past performance is not indicative of future results. The sample figures in this project are not an audited track record, a projection or a promise.

Nothing in this repository is financial, investment, tax or legal advice. Signals are informational technical scenarios. They do not account for your objectives, experience, finances or risk tolerance. Every order is your decision and your responsibility. Consult a qualified professional before making financial decisions.

Powersignals is not affiliated with SignalBots, Deriv or Exness. Broker names and API endpoints are referenced only to describe the optional linking flows.

## License

[MIT](LICENSE)
