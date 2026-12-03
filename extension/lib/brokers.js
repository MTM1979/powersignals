/**
 * Broker linking.
 *
 * Deriv: a token is checked against the public WebSocket API and then
 * discarded. Only the returned account label is stored in the encrypted vault.
 *
 * Exness: no verified public retail API is assumed. The account reference is
 * validated locally and explicitly marked unverified. No network request is
 * made and no password is ever requested.
 */

export const DERIV_WS_URL = "wss://ws.derivws.com/websockets/v3?app_id=1089";
export const DERIV_APP_ID = "1089";
export const DERIV_TIMEOUT_MS = 12_000;

function cleanString(value, max = 80) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

export function validateDerivToken(token, options = {}) {
  const raw = typeof token === "string" ? token.trim() : "";

  if (!raw) {
    return Promise.resolve({ ok: false, error: "Enter a Deriv API token." });
  }
  if (raw.length < 6 || raw.length > 128 || /\s/.test(raw)) {
    return Promise.resolve({
      ok: false,
      error: "That does not look like a Deriv API token. Paste it without spaces.",
    });
  }

  const WebSocketImpl = options.WebSocketImpl ?? globalThis.WebSocket;
  if (typeof WebSocketImpl !== "function") {
    return Promise.resolve({
      ok: false,
      error: "This browser did not provide a WebSocket implementation.",
    });
  }

  const timeoutMs = options.timeoutMs ?? DERIV_TIMEOUT_MS;
  const url = options.url ?? DERIV_WS_URL;

  return new Promise((resolve) => {
    let settled = false;
    let socket;
    let timer;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // Closing is best effort; the result is already decided.
      }
      resolve(result);
    };

    try {
      socket = new WebSocketImpl(url);
    } catch {
      resolve({ ok: false, error: "Could not open the Deriv endpoint." });
      return;
    }

    timer = setTimeout(() => {
      finish({
        ok: false,
        error: "Deriv did not answer in time. Check the connection and try again.",
      });
    }, timeoutMs);

    socket.onopen = () => {
      try {
        socket.send(JSON.stringify({ authorize: raw }));
      } catch {
        finish({ ok: false, error: "The token could not be sent to Deriv." });
      }
    };

    socket.onmessage = (event) => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch {
        finish({ ok: false, error: "Deriv returned an unreadable response." });
        return;
      }

      if (payload?.error) {
        finish({
          ok: false,
          error: cleanString(payload.error.message, 200) || "Deriv rejected the token.",
        });
        return;
      }

      if (payload?.msg_type !== "authorize" || !payload.authorize) return;

      const auth = payload.authorize;
      const accountId = cleanString(auth.loginid, 40);
      if (!accountId) {
        finish({ ok: false, error: "Deriv authorized but returned no account label." });
        return;
      }

      finish({
        ok: true,
        account: {
          broker: "deriv",
          accountId,
          currency: cleanString(auth.currency, 12) || null,
          accountType:
            auth.account_type === "demo" || auth.is_virtual === 1
              ? "demo"
              : "real",
          mode: "api-verified",
          verified: true,
          verifiedAt: new Date().toISOString(),
        },
      });
    };

    socket.onerror = () => {
      finish({
        ok: false,
        error: "The Deriv endpoint could not be reached. Check the connection.",
      });
    };

    socket.onclose = () => {
      finish({
        ok: false,
        error: "Deriv closed the connection before authorizing the token.",
      });
    };
  });
}

export function validateExnessReference(reference, server = "") {
  const accountId = cleanString(reference, 32);
  const serverLabel = cleanString(server, 60);

  if (!accountId) {
    return { ok: false, error: "Enter the Exness account number you want to label." };
  }
  if (!/^[A-Za-z0-9-]{4,32}$/.test(accountId)) {
    return {
      ok: false,
      error: "Use 4–32 letters, numbers or dashes for the account reference.",
    };
  }
  if (serverLabel && !/^[A-Za-z0-9 ._-]{2,60}$/.test(serverLabel)) {
    return { ok: false, error: "The server label contains unsupported characters." };
  }

  return {
    ok: true,
    account: {
      broker: "exness",
      accountId,
      server: serverLabel || null,
      mode: "local-reference",
      verified: false,
      verifiedAt: null,
    },
  };
}
