/**
 * Bundled demonstration feed.
 *
 * These are illustrative sample plans, not live prices and not a record of
 * executed trades. They are intentionally identical in shape to the app's
 * signal cards so the popup and overlay can present a complete plan.
 */

export const MARKET_LABELS = Object.freeze({
  forex: "Forex",
  crypto: "Crypto",
  "indices-global": "Global indices",
  "indices-us": "US indices",
  "gold-silver": "Gold & silver",
});

export const SIGNALS = Object.freeze([
  Object.freeze({
    id: "PS-FX-2401",
    market: "forex",
    symbol: "EUR/USD",
    side: "SELL",
    timeframe: "1h",
    entry: 1.0868,
    stop: 1.08717,
    targets: Object.freeze([1.08643, 1.08614, 1.08584, 1.08555]),
    precision: 5,
    status: "active",
    updated: "8m ago",
    note: "Asian-high sweep, rotation back through the opening balance.",
  }),
  Object.freeze({
    id: "PS-FX-2402",
    market: "forex",
    symbol: "GBP/USD",
    side: "BUY",
    timeframe: "5m",
    entry: 1.2714,
    stop: 1.27108,
    targets: Object.freeze([1.27172, 1.27198, 1.27224, 1.27249]),
    precision: 5,
    status: "tp1",
    updated: "34m ago",
    note: "London continuation after a shallow retest of the prior high.",
  }),
  Object.freeze({
    id: "PS-FX-2403",
    market: "forex",
    symbol: "USD/JPY",
    side: "BUY",
    timeframe: "4h",
    entry: 154.82,
    stop: 154.337,
    targets: Object.freeze([155.303, 155.689, 156.076, 156.462]),
    precision: 3,
    status: "tp2",
    updated: "2h ago",
    note: "Swing trend continuation with the stop below the weekly pivot.",
  }),
  Object.freeze({
    id: "PS-FX-2404",
    market: "forex",
    symbol: "AUD/USD",
    side: "SELL",
    timeframe: "30m",
    entry: 0.6582,
    stop: 0.6585,
    targets: Object.freeze([0.6579, 0.65766, 0.65742, 0.65718]),
    precision: 5,
    status: "active",
    updated: "22m ago",
    note: "Asia-session rejection at the prior day's value edge.",
  }),
  Object.freeze({
    id: "PS-CR-3101",
    market: "crypto",
    symbol: "BTC/USD",
    side: "BUY",
    timeframe: "1h",
    entry: 96420,
    stop: 95983,
    targets: Object.freeze([96857, 97206.6, 97556.2, 97905.8]),
    precision: 1,
    status: "active",
    updated: "12m ago",
    note: "Range-high break with a stop under the reclaimed level.",
  }),
  Object.freeze({
    id: "PS-CR-3102",
    market: "crypto",
    symbol: "ETH/USD",
    side: "BUY",
    timeframe: "15m",
    entry: 3420.5,
    stop: 3387.8,
    targets: Object.freeze([3453.2, 3479.3, 3505.4, 3531.5]),
    precision: 1,
    status: "tp2",
    updated: "1h ago",
    note: "Higher-low continuation after the London open.",
  }),
  Object.freeze({
    id: "PS-CR-3103",
    market: "crypto",
    symbol: "SOL/USD",
    side: "BUY",
    timeframe: "1h",
    entry: 198.42,
    stop: 195.2,
    targets: Object.freeze([201.64, 204.22, 206.79, 209.37]),
    precision: 2,
    status: "active",
    updated: "47m ago",
    note: "Compression under resistance with rising spot volume.",
  }),
  Object.freeze({
    id: "PS-GL-4101",
    market: "indices-global",
    symbol: "DAX 40",
    side: "BUY",
    timeframe: "1h",
    entry: 20420.5,
    stop: 20349.2,
    targets: Object.freeze([20491.8, 20548.84, 20605.88, 20662.92]),
    precision: 2,
    status: "active",
    updated: "28m ago",
    note: "Frankfurt continuation above the opening range.",
  }),
  Object.freeze({
    id: "PS-US-5101",
    market: "indices-us",
    symbol: "US30",
    side: "SELL",
    timeframe: "1h",
    entry: 44820,
    stop: 44929.25,
    targets: Object.freeze([44710.75, 44623.35, 44535.95, 44448.55]),
    precision: 2,
    status: "active",
    updated: "19m ago",
    note: "Failed breakout at the cash-session high.",
  }),
  Object.freeze({
    id: "PS-US-5102",
    market: "indices-us",
    symbol: "NAS100",
    side: "BUY",
    timeframe: "4h",
    entry: 21240,
    stop: 21113.5,
    targets: Object.freeze([21366.5, 21467.7, 21568.9, 21670.1]),
    precision: 2,
    status: "tp2",
    updated: "2h ago",
    note: "Trend pullback held above the prior consolidation.",
  }),
  Object.freeze({
    id: "PS-MT-6101",
    market: "gold-silver",
    symbol: "XAU/USD",
    side: "BUY",
    timeframe: "1h",
    entry: 4152.3,
    stop: 4142.87,
    targets: Object.freeze([4161.73, 4169.27, 4176.82, 4184.36]),
    precision: 2,
    status: "active",
    updated: "15m ago",
    note: "London metals continuation with a volatility-scaled stop.",
  }),
  Object.freeze({
    id: "PS-MT-6102",
    market: "gold-silver",
    symbol: "XAG/USD",
    side: "SELL",
    timeframe: "5m",
    entry: 43.91,
    stop: 44.12,
    targets: Object.freeze([43.7, 43.54, 43.37, 43.21]),
    precision: 2,
    status: "tp1",
    updated: "33m ago",
    note: "Silver rejected the session midpoint while gold held its range.",
  }),
]);

const PRICE_FORMATTERS = new Map();

export function formatPrice(value, precision) {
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
  if (typeof status === "string" && status.startsWith("tp")) {
    return `${status.toUpperCase()} reached`;
  }
  return "Unknown";
}

export function getSignals(market = "all") {
  if (market === "all") return [...SIGNALS];
  return SIGNALS.filter((signal) => signal.market === market);
}

export function formatPlan(signal) {
  const lines = [
    `${signal.symbol} ${signal.side} · ${signal.timeframe}`,
    `Entry ${formatPrice(signal.entry, signal.precision)}`,
    `Stop ${formatPrice(signal.stop, signal.precision)}`,
    ...signal.targets.map(
      (target, index) =>
        `TP${index + 1} ${formatPrice(target, signal.precision)}`,
    ),
    `Plan ${signal.id} · demo feed`,
    "Informational only — not financial advice. Place every order manually.",
  ];
  return lines.join("\n");
}
