// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MARKET_LABELS, SIGNALS } from "../../extension/lib/signals.js";

const popupHtml = readFileSync(
  join(process.cwd(), "extension", "popup.html"),
  "utf8",
);
const popupBody = popupHtml
  .match(/<body[^>]*>([\s\S]*)<\/body>/i)[1]
  .replace(/<script[\s\S]*?<\/script>/gi, "");

const EMPTY_STATE = {
  hasVault: false,
  unlocked: false,
  accounts: { deriv: null, exness: null },
  autoLockMinutes: 30,
};

function installChrome(state, signals = SIGNALS.slice(0, 2), overrides = {}) {
  let current = structuredClone(state);
  const messages = [];
  const listeners = [];

  globalThis.chrome = {
    runtime: {
      lastError: undefined,
      onMessage: {
        addListener(listener) {
          listeners.push(listener);
        },
      },
      sendMessage(message, callback) {
        messages.push(message);

        if (message.type === "GET_STATE") {
          callback({ ok: true, state: current });
          return;
        }

        if (message.type === "GET_SIGNALS") {
          callback({
            ok: true,
            signals,
            marketLabels: MARKET_LABELS,
            appUrl: "http://127.0.0.1:5173",
            boardPath: "/signals/forex#signal-board",
            ...overrides,
          });
          return;
        }

        if (message.type === "CREATE_VAULT") {
          current = {
            hasVault: true,
            unlocked: true,
            accounts: { deriv: null, exness: null },
            autoLockMinutes: 30,
          };
          callback({ ok: true, state: current });
          return;
        }

        if (message.type === "LINK_DERIV") {
          const account = {
            broker: "deriv",
            accountId: "CR-DEMO-1",
            currency: "USD",
            accountType: "demo",
            server: null,
            mode: "api-verified",
            verified: true,
            verifiedAt: "2026-01-01T00:00:00.000Z",
          };
          current = {
            ...current,
            accounts: {
              deriv: account,
              exness: current.accounts?.exness ?? null,
            },
            deriv: {
              broker: "deriv",
              state: "connected",
              authMode: "pat-otp",
              account,
              balance: {
                amount: 100,
                currency: "USD",
                updatedAt: "2026-01-01T00:00:00.000Z",
              },
              balanceError: null,
              readOnly: true,
              tradingEnabled: false,
              connectedAt: "2026-01-01T00:00:00.000Z",
              lastMessageAt: "2026-01-01T00:00:00.000Z",
              attempts: 0,
              canRetry: true,
              error: null,
            },
          };
          callback({ ok: true, state: current });
          return;
        }

        callback({ ok: true, state: current });
      },
    },
  };

  return { messages, listeners, getState: () => current };
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = popupBody;
  delete globalThis.chrome;
});

afterEach(() => {
  delete globalThis.chrome;
});

