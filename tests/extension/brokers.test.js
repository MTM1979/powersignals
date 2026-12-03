// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DERIV_APP_ID,
  DERIV_WS_URL,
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
    expect(JSON.parse(instances[0].sent[0])).toEqual({ authorize: TOKEN });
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
