# Powersignals

Powersignals is an original seven-page signal desk and a privacy-first Chromium companion for Deriv and Exness. It is built with Vite, React, TypeScript and plain Manifest V3 extension code. No third-party artwork, logos, templates or page copy are bundled.

> **Demo project.** Every signal, status and performance figure is illustrative sample data. This is not a live signal service, a brokerage, an execution system or financial advice.

The web app and extension are deliberately separate:

- The **web app** presents five market desks and two browser-bot pages with a consistent navigation shell.
- The **extension** sits beside Deriv or Exness in Chromium browsers. It stores broker labels in a local encrypted vault, surfaces the bundled demo plans, and copies a complete plan. It never places an order.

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

The built app is written to `dist/`. It uses client-side routing, so a static host must rewrite unknown paths to `index.html`.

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

There are no additional product routes. `/` and unknown paths redirect to `/signals/forex`.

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
| **Deriv** | A pasted API token is sent once to Deriv's public WebSocket API to check it. The token is discarded immediately. | Account label, currency, account type and verification timestamp | API-verified when Deriv returns an `authorize` response |
| **Exness** | An account number and optional server label are validated locally. No network request is made. | Account number and server label | **Unverified local reference only** |

The popup and overlay label the two paths differently. Exness is never presented as API-connected.

### What the extension cannot do

- Place, modify, close, copy or size an order
- Read a balance, equity, positions, statements or trade history
- Move funds, request withdrawals or request a broker password
- Trade automatically or run a strategy without a manual confirmation
- Verify an Exness account or authenticate with Exness
- Provide a production guarantee for any broker API

The extension has no trading permissions and no order-entry code.

## Security model

- **Local-only storage.** The vault record is written to `chrome.storage.local`. The extension never calls `chrome.storage.sync`.
- **Encryption at rest.** PBKDF2-SHA-256 with 310,000 iterations derives an AES-256 key; AES-256-GCM encrypts the vault payload with a fresh 96-bit IV on every save.
- **No stored secrets.** The passphrase and derived key are never written to storage. The key exists only in the background service worker's memory and is dropped on lock, worker suspension or browser exit.
- **Separate session boundary.** The popup asks the background worker for state; it never reads the encrypted record directly.
- **Restricted storage access.** Where supported, `chrome.storage.local.setAccessLevel` limits the vault to trusted extension contexts so content scripts cannot read it.
- **Explicit reset.** Forgetting the passphrase makes the encrypted entries unrecoverable. Reset deletes the local vault and requires relinking.

These measures protect data at rest in the extension profile. They do not protect against a compromised browser, a malicious profile-level actor or a user who leaves the vault unlocked. See [`docs/extension.md`](docs/extension.md) and [`SECURITY.md`](SECURITY.md).

## Broker API caveats

### Deriv

The extension connects to:

```text
wss://ws.derivws.com/websockets/v3?app_id=1089
```

`1089` is a public/demo app identifier used for this demonstration. Production availability, rate limits, token scopes and terms are **not verified**. Deriv can change or reject the endpoint at any time. The extension does not inspect or enforce token scopes, so use the narrowest-scope token available and revoke it when finished. Never paste a Deriv password.

### Exness

No verified public retail API is assumed for this use case. The Exness flow is a local account label, not an integration. The extension cannot confirm that the account exists, belongs to the user or is connected to Exness. All Exness surfaces are marked **unverified**.

Full details: [`docs/broker-integrations.md`](docs/broker-integrations.md).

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
- The signal filters, detail dialog, FAQ accordion and setup stepper
- Vault encryption, wrong-passphrase rejection, tamper detection and resealing
- The background message flow, including locked-state enforcement
- Deriv token verification success, error, timeout and malformed-input paths
- Exness local-reference validation
- Demo signal shape, filtering and plan formatting
- Popup vault gating and account-state rendering
- The content-script shadow-DOM overlay
- Manifest references and a guard against `chrome.storage.sync`

Real Deriv network behavior is not exercised by the test suite. Provider availability and production API terms remain unverified.

## Project structure

```text
src/                 React app, seven routes, components, data and styles
extension/           Loadable Manifest V3 extension
  lib/               Vault, storage, broker and demo-feed modules
  popup.html/js/css  Toolbar popup
  content.js         Shadow-DOM overlay on broker pages
  background.js      Message router, vault session and auto-lock
scripts/             Icon generation, packaging and extension validation
tests/extension/     Node/jsdom tests for extension internals
docs/                Extension and broker integration documentation
```

## Data and visual assets

- All signal plans, performance series and status outcomes are generated sample data. The performance series is deterministic for a given market and seed.
- Charts, diagrams, logos and icons are original SVG/CSS work in this repository.
- Broker names are used descriptively. No broker logo or brand asset is included.
- The extension includes a small bundled demo snapshot, not a live feed.

## Risk statement

Trading foreign exchange, cryptocurrencies, indices and metals on margin carries a high level of risk. You can lose more than your initial deposit. Past performance is not indicative of future results. The sample figures in this project are not an audited track record, a projection or a promise.

Nothing in this repository is financial, investment, tax or legal advice. Signals are informational technical scenarios. They do not account for your objectives, experience, finances or risk tolerance. Every order is your decision and your responsibility. Consult a qualified professional before making financial decisions.

Powersignals is not affiliated with SignalBots, Deriv or Exness. Broker names and API endpoints are referenced only to describe the optional linking flows.

## License

[MIT](LICENSE)
