/**
 * Broker sessions.
 *
 * Deriv: a Personal Access Token (PAT) is used against the documented REST
 * account endpoint, then a short-lived OTP-authenticated WebSocket session is
 * opened for the selected account. The PAT stays in this worker's memory only.
 * The session subscribes to the account balance and never sends a trade,
 * transfer, withdrawal, position or statement instruction.
 *
 * Exness: no verified public retail API is assumed. The account reference is
 * validated locally and marked unverified. No network request is made.
 *
 * Official references used for this implementation (checked 2026-12-05):
 * - https://developers.deriv.com/llms/authentication.md
 * - https://developers.deriv.com/llms/get-accounts.md
 * - https://developers.deriv.com/llms/websocket.md
 * - https://developers.deriv.com/llms/balance.md
 */

export const DERIV_REST_BASE_URL = "https://api.derivws.com";
export const DERIV_ACCOUNTS_PATH = "/trading/v1/options/accounts";
export const DERIV_OTP_PATH = (accountId) =>
  `/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`;
export const DERIV_TIMEOUT_MS = 12_000;
export const DERIV_BALANCE_TIMEOUT_MS = 8_000;
export const DERIV_RECONNECT_DELAYS_MS = [1_000, 3_000, 8_000];
export const DERIV_MAX_TOKEN_LENGTH = 128;
export const DERIV_MAX_APP_ID_LENGTH = 32;
const MAX_RESPONSE_BYTES = 256_000;
const DERIV_WS_HOST = "api.derivws.com";
const DERIV_WS_PATHS = new Set([
  "/trading/v1/options/ws/real",
  "/trading/v1/options/ws/demo",
]);

function cleanString(value, max = 80) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function redactSecrets(value, token) {
  let text = typeof value === "string" ? value.trim() : "";
  if (!text) return "";
  if (token) text = text.split(token).join("[redacted]");
  text = text.replace(/([?&]otp=)[^&\s]+/gi, "$1[redacted]");
  return text.slice(0, 240);
}

function providerMessage(payload, fallback, token = "") {
  const firstError = Array.isArray(payload?.errors) ? payload.errors[0] : null;
  const providerText =
    (typeof firstError?.message === "string" && firstError.message) ||
    (typeof payload?.error === "string" && payload.error) ||
    (typeof payload?.error?.message === "string" && payload.error.message) ||
    "";
  return redactSecrets(providerText, token) || fallback;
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

function normalizeAppId(appId) {
  const raw = typeof appId === "string" ? appId.trim() : "";
  if (!raw) {
    return {
      ok: false,
      error:
        "Enter the Deriv App ID from the registered app that authorizes this token.",
    };
  }
  if (
    raw.length > DERIV_MAX_APP_ID_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(raw)
  ) {
    return {
      ok: false,
      error: "Use the Deriv App ID without spaces (letters, numbers, dashes or underscores).",
    };
  }
  return { ok: true, appId: raw };
}

class DerivRequestError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "DerivRequestError";
    this.status = options.status ?? 0;
    this.auth =
      options.auth ?? (this.status === 401 || this.status === 403);
    this.keepToken = options.keepToken ?? !this.auth;
  }
}

function parseAccountRecord(item, now) {
  if (typeof item !== "object" || item === null || Array.isArray(item)) {
    return null;
  }
  const accountId = cleanString(item.account_id, 40);
  const currency = cleanString(item.currency, 12);
  const status =
    item.status === "active" || item.status === "inactive"
      ? item.status
      : null;
  const accountType =
    item.account_type === "demo" || item.account_type === "real"
      ? item.account_type
      : null;
  const rawBalance =
    typeof item.balance === "string" ? item.balance.trim() : item.balance;
  const amount =
    typeof rawBalance === "string" && /^\d+(\.\d+)?$/.test(rawBalance)
      ? Number(rawBalance)
      : rawBalance;

  if (
    !/^[A-Za-z0-9_-]{1,40}$/.test(accountId) ||
    !/^[A-Za-z0-9]{2,20}$/.test(currency) ||
    !status ||
    !accountType ||
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    amount < 0
  ) {
    return null;
  }

  return {
    account: {
      broker: "deriv",
      accountId,
      currency,
      accountType,
      mode: "api-verified",
      verified: true,
      verifiedAt: new Date(now).toISOString(),
    },
    amount,
    active: status === "active",
  };
}

