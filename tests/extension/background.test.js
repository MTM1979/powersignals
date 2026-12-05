// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const PASS = "powersignals-background-test";
const MARKER = "ZX-PLAINTEXT-MARKER-93847";
const KEY = "powersignals.vault.v1";

function jsonResponse(body, status = 200) {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return name.toLowerCase() === "content-length"
          ? String(text.length)
          : null;
      },
    },
    async text() {
      return text;
    },
  };
}

const store = new Map();
const messageListeners = [];
const alarmListeners = [];
let accessLevelRequest = null;
const setAccessLevel = async (options) => {
  accessLevelRequest = options;
};

globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        if (typeof key === "string") return { [key]: store.get(key) };
        return Object.fromEntries(store);
      },
      async set(values) {
        for (const [key, value] of Object.entries(values)) {
          store.set(key, value);
        }
      },
      async remove(key) {
        store.delete(key);
      },
      setAccessLevel,
    },
  },
  runtime: {
    id: "powersignals-test",
    onMessage: {
      addListener(listener) {
        messageListeners.push(listener);
      },
    },
  },
  alarms: {
    create: vi.fn(),
    clear: vi.fn(),
    onAlarm: {
      addListener(listener) {
        alarmListeners.push(listener);
      },
    },
  },
};

await import("../../extension/background.js");

function send(message) {
  return sendFrom(message, {});
}

