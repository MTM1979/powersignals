// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ENGINE_LIMITS,
  EngineFeed,
  normalizeEngineSnapshot,
  normalizeEngineSignal,
} from "../../extension/lib/engine.js";

function engineSignal(overrides = {}) {
  return {
    id: "PS-FX-1001",
    market: "forex",
    symbol: "EUR/USD",
    direction: "BUY",
    timeframe: "15m",
    entry: 1.1,
    stopLoss: 1.09,
    takeProfits: [1.11, 1.12, 1.13],
    precision: 5,
    status: "active",
    publishedAt: "2026-01-01T11:00:00.000Z",
    riskReward: 3,
    mode: "simulated",
    source: "simulated-engine",
    note: "Closed-candle confirmation.",
    engine: {
      strategy: "ema_trend",
      strategyLabel: "EMA trend following",
      confidence: 82,
      confidenceBand: "strong",
      confidenceLabel: "Strong",
      lifecycleState: "ACTIVE",
      candleState: "candle_confirmed",
      candleStateLabel: "Closed-candle confirmed",
      feedMode: "simulated",
      feedLabel: "Simulated",
      stale: false,
      updatedAt: "2026-01-01T11:01:00.000Z",
    },
    ...overrides,
  };
}

describe("extension engine feed", () => {
  it("normalizes a three-target engine signal", () => {
    const signal = normalizeEngineSignal(engineSignal());

    expect(signal).not.toBeNull();
    expect(signal.takeProfits).toHaveLength(3);
    expect(signal.engine).toMatchObject({
      strategyLabel: "EMA trend following",
      confidence: 82,
      confidenceBand: "strong",
      lifecycleState: "ACTIVE",
      stale: false,
    });
    expect(signal).not.toHaveProperty("engine.strategy");
  });

  it("rejects invalid identity, modes and level geometry", () => {
    const cases = [
      { id: "" },
      { market: "stocks" },
      { direction: "HOLD" },
      { timeframe: "2h" },
      { status: "pending" },
      { mode: "realtime" },
      { takeProfits: [1.11, 1.12] },
      { takeProfits: [1.11, 1.12, 1.13, 1.14, 1.15] },
      { direction: "WAIT" },
      { precision: 12 },
      { publishedAt: "not-a-date" },
    ];

    for (const override of cases) {
      expect(normalizeEngineSignal(engineSignal(override)), JSON.stringify(override)).toBeNull();
    }
  });

  it("keeps the newest duplicate and drops malformed rows", () => {
    const snapshot = normalizeEngineSnapshot({
      signals: [
        engineSignal(),
        engineSignal({
          publishedAt: "2026-01-01T12:00:00.000Z",
          note: "Newer publication.",
        }),
        { id: "broken" },
      ],
      feedMode: "simulated",
      feedLabel: "Simulated",
      generatedAt: "2026-01-01T12:01:00.000Z",
      source: "simulated-engine",
    });

    expect(snapshot).not.toBeNull();
    expect(snapshot.signals).toHaveLength(1);
    expect(snapshot.signals[0].note).toBe("Newer publication.");
    expect(snapshot.feedMode).toBe("simulated");
    expect(snapshot.feedLabel).toBe("Simulated");
    expect(normalizeEngineSnapshot({ signals: "nope" })).toBeNull();
  });

  it("drops unknown engine metadata fields and accepts optional levels", () => {
    const wait = engineSignal({
      id: "PS-FX-WAIT",
      direction: "WAIT",
      entry: null,
      stopLoss: null,
      takeProfits: [],
      riskReward: null,
      engine: {
        strategyLabel: "Range watch",
        confidence: 140,
        confidenceBand: "unknown",
        feedMode: "realtime",
        stale: true,
        updatedAt: "bad-date",
        secret: "drop-me",
      },
    });
    const signal = normalizeEngineSignal(wait);
    expect(signal).not.toBeNull();
    expect(signal.takeProfits).toEqual([]);
    expect(signal.riskReward).toBeNull();
    expect(signal.engine).toMatchObject({
      confidence: 100,
      confidenceBand: null,
      feedMode: null,
      stale: true,
      updatedAt: null,
    });
    expect(signal.engine).not.toHaveProperty("secret");
    expect(normalizeEngineSignal("not an object")).toBeNull();
    expect(normalizeEngineSnapshot(null)).toBeNull();
  });

  it("caps snapshot rows and defaults missing metadata", () => {
    const rows = Array.from({ length: ENGINE_LIMITS.maxSignals + 5 }, (_, index) =>
      engineSignal({ id: `PS-FX-${1000 + index}` }),
    );
    const snapshot = normalizeEngineSnapshot({ signals: rows });
    expect(snapshot.signals).toHaveLength(ENGINE_LIMITS.maxSignals);
    expect(snapshot.feedMode).toBe("simulated");
    expect(snapshot.feedLabel).toBe("Simulated");
    expect(snapshot.generatedAt).toBeNull();
  });
});