function chooseAccount(records) {
  const active = records.filter((record) => record.active);
  if (active.length === 0) return null;

  // Prefer a live (real) account when the token can see both, so the
  // companion links the account the user is actually trading. Demo is only a
  // fallback when no active live account is available. The session remains
  // read-only in either case.
  const live = active.filter(
    (record) => record.account.accountType === "real",
  );
  const pool = live.length > 0 ? live : active;
  pool.sort((left, right) =>
    left.account.accountId.localeCompare(right.account.accountId),
  );
  return pool[0] ?? null;
}

function parseOtpUrl(rawUrl, account) {
  if (
    typeof rawUrl !== "string" ||
    !rawUrl ||
    rawUrl.length > 2_048
  ) {
    throw new DerivRequestError(
      "Deriv did not return a usable WebSocket URL for this account.",
      { keepToken: true },
    );
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new DerivRequestError(
      "Deriv returned an invalid WebSocket URL.",
      { keepToken: true },
    );
  }

  const expectedPath = `/trading/v1/options/ws/${account.accountType}`;
  if (
    parsed.protocol !== "wss:" ||
    parsed.hostname !== DERIV_WS_HOST ||
    (parsed.port && parsed.port !== "443") ||
    parsed.pathname !== expectedPath ||
    !DERIV_WS_PATHS.has(parsed.pathname) ||
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    !parsed.searchParams.get("otp")
  ) {
    throw new DerivRequestError(
      "Deriv returned an unexpected WebSocket URL.",
      { keepToken: true },
    );
  }

  return parsed.toString();
}

/**
 * Stateful Deriv read-only session.
 *
 * The class owns exactly one socket at a time. `getStatus()` returns a
 * serialisable snapshot that never contains the PAT or the OTP WebSocket URL.
 */
