/**
 * Broker sessions.
 *
 * Deriv: the popup token is used to authorize a read-only WebSocket session.
 * The token stays in this worker's memory only. The session can request the
 * account balance when the token's scopes allow it, monitors connection state
 * and reconnects a bounded number of times after an unexpected close. It never
 * places, modifies or closes an order.
 *
 * Exness: no verified public retail API is assumed. The account reference is
 * validated locally and marked unverified. No network request is made.
 */

export const DERIV_APP_ID = "1089";
export const DERIV_WS_URL = `wss://ws.derivws.com/websockets/v3?app_id=${DERIV_APP_ID}`;
export const DERIV_TIMEOUT_MS = 12_000;
export const DERIV_BALANCE_TIMEOUT_MS = 8_000;
export const DERIV_RECONNECT_DELAYS_MS = [1_000, 3_000, 8_000];
export const DERIV_MAX_TOKEN_LENGTH = 128;

function cleanString(value, max = 80) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function providerError(payload, fallback) {
  return cleanString(payload?.error?.message, 200) || fallback;
}

function normalizeToken(token) {
  const raw = typeof token === "string" ? token.trim() : "";
  if (!raw) {
    return { ok: false, error: "Enter a Deriv API token." };
  }
  if (
    raw.length < 6 ||
    raw.length > DERIV_MAX_TOKEN_LENGTH ||
    !/^[A-Za-z0-9._-]+$/.test(raw)
  ) {
    return {
      ok: false,
      error:
        "That does not look like a Deriv API token. Paste it without spaces.",
    };
  }
  return { ok: true, token: raw };
}

function parseScopes(value) {
  if (!Array.isArray(value)) return [];
  const scopes = [];
  for (const item of value) {
    const scope = cleanString(item, 40);
    if (scope && !scopes.includes(scope)) scopes.push(scope);
  }
  return scopes.slice(0, 20);
}

function accountFromAuthorize(auth, now) {
  const accountId = cleanString(auth?.loginid, 40);
  if (!accountId) return null;
  return {
    broker: "deriv",
    accountId,
    currency: cleanString(auth?.currency, 12) || null,
    accountType:
      auth?.account_type === "demo" || auth?.is_virtual === 1 ? "demo" : "real",
    mode: "api-verified",
    verified: true,
    verifiedAt: new Date(now).toISOString(),
  };
}

/**
 * Stateful Deriv read-only session.
 *
 * The class owns exactly one socket at a time. `getStatus()` returns a
 * serialisable snapshot that never contains the token.
 */
export class DerivConnection {
  constructor(options = {}) {
    this.WebSocketImpl = options.WebSocketImpl ?? globalThis.WebSocket;
    this.url = options.url ?? DERIV_WS_URL;
    this.timeoutMs = options.timeoutMs ?? DERIV_TIMEOUT_MS;
    this.balanceTimeoutMs =
      options.balanceTimeoutMs ?? DERIV_BALANCE_TIMEOUT_MS;
    this.reconnectDelays =
      options.reconnectDelays ?? DERIV_RECONNECT_DELAYS_MS;
    this.onState = typeof options.onState === "function" ? options.onState : () => {};
    this.now = options.now ?? (() => Date.now());

    this.state = "disconnected";
    this.account = null;
    this.balance = null;
    this.balanceError = null;
    this.scopes = [];
    this.error = null;
    this.connectedAt = null;
    this.lastMessageAt = null;
    this.attempts = 0;
    this.token = null;
    this.socket = null;
    this.manualClose = false;
    this.authTimer = null;
    this.balanceTimer = null;
    this.reconnectTimer = null;
    this.connectResult = null;
    this.reqId = 0;
  }

  notify() {
    try {
      this.onState(this.getStatus());
    } catch {
      // A status observer must not break the connection state machine.
    }
  }

  getStatus() {
    return {
      broker: "deriv",
      state: this.state,
      account: this.account ? { ...this.account } : null,
      balance: this.balance ? { ...this.balance } : null,
      balanceError: this.balanceError,
      scopes: [...this.scopes],
      readOnly: true,
      tradingEnabled: false,
      connectedAt: this.connectedAt,
      lastMessageAt: this.lastMessageAt,
      attempts: this.attempts,
      canRetry: Boolean(this.token),
      error: this.error,
    };
  }

