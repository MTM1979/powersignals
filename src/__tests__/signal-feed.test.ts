// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MARKETS } from "../data/markets";
import { readSignalEnvironment } from "../config/env";
import { generateDemoSignals } from "../signals/generator";
import { loadSignalFeed } from "../signals/feed";
import {
  SIGNAL_STORAGE_KEY,
  clearStoredSignals,
  readStoredSignals,
  writeStoredSignals,
} from "../signals/storage";

const forex = MARKETS.forex;

function remoteSignal(overrides: Record<string, unknown> = {}) {
  return {
    ...generateDemoSignals(forex)[0],
    mode: "delayed",
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("signal feed", () => {
  it("accepts only an HTTPS feed and ignores a remote URL in demo mode", () => {
    const demo = readSignalEnvironment({
      VITE_SIGNAL_FEED_URL: "https://signals.example.test/feed.json",
      VITE_SIGNAL_FEED_MODE: "demo",
    });
    expect(demo.feedUrl).toBeNull();
    expect(demo.feedMode).toBe("demo");
    expect(demo.warnings[0]).toMatch(/mode is still demo/i);

    const insecure = readSignalEnvironment({
      VITE_SIGNAL_FEED_URL: "http://signals.example.test/feed.json",
      VITE_SIGNAL_FEED_MODE: "delayed",
    });
    expect(insecure.feedUrl).toBeNull();
    expect(insecure.warnings[0]).toMatch(/HTTPS/i);

    const relative = readSignalEnvironment({
      VITE_SIGNAL_FEED_URL: "signals.example.test/feed.json",
      VITE_SIGNAL_FEED_MODE: "delayed",
    });
    expect(relative.feedUrl).toBeNull();
    expect(relative.warnings[0]).toMatch(/valid URL/i);

    const local = readSignalEnvironment({
      VITE_SIGNAL_FEED_URL: "http://127.0.0.1:8787/feed.json",
      VITE_SIGNAL_FEED_MODE: "delayed",
    });
    expect(local.feedUrl).toBe("http://127.0.0.1:8787/feed.json");
    expect(local.feedMode).toBe("delayed");
    expect(local.warnings).toEqual([]);
  });

  it("serves the deterministic demo feed with an explicit demo mode", async () => {
    const feed = await loadSignalFeed(forex);

    expect(feed.source).toBe("demo");
    expect(feed.mode).toBe("demo");
    expect(feed.signals.length).toBeGreaterThan(0);
    expect(feed.signals.every((signal) => signal.mode === "demo")).toBe(true);
    expect(feed.signals.every((signal) => signal.market === "forex")).toBe(true);
    expect(feed.warnings).toEqual([]);
  });

  it("loads a configured HTTPS feed and applies the declared mode", async () => {
    vi.stubEnv("VITE_SIGNAL_FEED_URL", "https://signals.example.test/feed.json");
    vi.stubEnv("VITE_SIGNAL_FEED_MODE", "delayed");
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ signals: [remoteSignal()] }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const feed = await loadSignalFeed(forex);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://signals.example.test/feed.json",
      expect.objectContaining({
        credentials: "omit",
        cache: "no-store",
      }),
    );
    expect(feed.source).toBe("remote");
    expect(feed.mode).toBe("delayed");
    expect(feed.signals).toHaveLength(1);
    expect(feed.signals[0]?.mode).toBe("delayed");
  });

  it("surfaces invalid remote entries and rejects a non-array payload", async () => {
    vi.stubEnv("VITE_SIGNAL_FEED_URL", "https://signals.example.test/feed.json");
    vi.stubEnv("VITE_SIGNAL_FEED_MODE", "live");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            signals: [remoteSignal(), { id: "broken" }],
          }),
      })),
    );

    const feed = await loadSignalFeed(forex);
    expect(feed.signals).toHaveLength(1);
    expect(feed.warnings[0]).toMatch(/rejected as invalid/i);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ nope: true }),
      })),
    );
    await expect(loadSignalFeed(forex)).rejects.toThrow(/signal list/i);
  });

  it("reports HTTP failures and unreadable JSON without falling back silently", async () => {
    vi.stubEnv("VITE_SIGNAL_FEED_URL", "https://signals.example.test/feed.json");
    vi.stubEnv("VITE_SIGNAL_FEED_MODE", "live");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503, text: async () => "" })),
    );
    await expect(loadSignalFeed(forex)).rejects.toThrow(/HTTP 503/);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, text: async () => "not-json" })),
    );
    await expect(loadSignalFeed(forex)).rejects.toThrow(/unreadable JSON/i);
  });

  it("rejects a remote response over the 1 MB limit", async () => {
    vi.stubEnv("VITE_SIGNAL_FEED_URL", "https://signals.example.test/feed.json");
    vi.stubEnv("VITE_SIGNAL_FEED_MODE", "delayed");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => "x".repeat(1_000_001),
      })),
    );

    await expect(loadSignalFeed(forex)).rejects.toThrow(/1 MB/);
  });

  it("combines a validated local cache with the demo feed and warns on corruption", async () => {
    const stored = {
      ...generateDemoSignals(forex)[0]!,
      id: "PS-LOCAL-9001",
      symbol: "USD/MXN",
    };
    expect(writeStoredSignals([stored])).toEqual({ ok: true });

    const feed = await loadSignalFeed(forex);
    expect(feed.source).toBe("local-cache");
    expect(feed.signals.some((signal) => signal.id === "PS-LOCAL-9001")).toBe(
      true,
    );
    expect(feed.warnings).toEqual([]);

    localStorage.setItem(SIGNAL_STORAGE_KEY, "{not-json");
    const corrupted = readStoredSignals();
    expect(corrupted.signals).toEqual([]);
    expect(corrupted.warning).toMatch(/unreadable/i);

    clearStoredSignals();
    expect(localStorage.getItem(SIGNAL_STORAGE_KEY)).toBeNull();
  });

  it("uses the conservative demo label for a mixed local batch", async () => {
    const base = generateDemoSignals(forex)[0]!;
    expect(
      writeStoredSignals([
        { ...base, id: "PS-LOCAL-9101", symbol: "USD/MXN" },
        {
          ...base,
          id: "PS-LOCAL-9102",
          symbol: "USD/CHF",
          mode: "delayed",
        },
      ]).ok,
    ).toBe(true);

    const feed = await loadSignalFeed(forex);
    expect(feed.mode).toBe("demo");
    expect(feed.signals.some((signal) => signal.mode === "delayed")).toBe(true);
  });

  it("refuses to write duplicate or invalid signals to the cache", () => {
    const signal = generateDemoSignals(forex)[0]!;

    expect(writeStoredSignals([signal, signal]).ok).toBe(false);
    expect(writeStoredSignals([{ ...signal, id: "x" }]).ok).toBe(false);
    expect(readStoredSignals().signals).toEqual([]);
  });
});
