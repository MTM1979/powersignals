# Broker integrations

Powersignals deliberately implements two different levels of broker support. Neither path can trade.

| Capability | Deriv | Exness |
| --- | --- | --- |
| Account label stored | Yes | Yes |
| Network verification | Yes, `authorize` | **No** |
| Read-only balance | Yes, when the token allows it | No |
| Positions / orders | No | No |
| Trade execution | No | No |
| Withdrawals / transfers | No | No |
| Password requested | No | No |
| Reconnect | Bounded retries with the in-memory token | Not applicable |
| Storage | Encrypted local vault; token in worker memory only | Encrypted local vault |
| UI label | API verified · read-only | **Unverified local reference** |

## Deriv

### Flow

```text
token pasted in popup
        |
        v
shape validation (6-128 chars, no whitespace)
        |
        v
wss://ws.derivws.com/websockets/v3?app_id=1089
        |
        |  { "authorize": "<token>", "req_id": 1 }
        v
authorize response
        |
        +-- error -> show provider message; no session; drop token
        |
        `-- account label -> keep token in worker memory only
                              |
                              |  { "balance": 1, "subscribe": 1, "req_id": 2 }
                              v
                         balance response -> display read-only amount
                         provider error   -> display read-only error
```

The implementation is in [`extension/lib/brokers.js`](../extension/lib/brokers.js). The token is a local variable and is not included in the account object, status snapshot, logs or message responses.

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

The token is not part of this object. It lives only in the background service worker's memory while the session is connected and is dropped on disconnect, vault lock, worker restart or failed authorization.

### Read-only session

- The popup shows connection state (`connected`, `connecting`, `reconnecting`, `error`, `disconnected`), the account label, the optional balance, token scopes when returned, the last provider error and a disconnect control.
- The balance request uses `subscribe: 1`. Only the latest balance is displayed; the app does not keep a balance history.
- If the token advertises scopes and neither `read` nor `trade` is present, the balance request is skipped and the reason is shown.
- If scopes are absent, the balance request may be attempted. A provider error is displayed; it never implies trading permission.
- Unexpected socket closes retry after 1 s, 3 s and 8 s. After those attempts the session enters `error` and offers a manual retry while the token remains in worker memory. Disconnecting, locking or restarting the worker drops it.
- The extension sends no order, position, statement, transfer or withdrawal request.

### Verification caveats

- **The app ID is a demo identifier.** `1089` is a public/demo ID used for this project. It is not a production app registration, an API partnership or a guarantee of availability. Deriv may rate-limit, restrict or change it.
- **Real API behavior is not exercised by the test suite.** Unit tests use a fake WebSocket. The project does not claim that the endpoint, app ID, token format, scope response or balance behavior is currently valid for production. Verify against Deriv's current API documentation and terms before relying on it.
- **Scopes are not fully enforced.** The extension reads `scopes` when Deriv returns them and avoids the balance request when the scope list clearly excludes read/trade. It does not enumerate every possible scope, and a successful `authorize` is not proof that a token is safe or read-only. Use the narrowest scope available and revoke the token when finished.
- **The token is visible in transit.** WebSocket uses TLS, but the token is sent to Deriv as part of the authorization message. That is inherent to the API; the extension does not add any other network destination.
- **Timeout and error handling are best-effort.** A 12-second authorization timeout and 8-second balance timeout close or surface the failure. Provider messages are trimmed and length-limited; they are not interpreted as account advice.
- **No account ownership proof beyond the token.** A successful `authorize` proves that Deriv accepted the token. It does not prove that the person using the extension owns the underlying account.
- **WebSocket host permission is unverified.** Chrome match patterns describe HTTP(S) origins. The manifest retains `https://ws.derivws.com/*` for the handshake origin, but this is not a verified WebSocket permission model.
- **No production signature or store review.** The extension is loaded unpacked. Inspect the source before granting permissions.

### Why a token instead of a password

A broker password would grant far more access than this extension needs and cannot be safely limited. An API token is revocable, can be scoped by the provider, and can be dropped when the session ends. The popup explicitly says never to paste a password.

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

## Test coverage and what it does not prove

The automated suite covers:

- Ciphertext contains no plaintext account marker, passphrase or Deriv token.
- Wrong passphrase and tampered ciphertext are rejected.
- Resealing uses a fresh IV.
- Deriv success, provider error, unreadable response, timeout and malformed token paths.
- Deriv balance subscription, missing-scope handling, balance provider errors and disconnect.
- Bounded reconnection after an unexpected close, and retry refusal once the token is gone.
- The background rejects broker changes while locked and rejects vault/broker messages from content scripts or foreign senders.
- Exness accepts only the documented local format.
- The manifest references only existing files, uses minimal permissions, sets a self-only CSP, never uses synced storage and does not evaluate strings as code.

It does **not** prove:

- That Deriv currently accepts app ID `1089`.
- That a real Deriv account can be authorized with a given token scope.
- That balance is available for a given token or region.
- That any Exness API exists or is permitted.
- That the extension is free of browser-level vulnerabilities.
- That the sample signals are profitable or suitable for any person.

Those are explicit unknowns, not hidden assumptions.

## Before using a real broker account

1. Read the current broker API terms and token documentation.
2. Use a demo account first where available.
3. Use the narrowest token scope, preferably read-only.
4. Revoke the token when finished.
5. Confirm every order manually in the broker's own interface.
6. Do not rely on this demonstration for production risk controls, compliance or record-keeping.

See the [risk statement](../README.md#risk-statement).