  clearTimers() {
    if (this.authTimer) clearTimeout(this.authTimer);
    if (this.balanceTimer) clearTimeout(this.balanceTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.authTimer = null;
    this.balanceTimer = null;
    this.reconnectTimer = null;
  }

  detachSocket() {
    if (!this.socket) return;
    const socket = this.socket;
    this.socket = null;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try {
      socket.close();
    } catch {
      // Closing is best effort; the state is already decided.
    }
  }

  settle(result) {
    const settle = this.connectResult;
    this.connectResult = null;
    if (settle) settle(result);
  }

  fail(message) {
    this.clearTimers();
    this.state = "error";
    this.error = message;
    this.token = null;
    this.manualClose = true;
    this.detachSocket();
    this.settle({ ok: false, error: message });
    this.notify();
  }

  send(payload) {
    if (!this.socket || this.state === "disconnected" || this.state === "error") {
      return false;
    }
    try {
      this.socket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  requestBalance() {
    if (this.state !== "connected") return;
    this.balance = null;
    this.balanceError = null;

    if (
      this.scopes.length > 0 &&
      !this.scopes.includes("read") &&
      !this.scopes.includes("trade")
    ) {
      this.balanceError =
        "This token did not advertise a read or trade scope, so the balance was not requested.";
      this.notify();
      return;
    }

    this.reqId += 1;
    this.send({ balance: 1, subscribe: 1, req_id: this.reqId });

    if (this.balanceTimer) clearTimeout(this.balanceTimer);
    this.balanceTimer = setTimeout(() => {
      this.balanceTimer = null;
      if (this.state !== "connected" || this.balance) return;
      this.balanceError = "Deriv did not return the balance before the timeout.";
      this.notify();
    }, this.balanceTimeoutMs);
  }

  handleMessage(event) {
    this.lastMessageAt = new Date(this.now()).toISOString();

    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      if (this.state === "connecting" || this.state === "reconnecting") {
        this.fail("Deriv returned an unreadable response.");
      }
      return;
    }

    if (payload?.error) {
      const message = providerError(payload, "Deriv rejected the request.");

      if (this.state === "connecting" || this.state === "reconnecting") {
        this.fail(message);
        return;
      }

      this.balanceError = message;
      if (this.balanceTimer) clearTimeout(this.balanceTimer);
      this.balanceTimer = null;
      this.notify();
      return;
    }

    if (payload?.msg_type === "authorize" && payload.authorize) {
      if (this.state === "connected" && this.account) return;
      const account = accountFromAuthorize(payload.authorize, this.now());
      if (!account) {
        this.fail("Deriv authorized but returned no account label.");
        return;
      }

      if (this.authTimer) clearTimeout(this.authTimer);
      this.authTimer = null;
      this.account = account;
      this.scopes = parseScopes(payload.authorize.scopes);
      this.state = "connected";
      this.error = null;
      this.attempts = 0;
      this.connectedAt = new Date(this.now()).toISOString();
      this.manualClose = false;
      this.settle({ ok: true, account: this.account });
      this.notify();
      this.requestBalance();
      return;
    }

    if (payload?.msg_type === "balance" && payload.balance) {
      const amount = Number(payload.balance.balance);
      if (!Number.isFinite(amount)) return;
      if (this.balanceTimer) clearTimeout(this.balanceTimer);
      this.balanceTimer = null;
      this.balance = {
        amount,
        currency: cleanString(payload.balance.currency, 12) || null,
        updatedAt: new Date(this.now()).toISOString(),
      };
      this.balanceError = null;
      this.notify();
    }
  }

  scheduleReconnect() {
    if (this.manualClose) return;

    if (!this.token) {
      this.state = "error";
      this.error = "The Deriv connection was lost. Connect again with your token.";
      this.settle({ ok: false, error: this.error });
      this.notify();
      return;
    }

    if (this.attempts >= this.reconnectDelays.length) {
      this.state = "error";
      this.error =
        "The Deriv connection was lost and the retry limit was reached. Retry or connect again with your token.";
      this.settle({ ok: false, error: this.error });
      this.notify();
      return;
    }

    const delay = this.reconnectDelays[this.attempts] ?? 8_000;
    this.attempts += 1;
    this.state = "reconnecting";
    this.error = `Connection lost. Reconnecting (attempt ${this.attempts} of ${this.reconnectDelays.length}).`;
    this.notify();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket(this.token);
    }, delay);
  }

