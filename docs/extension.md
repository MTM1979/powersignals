# Browser companion

Powersignals ships a Manifest V3 extension in [`extension/`](../extension). It is plain JavaScript with no build step. The web app is a separate origin and can be running locally or deployed.

## What it does

- Shows the bundled demo signal snapshot in a toolbar popup and in a floating panel on Deriv and Exness pages.
- Filters the snapshot by market.
- Shows direction, entry, stop loss, four take-profit levels, timeframe, status, risk/reward, UTC publication time and age. WAIT ideas carry no invented levels.
- Copies a complete plan: symbol, direction, timeframe, entry, stop loss and four targets, with a demo and risk label. WAIT ideas copy without invented levels.
- Creates a passphrase-protected local vault.
- Supports two deliberately different broker paths:
  - **Deriv:** read-only WebSocket session with a token held in worker memory; encrypted account label; optional balance when the token allows it; bounded reconnection.
  - **Exness:** local account reference only; explicitly unverified.
- Never places, modifies or closes an order.
- Never reads positions, statements or trade history.
- Never requests a broker password.
- Never writes to `chrome.storage.sync`.
- Never evaluates strings as code or loads remote scripts.

## Install and reload

```bash
npm ci
npm run dev
```

Then:

1. Open `chrome://extensions` in Chrome, Edge, Brave or Opera.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the `extension/` directory.
4. Pin the extension.
5. After editing extension files, press **Reload** on the extensions page.

The app origin is configured in [`extension/lib/config.js`](../extension/lib/config.js):

```js
export const APP_URL = "http://127.0.0.1:5173";
export const APP_BOARD_PATH = "/signals/forex#signal-board";
```

`content.js` receives the app and board URLs from the background worker, so a single configuration change covers the popup and the overlay. Reload the extension after changing it.

## Architecture

```text
popup.html + popup.js
        |
        | chrome.runtime.sendMessage
        v
background.js (service worker, module)
  |-- vault session: { key, data, expiresAt }   (memory only)
  |-- Deriv session: { token, socket, ... }     (memory only)
  |-- lib/vault.js            PBKDF2 / AES-GCM primitives
  |-- lib/storage.js          chrome.storage.local adapter
  |-- lib/brokers.js          Deriv read-only session + Exness local validation
  `-- lib/signals.js          bundled demo feed

content.js (broker page)
  |-- small bundled demo feed from GET_SIGNALS
  `-- shadow-DOM panel, no broker DOM reads or writes
```

### Responsibilities

| Module | Owns |
| --- | --- |
| `lib/config.js` | App origin, board path, auto-lock duration |
| `lib/vault.js` | Key derivation, encryption, decryption, record validation |
| `lib/storage.js` | The single `chrome.storage.local` key |
| `lib/brokers.js` | Deriv session state machine and Exness reference validation |
| `lib/signals.js` | Demo signal data and text formatting |
| `background.js` | Message router, vault session, Deriv session, alarm lifecycle |
| `popup.js` | Popup state, forms, filters, broker status and copy actions |
| `content.js` | Shadow-DOM overlay on broker pages |

The popup does not import the vault or storage modules. It only sends typed messages to the worker. The content script does not import broker or vault modules at all; it can request the demo feed and nothing else.

## Vault format

Only one key is written to `chrome.storage.local`:

```text
powersignals.vault.v1
```

The record has this shape:

```json
{
  "version": 1,
  "kdf": {
    "name": "PBKDF2-SHA-256",
    "iterations": 310000,
    "salt": "<16 random bytes, base64>"
  },
  "cipher": {
    "name": "AES-256-GCM",
    "iv": "<12 random bytes, base64>",
    "data": "<ciphertext + GCM tag, base64>"
  },
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

The encrypted payload contains the broker labels:

```json
{
  "accounts": {
    "deriv": {
      "broker": "deriv",
      "accountId": "CR123456",
      "currency": "USD",
      "accountType": "demo",
      "mode": "api-verified",
      "verified": true,
      "verifiedAt": "2026-01-01T00:00:00.000Z"
    },
    "exness": {
      "broker": "exness",
      "accountId": "12345678",
      "server": "Exness-MT5Real",
      "mode": "local-reference",
      "verified": false,
      "verifiedAt": null
    }
  }
}
```

The passphrase, derived key and Deriv token are not fields in this payload.

### Lifecycle

1. **Create.** A random 16-byte salt is generated. PBKDF2 derives a non-extractable AES-GCM key. An empty payload is encrypted and written; the key is kept in worker memory.
2. **Unlock.** The salt and iteration count are read from the record, the key is derived again, and AES-GCM authentication must succeed before the payload is used.
3. **Update.** The session payload is merged with the new label, resealed with a fresh IV, and written back. The old ciphertext is replaced.
4. **Lock.** The in-memory key, payload and any Deriv token are dropped. The record remains encrypted on disk.
5. **Reset.** The record is removed from `chrome.storage.local` and the session is dropped.

### Auto-lock and worker suspension

The worker schedules a `chrome.alarms` alarm for 30 minutes after unlock or after a vault write. When it fires, the vault session and any Deriv session are dropped.

The more important boundary is the service worker lifecycle itself: when Chromium stops the worker, the in-memory key and token are lost. The next popup request sees a locked vault even if the alarm has not fired. The alarm is best-effort and not a guarantee that an unlocked key survives exactly 30 minutes.

## Broker flows

### Deriv

1. The user pastes an API token into the popup.
2. The worker validates the token shape (6–128 characters, no whitespace).
3. It opens `wss://ws.derivws.com/websockets/v3?app_id=1089` and sends `{ "authorize": "<token>", "req_id": 1 }`.
4. A successful `authorize` response produces an account label, currency, account type and any scopes.
5. The token remains in worker memory while the session is connected. The account label is resealed into the vault.
6. When connected, the worker sends `{ "balance": 1, "subscribe": 1, "req_id": 2 }`. If the token advertises scopes and neither `read` nor `trade` is present, the request is skipped and the reason is displayed.
7. A balance response is displayed as a read-only amount. A provider error is displayed as a read-only error. Neither changes the account label.
8. `DISCONNECT_DERIV` closes the socket and drops the token. Vault lock, worker restart or a failed authorization also drop it.
9. An unexpected close retries after 1 s, 3 s and 8 s. Exhausting the retries puts the session in `error` and offers a manual retry while the token remains in worker memory; disconnecting or locking still drops it.

The extension does not send order, position, statement, transfer or withdrawal requests. It does not assume that a token can trade. A token with trading scope would still be accepted by `authorize`; the extension simply never uses those capabilities. Use a narrow-scope token and revoke it when done.

`app_id=1089` is a public/demo identifier used for this project. It is not a production partnership or a guarantee of API access. See [`broker-integrations.md`](broker-integrations.md).

### Exness

1. The user enters an account reference and an optional server label.
2. The worker checks the local format only.
3. The reference is stored in the encrypted payload with `mode: "local-reference"` and `verified: false`.
4. The popup and overlay always call it unverified.

No Exness network request is made. The extension cannot confirm that the account exists or belongs to the user.

## Permissions

```json
{
  "permissions": ["storage", "alarms"],
  "host_permissions": [
    "https://*.deriv.com/*",
    "https://*.exness.com/*",
    "https://ws.derivws.com/*"
  ],
  "content_security_policy": {
    "extension_pages": "script-src 'self'; object-src 'self'"
  }
}
```

| Permission | Why it is needed |
| --- | --- |
| `storage` | Persist the encrypted vault in `chrome.storage.local` |
| `alarms` | Schedule the best-effort auto-lock alarm |
| `https://*.deriv.com/*` | Show the floating panel on Deriv pages |
| `https://*.exness.com/*` | Show the floating panel on Exness pages |
| `https://ws.derivws.com/*` | Retained for the Deriv handshake origin; Chrome match patterns do not describe `wss://` as a separate permission |

The extension does **not** request `tabs`, `scripting`, `cookies`, `webRequest`, `downloads`, `management`, `<all_urls>` or any trading permission. Content scripts run at `document_idle` in the top frame and add a panel. They do not scrape the broker UI, click broker controls, or modify broker data.