export class DerivConnection {
  constructor(options = {}) {
    this.WebSocketImpl = options.WebSocketImpl ?? globalThis.WebSocket;
    this.fetchImpl =
      options.fetchImpl ??
      (typeof globalThis.fetch === "function"
        ? globalThis.fetch.bind(globalThis)
        : null);
    this.restBaseUrl = options.restBaseUrl ?? DERIV_REST_BASE_URL;
    this.appId = options.appId ?? "";
    this.timeoutMs = options.timeoutMs ?? DERIV_TIMEOUT_MS;
    this.balanceTimeoutMs =
      options.balanceTimeoutMs ?? DERIV_BALANCE_TIMEOUT_MS;
    this.reconnectDelays =
      options.reconnectDelays ?? DERIV_RECONNECT_DELAYS_MS;
    this.onState =
      typeof options.onState === "function" ? options.onState : () => {};
    this.now = options.now ?? (() => Date.now());

    this.state = "disconnected";
    this.account = null;
    this.balance = null;
    this.balanceError = null;
    this.error = null;
    this.connectedAt = null;
    this.lastMessageAt = null;
    this.attempts = 0;
    this.token = null;
    this.socket = null;
    this.manualClose = false;
    this.openTimer = null;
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
      authMode: "pat-otp",
      account: this.account ? { ...this.account } : null,
      balance: this.balance ? { ...this.balance } : null,
      balanceError: this.balanceError,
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
    if (this.openTimer) clearTimeout(this.openTimer);
    if (this.balanceTimer) clearTimeout(this.balanceTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.openTimer = null;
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

  fail(message, options = {}) {
    const keepToken = options.keepToken ?? false;
    const safeMessage = redactSecrets(message, this.token) || "The Deriv session could not be established.";
    this.clearTimers();
    this.state = "error";
    this.error = safeMessage;
    if (!keepToken) this.token = null;
    this.manualClose = true;
    this.detachSocket();
    this.settle({ ok: false, error: safeMessage });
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

  async requestJson(path, token, method = "GET") {
    if (typeof this.fetchImpl !== "function") {
      throw new DerivRequestError(
        "This browser did not provide a fetch implementation.",
        { keepToken: true },
      );
    }
    if (!this.appId) {
      throw new DerivRequestError(
        "The Deriv App ID is missing. Link again with the App ID from your registered Deriv app.",
        { keepToken: true },
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response;
    try {
      const headers = {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "Deriv-App-ID": this.appId,
      };
      if (method !== "GET") {
        headers["Content-Type"] = "application/json";
      }
      response = await this.fetchImpl(`${this.restBaseUrl}${path}`, {
        method,
        cache: "no-store",
        credentials: "omit",
        headers,
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) {
        throw new DerivRequestError(
          "Deriv did not answer in time. Check the connection and try again.",
          { keepToken: true },
        );
      }
      throw new DerivRequestError(
        "Deriv could not be reached. Check the connection and try again.",
        { keepToken: true },
      );
    } finally {
      clearTimeout(timer);
    }

    const declared = Number(response.headers?.get?.("content-length") ?? NaN);
    if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
      throw new DerivRequestError("Deriv returned an unexpectedly large response.", {
        keepToken: true,
      });
    }

    let text;
    try {
      text = await response.text();
    } catch {
      throw new DerivRequestError("Deriv returned an unreadable response.", {
        keepToken: true,
      });
    }
    if (text.length > MAX_RESPONSE_BYTES) {
      throw new DerivRequestError("Deriv returned an unexpectedly large response.", {
        keepToken: true,
      });
    }

    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      if (response.ok) {
        throw new DerivRequestError("Deriv returned unreadable JSON.", {
          keepToken: true,
        });
      }
    }

    if (!response.ok) {
      throw new DerivRequestError(
        providerMessage(
          payload,
          `Deriv returned HTTP ${response.status}.`,
          token,
        ),
        { status: response.status },
      );
    }

    if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
      throw new DerivRequestError(
        providerMessage(payload, "Deriv rejected the request.", token),
        { keepToken: true },
      );
    }

    return payload;
  }

  async fetchAccounts(token, expectedAccountId = null) {
    const payload = await this.requestJson(DERIV_ACCOUNTS_PATH, token);
    if (!Array.isArray(payload?.data)) {
      throw new DerivRequestError(
        "Deriv returned an unexpected account list. Try again.",
        { keepToken: true },
      );
    }

    const records = payload.data
      .map((item) => parseAccountRecord(item, this.now()))
      .filter(Boolean);
    const candidates = expectedAccountId
      ? records.filter(
          (record) => record.account.accountId === expectedAccountId,
        )
      : records;
    const selected = chooseAccount(candidates);
    if (!selected) {
      throw new DerivRequestError(
        expectedAccountId
          ? "The linked Deriv account is no longer active. Disconnect and link again."
          : "No active Deriv Options account was returned for this token.",
        { keepToken: true },
      );
    }
    return selected;
  }

  async fetchOtp(token, account) {
    const payload = await this.requestJson(
      DERIV_OTP_PATH(account.accountId),
      token,
      "POST",
    );
    return parseOtpUrl(payload?.data?.url, account);
  }

  async beginSession(token, expectedAccountId = null) {
    try {
      const selected = await this.fetchAccounts(token, expectedAccountId);
      if (this.token !== token || this.manualClose) return;

      this.account = selected.account;
      this.balance = {
        amount: selected.amount,
        currency: selected.account.currency,
        updatedAt: new Date(this.now()).toISOString(),
      };
      this.notify();

      const url = await this.fetchOtp(token, selected.account);
      if (this.token !== token || this.manualClose) return;
      this.openSocket(url);
    } catch (error) {
      if (this.token !== token || this.manualClose) return;
      const message =
        error instanceof Error && error.message
          ? error.message
          : "The Deriv session could not be established.";
      const keepToken =
        error instanceof DerivRequestError ? error.keepToken : false;
      this.fail(message, { keepToken });
    }
  }

  openSocket(url) {
    const Socket = this.WebSocketImpl;
    if (typeof Socket !== "function") {
      this.fail("This browser did not provide a WebSocket implementation.", {
        keepToken: true,
      });
      return;
    }

    this.detachSocket();
    this.manualClose = false;
    this.state = this.state === "reconnecting" ? "reconnecting" : "connecting";
    this.error = null;
    this.notify();

    let socket;
    try {
      socket = new Socket(url);
    } catch {
      this.fail("Could not open the Deriv WebSocket endpoint.", {
        keepToken: true,
      });
      return;
    }
    this.socket = socket;

    if (this.openTimer) clearTimeout(this.openTimer);
    this.openTimer = setTimeout(() => {
      this.openTimer = null;
      if (this.socket !== socket) return;
      if (this.state !== "connecting" && this.state !== "reconnecting") return;
      this.fail(
        "Deriv did not open the WebSocket in time. Check the connection and try again.",
        { keepToken: true },
      );
    }, this.timeoutMs);

    socket.onopen = () => {
      if (this.socket !== socket || this.manualClose) return;
      if (this.openTimer) clearTimeout(this.openTimer);
      this.openTimer = null;
      this.state = "connected";
      this.connectedAt = new Date(this.now()).toISOString();
      this.attempts = 0;
      this.error = null;
      this.manualClose = false;
      this.settle({ ok: true, account: this.account });
      this.notify();
      this.requestBalance();
    };

    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      this.handleMessage(event);
    };
    socket.onerror = () => {
      if (this.socket !== socket) return;
      if (this.state === "connecting" || this.state === "reconnecting") {
        this.handleClose();
      }
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.handleClose();
    };
  }

  requestBalance() {
    if (this.state !== "connected") return;
    this.balanceError = null;

    this.reqId += 1;
    if (!this.send({ balance: 1, subscribe: 1, req_id: this.reqId })) {
      this.balanceError = "The balance subscription could not be sent.";
      this.notify();
      return;
    }

    if (this.balanceTimer) clearTimeout(this.balanceTimer);
    this.balanceTimer = setTimeout(() => {
      this.balanceTimer = null;
      if (this.state !== "connected") return;
      this.balanceError = this.balance
        ? "Live balance updates did not start; the account-list balance is shown."
        : "Deriv did not return the balance before the timeout.";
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
        this.fail("Deriv returned an unreadable response.", {
          keepToken: true,
        });
      }
      return;
    }

    if (payload?.error) {
      const message = providerMessage(
        payload,
        "Deriv rejected the request.",
        this.token,
      );

      if (this.state === "connecting" || this.state === "reconnecting") {
        this.fail(message, { keepToken: true });
        return;
      }

      this.balanceError = message;
      if (this.balanceTimer) clearTimeout(this.balanceTimer);
      this.balanceTimer = null;
      this.notify();
      return;
    }

    if (payload?.msg_type === "balance" && payload.balance) {
      const amount = Number(payload.balance.balance);
      if (!Number.isFinite(amount) || amount < 0) return;
      const reportedAccount = cleanString(payload.balance.loginid, 40);
      if (
        this.account &&
        reportedAccount !== this.account.accountId
      ) {
        this.balanceError =
          "Deriv returned a balance for a different account; it was not displayed.";
        this.notify();
        return;
      }
      if (this.balanceTimer) clearTimeout(this.balanceTimer);
      this.balanceTimer = null;
      this.balance = {
        amount,
        currency:
          cleanString(payload.balance.currency, 12) ||
          this.account?.currency ||
          null,
        updatedAt: new Date(this.now()).toISOString(),
      };
      this.balanceError = null;
      this.notify();
    }
  }

  scheduleReconnect() {
    if (this.manualClose || this.reconnectTimer) return;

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
      if (this.manualClose || !this.token) return;
      this.beginSession(this.token, this.account?.accountId ?? null);
    }, delay);
  }

