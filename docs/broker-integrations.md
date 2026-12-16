# Broker integrations

Powersignals deliberately implements two different levels of broker support. Neither path can trade. No authenticated Deriv request was exercised in the live audit; see [LIVE_DERIV_AUDIT.md](LIVE_DERIV_AUDIT.md) for the verified public-feed scope and the unverified account scope.

The Python engine's Deriv **public market-data** connection (history and ticks) is separate from the extension's **account link**. The engine uses no account token; the extension's PAT/OTP flow reads the account list and balance only. Neither path shares credentials with the other.

| Capability | Deriv | Exness |
| --- | --- | --- |
| Account label stored | Yes | Yes |
| Network verification | Yes, documented PAT + REST account lookup + OTP WebSocket (not live-verified) | **No** |
| Read-only balance | Yes, account-list balance plus a balance subscription | No |
| Positions / orders | No | No |
| Trade execution | No | No |
| Withdrawals / transfers | No | No |
| Password requested | No | No |
| Reconnect | Bounded retries with a fresh account lookup and OTP | Not applicable |
| Storage | Encrypted local vault; PAT, App ID and OTP URL in worker memory only | Encrypted local vault |
| UI label | API verified · read-only | **Unverified local reference** |

## Deriv

### Flow

```text
App ID + PAT pasted in popup
        |
        v
shape validation (no request yet)
        |
        v
GET https://api.derivws.com/trading/v1/options/accounts
    Authorization: Bearer <PAT>
    Deriv-App-ID: <App ID>
        |
        v
select one active account (demo-first, stable order)
        |
        v
POST https://api.derivws.com/trading/v1/options/accounts/{accountId}/otp
    Authorization: Bearer <PAT>
    Deriv-App-ID: <App ID>
        |
        v
wss://api.derivws.com/trading/v1/options/ws/{demo|real}?otp=...
        |
        v
connect directly; no auth message is sent
        |
        v
{ "balance": 1, "subscribe": 1, "req_id": 1 }
        |
        +-- balance response -> display read-only amount
        +-- provider error   -> display read-only error
```

The implementation is in [`extension/lib/brokers.js`](../extension/lib/brokers.js). The PAT is sent only in the `Authorization` header to `https://api.derivws.com`; it is never placed in a URL. The App ID is sent in the `Deriv-App-ID` header, as required for PAT authentication. The OTP WebSocket URL is validated against the exact documented host and account path before a socket is opened.

The official references used are:

- <https://developers.deriv.com/llms/authentication.md>
- <https://developers.deriv.com/llms/get-accounts.md>
- <https://developers.deriv.com/llms/websocket.md>
- <https://developers.deriv.com/llms/balance.md>

### What is stored

On success the encrypted vault contains only the account label:

```json
{
  "broker": "deriv",
  "accountId": "CR123456",
  "currency": "USD",
  "accountType": "demo",
  "mode": "api-verified",
  "verified": true,
  "verifiedAt": "2026-01-01T00:00:00.000Z"
}
```

The PAT, App ID and OTP WebSocket URL are not part of this object. They live only in the background service worker's memory while the link is active. The PAT is dropped on disconnect, vault lock, worker restart or an authentication failure. A first-link failure does not leave the PAT behind; a later transient reconnect failure can retain it for a manual retry until disconnect or lock.

### Read-only session

- The popup shows the connection state (`connected`, `connecting`, `reconnecting`, `error`, `disconnected`), the linked account label, the account type, the balance, the last provider error and disconnect/retry controls.
- The account list response includes an initial balance. The session displays it and then sends `{ "balance": 1, "subscribe": 1, "req_id": 1 }`. A subscription update replaces the displayed amount.
- The accounts, OTP and balance endpoints declare the `trade` scope. A PAT without that scope is rejected with a provider error; the extension does not claim a read-only token scope exists for this flow.
- A balance response for a different account is rejected rather than displayed.
- Unexpected socket closes retry after 1 s, 3 s and 8 s. Each retry repeats the account lookup and requests a fresh OTP URL, because an OTP is single-use. The retry stays on the previously linked account; if that account is no longer active, the session stops with an error rather than silently switching.
- After the retry limit the session enters `error` and offers a manual retry while the PAT remains in worker memory. Disconnecting, locking or restarting the worker drops it.
- The extension sends no order, position, statement, transfer or withdrawal request. The only request sent on the authenticated WebSocket is the balance subscription.

### Account selection

If the token can see several active accounts, the session selects the active **demo** account first, then the active **real** account. Within that group it uses a stable account-id order. This is a safety default for a demonstration, not a claim about which account the user intended. The selected account and type are shown in the popup. Disconnect and link again to select a different account.

### Why a PAT instead of OAuth

