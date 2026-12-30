// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MARKETS } from "../data/markets";
import { generateDemoSignals } from "../signals/generator";
import type { Signal } from "../data/types";
import {
  loadExtensionsFeed,
  type ExtensionFeed,
} from "../signals/extensionsFeed";
import { ExtensionsPage } from "../pages/ExtensionsPage";

const forex = MARKETS.forex;

function liveEngineSignal(overrides: Record<string, unknown> = {}): Signal {
  const base = generateDemoSignals(forex)[0]!;
  const signal = {
    ...base,
    id: "PS-LIVE-0001",
    mode: "live",
    takeProfits: base.takeProfits.slice(0, 3),
    engine: {
      strategy: "ema_trend",
      strategyLabel: "EMA trend following",
      confidence: 74,
      confidenceBand: "strong",
      confidenceLabel: "Strong",
      lifecycleState: "ACTIVE",
      candleState: "candle_confirmed",
      candleStateLabel: "Closed-candle confirmed",
      feedMode: "live",
      feedLabel: "Live",
      dataAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      stale: false,
    },
    ...overrides,
  };
  return signal as unknown as Signal;
}

function statusPayload(overrides: Record<string, unknown> = {}) {
  return {
    version: "2.0.0",
    startedAt: "2026-01-01T11:00:00.000Z",
    uptimeSeconds: 3600,
    running: true,
    startedSuccessfully: true,
    provider: "deriv",
    providerStatus: {
      provider: "deriv",
      state: "streaming",
      feedMode: "live",
      feedLabel: "Live",
      connectedAt: "2026-01-01T11:00:00.000Z",
      lastMessageAt: new Date().toISOString(),
      lastTickAt: new Date().toISOString(),
      lastError: null,
      reconnects: 0,
      stale: false,
      note: "Public market data.",
    },
    feedMode: "live",
    feedLabel: "Live",
    instruments: 20,
    lastAnalysisAt: new Date().toISOString(),
    lastProviderError: null,
    session: {
      at: new Date().toISOString(),
      active: ["london"],
      label: "London",
      newsFilter: { available: false, label: "Unavailable", reason: "None." },
      windows: [],
    },
    storage: {
      candles: 1000,
      signals: 4,
      events: 1,
      activeSignals: 1,
      notifications: 0,
      database: "test.db",
    },
    stream: { clients: 1, maxClients: 10, published: 1, dropped: 0, replaySize: 1, lastEventId: 1 },
    policy: {
      liveExecution: false,
      brokerConnection: false,
      confidenceIsProbability: false,
      volumeFabricated: false,
      newsFilterAvailable: false,
    },
    ...overrides,
  };
}

