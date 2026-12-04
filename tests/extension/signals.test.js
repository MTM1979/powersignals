// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  MARKET_LABELS,
  SIGNALS,
  formatAge,
  formatPlan,
  formatPrice,
  formatTime,
  getSignals,
  modeLabel,
  statusLabel,
  statusTone,
} from "../../extension/lib/signals.js";

describe("bundled demo feed", () => {
  it("contains complete plans for every supported market", () => {
    expect(SIGNALS.length).toBeGreaterThanOrEqual(7);

    for (const market of Object.keys(MARKET_LABELS)) {
      expect(getSignals(market).length).toBeGreaterThan(0);
    }

    for (const signal of SIGNALS) {
      expect(Object.keys(MARKET_LABELS)).toContain(signal.market);
      expect(["BUY", "SELL", "WAIT"]).toContain(signal.direction);
      expect(signal.mode).toBe("demo");
      expect(signal.source).toBeTruthy();
      expect(signal.precision).toBeGreaterThanOrEqual(0);
      expect(Number.isNaN(Date.parse(signal.publishedAt))).toBe(false);

      if (signal.direction === "WAIT") {
        expect(signal.entry).toBeNull();
        expect(signal.stopLoss).toBeNull();
        expect(signal.takeProfits).toHaveLength(0);
        expect(signal.riskReward).toBeNull();
      } else {
        expect(signal.takeProfits).toHaveLength(4);
        if (signal.direction === "BUY") {
          expect(signal.stopLoss).toBeLessThan(signal.entry);
          expect(signal.takeProfits[0]).toBeGreaterThan(signal.entry);
        } else {
          expect(signal.stopLoss).toBeGreaterThan(signal.entry);
          expect(signal.takeProfits[0]).toBeLessThan(signal.entry);
        }
      }
    }
  });

  it("does not mix markets when filtered", () => {
    const forex = getSignals("forex");
    expect(forex.length).toBeGreaterThan(0);
    expect(forex.every((signal) => signal.market === "forex")).toBe(true);
    expect(getSignals("all")).toHaveLength(SIGNALS.length);
  });

  it("formats a copyable plan with an explicit demo and risk label", () => {
    const plan = formatPlan(SIGNALS[0]);

    expect(plan).toContain(`${SIGNALS[0].symbol} ${SIGNALS[0].direction}`);
    expect(plan).toContain("Entry");
    expect(plan).toContain("Stop loss");
    expect(plan).toContain("TP4");
    expect(plan).toMatch(/demo feed/i);
    expect(plan).toMatch(/not financial advice/i);
    expect(plan).toMatch(/manually/i);
    expect(plan).not.toMatch(/token|password|account/i);
  });

  it("states that a WAIT idea has no levels", () => {
    const wait = SIGNALS.find((signal) => signal.direction === "WAIT");
    expect(wait).toBeTruthy();

    const plan = formatPlan(wait);
    expect(plan).toContain("WAIT");
    expect(plan).toMatch(/no entry, stop or take-profit/i);
    expect(plan).not.toMatch(/^Entry/m);
  });

  it("formats prices, ages, modes and statuses for the popup and overlay", () => {
    expect(formatPrice(1.0868, 5)).toBe("1.08680");
    expect(formatPrice(null, 5)).toBe("—");
    expect(formatTime("2026-01-02T03:04:05.000Z")).toBe(
      "2026-01-02 03:04 UTC",
    );
    expect(formatAge("2026-01-02T03:00:00.000Z", Date.parse("2026-01-02T03:12:00.000Z"))).toBe(
      "12m ago",
    );
    expect(modeLabel("demo")).toBe("Demo");
    expect(modeLabel("delayed")).toBe("Delayed");
    expect(modeLabel("live")).toBe("Live");
    expect(statusLabel("active")).toBe("Active");
    expect(statusLabel("tp1")).toBe("TP1 reached");
    expect(statusLabel("sl")).toBe("Stopped out");
    expect(statusLabel("cancelled")).toBe("Cancelled");
    expect(statusLabel("expired")).toBe("Expired");
    expect(statusLabel("unknown")).toBe("Unknown");
    expect(statusTone("active")).toBe("active");
    expect(statusTone("sl")).toBe("loss");
    expect(statusTone("cancelled")).toBe("neutral");
    expect(statusTone("tp2")).toBe("win");
  });
});