function jsonResponse(body, { status = 200 } = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return name.toLowerCase() === "content-length" ? String(text.length) : null;
      },
    },
    async text() {
      return text;
    },
    async json() {
      return JSON.parse(text);
    },
  };
}

function snapshotPayload(overrides = {}) {
  return {
    signals: [engineSignal()],
    feedMode: "live",
    feedLabel: "Live",
    generatedAt: new Date().toISOString(),
    source: "deriv",
    disclaimer: "Informational only.",
    ...overrides,
  };
}

class FakeWebSocket {
  static instances = [];
  static throwOnConstruct = false;
  readyState = 0;
  listeners = new Map();
  closedWith = null;
  constructor(url) {
    if (FakeWebSocket.throwOnConstruct) throw new Error("blocked");
    this.url = url;
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type, listener) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
  close(code, reason) {
    this.closedWith = [code, reason];
    this.readyState = 3;
    this.emit("close");
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWebSocket.instances = [];
  FakeWebSocket.throwOnConstruct = false;
});

describe("EngineFeed snapshots", () => {
  it("fetches, caches and exposes a fresh engine snapshot", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(snapshotPayload()));
    vi.stubGlobal("fetch", fetchMock);
    const changes = [];
    const feed = new EngineFeed({
      baseUrl: "http://127.0.0.1:8000/",
      streamUrl: "ws://127.0.0.1:8000/api/v1/ws",
      onChange: () => changes.push(feed.describe()),
    });

    expect(feed.describe()).toMatchObject({
      enabled: true,
      available: false,
      stale: true,
      connected: false,
    });
    expect(feed.snapshot()).toBeNull();

    const first = await feed.ensureFresh();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://127.0.0.1:8000/api/v1/signals?format=feed&limit=300",
    );
    expect(first.signals).toHaveLength(1);
    expect(first.meta).toMatchObject({
      feedMode: "live",
      feedLabel: "Live",
      source: "deriv",
    });
    expect(first.status).toMatchObject({
      available: true,
      stale: false,
      error: null,
    });
    expect(changes.length).toBe(1);

    const cached = await feed.ensureFresh();
    expect(cached).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await feed.ensureFresh({ force: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shares an in-flight request between concurrent callers", async () => {
    let resolve;
    const fetchMock = vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const feed = new EngineFeed({ baseUrl: "http://127.0.0.1:8000" });

    const a = feed.ensureFresh();
    const b = feed.ensureFresh();
    resolve(jsonResponse(snapshotPayload()));
    const [first, second] = await Promise.all([a, b]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
  });

  it("records HTTP, payload and network errors without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse("down", { status: 503 })),
    );
    const feed = new EngineFeed({ baseUrl: "http://127.0.0.1:8000" });
    await expect(feed.ensureFresh()).resolves.toBeNull();
    expect(feed.error).toMatch(/HTTP 503/);
    expect(feed.describe().error).toMatch(/HTTP 503/);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ nope: true })),
    );
    await feed.ensureFresh({ force: true });
    expect(feed.error).toMatch(/no signal list/i);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connection refused");
      }),
    );
    await feed.ensureFresh({ force: true });
    expect(feed.error).toBe("connection refused");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw "string failure";
      }),
    );
    await feed.ensureFresh({ force: true });
    expect(feed.error).toMatch(/could not be reached/i);
  });

  it("marks an old snapshot stale and merges incoming signals", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(snapshotPayload({ generatedAt: "2020-01-01T00:00:00.000Z" })),
      ),
    );
    const feed = new EngineFeed({ baseUrl: "http://127.0.0.1:8000" });
    await feed.ensureFresh();
    expect(feed.describe().stale).toBe(true);

    feed.merge(engineSignal({ id: "PS-FX-2000", publishedAt: "2026-01-02T00:00:00.000Z" }));
    feed.merge(engineSignal({ id: "PS-FX-2000", publishedAt: "2026-01-03T00:00:00.000Z" }));
    expect(feed.signals).toHaveLength(2);
    expect(feed.signals[0].id).toBe("PS-FX-2000");
    expect(feed.signals[0].publishedAt).toBe("2026-01-03T00:00:00.000Z");
    expect(feed.lastEventAt).not.toBeNull();
  });

  it("ignores a failing change listener", () => {
    const feed = new EngineFeed({
      baseUrl: "http://127.0.0.1:8000",
      onChange: () => {
        throw new Error("listener failed");
      },
    });
    expect(() => feed.notify()).not.toThrow();
  });
});

