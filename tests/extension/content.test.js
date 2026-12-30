// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNALS } from "../../extension/lib/signals.js";

const HOST_ID = "powersignals-companion-host";

function installChrome(response) {
  const messages = [];

  globalThis.chrome = {
    runtime: {
      lastError: undefined,
      sendMessage(message, callback) {
        messages.push(message);
        callback(response);
      },
    },
  };

  return messages;
}

beforeEach(() => {
  vi.resetModules();
  document.documentElement.innerHTML = "<head></head><body></body>";
  delete globalThis.chrome;
});

afterEach(() => {
  delete globalThis.chrome;
});

describe("broker page overlay", () => {
  it("renders demo plans in a shadow root and links back to the app", async () => {
    const messages = installChrome({
      ok: true,
      signals: SIGNALS.slice(0, 3),
      appUrl: "http://127.0.0.1:5173",
      boardPath: "/signals/forex#signal-board",
    });

    await import("../../extension/content.js");

    const host = document.getElementById(HOST_ID);
    expect(host).not.toBeNull();
    expect(host.parentElement).toBe(document.documentElement);

    const shadow = host.shadowRoot;
    expect(shadow).not.toBeNull();
    expect(messages).toEqual([{ type: "GET_SIGNALS", market: "all" }]);
    expect(shadow.querySelectorAll(".ps-signal")).toHaveLength(3);
    expect(shadow.textContent).toMatch(/Demo\./);
    expect(shadow.textContent).toMatch(/No orders are placed/);
    expect(shadow.textContent).toContain("TP4");
    expect(shadow.textContent).toContain("R/R");
    expect(shadow.textContent).toMatch(/UTC/);
    expect(shadow.textContent).toMatch(/Demo feed/);

    const boardLink = shadow.querySelector("#ps-board-link");
    expect(boardLink.getAttribute("href")).toBe(
      "http://127.0.0.1:5173/signals/forex#signal-board",
    );

    const root = shadow.querySelector(".ps-root");
    const toggle = shadow.querySelector('[data-action="toggle"]');
    toggle.click();
    expect(root.dataset.open).toBe("false");
    toggle.click();
    expect(root.dataset.open).toBe("true");

    shadow.querySelector('[data-action="close"]').click();
    expect(document.getElementById(HOST_ID)).toBeNull();
  });

  it("shows a WAIT idea without inventing levels", async () => {
    installChrome({
      ok: true,
      signals: SIGNALS.filter((signal) => signal.direction === "WAIT"),
      appUrl: "http://127.0.0.1:5173",
      boardPath: "/signals/forex#signal-board",
    });

    await import("../../extension/content.js");

    const shadow = document.getElementById(HOST_ID).shadowRoot;
    const wait = shadow.querySelector(".ps-signal");
    expect(wait.textContent).toMatch(/Watching brief only/i);
    expect(wait.textContent).not.toMatch(/\d+\.\d{2,5}/);
  });

  it("shows a recoverable message when the background does not answer", async () => {
    installChrome({ ok: false, error: "No background" });

    await import("../../extension/content.js");

    const shadow = document.getElementById(HOST_ID).shadowRoot;
    expect(shadow.querySelector(".ps-empty").textContent).toMatch(
      /Signals unavailable/i,
    );
    expect(shadow.querySelector("#ps-board-link").hasAttribute("href")).toBe(false);
  });

  it("labels a live engine feed as live instead of demo", async () => {
    const live = SIGNALS.map((signal) => ({
      ...signal,
      mode: "live",
      engine: { confidence: 82 },
    }));
    installChrome({
      ok: true,
      source: "engine",
      signals: live.slice(0, 2),
      appUrl: "http://127.0.0.1:5173",
      boardPath: "/signals/forex#signal-board",
      engine: { feedMode: "live", feedLabel: "Live", available: true },
    });

    await import("../../extension/content.js");

    const shadow = document.getElementById(HOST_ID).shadowRoot;
    expect(shadow.textContent).toMatch(/Live companion/);
    expect(shadow.textContent).toMatch(/Local engine feed labelled live/);
    expect(shadow.textContent).not.toMatch(/Sample plans/);
    expect(shadow.textContent).not.toMatch(/Demo feed/);
    expect(shadow.querySelectorAll(".ps-signal")).toHaveLength(2);
    expect(shadow.textContent).toContain("82/100 setup score");
  });

  it("shows an engine-specific empty state and simulated labels honestly", async () => {
    installChrome({
      ok: true,
      source: "engine",
      signals: [],
      appUrl: "http://127.0.0.1:5173",
      boardPath: "/signals/forex#signal-board",
      engine: { feedMode: "simulated", feedLabel: "Simulated" },
    });

    await import("../../extension/content.js");

    const shadow = document.getElementById(HOST_ID).shadowRoot;
    expect(shadow.textContent).toMatch(/Simulated companion/);
    expect(shadow.querySelector(".ps-empty").textContent).toMatch(
      /No engine setups are published/i,
    );
    expect(shadow.textContent).toMatch(/Labels are shown as declared/i);
  });

  it("handles an unavailable background response and label edge cases", async () => {
    globalThis.chrome = {
      runtime: {
        lastError: { message: "worker gone" },
        sendMessage(_message, callback) {
          callback({ ok: false, error: "gone" });
        },
      },
    };

    await import("../../extension/content.js");

    const shadow = document.getElementById(HOST_ID).shadowRoot;
    expect(shadow.querySelector(".ps-empty").textContent).toMatch(
      /Signals unavailable/i,
    );
    expect(shadow.querySelector("#ps-board-link").hasAttribute("href")).toBe(false);
  });
});
