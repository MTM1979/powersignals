# Broker integrations

Powersignals deliberately implements two different levels of broker support. Neither path can trade.

| Capability | Deriv | Exness |
| --- | --- | --- |
| Account label stored | Yes | Yes |
| Network verification | Yes, one `authorize` call | **No** |
| Balance / equity | No | No |
| Positions / orders | No | No |
| Trade execution | No | No |
| Withdrawals / transfers | No | No |
| Password requested | No | No |
| Storage | Encrypted local vault | Encrypted local vault |
| UI label | API verified | **Unverified local reference** |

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
        |  { "authorize": "<token>" }
        v
authorize response
        |
        +-- error -> show provider message, keep nothing
        |
        `-- account label -> seal label in vault; discard token; close socket
```

The exact implementation is in [`extension/lib/brokers.js`](../extension/lib/brokers.js). The token is a local variable and is not included in the returned account object or any log. The popup clears its form field on success.

### What is stored

On success:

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

This object is inside the AES-GCM ciphertext. The token is not part of it.

### Verification caveats

- **The app ID is a demo identifier.** `1089` is a public/demo ID used for this project. It is not a production app registration, an API partnership or a guarantee of availability. Deriv may rate-limit, restrict or change it.
- **Real API behavior is not exercised by the test suite.** Unit tests use a fake WebSocket. The project does not claim that the endpoint, app ID, token format or response shape is currently valid for production. Verify against Deriv's current API documentation and terms before relying on it.
- **Token scopes are not inspected.** The extension only calls `authorize`. It does not check whether the token also permits trading, payments or other scopes. Use the narrowest scope available, preferably read-only, and revoke the token when finished.
- **The token is visible in transit.** WebSocket uses TLS, but the token is sent to Deriv as part of the authorization message. That is inherent to the API; the extension does not add any other network destination.
- **Timeout and error handling are best-effort.** A 12-second timeout closes the socket. Provider error messages are shown after trimming and length limiting; they are not interpreted as account advice.
- **No account ownership proof beyond the token.** A successful `authorize` proves that Deriv accepted the token. It does not prove that the person using the extension owns the underlying account.
- **No production signature or store review.** The extension is loaded unpacked. Inspect the source before granting permissions.

### Why a token instead of a password

A broker password would grant far more access than this extension needs and cannot be safely limited. An API token is revocable, can be scoped by the provider, and is discarded after one verification call. The popup explicitly says never to paste a password.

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

The extension has **no order-entry API, no trading permission request and no automation loop**. Copying a plan is a text action, not an order.

## Test coverage and what it does not prove

The automated suite covers:

- Ciphertext contains no plaintext account marker or passphrase.
- Wrong passphrase and tampered ciphertext are rejected.
- Resealing uses a fresh IV.
- Deriv success, provider error, unreadable response, timeout and malformed token paths.
- The background rejects broker changes while locked.
- Exness accepts only the documented local format.
- The manifest references only existing files and never uses synced storage.

It does **not** prove:

- That Deriv currently accepts app ID `1089`.
- That a real Deriv account can be authorized with a given token scope.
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
