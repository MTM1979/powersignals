// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MARKETS } from "../data/markets";
import { generateDemoSignals } from "../signals/generator";
import type { SignalFeed } from "../signals/feed";
import type { MarketQuote, Signal } from "../data/types";
import { useSignalFeed } from "../signals/useSignalFeed";

const forex = MARKETS.forex;
const streamUrl = "http://127.0.0.1:8000/api/v1/stream?channels=signals,engine,market";

function signal(overrides: Partial<Signal> = {}): Signal {
  return {
    ...generateDemoSignals(forex)[0]!,
    mode: "live",
    ...overrides,
  };
}

function quote(overrides: Partial<MarketQuote> = {}): MarketQuote {
  return {
    key: "EUR/USD",
    displayName: "Euro / US Dollar",
    market: "forex",
    marketLabel: "Forex",
    kind: "forex",
    provider: "deriv",
    providerSymbol: "frxEURUSD",
    feedMode: "live",
    feedLabel: "Live",
    price: 1.105,
    precision: 5,
    priceAt: new Date().toISOString(),
    dayChangePct: 0.25,
    trend: 0.4,
    trendLabel: "Bullish",
    bias: "BUY",
    confidence: 72,
    confidenceBand: "strong",
    confidenceLabel: "Strong",
    atr: 0.0012,
    volatility: 0.08,
    session: "London",
    instrumentSessionOpen: true,
    stale: false,
    closedCandleAt: new Date().toISOString(),
    volumeAvailable: false,
    newsFilterAvailable: false,
    rejection: null,
    ...overrides,
  };
}

function engineFeed(overrides: Partial<SignalFeed> = {}): SignalFeed {
  const signals = [signal({ id: "PS-FX-1001", publishedAt: "2026-01-01T10:00:00.000Z" })];
  return {
    signals,
    mode: "live",
    source: "engine",
    loadedAt: new Date().toISOString(),
    warnings: [],
    rejected: [],
    duplicates: [],
    engine: {
      baseUrl: "http://127.0.0.1:8000",
      streamUrl,
      feedMode: "live",
      feedLabel: "Live",
      generatedAt: new Date().toISOString(),
      volumeAvailable: false,
      disclaimer: "Informational only.",
      status: {
        version: "2.0.0",
        startedAt: null,
        uptimeSeconds: 10,
        running: true,
        startedSuccessfully: true,
        provider: "deriv",
        providerStatus: null,
        feedMode: "live",
        feedLabel: "Live",
        instruments: 1,
        lastAnalysisAt: null,
        lastProviderError: null,
        session: {
          at: new Date().toISOString(),
          active: [],
          label: "London",
          newsFilter: { available: false, label: "Unavailable", reason: "None." },
          windows: [],
        },
        storage: {
          candles: 10,
          signals: 1,
          events: 0,
          activeSignals: 1,
          notifications: 0,
          database: "test.db",
        },
        stream: {
          clients: 1,
          maxClients: 10,
          published: 1,
          dropped: 0,
          replaySize: 1,
          lastEventId: 1,
        },
        policy: {
          liveExecution: false,
          brokerConnection: false,
          confidenceIsProbability: false,
          volumeFabricated: false,
          newsFilterAvailable: false,
        },
      },
    },
    market: {
      generatedAt: new Date().toISOString(),
      provider: "deriv",
      feedMode: "live",
      feedLabel: "Live",
      stale: 0,
      instruments: [quote()],
      sessions: {
        at: new Date().toISOString(),
        active: ["london"],
        label: "London",
        newsFilter: { available: false, label: "Unavailable", reason: "None." },
        windows: [],
      },
      volumeNote: "Volume is unavailable.",
    },
    ...overrides,
  };
}

class MockEventSource {
  static instances: MockEventSource[] = [];
  listeners = new Map<string, Set<(event: MessageEvent<string>) => void>>();
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    MockEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type: string, data: string | object) {
    const event = { data: typeof data === "string" ? data : JSON.stringify(data) } as MessageEvent<string>;
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  close() {
    this.closed = true;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  MockEventSource.instances = [];
});