OAuth 2.0 Authorization Code + PKCE is the other documented authentication mode. Its code exchange must happen on a backend, never in a browser. Powersignals has no backend, so the extension accepts a user-supplied Personal Access Token instead. PAT authentication requires a `Deriv-App-ID` from an application registered in the Deriv dashboard; there is no default or demo App ID in this project.

### Verification caveats

- **The App ID is user-supplied.** It must come from a registered Deriv application. The project does not hardcode `1089` or any other shared/demo identifier. App registration, approval, rate limits and availability are outside this project's control.
- **Real API behavior is not exercised by the test suite.** Unit tests use a fake `fetch` and a fake WebSocket. The project does not claim that a real PAT, App ID, account list, OTP response or balance subscription currently works in production.
- **The PAT may permit trading at Deriv.** The endpoints used here require the `trade` scope, so the token is not inherently read-only at the provider. The extension never sends a trade request, but a leaked token would carry whatever permissions Deriv granted. Use a dedicated token, use a demo account first, and revoke the token when finished.
- **The OTP URL is a secret in transit.** It embeds a single-use password. It is opened directly, never written to storage, never rendered in the popup and redacted from provider error messages. Treat the service worker's memory as sensitive while the session is active.
- **Timeout and error handling are best-effort.** REST requests time out after 12 seconds, balance after 8 seconds and socket open after 12 seconds. Provider messages are trimmed and length-limited; they are not interpreted as account advice.
- **No account ownership proof beyond the token.** A successful account list and OTP session prove that Deriv accepted the PAT and App ID. They do not prove that the person using the extension owns the underlying account.
- **WebSocket host permission is not a match pattern.** The manifest requests `https://api.derivws.com/*` for REST. Chrome match patterns do not describe `wss://`; Chrome's own WebSocket extension sample declares no host permission for its socket. This project relies on that behavior, but live WebSocket connectivity is **not verified** here.
- **No production signature or store review.** The extension is loaded unpacked. Inspect the source before granting permissions.

### Test coverage and what it does not prove

The automated suite covers:

- PAT + App ID request headers, account response parsing and deterministic account selection.
- OTP request path, exact-host/path URL validation and rejection of unexpected URLs.
- 401/403 handling, malformed account payloads, missing fetch/WebSocket implementations and timeouts.
- Balance subscription, provider balance errors, mismatched-account rejection and redaction of the PAT/OTP from errors.
- Bounded reconnection with a fresh account lookup and OTP, account-switch prevention, exhausted-retry handling and manual retry.
- Disconnect clearing the PAT and socket.
- Exness local validation and unverified labelling.

It does **not** prove:

- That Deriv accepts any real PAT or App ID used with this extension.
- That a real token carries the `trade` scope or which accounts it can see.
- That a real OTP WebSocket opens or that balance is available in a given region.
- That any Exness API exists or is permitted.
- That the extension is free of browser-level vulnerabilities.
- That the sample signals are profitable or suitable for any person.

## Exness

### Flow

```text
account reference + optional server label
        |
        v
local format validation
        |
        v
encrypted vault with mode = "local-reference", verified = false
```

No network request is made. No Exness API is called. The extension does not know whether the reference is real.

### Why there is no Exness API connection

The project does not assume that Exness exposes a verified public retail API suitable for this use case. Implementing an unofficial endpoint or browser automation would create false confidence and could violate broker terms. The honest result is a local label that is visibly unverified.

### Verification caveats

- **Unverified is a permanent label in this build.** The popup and overlay must not describe the Exness entry as connected.
- **The reference is user-supplied.** It can be a typo or another person's account number. The extension cannot check.
- **No server discovery.** The server field is a free-form local label with basic character validation, not a broker-provided server list.
- **No credentials.** Do not enter an Exness password, investor password, one-time code or API key. The form does not need them.

## Shared boundaries

Both paths:

- Store only labels inside the encrypted payload.
- Use `chrome.storage.local`, never `chrome.storage.sync`.
- Keep the passphrase and derived key out of storage.
- Drop the session on lock, worker suspension or reset.
- Require an unlocked vault before changing a link.
- Leave every order to the user in the broker's own interface.

The extension has **no order-entry API, no trading permission request and no automation loop**. Copying a plan is a text action, not an order. A balance read is not trading permission.

## Before using a real broker account

1. Read the current broker API terms and token documentation.
2. Register your own Deriv application and use its App ID.
3. Create a dedicated PAT with only the `trade` scope needed by the documented endpoints.
4. Use a demo account first where available.
5. Revoke the token when finished.
6. Confirm every order manually in the broker's own interface.
7. Do not rely on this demonstration for production risk controls, compliance or record-keeping.

See the [risk statement](../README.md#risk-statement).
