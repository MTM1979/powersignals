// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DERIV_ACCOUNTS_PATH,
  DERIV_OTP_PATH,
  DERIV_REST_BASE_URL,
  DerivConnection,
  validateDerivToken,
  validateExnessReference,
} from "../../extension/lib/brokers.js";

const TOKEN = "deriv-test-token-123456";
const APP_ID = "987654";
const OTP = "one-time-otp";
const OTP_URL = `wss://api.derivws.com/trading/v1/options/ws/demo?otp=${OTP}`;

function jsonResponse(body, { status = 200 } = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        if (name.toLowerCase() === "content-length") return String(text.length);
        return null;
      },
    },
    async text() {
      return text;
    },
  };
}

function account(overrides = {}) {
  return {
    account_id: "CR9001",
    balance: 250.5,
    currency: "USD",
    group: "row",
    status: "active",
    account_type: "demo",
    ...overrides,
  };
}

function restStub({
  accounts = [account()],
  accountsResponse,
  otpUrls = [OTP_URL],
  otpResponse,
} = {}) {
  const calls = [];
  let otpIndex = 0;

  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith(DERIV_ACCOUNTS_PATH)) {
      return accountsResponse ?? jsonResponse({ data: accounts });
    }
    if (url.includes("/otp")) {
      if (otpResponse) return otpResponse;
      const next = otpUrls[Math.min(otpIndex, otpUrls.length - 1)];
      otpIndex += 1;
      return jsonResponse({ data: { url: next } });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  return { calls, fetchImpl };
}

function socketStub({
  balanceFor = () => ({
    loginid: "CR9001",
    balance: 275.25,
    currency: "USD",
  }),
  respondToBalance = true,
  open = true,
} = {}) {
  const instances = [];

  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.sent = [];
      this.closed = false;
      instances.push(this);
      if (open) queueMicrotask(() => this.onopen?.());
    }

    send(payload) {
      const message = JSON.parse(payload);
      this.sent.push(message);
      if (message.balance && respondToBalance) {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              msg_type: "balance",
              balance: balanceFor(this),
            }),
          });
        });
      }
    }

    close() {
      this.closed = true;
    }
  }

  return { FakeSocket, instances };
}

