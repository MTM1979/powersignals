// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ingestSignals, parseSignal } from "../signals/schema";

const NOW = Date.parse("2026-01-01T12:00:00.000Z");

function directional(overrides: Record<string, unknown> = {}) {
  return {
    id: "PS-TEST-1001",
    market: "forex",
    symbol: "EUR/USD",
    direction: "BUY",
    timeframe: "1h",
    entry: 1.1,
    stopLoss: 1.09,
    takeProfits: [1.11, 1.12, 1.13, 1.14],
    precision: 5,
    status: "active",
    publishedAt: "2026-01-01T11:00:00.000Z",
    riskReward: 3.4,
    mode: "demo",
    source: "Test generator",
    note: "A complete test plan.",
    ...overrides,
  };
}

function wait(overrides: Record<string, unknown> = {}) {
  return {
    id: "PS-TEST-1002",
    market: "forex",
    symbol: "USD/CAD",
    direction: "WAIT",
    timeframe: "1h",
    entry: null,
    stopLoss: null,
    takeProfits: [],
    precision: 5,
    status: "active",
    publishedAt: "2026-01-01T11:30:00.000Z",
    riskReward: null,
    mode: "demo",
    source: "Test generator",
    note: "Watching brief.",
    ...overrides,
  };
}

function engineMeta(overrides: Record<string, unknown> = {}) {
  return {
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
    dataAt: "2026-01-01T11:55:00.000Z",
    updatedAt: "2026-01-01T11:56:00.000Z",
    stale: false,
    atr: 0.0021,
    spreadCost: 0.00001,
    instrumentKey: "frxEURUSD",
    evidence: ["H4 bias aligned", "H1 EMA stack bullish"],
    overrides: [],
    score: {
      direction: "BUY",
      confidence: 82,
      band: "strong",
      bandLabel: "Strong",
      publishable: true,
      components: [
        {
          key: "trend",
          label: "EMA / ADX trend",
          weight: 0.22,
          score: 0.9,
          weighted: 0.198,
          group: "trend",
          note: "Price above the EMA stack.",
        },
      ],
      conflicts: [],
      correlationPenalty: 0,
      explanation: "Trend and momentum agree on the closed candle.",
      disclaimer: "Deterministic setup score, not a win probability.",
    },
    events: [
      {
        signalId: "PS-TEST-1001",
        from: "NEW",
        to: "ACTIVE",
        at: "2026-01-01T11:56:00.000Z",
        price: 1.1,
        reason: "Signal validated and active.",
        candleTime: "2026-01-01T11:55:00.000Z",
        sequence: 1,
      },
    ],
    ...overrides,
  };
}