describe("useSignalFeed loading", () => {
  it("loads a stream-backed engine feed and moves through connecting to live", async () => {
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
    const loader = vi.fn(async () => engineFeed());
    const { result } = renderHook(() => useSignalFeed(forex, loader));

    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.feed?.mode).toBe("live");
    expect(result.current.streamStatus).toBe("connecting");
    expect(loader).toHaveBeenCalledWith(forex, expect.objectContaining({ signal: expect.anything() }));
    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0]!.url).toBe(streamUrl);

    act(() => MockEventSource.instances[0]!.onopen?.());
    expect(result.current.streamStatus).toBe("live");
    expect(result.current.lastEventAt).not.toBeNull();
  });

  it("uses static mode when the engine has no stream or EventSource is unavailable", async () => {
    const loader = vi.fn(async () =>
      engineFeed({
        engine: {
          ...engineFeed().engine!,
          streamUrl: "",
        },
      }),
    );
    const { result, unmount } = renderHook(() => useSignalFeed(forex, loader));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.streamStatus).toBe("static");
    unmount();

    vi.stubGlobal("EventSource", undefined);
    const streamLoader = vi.fn(async () => engineFeed());
    const second = renderHook(() => useSignalFeed(forex, streamLoader));
    await waitFor(() => expect(second.result.current.status).toBe("ready"));
    await waitFor(() => expect(second.result.current.streamStatus).toBe("offline"));
  });

  it("reports loader errors and retries on reload", async () => {
    const loader = vi
      .fn<() => Promise<SignalFeed>>()
      .mockRejectedValueOnce(new Error("Engine unreachable."))
      .mockRejectedValueOnce("not an error")
      .mockResolvedValueOnce(engineFeed({ engine: { ...engineFeed().engine!, streamUrl: "" } }));
    const { result } = renderHook(() => useSignalFeed(forex, loader));

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error).toBe("Engine unreachable.");
    expect(result.current.feed).toBeNull();

    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error).toBe("The signal feed could not be loaded."));

    act(() => result.current.reload());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.error).toBeNull();
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it("ignores a loader that resolves or rejects after unmount", async () => {
    let resolve!: (feed: SignalFeed) => void;
    const pending = new Promise<SignalFeed>((done) => {
      resolve = done;
    });
    const pendingLoader = () => pending;
    const { result, unmount } = renderHook(() => useSignalFeed(forex, pendingLoader));
    unmount();
    await act(async () => {
      resolve(engineFeed());
      await pending;
      await Promise.resolve();
    });
    expect(result.current.status).toBe("loading");

    let reject!: (error: Error) => void;
    const failing = new Promise<SignalFeed>((_done, fail) => {
      reject = fail;
    });
    const failingLoader = () => failing;
    const second = renderHook(() => useSignalFeed(forex, failingLoader));
    second.unmount();
    await act(async () => {
      reject(new Error("late"));
      await failing.catch(() => undefined);
    });
    expect(second.result.current.status).toBe("loading");
  });
});

