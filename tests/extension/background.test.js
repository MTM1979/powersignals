// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const PASS = "powersignals-background-test";
const MARKER = "ZX-PLAINTEXT-MARKER-93847";
const KEY = "powersignals.vault.v1";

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
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Background response timed out.")),
      8_000,
    );
    messageListeners[0](message, {}, (response) => {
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

  it("verifies a Deriv token once and persists only the account label", async () => {
    await send({ type: "CREATE_VAULT", passphrase: PASS });

    const token = "deriv-background-token-123";
    const sockets = [];

    class FakeWebSocket {
      constructor(url) {
        this.url = url;
        sockets.push(this);
        queueMicrotask(() => this.onopen?.());
      }

      send(payload) {
        this.sent = payload;
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              msg_type: "authorize",
              authorize: {
                loginid: "CR-BACKGROUND-1",
                currency: "USD",
                is_virtual: 0,
              },
            }),
          });
        });
      }

      close() {
        this.closed = true;
      }
    }

    const original = globalThis.WebSocket;
    globalThis.WebSocket = FakeWebSocket;

    try {
      const linked = await send({ type: "LINK_DERIV", token });

      expect(linked.ok).toBe(true);
      expect(linked.state.accounts.deriv).toMatchObject({
        broker: "deriv",
        accountId: "CR-BACKGROUND-1",
        currency: "USD",
        mode: "api-verified",
        verified: true,
      });
      expect(linked.state.accounts.deriv).not.toHaveProperty("token");
      expect(JSON.stringify(linked)).not.toContain(token);
      expect(JSON.stringify(storedRecord())).not.toContain(token);
      expect(JSON.stringify(storedRecord())).not.toContain("CR-BACKGROUND-1");
      expect(sockets).toHaveLength(1);
      expect(sockets[0].closed).toBe(true);
    } finally {
      globalThis.WebSocket = original;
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

    const forex = await send({ type: "GET_SIGNALS", market: "forex" });
    expect(forex.signals.every((signal) => signal.market === "forex")).toBe(true);

    const unknown = await send({ type: "GET_SIGNALS", market: "stocks" });
    expect(unknown.ok).toBe(false);
  });

  it("rejects malformed requests without throwing", async () => {
    expect((await send(null)).ok).toBe(false);
    expect((await send({ type: "NOPE" })).ok).toBe(false);
    expect((await send({ type: "REMOVE_ACCOUNT", broker: "elsewhere" })).ok).toBe(
      false,
    );
  });
});
