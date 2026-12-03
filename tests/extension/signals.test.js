// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  MARKET_LABELS,
  SIGNALS,
  formatPlan,
  formatPrice,
  getSignals,
  statusLabel,
} from "../../extension/lib/signals.js";

describe("bundled demo feed", () => {
  it("contains complete plans for every supported market", () => {
    expect(SIGNALS.length).toBeGreaterThanOrEqual(7);

    for (const market of Object.keys(MARKET_LABELS)) {
      expect(getSignals(market).length).toBeGreaterThan(0);
    }

    for (const signal of SIGNALS) {
      expect(Object.keys(MARKET_LABELS)).toContain(signal.market);
      expect(["BUY", "SELL"]).toContain(signal.side);
      expect(signal.targets).toHaveLength(4);
      expect(signal.precision).toBeGreaterThanOrEqual(0);

      if (signal.side === "BUY") {
        expect(signal.stop).toBeLessThan(signal.entry);
        expect(signal.targets[0]).toBeGreaterThan(signal.entry);
      } else {
        expect(signal.stop).toBeGreaterThan(signal.entry);
        expect(signal.targets[0]).toBeLessThan(signal.entry);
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

    expect(plan).toContain(`${SIGNALS[0].symbol} ${SIGNALS[0].side}`);
    expect(plan).toContain("Entry");
    expect(plan).toContain("Stop");
    expect(plan).toContain("TP4");
    expect(plan).toContain("demo feed");
    expect(plan).toMatch(/not financial advice/i);
    expect(plan).toMatch(/manually/i);
    expect(plan).not.toMatch(/token|password|account/i);
  });

  it("formats prices and statuses for the popup and overlay", () => {
    expect(formatPrice(1.0868, 5)).toBe("1.08680");
    expect(statusLabel("active")).toBe("Active");
    expect(statusLabel("tp1")).toBe("TP1 reached");
    expect(statusLabel("sl")).toBe("Stopped out");
    expect(statusLabel("unknown")).toBe("Unknown");
  });
});
