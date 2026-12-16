// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  normalizeEngineSignal,
  normalizeEngineSnapshot,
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
});
