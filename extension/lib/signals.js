/**
 * Bundled demonstration feed.
 *
 * These are illustrative sample plans, not live prices and not a record of
 * executed trades. Every entry states its direction, timeframe, UTC publish
 * time, feed label and complete risk plan. WAIT ideas intentionally carry no
 * entry, stop or target.
 */

export const MARKET_LABELS = Object.freeze({
  forex: "Forex",
  crypto: "Crypto",
  "indices-global": "Global indices",
  "indices-us": "US indices",
  "gold-silver": "Gold & silver",
});

const GENERATED_AT = Date.now();
const published = (minutesAgo) =>
  new Date(GENERATED_AT - minutesAgo * 60_000).toISOString();

const plan = (signal) =>
  Object.freeze({
    mode: "demo",
    source: "Bundled demo snapshot",
    riskReward: 3.4,
    ...signal,
  });

export const SIGNALS = Object.freeze([
  plan({
    id: "PS-FX-2401",
    market: "forex",
    symbol: "EUR/USD",
    direction: "SELL",
    timeframe: "1h",
    entry: 1.0868,
    stopLoss: 1.08717,
    takeProfits: Object.freeze([1.08643, 1.08614, 1.08584, 1.08555]),
    precision: 5,
    status: "active",
    publishedAt: published(8),
    note: "Asian-high sweep, rotation back through the opening balance.",
  }),
  plan({
    id: "PS-FX-2402",
    market: "forex",
    symbol: "GBP/USD",
    direction: "BUY",
    timeframe: "5m",
    entry: 1.2714,
    stopLoss: 1.27108,
    takeProfits: Object.freeze([1.27172, 1.27198, 1.27224, 1.27249]),
    precision: 5,
    status: "tp1",
    publishedAt: published(34),
    note: "London continuation after a shallow retest of the prior high.",
  }),
  plan({
    id: "PS-FX-2403",
    market: "forex",
    symbol: "USD/JPY",
    direction: "BUY",
    timeframe: "4h",
    entry: 154.82,
    stopLoss: 154.337,
    takeProfits: Object.freeze([155.303, 155.689, 156.076, 156.462]),
    precision: 3,
    status: "tp2",
    publishedAt: published(120),
    note: "Swing trend continuation with the stop below the weekly pivot.",
  }),
  plan({
    id: "PS-FX-2404",
    market: "forex",
    symbol: "AUD/USD",
    direction: "SELL",
    timeframe: "30m",
    entry: 0.6582,
    stopLoss: 0.6585,
    takeProfits: Object.freeze([0.6579, 0.65766, 0.65742, 0.65718]),
    precision: 5,
    status: "active",
    publishedAt: published(22),
    note: "Asia-session rejection at the prior day's value edge.",
  }),
  plan({
    id: "PS-FX-2410",
    market: "forex",
    symbol: "USD/CAD",
    direction: "WAIT",
    timeframe: "1h",
    entry: null,
    stopLoss: null,
    takeProfits: Object.freeze([]),
    riskReward: null,
    precision: 5,
    status: "active",
    publishedAt: published(4),
    note: "Range unresolved. Waiting for a break and retest before publishing levels.",
  }),
  plan({
    id: "PS-CR-3101",
    market: "crypto",
    symbol: "BTC/USD",
    direction: "BUY",
    timeframe: "1h",
    entry: 96420,
    stopLoss: 95983,
    takeProfits: Object.freeze([96857, 97206.6, 97556.2, 97905.8]),
    precision: 1,
    status: "active",
    publishedAt: published(12),
    note: "Range-high break with a stop under the reclaimed level.",
  }),
  plan({
    id: "PS-CR-3102",
    market: "crypto",
    symbol: "ETH/USD",
    direction: "BUY",
    timeframe: "15m",
    entry: 3420.5,
    stopLoss: 3387.8,
    takeProfits: Object.freeze([3453.2, 3479.3, 3505.4, 3531.5]),
    precision: 1,
    status: "tp2",
    publishedAt: published(60),
    note: "Higher-low continuation after the London open.",
  }),
  plan({
    id: "PS-CR-3103",
    market: "crypto",
    symbol: "SOL/USD",
    direction: "BUY",
    timeframe: "1h",
    entry: 198.42,
    stopLoss: 195.2,
    takeProfits: Object.freeze([201.64, 204.22, 206.79, 209.37]),
    precision: 2,
    status: "active",
    publishedAt: published(47),
    note: "Compression under resistance with rising spot volume.",
  }),
  plan({
    id: "PS-GL-4101",
    market: "indices-global",
    symbol: "DAX 40",
    direction: "BUY",
    timeframe: "1h",
    entry: 20420.5,
    stopLoss: 20349.2,
    takeProfits: Object.freeze([20491.8, 20548.84, 20605.88, 20662.92]),
    precision: 2,
    status: "active",
    publishedAt: published(28),
    note: "Frankfurt continuation above the opening range.",
  }),
  plan({
    id: "PS-US-5101",
    market: "indices-us",
    symbol: "US30",
    direction: "SELL",
    timeframe: "1h",
    entry: 44820,
    stopLoss: 44929.25,
    takeProfits: Object.freeze([44710.75, 44623.35, 44535.95, 44448.55]),
    precision: 2,
    status: "active",
    publishedAt: published(19),
    note: "Failed breakout at the cash-session high.",
  }),
  plan({
    id: "PS-US-5102",
    market: "indices-us",
    symbol: "NAS100",
    direction: "BUY",
    timeframe: "4h",
    entry: 21240,
    stopLoss: 21113.5,
    takeProfits: Object.freeze([21366.5, 21467.7, 21568.9, 21670.1]),
    precision: 2,
    status: "tp2",
    publishedAt: published(120),
    note: "Trend pullback held above the prior consolidation.",
  }),
  plan({
    id: "PS-MT-6101",
    market: "gold-silver",
    symbol: "XAU/USD",
    direction: "BUY",
    timeframe: "1h",
    entry: 4152.3,
    stopLoss: 4142.87,
    takeProfits: Object.freeze([4161.73, 4169.27, 4176.82, 4184.36]),
    precision: 2,
    status: "active",
    publishedAt: published(15),
    note: "London metals continuation with a volatility-scaled stop.",
  }),
  plan({
    id: "PS-MT-6102",
    market: "gold-silver",
    symbol: "XAG/USD",
    direction: "SELL",
    timeframe: "5m",
    entry: 43.91,
    stopLoss: 44.12,
    takeProfits: Object.freeze([43.7, 43.54, 43.37, 43.21]),
    precision: 2,
    status: "tp1",
    publishedAt: published(33),
    note: "Silver rejected the session midpoint while gold held its range.",
  }),
]);