  handleClose() {
    if (this.manualClose) {
      this.state = "disconnected";
      this.notify();
      return;
    }

    if (
      this.state === "connected" ||
      this.state === "connecting" ||
      this.state === "reconnecting"
    ) {
      this.scheduleReconnect();
    }
  }

  /**
   * Link a PAT and App ID. Resolves `{ ok, account }` or `{ ok: false, error }`.
   * Reconnects after this promise resolves are reported through `onState`.
   */
  connect(token, options = {}) {
    const normalizedToken = normalizeToken(token);
    if (!normalizedToken.ok) return Promise.resolve(normalizedToken);

    const normalizedAppId = normalizeAppId(options.appId ?? this.appId);
    if (!normalizedAppId.ok) return Promise.resolve(normalizedAppId);
    const expectedAccountId = options.expectedAccountId ?? null;

    this.clearTimers();
    this.manualClose = true;
    this.detachSocket();
    this.manualClose = false;
    this.appId = normalizedAppId.appId;
    this.token = normalizedToken.token;
    this.attempts = 0;
    this.account = null;
    this.balance = null;
    this.balanceError = null;
    this.error = null;
    this.connectedAt = null;
    this.lastMessageAt = null;
    this.reqId = 0;
    this.state = "connecting";

    if (this.connectResult) {
      this.settle({
        ok: false,
        error: "A new connection replaced the pending request.",
      });
    }

    return new Promise((resolve) => {
      this.connectResult = resolve;
      this.notify();
      this.beginSession(normalizedToken.token, expectedAccountId);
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
    return this.connect(this.token, {
      appId: this.appId,
      expectedAccountId: this.account?.accountId ?? null,
    });
  }

  disconnect() {
    this.manualClose = true;
    this.clearTimers();
    this.detachSocket();
    this.token = null;
    this.account = null;
    this.balance = null;
    this.balanceError = null;
    this.error = null;
    this.connectedAt = null;
    this.lastMessageAt = null;
    this.attempts = 0;
    this.reqId = 0;
    this.state = "disconnected";
    this.settle({ ok: false, error: "The Deriv connection was closed." });
    this.notify();
  }
}

/** One-shot token verification used by tests and simple integrations. */
export async function validateDerivToken(token, options = {}) {
  const connection = new DerivConnection({ reconnectDelays: [], ...options });
  try {
    return await connection.connect(token, { appId: options.appId });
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