function sendFrom(message, sender) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Background response timed out.")),
      8_000,
    );
    messageListeners[0](message, sender, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

function storedRecord() {
  return store.get(KEY);
}

async function reset() {
  const result = await send({ type: "RESET_VAULT" });
  expect(result.ok).toBe(true);
}

beforeEach(async () => {
  store.clear();
  await reset();
  chrome.alarms.create.mockClear();
  chrome.alarms.clear.mockClear();
});

describe("extension background", () => {
  it("restricts the vault to trusted extension contexts", () => {
    expect(accessLevelRequest).toEqual({
      accessLevel: "TRUSTED_CONTEXTS",
    });
  });

  it("reports an empty local state before a vault exists", async () => {
    const result = await send({ type: "GET_STATE" });

    expect(result.ok).toBe(true);
    expect(result.state).toMatchObject({
      hasVault: false,
      unlocked: false,
      accounts: { deriv: null, exness: null },
      autoLockMinutes: 30,
    });
  });

  it("creates an encrypted vault, locks it and unlocks it again", async () => {
    const weak = await send({ type: "CREATE_VAULT", passphrase: "short" });
    expect(weak.ok).toBe(false);
    expect(store.size).toBe(0);

    const created = await send({ type: "CREATE_VAULT", passphrase: PASS });
    expect(created.ok).toBe(true);
    expect(created.state).toMatchObject({
      hasVault: true,
      unlocked: true,
      accounts: { deriv: null, exness: null },
    });

    const record = storedRecord();
    expect(record).toBeTruthy();
    expect(JSON.stringify(record)).not.toContain(PASS);
    expect(JSON.stringify(record)).not.toContain(MARKER);
    expect(Object.keys(record).sort()).toEqual([
      "cipher",
      "kdf",
      "updatedAt",
      "version",
    ]);

    const duplicate = await send({ type: "CREATE_VAULT", passphrase: PASS });
    expect(duplicate.ok).toBe(false);

    const locked = await send({ type: "LOCK_VAULT" });
    expect(locked.state.unlocked).toBe(false);
    expect(locked.state.accounts).toEqual({ deriv: null, exness: null });

    const wrong = await send({ type: "UNLOCK_VAULT", passphrase: "wrong-passphrase" });
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toMatch(/incorrect passphrase/i);

    const unlocked = await send({ type: "UNLOCK_VAULT", passphrase: PASS });
    expect(unlocked.ok).toBe(true);
    expect(unlocked.state.unlocked).toBe(true);
  });

  it("stores an Exness reference only as an encrypted, unverified label", async () => {
    await send({ type: "CREATE_VAULT", passphrase: PASS });

    const linked = await send({
      type: "LINK_EXNESS",
      reference: MARKER,
      server: "Exness-MT5Real",
    });

    expect(linked.ok).toBe(true);
    expect(linked.state.accounts.exness).toMatchObject({
      broker: "exness",
      accountId: MARKER,
      server: "Exness-MT5Real",
      mode: "local-reference",
      verified: false,
    });
    expect(linked.state.accounts.exness).not.toHaveProperty("password");
    expect(JSON.stringify(storedRecord())).not.toContain(MARKER);
    expect(JSON.stringify(storedRecord())).not.toContain("Exness-MT5Real");

    const locked = await send({ type: "LOCK_VAULT" });
    const blocked = await send({
      type: "LINK_EXNESS",
      reference: "LOCAL-REF-99",
    });
    expect(locked.ok).toBe(true);
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toMatch(/unlock/i);

    await send({ type: "UNLOCK_VAULT", passphrase: PASS });
    const removed = await send({ type: "REMOVE_ACCOUNT", broker: "exness" });
    expect(removed.ok).toBe(true);
    expect(removed.state.accounts.exness).toBeNull();
  });

  it("opens a read-only Deriv session through PAT and OTP and persists only the account label", async () => {
    await send({ type: "CREATE_VAULT", passphrase: PASS });

    const token = "deriv-background-token-123";
    const appId = "background-app-id";
    const sockets = [];
    const fetchCalls = [];

    class FakeWebSocket {
      constructor(url) {
        this.url = url;
        this.sent = [];
        sockets.push(this);
        queueMicrotask(() => this.onopen?.());
      }

      send(payload) {
        this.sent.push(payload);
        const parsed = JSON.parse(payload);
        if (parsed.balance) {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                msg_type: "balance",
                balance: {
                  loginid: "CR-BACKGROUND-1",
                  balance: 1234.56,
                  currency: "USD",
                },
              }),
            });
          });
        }
      }

      close() {
        this.closed = true;
      }
    }

    const fetchImpl = async (url, options) => {
      fetchCalls.push({ url, options });
      if (url.endsWith("/trading/v1/options/accounts")) {
        return jsonResponse({
          data: [
            {
              account_id: "CR-BACKGROUND-1",
              balance: 1000,
              currency: "USD",
              group: "row",
              status: "active",
              account_type: "demo",
            },
          ],
        });
      }
      if (url.endsWith("/CR-BACKGROUND-1/otp")) {
        return jsonResponse({
          data: {
            url: "wss://api.derivws.com/trading/v1/options/ws/demo?otp=background-otp",
          },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    };

    const originalFetch = globalThis.fetch;
    const originalWebSocket = globalThis.WebSocket;
    globalThis.fetch = fetchImpl;
    globalThis.WebSocket = FakeWebSocket;

    try {
      const linked = await send({ type: "LINK_DERIV", token, appId });

      expect(linked.ok).toBe(true);
      expect(linked.state.accounts.deriv).toMatchObject({
        broker: "deriv",
        accountId: "CR-BACKGROUND-1",
        currency: "USD",
        mode: "api-verified",
        verified: true,
      });
      expect(linked.state.accounts.deriv).not.toHaveProperty("token");
      expect(linked.state.deriv).toMatchObject({
        state: "connected",
        authMode: "pat-otp",
        readOnly: true,
        tradingEnabled: false,
        balance: { amount: 1234.56, currency: "USD" },
      });
      expect(linked.state.deriv).not.toHaveProperty("scopes");
      expect(JSON.stringify(linked)).not.toContain(token);
      expect(JSON.stringify(linked)).not.toContain("background-otp");
      expect(JSON.stringify(linked)).not.toContain(appId);
      expect(JSON.stringify(storedRecord())).not.toContain(token);
      expect(JSON.stringify(storedRecord())).not.toContain(appId);
      expect(JSON.stringify(storedRecord())).not.toContain("CR-BACKGROUND-1");

      expect(fetchCalls).toHaveLength(2);
      expect(fetchCalls[0].options.headers).toMatchObject({
        Authorization: `Bearer ${token}`,
        "Deriv-App-ID": appId,
      });
      expect(fetchCalls[1].options.headers).toMatchObject({
        Authorization: `Bearer ${token}`,
        "Deriv-App-ID": appId,
      });

      expect(sockets).toHaveLength(1);
      expect(sockets[0].url).toContain("/ws/demo?otp=background-otp");
      expect(sockets[0].closed).toBeFalsy();
      expect(sockets[0].sent.map((payload) => JSON.parse(payload))).toEqual([
        { balance: 1, subscribe: 1, req_id: 1 },
      ]);

      const disconnected = await send({ type: "DISCONNECT_DERIV" });
      expect(disconnected.state.deriv.state).toBe("disconnected");
      expect(disconnected.state.accounts.deriv).not.toBeNull();
      expect(sockets[0].closed).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.WebSocket = originalWebSocket;
    }
  });

  it("does not keep the PAT after a failed first Deriv link", async () => {
    await send({ type: "CREATE_VAULT", passphrase: PASS });

    const originalFetch = globalThis.fetch;
    const originalWebSocket = globalThis.WebSocket;
    globalThis.fetch = async () =>
      jsonResponse({ errors: [{ message: "Invalid token" }] }, 401);
    globalThis.WebSocket = class {
      constructor() {
        throw new Error("A socket must not be opened.");
      }
    };

    try {
      const linked = await send({
        type: "LINK_DERIV",
        token: "deriv-failed-token-123",
        appId: "background-app-id",
      });

      expect(linked.ok).toBe(false);
      expect(linked.error).toBe("Invalid token");

      const status = await send({ type: "GET_BROKER_STATUS" });
      expect(status.broker).toMatchObject({
        state: "disconnected",
        canRetry: false,
      });
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.WebSocket = originalWebSocket;
    }
  });

  it("drops the in-memory session when the auto-lock alarm fires", async () => {
    await send({ type: "CREATE_VAULT", passphrase: PASS });
    expect((await send({ type: "GET_STATE" })).state.unlocked).toBe(true);

    expect(chrome.alarms.create).toHaveBeenCalledWith(
      "powersignals-auto-lock",
      { delayInMinutes: 30 },
    );

    for (const listener of alarmListeners) {
      listener({ name: "powersignals-auto-lock" });
    }

    const state = await send({ type: "GET_STATE" });
    expect(state.state.unlocked).toBe(false);
    expect(state.state.hasVault).toBe(true);
  });

  it("serves the bundled demo feed and rejects unknown markets", async () => {
    const all = await send({ type: "GET_SIGNALS", market: "all" });
    expect(all.ok).toBe(true);
    expect(all.signals.length).toBeGreaterThan(0);
    expect(all.appUrl).toMatch(/^http:\/\/127\.0\.0\.1/);
    expect(all.boardPath).toBe("/signals/forex#signal-board");

    for (const signal of all.signals) {
      expect(["BUY", "SELL", "WAIT"]).toContain(signal.direction);
      expect(signal.mode).toBe("demo");
      expect(Number.isNaN(Date.parse(signal.publishedAt))).toBe(false);
      if (signal.direction === "WAIT") {
        expect(signal.entry).toBeNull();
        expect(signal.takeProfits).toHaveLength(0);
      } else {
        expect(signal.takeProfits).toHaveLength(4);
      }
    }

    const forex = await send({ type: "GET_SIGNALS", market: "forex" });
    expect(forex.signals.every((signal) => signal.market === "forex")).toBe(true);

    const unknown = await send({ type: "GET_SIGNALS", market: "stocks" });
    expect(unknown.ok).toBe(false);
  });

  it("rejects vault and broker messages from content scripts or foreign senders", async () => {
    const content = await sendFrom({ type: "GET_STATE" }, { tab: { id: 7 } });
    expect(content.ok).toBe(false);
    expect(content.error).toMatch(/extension popup/i);

    const foreign = await sendFrom(
      { type: "GET_BROKER_STATUS" },
      { id: "another-extension" },
    );
    expect(foreign.ok).toBe(false);
    expect(foreign.error).toMatch(/not allowed/i);

    const feed = await sendFrom({ type: "GET_SIGNALS", market: "all" }, { tab: { id: 7 } });
    expect(feed.ok).toBe(true);
  });

  it("reports a disconnected read-only broker status by default", async () => {
    const result = await send({ type: "GET_BROKER_STATUS" });

    expect(result.ok).toBe(true);
    expect(result.broker).toMatchObject({
      broker: "deriv",
      state: "disconnected",
      authMode: "pat-otp",
      readOnly: true,
      tradingEnabled: false,
      balance: null,
      account: null,
      canRetry: false,
    });
  });

  it("requires an unlocked vault and a live token for broker actions", async () => {
    const locked = await send({
      type: "LINK_DERIV",
      token: "deriv-background-token-123",
      appId: "background-app-id",
    });
    expect(locked.ok).toBe(false);
    expect(locked.error).toMatch(/unlock/i);

    await send({ type: "CREATE_VAULT", passphrase: PASS });
    const noToken = await send({ type: "RETRY_DERIV" });
    expect(noToken.ok).toBe(false);
    expect(noToken.error).toMatch(/requires the API token/i);
  });

  it("rejects malformed requests without throwing", async () => {
    expect((await send(null)).ok).toBe(false);
    expect((await send({ type: "NOPE" })).ok).toBe(false);
    expect((await send({ type: "PLACE_ORDER", symbol: "EUR/USD" })).ok).toBe(
      false,
    );
    expect((await send({ type: "REMOVE_ACCOUNT", broker: "elsewhere" })).ok).toBe(
      false,
    );
  });
});