describe("EngineFeed stream", () => {
  it("connects, processes stream messages and stops cleanly", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const fetchMock = vi.fn(async () => jsonResponse(snapshotPayload()));
    vi.stubGlobal("fetch", fetchMock);
    const feed = new EngineFeed({
      baseUrl: "http://127.0.0.1:8000",
      streamUrl: "ws://127.0.0.1:8000/api/v1/ws",
    });

    await feed.start();
    await feed.start();
    expect(FakeWebSocket.instances).toHaveLength(1);
    const socket = FakeWebSocket.instances[0];
    socket.readyState = 1;
    socket.emit("open");
    expect(feed.describe()).toMatchObject({ connected: true, reconnects: 0, error: null });

    socket.emit("message", { data: "not-json" });
    socket.emit("message", { data: JSON.stringify({ type: "unknown" }) });
    socket.emit("message", { data: JSON.stringify({ type: "stream.ready" }) });
    socket.emit("message", { data: JSON.stringify({ type: "heartbeat" }) });
    expect(feed.lastEventAt).not.toBeNull();

    socket.emit("message", {
      data: JSON.stringify({
        type: "signal.created",
        data: {
          signal: engineSignal({ id: "PS-FX-3000", publishedAt: "2026-01-04T00:00:00.000Z" }),
        },
      }),
    });
    expect(feed.signals.some((signal) => signal.id === "PS-FX-3000")).toBe(true);

    socket.emit("message", { data: JSON.stringify({ type: "signal.created", data: { signal: { id: "bad" } } }) });
    socket.emit("message", { data: JSON.stringify({ type: "stream.gap" }) });
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    feed.stop();
    expect(socket.closedWith?.[0]).toBe(1000);
    expect(feed.socket).toBeNull();
    expect(feed.started).toBe(false);
  });

  it("schedules bounded reconnects and handles constructor or socket errors", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(snapshotPayload())));
    const feed = new EngineFeed({
      baseUrl: "http://127.0.0.1:8000",
      streamUrl: "ws://127.0.0.1:8000/api/v1/ws",
    });

    await feed.start();
    const socket = FakeWebSocket.instances[0];
    socket.emit("error");
    expect(socket.closedWith).not.toBeNull();
    expect(feed.reconnectTimer).not.toBeNull();
    expect(feed.reconnects).toBe(1);
    feed.stop();
    expect(feed.reconnectTimer).toBeNull();

    feed.started = true;
    feed.reconnects = ENGINE_LIMITS.maxReconnects;
    feed.scheduleReconnect();
    expect(feed.reconnectTimer).toBeNull();

    feed.reconnects = 0;
    feed.socket = null;
    FakeWebSocket.throwOnConstruct = true;
    feed.connect();
    expect(feed.reconnects).toBe(1);
    feed.stop();
    vi.useRealTimers();
  });

  it("does not open a socket when inactive or unsupported", async () => {
    const feed = new EngineFeed({ streamUrl: "" });
    feed.connect();
    expect(feed.socket).toBeNull();

    vi.stubGlobal("WebSocket", undefined);
    feed.started = true;
    feed.streamUrl = "ws://127.0.0.1:8000/api/v1/ws";
    feed.connect();
    expect(feed.socket).toBeNull();
  });
});