function connectionFor(rest, socket, options = {}) {
  return new DerivConnection({
    fetchImpl: rest.fetchImpl,
    WebSocketImpl: socket.FakeSocket,
    timeoutMs: 200,
    balanceTimeoutMs: 200,
    reconnectDelays: [],
    ...options,
  });
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Deriv PAT and OTP session", () => {
  it("links a PAT with its App ID and opens the documented OTP socket", async () => {
    const rest = restStub();
    const socket = socketStub();
    const connection = connectionFor(rest, socket);

    const result = await connection.connect(TOKEN, { appId: APP_ID });
    await tick();

    expect(result.ok).toBe(true);
    expect(result.account).toMatchObject({
      broker: "deriv",
      accountId: "CR9001",
      currency: "USD",
      accountType: "demo",
      mode: "api-verified",
      verified: true,
    });
    expect(result.account).not.toHaveProperty("token");
    expect(JSON.stringify(result)).not.toContain(TOKEN);

    const status = connection.getStatus();
    expect(status).toMatchObject({
      state: "connected",
      authMode: "pat-otp",
      readOnly: true,
      tradingEnabled: false,
      account: { accountId: "CR9001", accountType: "demo" },
      balance: { amount: 275.25, currency: "USD" },
      canRetry: true,
    });
    expect(JSON.stringify(status)).not.toContain(TOKEN);
    expect(JSON.stringify(status)).not.toContain(OTP);

    expect(rest.calls).toHaveLength(2);
    const [accountsCall, otpCall] = rest.calls;
    expect(accountsCall.url).toBe(
      `${DERIV_REST_BASE_URL}${DERIV_ACCOUNTS_PATH}`,
    );
    expect(accountsCall.options).toMatchObject({
      method: "GET",
      cache: "no-store",
      credentials: "omit",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${TOKEN}`,
        "Deriv-App-ID": APP_ID,
      },
    });
    expect(otpCall.url).toBe(
      `${DERIV_REST_BASE_URL}${DERIV_OTP_PATH("CR9001")}`,
    );
    expect(otpCall.options).toMatchObject({
      method: "POST",
      cache: "no-store",
      credentials: "omit",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Deriv-App-ID": APP_ID,
        "Content-Type": "application/json",
      },
    });

    expect(socket.instances).toHaveLength(1);
    expect(socket.instances[0].url).toBe(OTP_URL);
    expect(socket.instances[0].sent).toEqual([
      { balance: 1, subscribe: 1, req_id: 1 },
    ]);

    connection.disconnect();
    expect(socket.instances[0].closed).toBe(true);
    expect(connection.getStatus()).toMatchObject({
      state: "disconnected",
      account: null,
      balance: null,
      canRetry: false,
    });
  });

  it("selects an active live account ahead of demo accounts", async () => {
    const accounts = [
      account({ account_id: "CR-Z-REAL", account_type: "real" }),
      account({ account_id: "CR-INACTIVE", status: "inactive" }),
      account({ account_id: "CR-Z-DEMO", account_type: "demo" }),
      account({ account_id: "CR-A-DEMO", account_type: "demo" }),
      account({ account_id: "CR-A-REAL", account_type: "real" }),
      account({ account_id: "CR-BAD", balance: "not-a-number" }),
    ];
    const rest = restStub({
      accounts,
      otpUrls: [OTP_URL.replace("/ws/demo", "/ws/real")],
    });
    const socket = socketStub({
      balanceFor: () => ({ loginid: "CR-A-REAL", balance: 1000, currency: "USD" }),
    });
    const connection = connectionFor(rest, socket);

    const result = await connection.connect(TOKEN, { appId: APP_ID });

    expect(result.ok).toBe(true);
    expect(result.account.accountId).toBe("CR-A-REAL");
    expect(result.account.accountType).toBe("real");
    expect(rest.calls[1].url).toContain("/CR-A-REAL/otp");
    expect(socket.instances[0].url).toContain("/ws/real?otp=");

    connection.disconnect();
  });

  it("falls back to a demo account deterministically when no live account exists", async () => {
    const accounts = [
      account({ account_id: "CR-INACTIVE", status: "inactive" }),
      account({ account_id: "CR-Z-DEMO", account_type: "demo" }),
      account({ account_id: "CR-A-DEMO", account_type: "demo" }),
    ];
    const rest = restStub({ accounts });
    const socket = socketStub({
      balanceFor: () => ({ loginid: "CR-A-DEMO", balance: 10, currency: "USD" }),
    });
    const connection = connectionFor(rest, socket);

    const result = await connection.connect(TOKEN, { appId: APP_ID });

    expect(result.ok).toBe(true);
    expect(result.account.accountId).toBe("CR-A-DEMO");
    expect(result.account.accountType).toBe("demo");
    expect(rest.calls[1].url).toContain("/CR-A-DEMO/otp");
    expect(socket.instances[0].url).toContain("/ws/demo?otp=");

    connection.disconnect();
  });

  it("accepts a decimal-string account balance but rejects other amounts", async () => {
    const rest = restStub({
      accounts: [
        account({ account_id: "CR-STRING", balance: "42.50" }),
        account({ account_id: "CR-NEGATIVE", balance: -1 }),
        account({ account_id: "CR-HEX", balance: "0x10" }),
        account({ account_id: "CR-EMPTY", balance: " " }),
      ],
    });
    const socket = socketStub({
      balanceFor: () => ({ loginid: "CR-STRING", balance: 42.5, currency: "USD" }),
    });
    const connection = connectionFor(rest, socket);

    const result = await connection.connect(TOKEN, { appId: APP_ID });

    expect(result.ok).toBe(true);
    expect(result.account.accountId).toBe("CR-STRING");
    expect(connection.getStatus().balance.amount).toBe(42.5);

    connection.disconnect();
  });

  it("drops the PAT when Deriv rejects it", async () => {
    const rest = restStub({
      accountsResponse: jsonResponse(
        { errors: [{ message: "Invalid token" }] },
        { status: 401 },
      ),
    });
    const socket = socketStub();
    const connection = connectionFor(rest, socket);

    const result = await connection.connect(TOKEN, { appId: APP_ID });

    expect(result).toEqual({ ok: false, error: "Invalid token" });
    expect(rest.calls).toHaveLength(1);
    expect(socket.instances).toHaveLength(0);
    expect(connection.getStatus()).toMatchObject({
      state: "error",
      canRetry: false,
    });

    const retry = await connection.retry();
    expect(retry.ok).toBe(false);
    expect(retry.error).toMatch(/requires the API token/i);
  });

  it("rejects malformed account payloads without opening a socket", async () => {
    const responses = [
      jsonResponse({ data: "not-a-list" }),
      jsonResponse({ data: [] }),
      jsonResponse({ data: [account({ status: "inactive" })] }),
    ];

    for (const accountsResponse of responses) {
      const rest = restStub({ accountsResponse });
      const socket = socketStub();
      const connection = connectionFor(rest, socket);

      const result = await connection.connect(TOKEN, { appId: APP_ID });

      expect(result.ok).toBe(false);
      expect(socket.instances).toHaveLength(0);
      expect(connection.getStatus().canRetry).toBe(true);
      connection.disconnect();
    }
  });

  it("rejects an OTP URL outside the documented host and path", async () => {
    const badUrls = [
      "https://api.derivws.com/trading/v1/options/ws/demo?otp=x",
      "wss://evil.example/trading/v1/options/ws/demo?otp=x",
      "wss://api.derivws.com/trading/v1/options/ws/public?otp=x",
      "wss://api.derivws.com/trading/v1/options/ws/real?otp=x",
      "wss://api.derivws.com/trading/v1/options/ws/demo",
      "wss://user:pass@api.derivws.com/trading/v1/options/ws/demo?otp=x",
    ];

    for (const badUrl of badUrls) {
      const rest = restStub({ otpUrls: [badUrl] });
      const socket = socketStub();
      const connection = connectionFor(rest, socket);

      const result = await connection.connect(TOKEN, { appId: APP_ID });

      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/WebSocket URL/i);
      expect(socket.instances).toHaveLength(0);
      expect(connection.getStatus().canRetry).toBe(true);
      connection.disconnect();
    }
  });

  it("drops the PAT when OTP issuance is forbidden", async () => {
    const rest = restStub({
      otpResponse: jsonResponse(
        { errors: [{ message: "Insufficient scopes" }] },
        { status: 403 },
      ),
    });
    const socket = socketStub();
    const connection = connectionFor(rest, socket);

    const result = await connection.connect(TOKEN, { appId: APP_ID });

    expect(result).toEqual({ ok: false, error: "Insufficient scopes" });
    expect(socket.instances).toHaveLength(0);
    expect(connection.getStatus().canRetry).toBe(false);
  });

  it("redacts the PAT and OTP value from provider errors", async () => {
    const rest = restStub({
      accountsResponse: jsonResponse(
        {
          errors: [
            {
              message: `Rejected ${TOKEN} for wss://api.derivws.com/trading/v1/options/ws/demo?otp=${OTP}`,
            },
          ],
        },
        { status: 401 },
      ),
    });
    const socket = socketStub();
    const connection = connectionFor(rest, socket);

    const result = await connection.connect(TOKEN, { appId: APP_ID });

    expect(result.ok).toBe(false);
    expect(result.error).not.toContain(TOKEN);
    expect(result.error).not.toContain(OTP);
    expect(result.error).toContain("[redacted]");
  });

  it("keeps the session and account-list balance when the subscription fails", async () => {
    const rest = restStub();
    const socket = socketStub({ respondToBalance: false });
    const connection = connectionFor(rest, socket);

    const result = await connection.connect(TOKEN, { appId: APP_ID });
    expect(result.ok).toBe(true);

    socket.instances[0].onmessage?.({
      data: JSON.stringify({
        error: { message: "Balance unavailable" },
        msg_type: "balance",
      }),
    });

    const status = connection.getStatus();
    expect(status.state).toBe("connected");
    expect(status.balance).toMatchObject({
      amount: 250.5,
      currency: "USD",
    });
    expect(status.balanceError).toBe("Balance unavailable");

    connection.disconnect();
  });

  it("refuses a balance for a different account", async () => {
    const rest = restStub();
    const socket = socketStub({
      balanceFor: () => ({
        loginid: "CR-OTHER",
        balance: 999,
        currency: "USD",
      }),
    });
    const connection = connectionFor(rest, socket);

    await connection.connect(TOKEN, { appId: APP_ID });
    await tick();

    const status = connection.getStatus();
    expect(status.balance.amount).toBe(250.5);
    expect(status.balanceError).toMatch(/different account/i);

    connection.disconnect();
  });

  it("reconnects with a fresh account lookup and OTP URL", async () => {
    const rest = restStub({
      otpUrls: [
        "wss://api.derivws.com/trading/v1/options/ws/demo?otp=first",
        "wss://api.derivws.com/trading/v1/options/ws/demo?otp=second",
      ],
    });
    const socket = socketStub();
    const connection = connectionFor(rest, socket, { reconnectDelays: [5] });

    await connection.connect(TOKEN, { appId: APP_ID });
    await tick();
    expect(socket.instances[0].url).toContain("otp=first");

    socket.instances[0].onclose?.();
    expect(connection.getStatus().state).toBe("reconnecting");

    await tick(20);

    expect(rest.calls).toHaveLength(4);
    expect(rest.calls[2].url).toBe(
      `${DERIV_REST_BASE_URL}${DERIV_ACCOUNTS_PATH}`,
    );
    expect(rest.calls[3].url).toContain("/CR9001/otp");
    expect(socket.instances).toHaveLength(2);
    expect(socket.instances[1].url).toContain("otp=second");
    expect(socket.instances[1].sent[0]).toMatchObject({
      balance: 1,
      subscribe: 1,
    });
    expect(connection.getStatus()).toMatchObject({
      state: "connected",
      attempts: 0,
      account: { accountId: "CR9001" },
    });

    connection.disconnect();
  });

  it("does not switch accounts during an automatic reconnect", async () => {
    const accounts = [account()];
    const rest = restStub({ accounts });
    const socket = socketStub();
    const connection = connectionFor(rest, socket, { reconnectDelays: [1] });

    await connection.connect(TOKEN, { appId: APP_ID });
    await tick();

    accounts.length = 0;
    accounts.push(account({ account_id: "CR-NEW", account_type: "demo" }));

    socket.instances[0].onclose?.();
    await tick(10);

    const status = connection.getStatus();
    expect(status.state).toBe("error");
    expect(status.error).toMatch(/no longer active/i);
    expect(status.canRetry).toBe(true);
    expect(socket.instances).toHaveLength(1);

    connection.disconnect();
  });

  it("keeps the PAT for a manual retry after the reconnect limit", async () => {
    const rest = restStub({
      otpUrls: [
        "wss://api.derivws.com/trading/v1/options/ws/demo?otp=first",
        "wss://api.derivws.com/trading/v1/options/ws/demo?otp=second",
      ],
    });
    const socket = socketStub();
    const connection = connectionFor(rest, socket, { reconnectDelays: [] });

    await connection.connect(TOKEN, { appId: APP_ID });
    await tick();

    socket.instances[0].onclose?.();

    const exhausted = connection.getStatus();
    expect(exhausted.state).toBe("error");
    expect(exhausted.canRetry).toBe(true);
    expect(exhausted.error).toMatch(/retry limit/i);

    const retry = await connection.retry();
    await tick();

    expect(retry.ok).toBe(true);
    expect(socket.instances).toHaveLength(2);
    expect(socket.instances[1].url).toContain("otp=second");
    expect(connection.getStatus().state).toBe("connected");

    connection.disconnect();
  });

  it("drops the PAT and socket on disconnect", async () => {
    const rest = restStub();
    const socket = socketStub();
    const connection = connectionFor(rest, socket);

    await connection.connect(TOKEN, { appId: APP_ID });
    await tick();

    connection.disconnect();

    expect(socket.instances[0].closed).toBe(true);
    expect(connection.getStatus()).toMatchObject({
      state: "disconnected",
      account: null,
      balance: null,
      canRetry: false,
    });

    const retry = await connection.retry();
    expect(retry.ok).toBe(false);
    expect(retry.error).toMatch(/requires the API token/i);
  });

  it("rejects a malformed PAT or App ID before any request", async () => {
    const rest = restStub();
    const socket = socketStub();
    const connection = connectionFor(rest, socket);
    const cases = [
      ["abc", APP_ID],
      ["deriv token with spaces", APP_ID],
      [undefined, APP_ID],
      [TOKEN, ""],
      [TOKEN, "app id with spaces"],
      [TOKEN, "x".repeat(33)],
    ];

    for (const [token, appId] of cases) {
      const result = await connection.connect(token, { appId });
      expect(result.ok).toBe(false);
    }

    expect(rest.calls).toHaveLength(0);
    expect(socket.instances).toHaveLength(0);
    connection.disconnect();
  });

  it("reports missing fetch and WebSocket implementations", async () => {
    const rest = restStub();
    const socket = socketStub();

    const noFetch = new DerivConnection({
      fetchImpl: 42,
      WebSocketImpl: socket.FakeSocket,
    });
    const fetchResult = await noFetch.connect(TOKEN, { appId: APP_ID });
    expect(fetchResult.ok).toBe(false);
    expect(fetchResult.error).toMatch(/fetch implementation/i);
    noFetch.disconnect();

    const noSocket = new DerivConnection({
      fetchImpl: rest.fetchImpl,
      WebSocketImpl: 42,
      timeoutMs: 200,
    });
    const socketResult = await noSocket.connect(TOKEN, { appId: APP_ID });
    expect(socketResult.ok).toBe(false);
    expect(socketResult.error).toMatch(/WebSocket implementation/i);
    expect(noSocket.getStatus().canRetry).toBe(true);
    noSocket.disconnect();
  });

  it("times out a REST request and a stalled socket open", async () => {
    const socket = socketStub();
    const fetchImpl = (url, options) =>
      new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      });
    const timedRest = new DerivConnection({
      fetchImpl,
      WebSocketImpl: socket.FakeSocket,
      timeoutMs: 20,
    });
    const restResult = await timedRest.connect(TOKEN, { appId: APP_ID });
    expect(restResult.ok).toBe(false);
    expect(restResult.error).toMatch(/did not answer in time/i);
    expect(timedRest.getStatus().canRetry).toBe(true);
    timedRest.disconnect();

    const rest = restStub();
    const stalled = socketStub({ open: false });
    const timedSocket = connectionFor(rest, stalled, { timeoutMs: 20 });
    const socketResult = await timedSocket.connect(TOKEN, { appId: APP_ID });
    expect(socketResult.ok).toBe(false);
    expect(socketResult.error).toMatch(/did not open the WebSocket in time/i);
    expect(stalled.instances[0].closed).toBe(true);
    timedSocket.disconnect();
  });

  it("validateDerivToken returns the account without the PAT", async () => {
    const rest = restStub();
    const socket = socketStub();

    const result = await validateDerivToken(TOKEN, {
      appId: APP_ID,
      fetchImpl: rest.fetchImpl,
      WebSocketImpl: socket.FakeSocket,
      timeoutMs: 200,
      balanceTimeoutMs: 200,
    });

    expect(result.ok).toBe(true);
    expect(result.account.accountId).toBe("CR9001");
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(socket.instances[0].closed).toBe(true);
  });
});

describe("Exness local references", () => {
  it("accepts a local account and server label without claiming verification", () => {
    const result = validateExnessReference(" 12345678 ", "Exness-MT5Real");

    expect(result.ok).toBe(true);
    expect(result.account).toEqual({
      broker: "exness",
      accountId: "12345678",
      server: "Exness-MT5Real",
      mode: "local-reference",
      verified: false,
      verifiedAt: null,
    });
  });

  it("treats the server label as optional", () => {
    const result = validateExnessReference("LOCAL-REF-77");
    expect(result.ok).toBe(true);
    expect(result.account.server).toBeNull();
  });

  it("rejects missing, short or unsupported references", () => {
    expect(validateExnessReference("").ok).toBe(false);
    expect(validateExnessReference("abc").ok).toBe(false);
    expect(validateExnessReference("bad reference!").ok).toBe(false);
    expect(
      validateExnessReference("12345678", "server<script>").ok,
    ).toBe(false);
  });
});
