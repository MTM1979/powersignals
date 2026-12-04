// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DERIV_APP_ID,
  DERIV_WS_URL,
  DerivConnection,
  validateDerivToken,
  validateExnessReference,
} from "../../extension/lib/brokers.js";

const TOKEN = "deriv-test-token-123456";

function fakeSocket({ onAuthorize, response, rawResponse } = {}) {
  const instances = [];

  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.sent = [];
      this.closed = false;
      instances.push(this);
      queueMicrotask(() => this.onopen?.());
    }

    send(payload) {
      this.sent.push(payload);
      if (rawResponse !== undefined) {
        queueMicrotask(() => this.onmessage?.({ data: rawResponse }));
        return;
      }
      onAuthorize?.(this, payload);
    }

    close() {
      this.closed = true;
    }
  }

  return { FakeSocket, instances };
}

function authorizeResponse(authorize) {
  return JSON.stringify({ msg_type: "authorize", authorize });
}

describe("Deriv token verification", () => {
  it("authorizes against the public WebSocket endpoint and returns no token", async () => {
    const { FakeSocket, instances } = fakeSocket({
      onAuthorize: (socket) => {
        queueMicrotask(() => {
          socket.onmessage?.({
            data: authorizeResponse({
              loginid: "CR-TEST-9001",
              currency: "USD",
              account_type: "demo",
              is_virtual: 1,
            }),
          });
        });
      },
    });

    const result = await validateDerivToken(TOKEN, {
      WebSocketImpl: FakeSocket,
      timeoutMs: 500,
    });

    expect(result.ok).toBe(true);
    expect(result.account).toMatchObject({
      broker: "deriv",
      accountId: "CR-TEST-9001",
      currency: "USD",
      accountType: "demo",
      mode: "api-verified",
      verified: true,
    });
    expect(result.account).not.toHaveProperty("token");
    expect(JSON.stringify(result)).not.toContain(TOKEN);

    expect(instances).toHaveLength(1);
    expect(instances[0].url).toBe(DERIV_WS_URL);
    expect(DERIV_APP_ID).toBe("1089");
    expect(JSON.parse(instances[0].sent[0])).toEqual({
      authorize: TOKEN,
      req_id: 1,
    });
    expect(instances[0].closed).toBe(true);
  });

  it("surfaces a Deriv authorization error without echoing the token", async () => {
    const { FakeSocket } = fakeSocket({
      onAuthorize: (socket) => {
        queueMicrotask(() => {
          socket.onmessage?.({
            data: JSON.stringify({ error: { message: "InvalidToken" } }),
          });
        });
      },
    });

    const result = await validateDerivToken(TOKEN, {
      WebSocketImpl: FakeSocket,
      timeoutMs: 500,
    });

    expect(result).toEqual({ ok: false, error: "InvalidToken" });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("rejects unreadable responses", async () => {
    const { FakeSocket } = fakeSocket({ rawResponse: "not-json" });

    const result = await validateDerivToken(TOKEN, {
      WebSocketImpl: FakeSocket,
      timeoutMs: 500,
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/unreadable/i);
  });

  it("times out and closes the socket when Deriv does not answer", async () => {
    const { FakeSocket, instances } = fakeSocket({ onAuthorize: () => {} });

    const result = await validateDerivToken(TOKEN, {
      WebSocketImpl: FakeSocket,
      timeoutMs: 20,
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/did not answer in time/i);
    expect(instances[0].closed).toBe(true);
  });

  it("rejects malformed tokens before opening a socket", async () => {
    const { FakeSocket, instances } = fakeSocket({ onAuthorize: () => {} });

    const short = await validateDerivToken("abc", { WebSocketImpl: FakeSocket });
    const spaced = await validateDerivToken("deriv token with spaces", {
      WebSocketImpl: FakeSocket,
    });
    const missing = await validateDerivToken(undefined, {
      WebSocketImpl: FakeSocket,
    });

    expect(short.ok).toBe(false);
    expect(spaced.ok).toBe(false);
    expect(spaced.error).toMatch(/without spaces/i);
    expect(missing.ok).toBe(false);
    expect(instances).toHaveLength(0);
  });

  it("reports a missing WebSocket implementation", async () => {
    const result = await validateDerivToken(TOKEN, { WebSocketImpl: 42 });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/WebSocket implementation/i);
  });
});

describe("Deriv read-only session", () => {
  function sessionSocket({ scopes = ["read"], balance = null, balanceError } = {}) {
    const instances = [];

    class FakeSocket {
      constructor(url) {
        this.url = url;
        this.sent = [];
        this.closed = false;
        instances.push(this);
        queueMicrotask(() => this.onopen?.());
      }

      send(payload) {
        this.sent.push(JSON.parse(payload));
        const message = JSON.parse(payload);
        queueMicrotask(() => {
          if (message.authorize) {
            this.onmessage?.({
              data: JSON.stringify({
                msg_type: "authorize",
                authorize: {
                  loginid: "CR-SESSION-9001",
                  currency: "USD",
                  account_type: "real",
                  scopes,
                },
              }),
            });
            return;
          }
          if (message.balance) {
            this.onmessage?.({
              data: JSON.stringify(
                balanceError
                  ? { error: { message: balanceError } }
                  : {
                      msg_type: "balance",
                      balance: balance ?? { balance: 250.5, currency: "USD" },
                    },
              ),
            });
          }
        });
      }

      close() {
        this.closed = true;
      }
    }

    return { FakeSocket, instances };
  }

  const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

  it("subscribes to a read-only balance and never exposes the token", async () => {
    const { FakeSocket, instances } = sessionSocket();
    const connection = new DerivConnection({
      WebSocketImpl: FakeSocket,
      timeoutMs: 500,
      reconnectDelays: [],
    });

    const result = await connection.connect(TOKEN);
    await tick();

    expect(result.ok).toBe(true);
    expect(connection.getStatus()).toMatchObject({
      state: "connected",
      readOnly: true,
      tradingEnabled: false,
      scopes: ["read"],
      balance: { amount: 250.5, currency: "USD" },
    });
    expect(JSON.stringify(connection.getStatus())).not.toContain(TOKEN);
    expect(instances[0].sent).toEqual([
      { authorize: TOKEN, req_id: 1 },
      { balance: 1, subscribe: 1, req_id: 2 },
    ]);

    connection.disconnect();
    expect(connection.getStatus()).toMatchObject({
      state: "disconnected",
      balance: null,
      account: null,
    });
    expect(instances[0].closed).toBe(true);
  });

  it("does not request a balance for a token without read or trade scope", async () => {
    const { FakeSocket, instances } = sessionSocket({ scopes: ["payment"] });
    const connection = new DerivConnection({
      WebSocketImpl: FakeSocket,
      timeoutMs: 500,
    });

    await connection.connect(TOKEN);
    await tick();

    const status = connection.getStatus();
    expect(status.state).toBe("connected");
    expect(status.balance).toBeNull();
    expect(status.balanceError).toMatch(/read or trade scope/i);
    expect(instances[0].sent).toHaveLength(1);

    connection.disconnect();
  });

  it("surfaces a balance authorization error without dropping the session", async () => {
    const { FakeSocket } = sessionSocket({
      scopes: ["read"],
      balanceError: "Authorization failed",
    });
    const connection = new DerivConnection({
      WebSocketImpl: FakeSocket,
      timeoutMs: 500,
    });

    await connection.connect(TOKEN);
    await tick();

    const status = connection.getStatus();
    expect(status.state).toBe("connected");
    expect(status.balance).toBeNull();
    expect(status.balanceError).toBe("Authorization failed");

    connection.disconnect();
  });

  it("reconnects a bounded number of times after an unexpected close", async () => {
    const { FakeSocket, instances } = sessionSocket();
    const states = [];
    const connection = new DerivConnection({
      WebSocketImpl: FakeSocket,
      timeoutMs: 500,
      reconnectDelays: [5],
      onState: (status) => states.push(status.state),
    });

    await connection.connect(TOKEN);
    await tick();
    expect(instances).toHaveLength(1);

    instances[0].onclose?.();
    expect(connection.getStatus().state).toBe("reconnecting");
    expect(states).toContain("reconnecting");

    await tick(30);
    expect(instances).toHaveLength(2);
    expect(connection.getStatus().state).toBe("connected");
    expect(connection.getStatus().attempts).toBe(0);

    connection.disconnect();
  });

  it("keeps the in-memory token for a manual retry after the retry limit", async () => {
    const instances = [];

    class FlakySocket {
      constructor() {
        this.sent = [];
        this.closed = false;
        instances.push(this);
        queueMicrotask(() => this.onopen?.());
      }

      send(payload) {
        this.sent.push(JSON.parse(payload));
        if (instances.length !== 2) {
          queueMicrotask(() => {
            this.onmessage?.({
              data: authorizeResponse({
                loginid: "CR-RETRY-9001",
                currency: "USD",
                account_type: "demo",
                scopes: [],
              }),
            });
          });
        }
      }

      close() {
        this.closed = true;
      }
    }

    const connection = new DerivConnection({
      WebSocketImpl: FlakySocket,
      timeoutMs: 500,
      reconnectDelays: [1],
    });

    await connection.connect(TOKEN);
    await tick();
    expect(instances).toHaveLength(1);

    // The first reconnect opens a socket but never authorizes; a second close
    // exhausts the single configured retry.
    instances[0].onclose?.();
    await tick(10);
    expect(instances).toHaveLength(2);
    instances[1].onclose?.();

    const exhausted = connection.getStatus();
    expect(exhausted.state).toBe("error");
    expect(exhausted.canRetry).toBe(true);
    expect(exhausted.error).toMatch(/retry limit/i);

    const retry = await connection.retry();
    expect(retry.ok).toBe(true);
    expect(connection.getStatus().state).toBe("connected");

    connection.disconnect();
  });

  it("requires the token again after disconnect and reports a failed retry", async () => {
    const { FakeSocket } = sessionSocket();
    const connection = new DerivConnection({
      WebSocketImpl: FakeSocket,
      timeoutMs: 500,
    });

    await connection.connect(TOKEN);
    await tick();
    connection.disconnect();

    const retry = await connection.retry();
    expect(retry.ok).toBe(false);
    expect(retry.error).toMatch(/requires the API token/i);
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
