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

  it("accepts a local engine URL and prefers an explicit remote feed", () => {
    const insecure = readSignalEnvironment({
      VITE_ENGINE_URL: "http://engine.example.test",
    });
    expect(insecure.engineUrl).toBeNull();
    expect(insecure.warnings[0]).toMatch(/HTTPS/i);

    const local = readSignalEnvironment({
      VITE_ENGINE_URL: "http://127.0.0.1:8000/",
    });
    expect(local.engineUrl).toBe("http://127.0.0.1:8000");

    const both = readSignalEnvironment({
      VITE_ENGINE_URL: "http://127.0.0.1:8000",
      VITE_SIGNAL_FEED_URL: "https://signals.example.test/feed.json",
      VITE_SIGNAL_FEED_MODE: "delayed",
    });
    expect(both.engineUrl).toBeNull();
    expect(both.feedUrl).toBe("https://signals.example.test/feed.json");
    expect(both.warnings.some((warning) => /takes precedence/i.test(warning))).toBe(
      true,
    );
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

  it("preserves the payload's declared mode instead of the configured label", async () => {
    vi.stubEnv("VITE_SIGNAL_FEED_URL", "https://signals.example.test/feed.json");
    vi.stubEnv("VITE_SIGNAL_FEED_MODE", "live");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ signals: [remoteSignal()] }),
      })),
    );

    const feed = await loadSignalFeed(forex);
    expect(feed.mode).toBe("delayed");
    expect(feed.signals[0]?.mode).toBe("delayed");
    expect(feed.warnings.some((warning) => /declares Delayed/i.test(warning))).toBe(
      true,
    );
  });

  it("loads the local engine snapshot, market overview and status", async () => {
    vi.stubEnv("VITE_ENGINE_URL", "http://127.0.0.1:8000");
    const base = generateDemoSignals(forex)[0]!;
    const simulated = {
      ...base,
      mode: "simulated",
      takeProfits: base.takeProfits.slice(0, 3),
    };
    const status = {
      version: "2.0.0",
      startedAt: "2026-01-01T11:00:00.000Z",
      uptimeSeconds: 3600,
      running: true,
      startedSuccessfully: true,
      provider: "simulated",
      providerStatus: {
        provider: "simulated",
        state: "connected",
        feedMode: "simulated",
        feedLabel: "Simulated",
        connectedAt: "2026-01-01T11:00:00.000Z",
        lastMessageAt: "2026-01-01T11:59:00.000Z",
        lastTickAt: null,
        lastError: null,
        reconnects: 0,
        stale: false,
        note: "Deterministic test provider.",
      },
      feedMode: "simulated",
      feedLabel: "Simulated",
      instruments: 1,
      lastAnalysisAt: "2026-01-01T11:59:00.000Z",
      lastProviderError: null,
      session: {
        at: "2026-01-01T11:59:00.000Z",
        active: ["london"],
        label: "London",
        newsFilter: {
          available: false,
          label: "Unavailable",
          reason: "No verified economic-calendar provider is configured.",
        },
        windows: [],
      },
      storage: {
        candles: 100,
        signals: 1,
        events: 2,
        activeSignals: 1,
        notifications: 1,
        database: "backend/data/powersignals.db",
      },
      stream: {
        clients: 1,
        maxClients: 50,
        published: 4,
        dropped: 0,
        replaySize: 4,
        lastEventId: 4,
      },
      policy: {
        liveExecution: false,
        brokerConnection: false,
        confidenceIsProbability: false,
        volumeFabricated: false,
        newsFilterAvailable: false,
      },
    };
    const overview = {
      generatedAt: "2026-01-01T11:59:00.000Z",
      provider: "simulated",
      feedMode: "simulated",
      feedLabel: "Simulated",
      stale: 0,
      instruments: [
        {
          key: "frxEURUSD",
          displayName: "EUR/USD",
          market: "forex",
          marketLabel: "Forex",
          kind: "forex",
          provider: "simulated",
          providerSymbol: "frxEURUSD",
          feedMode: "simulated",
          feedLabel: "Simulated",
          price: 1.1,
          precision: 5,
          priceAt: "2026-01-01T11:59:00.000Z",
          dayChangePct: 0.1,
          trend: 0.5,
          trendLabel: "bullish",
          bias: "BUY",
          confidence: 82,
          confidenceBand: "strong",
          confidenceLabel: "Strong",
          atr: 0.002,
          volatility: 0.2,
          session: "London",
          instrumentSessionOpen: true,
          stale: false,
          closedCandleAt: "2026-01-01T11:58:00.000Z",
          volumeAvailable: false,
          newsFilterAvailable: false,
          rejection: null,
        },
      ],
      sessions: {
        at: "2026-01-01T11:59:00.000Z",
        active: ["london"],
        label: "London",
        newsFilter: {
          available: false,
          label: "Unavailable",
          reason: "No verified economic-calendar provider is configured.",
        },
        windows: [],
      },
      volumeNote: "Volume is unavailable from this provider.",
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/api/v1/signals")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              signals: [simulated],
              mode: "simulated",
              source: "simulated-engine",
              generatedAt: "2026-01-01T11:59:00.000Z",
              feedMode: "simulated",
              feedLabel: "Simulated",
              volumeAvailable: false,
              disclaimer: "Deterministic setups, not recommendations.",
            }),
        };
      }
      if (url.includes("/api/v1/engine")) {
        return { ok: true, status: 200, text: async () => JSON.stringify(status) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(overview) };
    });
    vi.stubGlobal("fetch", fetchMock);

    const feed = await loadSignalFeed(forex);

    expect(feed.source).toBe("engine");
    expect(feed.mode).toBe("simulated");
    expect(feed.signals).toHaveLength(1);
    expect(feed.signals[0]?.mode).toBe("simulated");
    expect(feed.signals[0]?.takeProfits).toHaveLength(3);
    expect(feed.engine?.status?.running).toBe(true);
    expect(feed.engine?.status?.policy.liveExecution).toBe(false);
    expect(feed.engine?.status?.policy.confidenceIsProbability).toBe(false);
    expect(feed.market?.instruments[0]?.key).toBe("frxEURUSD");
    expect(feed.engine?.feedLabel).toBe("Simulated");
    expect(feed.warnings).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("reports an unreachable engine with a start hint", async () => {
    vi.stubEnv("VITE_ENGINE_URL", "http://127.0.0.1:8000");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );

    await expect(loadSignalFeed(forex)).rejects.toThrow(/npm run engine/);
  });
});