function liveFeed(overrides: Partial<ExtensionFeed> = {}): ExtensionFeed {
  const signals = [
    liveEngineSignal(),
    liveEngineSignal({
      id: "PS-LIVE-0002",
      market: "crypto",
      symbol: "BTC/USD",
      direction: "BUY",
      entry: 65000,
      stopLoss: 64000,
      takeProfits: [66000, 67000, 68000],
      precision: 2,
      publishedAt: "2026-01-01T11:00:00.000Z",
    }),
    liveEngineSignal({
      id: "PS-LIVE-0003",
      market: "crypto",
      symbol: "ETH/USD",
      direction: "WAIT",
      entry: null,
      stopLoss: null,
      takeProfits: [],
      publishedAt: "2026-01-01T10:00:00.000Z",
    }),
  ];
  return {
    signals,
    byMarket: {
      forex: [signals[0]!],
      crypto: [signals[1]!, signals[2]!],
      "indices-global": [],
      "indices-us": [],
      "gold-silver": [],
    },
    mode: "live",
    feedLabel: "Live",
    source: "engine",
    streamUrl: "http://127.0.0.1:8000/api/v1/stream?channels=signals,engine,market",
    status: statusPayload() as ExtensionFeed["status"],
    generatedAt: new Date().toISOString(),
    loadedAt: new Date().toISOString(),
    warnings: [],
    rejected: [],
    duplicates: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("loadExtensionsFeed", () => {
  it("loads live signals across markets from the local engine", async () => {
    vi.stubEnv("VITE_ENGINE_URL", "http://127.0.0.1:8000");
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/api/v1/engine")) {
        return { ok: true, status: 200, text: async () => JSON.stringify(statusPayload()) };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            feedMode: "live",
            feedLabel: "Live",
            generatedAt: new Date().toISOString(),
            signals: [
              liveEngineSignal(),
              liveEngineSignal({ id: "PS-LIVE-0002", market: "crypto", symbol: "BTC/USD" }),
              { id: "broken" },
            ],
          }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const feed = await loadExtensionsFeed();
    expect(feed.source).toBe("engine");
    expect(feed.mode).toBe("live");
    expect(feed.feedLabel).toBe("Live");
    expect(feed.signals).toHaveLength(2);
    expect(feed.byMarket.forex).toHaveLength(1);
    expect(feed.byMarket.crypto).toHaveLength(1);
    expect(feed.byMarket["gold-silver"]).toEqual([]);
    expect(feed.streamUrl).toContain("/api/v1/stream");
    expect(feed.warnings.some((warning) => /rejected as invalid/i.test(warning))).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("warns about stale, failing or stopped engine state", async () => {
    vi.stubEnv("VITE_ENGINE_URL", "http://127.0.0.1:8000");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/v1/engine")) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify(
                statusPayload({
                  running: false,
                  providerStatus: {
                    ...statusPayload().providerStatus,
                    state: "error",
                    stale: true,
                    lastError: "Socket closed.",
                  },
                }),
              ),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ signals: [liveEngineSignal()] }),
        };
      }),
    );

    const feed = await loadExtensionsFeed();
    expect(feed.warnings.join(" ")).toMatch(/stale market data/i);
    expect(feed.warnings.join(" ")).toMatch(/Provider state: error/i);
    expect(feed.warnings.join(" ")).toMatch(/loops are not running/i);
  });

  it("surfaces feed errors and unsupported payloads instead of falling back to demo", async () => {
    vi.stubEnv("VITE_ENGINE_URL", "http://127.0.0.1:8000");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/v1/engine")) {
          return { ok: false, status: 500, text: async () => "oops" };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ nope: true }) };
      }),
    );
    await expect(loadExtensionsFeed()).rejects.toThrow(/did not contain a signal list/i);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503, text: async () => "down" })),
    );
    await expect(loadExtensionsFeed()).rejects.toThrow(/HTTP 503/i);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/v1/engine")) {
          return { ok: false, status: 500, text: async () => "unavailable" };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify([liveEngineSignal()]) };
      }),
    );
    const feed = await loadExtensionsFeed();
    expect(feed.warnings).toContain(
      "Engine status is unavailable, so provider freshness and stream state cannot be shown.",
    );
  });

  it("uses the honest demo fallback only when no engine URL is configured", async () => {
    vi.stubEnv("VITE_ENGINE_URL", "");
    vi.stubEnv("VITE_SIGNAL_FEED_URL", "");
    vi.stubEnv("VITE_SIGNAL_FEED_MODE", "demo");
    const feed = await loadExtensionsFeed();
    expect(feed.source).toBe("demo");
    expect(feed.mode).toBe("demo");
    expect(feed.warnings.join(" ")).toMatch(/not live data/i);
    expect(feed.signals.length).toBeGreaterThan(0);
    expect(feed.byMarket.forex.length).toBeGreaterThan(0);
  });
});

function renderPage(loader: () => Promise<ExtensionFeed>) {
  return render(
    <MemoryRouter initialEntries={["/extensions"]}>
      <ExtensionsPage loader={loader} />
    </MemoryRouter>,
  );
}