const PRICE_FORMATTERS = new Map();

export function formatPrice(value, precision) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  let formatter = PRICE_FORMATTERS.get(precision);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
    PRICE_FORMATTERS.set(precision, formatter);
  }
  return formatter.format(value);
}

export function statusLabel(status) {
  if (status === "active") return "Active";
  if (status === "sl") return "Stopped out";
  if (status === "closed") return "Closed";
  if (status === "cancelled") return "Cancelled";
  if (status === "expired") return "Expired";
  if (typeof status === "string" && status.startsWith("tp")) {
    return `${status.toUpperCase()} reached`;
  }
  return "Unknown";
}

export function statusTone(status) {
  if (status === "active") return "active";
  if (status === "sl") return "loss";
  if (status === "closed" || status === "cancelled" || status === "expired") {
    return "neutral";
  }
  return "win";
}

export function formatAge(publishedAt, now = Date.now()) {
  const publishedMs = Date.parse(publishedAt);
  if (Number.isNaN(publishedMs)) return "unknown age";
  const minutes = Math.max(0, (now - publishedMs) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${Math.round(minutes)}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / (60 * 24))}d ago`;
}

export function formatTime(publishedAt) {
  const date = new Date(publishedAt);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function modeLabel(mode) {
  if (mode === "live") return "Live";
  if (mode === "delayed") return "Delayed";
  if (mode === "simulated") return "Simulated";
  if (mode === "historical") return "Historical";
  return "Demo";
}

export function getSignals(market = "all") {
  if (market === "all") return [...SIGNALS];
  return SIGNALS.filter((signal) => signal.market === market);
}

export function formatPlan(signal) {
  const lines = [
    `${signal.symbol} ${signal.direction} - ${signal.timeframe} - ${modeLabel(signal.mode)} feed`,
  ];

  if (signal.direction === "WAIT") {
    lines.push("No entry, stop or take-profit level is published for this idea.");
  } else {
    lines.push(`Entry ${formatPrice(signal.entry, signal.precision)}`);
    lines.push(`Stop loss ${formatPrice(signal.stopLoss, signal.precision)}`);
    for (let index = 0; index < signal.takeProfits.length; index += 1) {
      lines.push(
        `TP${index + 1} ${formatPrice(signal.takeProfits[index], signal.precision)}`,
      );
    }
  }

  lines.push(
    `Risk/reward ${signal.riskReward == null ? "—" : `${signal.riskReward.toFixed(1)}R`}`,
    `Published ${formatTime(signal.publishedAt)}`,
    `Plan ${signal.id} - ${modeLabel(signal.mode)} feed`,
  );

  if (signal.engine?.confidence != null) {
    lines.push(
      `Setup score ${signal.engine.confidence}/100 (${signal.engine.confidenceLabel}) - deterministic, not a win probability`,
    );
  }
  if (signal.engine?.candleStateLabel) {
    lines.push(`Confirmation ${signal.engine.candleStateLabel}`);
  }

  lines.push(
    "Informational only - not financial advice. Place every order manually.",
  );
  return lines.join("\n");
}