  handleClose() {
    if (this.manualClose) {
      this.state = "disconnected";
      this.notify();
      return;
    }

    if (this.state === "connected") {
      this.balance = null;
      this.scheduleReconnect();
      return;
    }

    if (this.state === "connecting" || this.state === "reconnecting") {
      this.scheduleReconnect();
    }
  }

  openSocket(token) {
    const Socket = this.WebSocketImpl;
    if (typeof Socket !== "function") {
      this.fail("This browser did not provide a WebSocket implementation.");
      return;
    }

    this.detachSocket();
    this.manualClose = false;
    this.error = null;
    this.state = this.state === "reconnecting" ? "reconnecting" : "connecting";
    this.notify();

    let socket;
    try {
      socket = new Socket(this.url);
    } catch {
      this.fail("Could not open the Deriv endpoint.");
      return;
    }

    this.socket = socket;

    if (this.authTimer) clearTimeout(this.authTimer);
    this.authTimer = setTimeout(() => {
      this.authTimer = null;
      if (this.state !== "connecting" && this.state !== "reconnecting") return;
      this.fail("Deriv did not answer in time. Check the connection and try again.");
    }, this.timeoutMs);

    socket.onopen = () => {
      this.reqId += 1;
      if (!this.send({ authorize: token, req_id: this.reqId })) {
        this.fail("The token could not be sent to Deriv.");
      }
    };

    socket.onmessage = (event) => this.handleMessage(event);
    socket.onerror = () => {
      if (this.state === "connecting" || this.state === "reconnecting") {
        this.fail("The Deriv endpoint could not be reached. Check the connection.");
      }
    };
    socket.onclose = () => this.handleClose();
  }

  /**
   * Authorize a token. Resolves `{ ok, account }` or `{ ok: false, error }`.
   * A reconnect after this promise resolves is reported through `onState`.
   */
  connect(token) {
    const normalized = normalizeToken(token);
    if (!normalized.ok) return Promise.resolve(normalized);

    this.clearTimers();
    this.manualClose = true;
    this.detachSocket();
    this.manualClose = false;
    this.token = normalized.token;
    this.attempts = 0;
    this.account = null;
    this.balance = null;
    this.balanceError = null;
    this.scopes = [];
    this.error = null;
    this.connectedAt = null;
    this.lastMessageAt = null;

    if (this.connectResult) {
      this.settle({ ok: false, error: "A new connection replaced the pending request." });
    }

    return new Promise((resolve) => {
      this.connectResult = resolve;
      this.openSocket(normalized.token);
    });
  }

  /** Retry after an exhausted reconnect, using the in-memory token. */
  retry() {
    if (!this.token) {
      return Promise.resolve({
        ok: false,
        error: "Reconnect requires the API token again. Link Deriv to continue.",
      });
    }
    return this.connect(this.token);
  }

  disconnect() {
    this.manualClose = true;
    this.clearTimers();
    this.detachSocket();
    this.token = null;
    this.account = null;
    this.balance = null;
    this.balanceError = null;
    this.scopes = [];
    this.error = null;
    this.connectedAt = null;
    this.lastMessageAt = null;
    this.attempts = 0;
    this.state = "disconnected";
    this.settle({ ok: false, error: "The Deriv connection was closed." });
    this.notify();
  }
}

/** One-shot token verification used by tests and simple integrations. */
export async function validateDerivToken(token, options = {}) {
  const connection = new DerivConnection({ reconnectDelays: [], ...options });
  try {
    return await connection.connect(token);
  } finally {
    connection.disconnect();
  }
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
      error: "Use 4-32 letters, numbers or dashes for the account reference.",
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