describe("Extensions page", () => {
  it("renders the live Extensions hub with By Market sections and both brokers", async () => {
    const user = userEvent.setup();
    const loader = vi.fn(async () => liveFeed());
    renderPage(loader);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /live signals, by market and by broker/i,
    );
    const status = await screen.findByTestId("extension-feed-status");
    expect(status).toHaveTextContent(/live feed/i);
    expect(status).toHaveTextContent(/engine running/i);

    const brokerPanel = screen.getByTestId("extension-broker-panel");
    expect(brokerPanel).toHaveTextContent(/Deriv extension/i);
    expect(brokerPanel).toHaveTextContent(/read-only PAT \+ OTP/i);
    expect(brokerPanel).toHaveTextContent(/Live · Live/i);

    await user.click(screen.getByRole("tab", { name: /Exness/i }));
    expect(screen.getByTestId("extension-broker-panel")).toHaveTextContent(
      /Exness extension/i,
    );
    expect(screen.getByTestId("extension-broker-panel")).toHaveTextContent(
      /no verified public api|does not connect to Exness/i,
    );
    expect(screen.getByTestId("extension-broker-panel")).toHaveTextContent(
      /not an Exness price feed/i,
    );

    const forexCard = screen.getByTestId("extension-market-forex");
    expect(forexCard).toHaveAccessibleName(/Forex live signals for Exness/i);
    expect(forexCard).toHaveTextContent(/EUR\/USD/);
    expect(forexCard).toHaveTextContent(/Exness · manual execution/i);

    const cryptoCard = screen.getByTestId("extension-market-crypto");
    expect(cryptoCard).toHaveTextContent(/2 published setups/i);
    expect(cryptoCard).toHaveTextContent(/BTC\/USD/);

    expect(screen.getByTestId("extension-market-gold-silver")).toHaveTextContent(
      /No published setups/i,
    );
    expect(document.querySelector('a[href="/signals/forex#signal-board"]')).not.toBeNull();
  });

  it("shows an error and retries without pretending demo data is live", async () => {
    const user = userEvent.setup();
    const loader = vi
      .fn<() => Promise<ExtensionFeed>>()
      .mockRejectedValueOnce(new Error("The local engine signal feed could not be reached."))
      .mockResolvedValueOnce(liveFeed());
    renderPage(loader);

    const alert = await screen.findByTestId("extension-feed-error");
    expect(alert).toHaveTextContent(/live feed unavailable/i);
    expect(alert).toHaveTextContent(/could not be reached/i);
    expect(screen.getByTestId("extension-market-forex")).toHaveTextContent(
      /No published setups/i,
    );
    expect(screen.getByTestId("extension-feed-status")).toHaveTextContent(/Unavailable/i);

    await user.click(within(alert).getByRole("button", { name: /try again/i }));
    await waitFor(() =>
      expect(screen.queryByTestId("extension-feed-error")).not.toBeInTheDocument(),
    );
    expect(loader).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("extension-market-forex")).toHaveTextContent(/EUR\/USD/);
  });

  it("renders warnings without hiding the live feed", async () => {
    renderPage(async () =>
      liveFeed({ warnings: ["The market overview is temporarily unavailable."] }),
    );
    expect(await screen.findByText(/market overview is temporarily unavailable/i)).toBeInTheDocument();
    expect(screen.getByTestId("extension-market-forex")).toHaveTextContent(/EUR\/USD/);
  });

  it("shows loading placeholders before the feed resolves", () => {
    renderPage(() => new Promise<ExtensionFeed>(() => {}));
    expect(screen.getByTestId("extension-market-forex")).toHaveTextContent(/Loading live setups/i);
    expect(screen.getByTestId("extension-feed-status")).toHaveTextContent(/Loading/i);
  });
});

class MockEventSource {
  static instances: MockEventSource[] = [];
  listeners = new Map<string, Array<(event: MessageEvent<string>) => void>>();
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    MockEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }
  removeEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((item) => item !== listener),
    );
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: string) {
    const event = { data } as MessageEvent<string>;
    for (const listener of this.listeners.get(type) ?? []) listener(event);
    for (const listener of this.listeners.get(type === "open" ? "open" : "__none__") ?? []) listener(event);
  }
  open() {
    this.onopen?.();
  }
  fail() {
    this.onerror?.();
  }
}

describe("Extensions live stream", () => {
  it("updates signals, status and stream state from server events", async () => {
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
    const loader = vi.fn(async () => liveFeed());
    renderPage(loader);

    await screen.findByTestId("extension-market-forex");
    await waitFor(() => expect(MockEventSource.instances).toHaveLength(1));
    const source = MockEventSource.instances[0]!;
    expect(source.url).toContain("/api/v1/stream");

    act(() => source.open());
    expect(screen.getByTestId("extension-feed-status")).toHaveTextContent(/Stream live/i);

    const incoming = liveEngineSignal({
      id: "PS-LIVE-9999",
      symbol: "GBP/USD",
      publishedAt: new Date().toISOString(),
    });
    act(() =>
      source.emit(
        "signal.created",
        JSON.stringify({ signal: incoming }),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId("extension-market-forex")).toHaveTextContent(/GBP\/USD/),
    );

    act(() => source.emit("signal.updated", "{bad-json"));
    act(() => source.emit("signal.created", JSON.stringify({ signal: { id: "bad" } })));

    act(() =>
      source.emit(
        "engine.status",
        JSON.stringify(statusPayload({ feedLabel: "Live", lastAnalysisAt: new Date().toISOString() })),
      ),
    );

    act(() => source.fail());
    expect(screen.getByTestId("extension-feed-status")).toHaveTextContent(/Reconnecting/i);

    // stream.gap triggers a fresh snapshot load.
    act(() => source.emit("stream.gap", ""));
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
  });
});