describe("useSignalFeed stream events", () => {
  async function connected() {
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
    const loader = vi.fn(async () => engineFeed());
    const hook = renderHook(() => useSignalFeed(forex, loader));
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    const source = MockEventSource.instances[0]!;
    act(() => source.onopen?.());
    return { ...hook, loader, source };
  }

  it("merges created and updated signals and ignores unrelated or malformed events", async () => {
    const { result, source } = await connected();
    const created = signal({
      id: "PS-FX-2000",
      symbol: "GBP/USD",
      publishedAt: new Date().toISOString(),
    });
    act(() => source.emit("signal.created", { signal: created }));
    await waitFor(() => expect(result.current.feed?.signals[0]?.symbol).toBe("GBP/USD"));

    const updated = signal({
      id: "PS-FX-2000",
      symbol: "GBP/USD",
      status: "tp1",
      publishedAt: new Date(Date.now() + 1000).toISOString(),
    });
    act(() => source.emit("signal.updated", { signal: updated }));
    await waitFor(() =>
      expect(result.current.feed?.signals.find((item) => item.id === "PS-FX-2000")?.status).toBe("tp1"),
    );
    expect(result.current.feed?.signals.filter((item) => item.id === "PS-FX-2000")).toHaveLength(1);

    const before = result.current.feed;
    act(() => source.emit("signal.created", "not-json"));
    act(() => source.emit("signal.created", { signal: { id: "bad" } }));
    act(() => source.emit("signal.created", { signal: signal({ market: "crypto" }) }));
    act(() => source.emit("signal.created", { nope: true }));
    expect(result.current.feed).toBe(before);

    // Mixing modes keeps the existing declared mode instead of relabelling.
    act(() =>
      source.emit("signal.created", {
        signal: signal({ id: "PS-FX-2001", mode: "demo", publishedAt: new Date().toISOString() }),
      }),
    );
    await waitFor(() => expect(result.current.feed?.signals).toHaveLength(3));
    expect(result.current.feed?.mode).toBe("live");
  });

  it("updates and appends market quotes from market.quote events", async () => {
    const { result, source } = await connected();
    const updated = quote({ price: 1.2, dayChangePct: -0.5, stale: true });
    act(() => source.emit("market.quote", updated));
    await waitFor(() =>
      expect(result.current.feed?.market?.instruments[0]?.price).toBe(1.2),
    );

    const added = quote({ key: "GBP/USD", displayName: "British Pound / US Dollar" });
    act(() => source.emit("market.quote", added));
    await waitFor(() => expect(result.current.feed?.market?.instruments).toHaveLength(2));

    const before = result.current.feed;
    act(() => source.emit("market.quote", "{bad"));
    act(() => source.emit("market.quote", { key: "", market: "forex" }));
    act(() => source.emit("market.quote", quote({ market: "crypto", key: "BTC/USD" })));
    expect(result.current.feed).toBe(before);
  });

  it("updates engine status from engine.status events and ignores bad events", async () => {
    const { result, source } = await connected();
    act(() =>
      source.emit("engine.status", {
        running: true,
        provider: "deriv",
        feedMode: "delayed",
        feedLabel: "Delayed",
      }),
    );
    await waitFor(() => expect(result.current.feed?.engine?.feedMode).toBe("delayed"));
    expect(result.current.feed?.engine?.feedLabel).toBe("Delayed");
    expect(result.current.feed?.engine?.status?.feedMode).toBe("delayed");

    const before = result.current.feed;
    act(() => source.emit("engine.status", "{bad"));
    act(() => source.emit("engine.status", "null"));
    act(() => source.emit("engine.status", "{"));
    expect(result.current.feed).toBe(before);
  });

  it("ignores quote and status events when the feed has no market or engine meta", async () => {
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
    const bare: SignalFeed = {
      signals: [],
      mode: "demo",
      source: "demo",
      loadedAt: new Date().toISOString(),
      warnings: [],
      rejected: [],
      duplicates: [],
      engine: {
        baseUrl: "http://127.0.0.1:8000",
        streamUrl,
        feedMode: "demo",
        feedLabel: "Demo",
        generatedAt: null,
        volumeAvailable: false,
        disclaimer: "Demo",
        status: null,
      },
      market: null,
    };
    const bareLoader = async () => bare;
    const { result } = renderHook(() => useSignalFeed(forex, bareLoader));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    const source = MockEventSource.instances[0]!;
    const before = result.current.feed;
    act(() => source.emit("market.quote", quote()));
    expect(result.current.feed).toBe(before);

    act(() => source.emit("engine.status", { feedMode: "live", feedLabel: "Live" }));
    await waitFor(() => expect(result.current.feed?.engine?.feedMode).toBe("live"));
  });

  it("marks reconnecting, reloads on stream.gap and closes on unmount", async () => {
    const { result, source, loader, unmount } = await connected();
    act(() => source.onerror?.());
    expect(result.current.streamStatus).toBe("reconnecting");

    act(() => source.emit("stream.gap", ""));
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(2));

    unmount();
    expect(source.closed).toBe(true);
    expect(source.listeners.get("signal.created")?.size ?? 0).toBe(0);
    expect(source.listeners.get("market.quote")?.size ?? 0).toBe(0);
    expect(source.listeners.get("engine.status")?.size ?? 0).toBe(0);
  });
});