describe("signal schema", () => {
  it("accepts a complete directional plan and drops unknown keys", () => {
    const result = parseSignal({ ...directional(), injected: "ignore me" }, { now: NOW });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.signal).toMatchObject({
      id: "PS-TEST-1001",
      direction: "BUY",
      entry: 1.1,
      stopLoss: 1.09,
      takeProfits: [1.11, 1.12, 1.13, 1.14],
      mode: "demo",
    });
    expect(result.signal).not.toHaveProperty("injected");
  });

  it("accepts a WAIT idea only when every level is absent", () => {
    const accepted = parseSignal(wait(), { now: NOW });
    expect(accepted.ok).toBe(true);

    const rejected = parseSignal(wait({ entry: 1.2 }), { now: NOW });
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.issues.map((item) => item.path)).toContain("entry");

    const withTargets = parseSignal(wait({ takeProfits: [1.2] }), { now: NOW });
    expect(withTargets.ok).toBe(false);
  });

  it("rejects malformed identity, direction, mode and publish time", () => {
    const cases: Array<Record<string, unknown>> = [
      { id: "x" },
      { symbol: "" },
      { direction: "HOLD" },
      { timeframe: "2h" },
      { status: "pending" },
      { mode: "production" },
      { precision: 9 },
      { publishedAt: "not-a-date" },
      { publishedAt: "2026-01-01T13:00:00.000Z" },
      { riskReward: 0 },
      { source: "" },
    ];

    for (const override of cases) {
      const result = parseSignal(directional(override), { now: NOW });
      expect(result.ok, JSON.stringify(override)).toBe(false);
    }
  });

  it("rejects geometrically invalid BUY and SELL plans", () => {
    const buyStop = parseSignal(directional({ stopLoss: 1.2 }), { now: NOW });
    expect(buyStop.ok).toBe(false);

    const buyOrder = parseSignal(
      directional({ takeProfits: [1.12, 1.11, 1.13, 1.14] }),
      { now: NOW },
    );
    expect(buyOrder.ok).toBe(false);

    const sell = parseSignal(
      directional({
        direction: "SELL",
        entry: 1.1,
        stopLoss: 1.11,
        takeProfits: [1.09, 1.08, 1.07, 1.06],
      }),
      { now: NOW },
    );
    expect(sell.ok).toBe(true);

    const sellStop = parseSignal(
      directional({
        direction: "SELL",
        entry: 1.1,
        stopLoss: 1.09,
        takeProfits: [1.09, 1.08, 1.07, 1.06],
      }),
      { now: NOW },
    );
    expect(sellStop.ok).toBe(false);
  });

  it("accepts three targets and validated engine metadata", () => {
    const three = parseSignal(
      directional({ takeProfits: [1.11, 1.12, 1.13] }),
      { now: NOW },
    );
    expect(three.ok).toBe(true);

    const engine = parseSignal(
      directional({ mode: "simulated", engine: engineMeta() }),
      { now: NOW },
    );
    expect(engine.ok).toBe(true);
    if (!engine.ok) return;
    expect(engine.signal.engine).toMatchObject({
      strategy: "ema_trend",
      confidence: 82,
      confidenceBand: "strong",
      lifecycleState: "ACTIVE",
      candleState: "candle_confirmed",
      feedMode: "simulated",
      stale: false,
    });
    expect(engine.signal.engine?.score?.components).toHaveLength(1);
    expect(engine.signal.engine?.events?.[0]?.to).toBe("ACTIVE");

    const fiveTargets = parseSignal(
      directional({ takeProfits: [1.11, 1.12, 1.13, 1.14, 1.15] }),
      { now: NOW },
    );
    expect(fiveTargets.ok).toBe(false);
  });

  it("rejects malformed engine metadata instead of trusting it", () => {
    const cases: Array<Record<string, unknown>> = [
      { confidence: 101 },
      { confidenceBand: "certain" },
      { candleState: "maybe" },
      { lifecycleState: "DONE" },
      { feedMode: "realtime" },
      { stale: "no" },
      { strategy: "" },
      { score: { ...engineMeta().score, confidence: -1 } },
      { events: [{ to: "ACTIVE" }] },
      { atr: -1 },
    ];

    for (const override of cases) {
      const result = parseSignal(
        directional({ engine: engineMeta(override) }),
        { now: NOW },
      );
      expect(result.ok, JSON.stringify(override)).toBe(false);
    }
  });

  it("reports invalid entries and de-duplicates by id and content", () => {
    const result = ingestSignals(
      [
        directional(),
        directional({ symbol: "GBP/USD" }),
        directional({ id: "PS-TEST-1003", symbol: "GBP/USD" }),
        directional({ id: "PS-TEST-1004", symbol: "AUD/USD" }),
        directional({ id: "PS-TEST-1005", symbol: "GBP/USD" }),
        { id: "broken" },
      ],
      { now: NOW },
    );

    expect(result.error).toBeNull();
    expect(result.signals.map((signal) => signal.id)).toEqual([
      "PS-TEST-1001",
      "PS-TEST-1003",
      "PS-TEST-1004",
    ]);
    expect(result.duplicates).toEqual([
      { index: 1, id: "PS-TEST-1001", reason: "id" },
      { index: 4, id: "PS-TEST-1005", reason: "content" },
    ]);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.index).toBe(5);
  });

  it("caps oversized batches and rejects non-array payloads", () => {
    const many = Array.from({ length: 5 }, (_, index) =>
      directional({ id: `PS-TEST-20${index}`, symbol: `PAIR${index}` }),
    );
    const result = ingestSignals(many, { now: NOW, maxSignals: 2 });

    expect(result.signals).toHaveLength(2);
    expect(result.truncated).toBe(3);

    const notArray = ingestSignals({ signals: many }, { now: NOW });
    expect(notArray.error).toMatch(/array/i);
    expect(notArray.signals).toHaveLength(0);
  });
});
