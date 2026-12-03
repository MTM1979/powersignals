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

function installChrome(state) {
  let current = structuredClone(state);
  const messages = [];

  globalThis.chrome = {
    runtime: {
      lastError: undefined,
      sendMessage(message, callback) {
        messages.push(message);

        if (message.type === "GET_STATE") {
          callback({ ok: true, state: current });
          return;
        }

        if (message.type === "GET_SIGNALS") {
          callback({
            ok: true,
            signals: SIGNALS.slice(0, 2),
            marketLabels: MARKET_LABELS,
            appUrl: "http://127.0.0.1:5173",
            boardPath: "/signals/forex#signal-board",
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

        callback({ ok: true, state: current });
      },
    },
  };

  return { messages, getState: () => current };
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
    expect(
      document.getElementById("open-app").getAttribute("href"),
    ).toBe("http://127.0.0.1:5173/signals/forex#signal-board");

    document.querySelector('[data-tab="accounts"]').click();
    expect(document.querySelector(".form-card h1").textContent).toBe(
      "Create a local vault",
    );
    expect(document.getElementById("view").textContent).not.toContain("null");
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
});