describe("popup", () => {
  it("starts on the demo signals and offers a vault when none exists", async () => {
    const { messages } = installChrome(EMPTY_STATE);

    await import("../../extension/popup.js");
    await flush();

    expect(messages.some((message) => message.type === "GET_STATE")).toBe(true);
    expect(messages.some((message) => message.type === "GET_SIGNALS")).toBe(true);
    expect(document.querySelector(".signal-row")).not.toBeNull();
    expect(document.querySelector("#vault-chip").textContent).toBe("No vault");
    expect(document.getElementById("view").textContent).toContain("TP4");
    expect(document.getElementById("view").textContent).toContain("R/R");
    expect(document.getElementById("view").textContent).toMatch(/UTC/);
    expect(
      document.getElementById("open-app").getAttribute("href"),
    ).toBe("http://127.0.0.1:5173/signals/forex#signal-board");

    document.querySelector('[data-tab="accounts"]').click();
    expect(document.querySelector(".form-card h1").textContent).toBe(
      "Create a local vault",
    );
    expect(document.getElementById("view").textContent).not.toContain("null");
  });

  it("renders a WAIT idea without invented levels", async () => {
    installChrome(EMPTY_STATE, SIGNALS);

    await import("../../extension/popup.js");
    await flush();

    const wait = [...document.querySelectorAll(".signal-row")].find((row) =>
      row.getAttribute("aria-label").includes("WAIT"),
    );
    expect(wait).toBeTruthy();
    expect(wait.textContent).toMatch(/Watching brief only/i);
    expect(wait.textContent).not.toMatch(/\d+\.\d{2,5}/);
  });

  it("creates the vault through the background and returns to the broker links", async () => {
    installChrome(EMPTY_STATE);

    await import("../../extension/popup.js");
    await flush();

    document.querySelector('[data-tab="accounts"]').click();

    const inputs = document.querySelectorAll(
      '.form-card input[type="password"]',
    );
    inputs[0].value = "a-long-demo-passphrase";
    inputs[0].dispatchEvent(new Event("input", { bubbles: true }));
    inputs[1].value = "a-long-demo-passphrase";
    inputs[1].dispatchEvent(new Event("input", { bubbles: true }));

    document
      .querySelector(".form-card")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();

    expect(document.querySelector(".view-head h1").textContent).toBe(
      "Broker links",
    );
    expect(document.querySelectorAll(".account-card")).toHaveLength(2);
    expect(document.getElementById("vault-chip").textContent).toBe("Unlocked");
    expect(document.getElementById("view").textContent).not.toContain("null");
  });

  it("shows the unlock form for an existing locked vault", async () => {
    installChrome({
      ...EMPTY_STATE,
      hasVault: true,
    });

    await import("../../extension/popup.js");
    await flush();

    document.querySelector('[data-tab="accounts"]').click();
    expect(document.querySelector(".form-card h1").textContent).toBe(
      "Unlock your vault",
    );
    expect(document.getElementById("vault-chip").textContent).toBe("Locked");
    expect(document.getElementById("view").textContent).not.toContain("null");
  });

  it("sends the Deriv App ID, links a session and clears the token field", async () => {
    const { messages } = installChrome({
      ...EMPTY_STATE,
      hasVault: true,
      unlocked: true,
      accounts: { deriv: null, exness: null },
      deriv: {
        broker: "deriv",
        state: "disconnected",
        authMode: "pat-otp",
        account: null,
        balance: null,
        balanceError: null,
        readOnly: true,
        tradingEnabled: false,
        connectedAt: null,
        lastMessageAt: null,
        attempts: 0,
        canRetry: false,
        error: null,
      },
    });

    await import("../../extension/popup.js");
    await flush();

    document.querySelector('[data-tab="accounts"]').click();
    const derivForm = document.querySelector("details.form-card");
    expect(derivForm.textContent).toContain("Deriv App ID");

    const appInput = derivForm.querySelector(
      'input[placeholder="App ID from your Deriv dashboard"]',
    );
    const tokenInput = derivForm.querySelector('input[type="password"]');
    appInput.value = "app-123";
    appInput.dispatchEvent(new Event("input", { bubbles: true }));
    tokenInput.value = "deriv-popup-token-123";
    tokenInput.dispatchEvent(new Event("input", { bubbles: true }));

    derivForm
      .querySelector("form")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();

    expect(messages.find((message) => message.type === "LINK_DERIV")).toEqual({
      type: "LINK_DERIV",
      appId: "app-123",
      token: "deriv-popup-token-123",
    });

    const view = document.getElementById("view");
    expect(view.textContent).toContain("Deriv session · Connected");
    expect(view.textContent).toContain("Account CR-DEMO-1");
    expect(view.textContent).not.toContain("deriv-popup-token-123");
    expect(view.textContent).not.toContain("Token scopes");
    expect(view.querySelector('input[type="password"]').value).toBe("");
  });

  it("shows a read-only Deriv session with identity, balance and disconnect", async () => {
    installChrome({
      ...EMPTY_STATE,
      hasVault: true,
      unlocked: true,
      accounts: {
        deriv: {
          broker: "deriv",
          accountId: "CR-DEMO-1",
          currency: "USD",
          accountType: "demo",
          server: null,
          mode: "api-verified",
          verified: true,
          verifiedAt: "2026-01-01T00:00:00.000Z",
        },
        exness: null,
      },
      deriv: {
        broker: "deriv",
        state: "connected",
        authMode: "pat-otp",
        account: {
          broker: "deriv",
          accountId: "CR-DEMO-1",
          currency: "USD",
          accountType: "demo",
        },
        balance: { amount: 250.5, currency: "USD", updatedAt: "2026-01-01T00:00:00.000Z" },
        balanceError: null,
        readOnly: true,
        tradingEnabled: false,
        connectedAt: "2026-01-01T00:00:00.000Z",
        lastMessageAt: "2026-01-01T00:00:00.000Z",
        attempts: 0,
        canRetry: false,
        error: null,
      },
    });

    await import("../../extension/popup.js");
    await flush();

    document.querySelector('[data-tab="accounts"]').click();
    const view = document.getElementById("view");
    expect(view.textContent).toContain("Deriv session · Connected");
    expect(view.textContent).toContain("Balance 250.5 USD");
    expect(view.textContent).toContain("Read-only");
    expect(view.textContent).toContain("subscribes to balance only");
    expect(view.textContent).not.toContain("null");
    expect(view.textContent).not.toContain("Token scopes");
    expect(
      [...view.querySelectorAll("button")].some(
        (button) => button.textContent === "Disconnect",
      ),
    ).toBe(true);
  });

  it("shows a retry control when a Deriv session can reconnect", async () => {
    installChrome({
      ...EMPTY_STATE,
      hasVault: true,
      unlocked: true,
      accounts: {
        deriv: {
          broker: "deriv",
          accountId: "CR-DEMO-1",
          currency: "USD",
          accountType: "demo",
          mode: "api-verified",
          verified: true,
          verifiedAt: "2026-01-01T00:00:00.000Z",
        },
        exness: null,
      },
      deriv: {
        broker: "deriv",
        state: "error",
        authMode: "pat-otp",
        account: {
          broker: "deriv",
          accountId: "CR-DEMO-1",
          currency: "USD",
          accountType: "demo",
        },
        balance: null,
        balanceError: null,
        readOnly: true,
        tradingEnabled: false,
        connectedAt: null,
        lastMessageAt: null,
        attempts: 3,
        canRetry: true,
        error: "The Deriv connection was lost and the retry limit was reached.",
      },
    });

    await import("../../extension/popup.js");
    await flush();

    document.querySelector('[data-tab="accounts"]').click();
    const view = document.getElementById("view");
    expect(view.textContent).toContain("Connection error");
    expect(view.textContent).toMatch(/retry limit was reached/i);
    expect(
      [...view.querySelectorAll("button")].some(
        (button) => button.textContent === "Retry connection",
      ),
    ).toBe(true);
  });

  it("labels a live engine feed with confidence scores and supports copy fallback", async () => {
    const engineSignals = SIGNALS.slice(0, 2).map((signal) => ({
      ...signal,
      mode: "live",
      engine: { confidence: 82, strategyLabel: "Trend pullback" },
    }));
    installChrome(EMPTY_STATE, engineSignals, {
      source: "engine",
      engine: { feedMode: "live", feedLabel: "Live" },
    });

    await import("../../extension/popup.js");
    await flush();

    const view = document.getElementById("view");
    expect(view.textContent).toContain("Quantitative setups");
    expect(view.textContent).toContain("2 engine plans");
    expect(view.textContent).toContain("Live engine feed.");
    expect(view.textContent).toContain("82/100 setup score");
    expect(document.getElementById("feed-note").textContent).toContain(
      "Live engine",
    );

    const chips = [...document.querySelectorAll(".market-chip")];
    chips[1].click();
    const fresh = [...document.querySelectorAll(".market-chip")];
    expect(fresh[1].className).toContain("is-active");
    expect(fresh[0].className).not.toContain("is-active");
    expect(fresh[1].getAttribute("aria-pressed")).toBe("");

    const writeText = vi.fn(async () => {
      throw new Error("denied");
    });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    document.execCommand = vi.fn(() => true);
    document.querySelector(".copy-btn").click();
    await flush();
    expect(document.getElementById("toast").textContent).toContain("Plan copied");
    delete navigator.clipboard;
    delete document.execCommand;
  });

  it("shows an engine-specific empty state and honest simulated fallback", async () => {
    installChrome(EMPTY_STATE, [], {
      source: "engine",
      engine: { feedMode: "simulated", feedLabel: "Simulated" },
    });

    await import("../../extension/popup.js");
    await flush();

    const view = document.getElementById("view");
    expect(view.textContent).toContain("No active engine setups");
    expect(view.textContent).toContain("— engine plans");
    expect(view.textContent).toContain("Simulated engine feed.");
    expect(document.getElementById("feed-note").textContent).toContain(
      "Simulated engine",
    );
  });

  it("labels a real Deriv account and an unverified Exness local reference", async () => {
    const { messages } = installChrome({
      ...EMPTY_STATE,
      hasVault: true,
      unlocked: true,
      accounts: {
        deriv: {
          broker: "deriv",
          accountId: "CR-REAL-1",
          currency: "USD",
          accountType: "real",
          server: null,
          mode: "api-verified",
          verified: true,
          verifiedAt: "2026-01-01T00:00:00.000Z",
        },
        exness: {
          broker: "exness",
          accountId: "EX-123",
          currency: "USD",
          server: "Exness-MT5Real",
          mode: "local-reference",
          verified: false,
          verifiedAt: "2026-01-01T00:00:00.000Z",
        },
      },
      deriv: {
        broker: "deriv",
        state: "connected",
        authMode: "pat-otp",
        account: {
          broker: "deriv",
          accountId: "CR-REAL-1",
          currency: "USD",
          accountType: "real",
        },
        balance: { amount: 1000, currency: "USD" },
        balanceError: null,
        readOnly: true,
        tradingEnabled: false,
        connectedAt: "2026-01-01T00:00:00.000Z",
        lastMessageAt: "2026-01-01T00:00:00.000Z",
        attempts: 0,
        canRetry: false,
        error: null,
      },
    });

    await import("../../extension/popup.js");
    await flush();

    document.querySelector('[data-tab="accounts"]').click();
    const view = document.getElementById("view");
    expect(view.textContent).toContain("Account CR-REAL-1 · Live (real) account");
    expect(view.textContent).toContain("API verified");
    expect(view.textContent).toContain("Unverified");
    expect(view.textContent).toContain("Local reference · no Exness API");
    expect(view.textContent).toContain("Server Exness-MT5Real");

    globalThis.confirm = vi.fn(() => false);
    view.querySelectorAll(".account-card")[1].querySelector("button").click();
    await flush();
    expect(messages.some((message) => message.type === "REMOVE_ACCOUNT")).toBe(false);

    globalThis.confirm = vi.fn(() => true);
    view.querySelectorAll(".account-card")[1].querySelector("button").click();
    await flush();
    expect(messages.find((message) => message.type === "REMOVE_ACCOUNT")).toEqual({
      type: "REMOVE_ACCOUNT",
      broker: "exness",
    });
    expect(document.getElementById("toast").textContent).toContain(
      "Exness link removed.",
    );
    delete globalThis.confirm;
  });

  it("submits the Exness local reference form and clears it", async () => {
    const { messages } = installChrome({
      ...EMPTY_STATE,
      hasVault: true,
      unlocked: true,
      accounts: { deriv: null, exness: null },
    });

    await import("../../extension/popup.js");
    await flush();

    document.querySelector('[data-tab="accounts"]').click();
    const exnessForm = document.querySelectorAll("details.form-card")[1];
    const inputs = exnessForm.querySelectorAll("input");
    inputs[0].value = "12345678";
    inputs[0].dispatchEvent(new Event("input", { bubbles: true }));
    inputs[1].value = "Exness-MT5Real";
    inputs[1].dispatchEvent(new Event("input", { bubbles: true }));
    exnessForm
      .querySelector("form")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();

    expect(messages.find((message) => message.type === "LINK_EXNESS")).toEqual({
      type: "LINK_EXNESS",
      reference: "12345678",
      server: "Exness-MT5Real",
    });
    const freshInputs = document
      .querySelectorAll("details.form-card")[1]
      .querySelectorAll("input");
    expect(freshInputs[0].value).toBe("");
    expect(freshInputs[1].value).toBe("");
    expect(document.getElementById("toast").textContent).toContain(
      "Exness reference saved locally as unverified",
    );
  });

  it("refreshes signals when the engine announces an update", async () => {
    const { messages, listeners } = installChrome(EMPTY_STATE, SIGNALS.slice(0, 2), {
      source: "engine",
      engine: { feedLabel: "Live" },
    });

    await import("../../extension/popup.js");
    await flush();
    expect(listeners).toHaveLength(1);

    const before = messages.filter((message) => message.type === "GET_SIGNALS").length;
    listeners[0](null);
    listeners[0]({ type: "OTHER" });
    listeners[0]({ type: "ENGINE_SIGNALS_UPDATED" });
    await flush();

    expect(messages.filter((message) => message.type === "GET_SIGNALS")).toHaveLength(
      before + 1,
    );
    expect(document.getElementById("view").textContent).toContain(
      "Quantitative setups",
    );
  });
});
