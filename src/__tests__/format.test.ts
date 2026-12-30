import { describe, expect, it } from "vitest";
import type { SignalStatus } from "../data/types";
import {
  clamp,
  confidenceTone,
  formatCompactNumber,
  formatCurrency,
  formatMinutesAgo,
  formatPercent,
  formatPrice,
  formatRiskReward,
  formatShortDate,
  formatSignalAge,
  formatSigned,
  formatSignedPercent,
  formatUtcTime,
  hashString,
  modeDescription,
  modeLabel,
  statusLabel,
  statusTone,
  targetsReached,
  unitSuffix,
} from "../utils/format";

describe("number and price formatters", () => {
  it("formats valid prices and returns a dash for missing or non-finite values", () => {
    expect(formatPrice(1.105, 5)).toBe("1.10500");
    // The second call reuses the cached formatter for the same precision.
    expect(formatPrice(1234.5, 5)).toBe("1,234.50000");
    expect(formatPrice(1234.5, 2)).toBe("1,234.50");
    expect(formatPrice(null, 2)).toBe("—");
    expect(formatPrice(undefined, 2)).toBe("—");
    expect(formatPrice(Number.NaN, 2)).toBe("—");
    expect(formatPrice(Number.POSITIVE_INFINITY, 2)).toBe("—");
  });

  it("formats risk/reward, signed values, compact numbers, currency and percentages", () => {
    expect(formatRiskReward(2.25)).toBe("2.3R");
    expect(formatRiskReward(0)).toBe("0.0R");
    expect(formatRiskReward(null)).toBe("—");
    expect(formatRiskReward(undefined)).toBe("—");
    expect(formatRiskReward(Number.NaN)).toBe("—");

    expect(formatSigned(12.3, "pips")).toBe("+12.3 pips");
    expect(formatSigned(-4, "pips", 2)).toBe("-4.00 pips");
    expect(formatSigned(1.5, "%", 0)).toBe("+2%");
    expect(formatSigned(3, "pts")).toBe("+3.0 pts");
    expect(formatSigned(0, "pts")).toBe("0.0 pts");

    expect(formatCompactNumber(33000)).toBe("33K");
    expect(formatCurrency(1234.5)).toBe("$1,235");
    expect(formatCurrency(1234.5, 2)).toBe("$1,234.50");
    expect(formatPercent(42)).toBe("42%");
    expect(formatPercent(42.125, 2)).toBe("42.13%");

    expect(formatSignedPercent(1.5)).toBe("+1.50%");
    expect(formatSignedPercent(-0.25, 1)).toBe("-0.3%");
    expect(formatSignedPercent(0)).toBe("0.00%");
    expect(formatSignedPercent(null)).toBe("—");
    expect(formatSignedPercent(undefined)).toBe("—");
    expect(formatSignedPercent(Number.NaN)).toBe("—");
  });
});

describe("time formatters", () => {
  it("formats relative ages across unit boundaries", () => {
    expect(formatMinutesAgo(0)).toBe("just now");
    expect(formatMinutesAgo(0.5)).toBe("just now");
    expect(formatMinutesAgo(1)).toBe("1m ago");
    expect(formatMinutesAgo(59.4)).toBe("59m ago");
    expect(formatMinutesAgo(60)).toBe("1h ago");
    expect(formatMinutesAgo(90)).toBe("2h ago");
    expect(formatMinutesAgo(1439)).toBe("24h ago");
    expect(formatMinutesAgo(1440)).toBe("1d ago");
    expect(formatMinutesAgo(4320)).toBe("3d ago");
  });

  it("derives signal age from publication time and handles invalid values", () => {
    const now = Date.parse("2026-01-01T12:00:00.000Z");
    expect(formatSignalAge("2026-01-01T11:45:00.000Z", now)).toBe("15m ago");
    expect(formatSignalAge("2026-01-01T13:00:00.000Z", now)).toBe("just now");
    expect(formatSignalAge("not-a-date", now)).toBe("unknown age");
  });

  it("formats UTC and short dates", () => {
    const iso = "2026-01-01T10:30:00.000Z";
    expect(formatUtcTime(iso)).toMatch(/1 Jan/);
    expect(formatUtcTime(iso)).toMatch(/UTC/);
    expect(formatShortDate(iso)).toBe("1 Jan");
  });
});

describe("signal status, mode and tone helpers", () => {
  const cases: Array<[SignalStatus, string, string, number]> = [
    ["active", "Active", "active", 0],
    ["tp1", "TP1 reached", "win", 1],
    ["tp2", "TP2 reached", "win", 2],
    ["tp3", "TP3 reached", "win", 3],
    ["tp4", "TP4 reached", "win", 4],
    ["sl", "Stopped out", "loss", 0],
    ["closed", "Closed", "neutral", 0],
    ["cancelled", "Cancelled", "neutral", 0],
    ["expired", "Expired", "neutral", 0],
  ];

  it("maps every status to its label, tone and reached target count", () => {
    for (const [status, label, tone, reached] of cases) {
      expect(statusLabel(status)).toBe(label);
      expect(statusTone(status)).toBe(tone);
      expect(targetsReached(status)).toBe(reached);
    }
  });

  it("labels and describes every feed mode", () => {
    expect(modeLabel("live")).toBe("Live");
    expect(modeLabel("delayed")).toBe("Delayed");
    expect(modeLabel("simulated")).toBe("Simulated");
    expect(modeLabel("historical")).toBe("Historical");
    expect(modeLabel("demo")).toBe("Demo");

    expect(modeDescription("live")).toMatch(/declares this data live/i);
    expect(modeDescription("delayed")).toMatch(/declares this data delayed/i);
    expect(modeDescription("simulated")).toMatch(/Deterministic simulated/i);
    expect(modeDescription("historical")).toMatch(/Completed historical/i);
    expect(modeDescription("demo")).toMatch(/Deterministic sample/i);
  });

  it("maps confidence bands to tones and units to suffixes", () => {
    expect(confidenceTone("very_strong")).toBe("very-strong");
    expect(confidenceTone("strong")).toBe("strong");
    expect(confidenceTone("moderate")).toBe("moderate");
    expect(confidenceTone("no_trade")).toBe("none");
    expect(confidenceTone(null)).toBe("none");
    expect(confidenceTone(undefined)).toBe("none");

    expect(unitSuffix("pips")).toBe("pips");
    expect(unitSuffix("%")).toBe("%");
    expect(unitSuffix("pts")).toBe("pts");
  });
});

describe("miscellaneous helpers", () => {
  it("hashes strings deterministically and clamps values", () => {
    expect(hashString("powersignals")).toBe(hashString("powersignals"));
    expect(hashString("powersignals")).not.toBe(hashString("powersignals2"));
    expect(hashString("")).toBe(2166136261);
    expect(hashString("a")).toBeGreaterThanOrEqual(0);

    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });
});