## Message boundary

The background worker accepts these message types:

- Feed: `GET_SIGNALS`
- Vault: `GET_STATE`, `CREATE_VAULT`, `UNLOCK_VAULT`, `LOCK_VAULT`, `RESET_VAULT`
- Broker: `GET_BROKER_STATUS`, `LINK_DERIV`, `RETRY_DERIV`, `DISCONNECT_DERIV`, `LINK_EXNESS`, `REMOVE_ACCOUNT`

Vault and broker messages are accepted only when the sender has no `tab` and, when a sender id is present, it matches this extension. A broker-page content script can request the demo feed but cannot read vault state or change a broker link. Unknown message types return a generic error.

## Content overlay

`content.js`:

- Checks that it is the top frame and does not create a second host.
- Builds the panel inside a shadow root so broker styles do not leak in or out.
- Appends one fixed-position host to `document.documentElement`.
- Requests only `{ type: "GET_SIGNALS", market: "all" }`.
- Renders at most four plans plus a link to the full board.
- Shows direction, status, timeframe, entry, stop loss, all four take-profit levels, risk/reward, feed label, age and UTC publication time. WAIT ideas state that no levels are published.
- Supports collapse and close.
- Fails closed with a readable message if the worker is unavailable.

The panel is visibly labelled **Demo companion**. It never claims a broker connection is active.

## Development and packaging

```bash
npm run extension:icons     # regenerate PNG icons from the vector mark
npm run extension:package   # validate references and write dist-extension/*.zip
```

The packaging script checks that every manifest reference exists, that no extension JavaScript calls `chrome.storage.sync`, and that no extension JavaScript evaluates strings as code with `eval` or `new Function`. The zip is reproducible: file timestamps are fixed.

The zip is suitable for manual loading/review. It is not a signed Chrome Web Store package.

### Manual verification checklist

1. Load `extension/` unpacked. The popup should show **No vault** and a demo board.
2. Try a passphrase shorter than 10 characters; the create form should reject it.
3. Create a vault. Open `chrome.storage.local` in the service worker inspector and confirm the record contains only `version`, `kdf`, `cipher` and `updatedAt`.
4. Link an Exness reference. Confirm the badge says **Unverified** and no network request appears in DevTools.
5. Lock the vault. Confirm account details disappear. Unlock with a wrong passphrase; confirm the error is generic. Unlock correctly and confirm the label returns.
6. Link a Deriv token. Confirm the token field is cleared, the account badge says **API verified**, the session panel shows **Read-only**, and the stored record still has no plaintext token.
7. If the token allows balance, confirm the read-only balance appears. If it does not, confirm the provider error or skipped-scope reason appears instead of a fabricated balance.
8. Disconnect Deriv. Confirm the session panel says **Not connected**, the account label remains in the vault, and reconnecting requires the token again.
9. Stop the service worker from `chrome://extensions`, reopen the popup, and confirm the vault is locked and the Deriv session is gone.
10. Open a Deriv or Exness page. Confirm the overlay appears, does not block the broker's own controls, and closes cleanly.
11. Reload the extension. Confirm the encrypted record remains but the vault is locked.
12. Reset the vault. Confirm the record is removed and **No vault** returns.

## Limitations

- The feed is a bundled demo snapshot. There is no live signal transport, push channel or freshness service.
- The extension is not audited and not distributed through a browser store.
- Exness is not integrated.
- Deriv API availability, app ID permissions, token scopes and balance authorization are unverified for production.
- The vault protects data at rest. It cannot protect an unlocked session from a compromised browser profile.
- Chrome match patterns do not model WebSocket permissions; the Deriv host permission is retained but unverified.
- Firefox and Safari are not supported targets.

## Related

- [Deriv and Exness integration limits](broker-integrations.md)
- [Security policy](../SECURITY.md)
- [Signal feed and dashboard](signal-feed.md)
- [Production verification](production-checklist.md)
- [Project setup](../README.md)
