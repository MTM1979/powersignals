import type { SignalStatus, Unit } from "../data/types";

const priceFormatters = new Map<number, Intl.NumberFormat>();

export function formatPrice(value: number | null | undefined, precision: number): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  let formatter = priceFormatters.get(precision);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
      useGrouping: true,
    });
    priceFormatters.set(precision, formatter);
  }
  return formatter.format(value);
}

export function formatRiskReward(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value.toFixed(1)}R`
    : "—";
}

export function formatSigned(value: number, unit: Unit, precision = 1): string {
  const suffix = unit === "pips" ? " pips" : unit === "%" ? "%" : " pts";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(precision)}${suffix}`;
}

export function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatCurrency(value: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits,
  }).format(value);
}

export function formatPercent(value: number, precision = 0): string {
  return `${value.toFixed(precision)}%`;
}

export function formatMinutesAgo(minutes: number): string {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${Math.round(minutes)}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / (60 * 24))}d ago`;
}

/** Age is always derived from the UTC publication instant at render time. */
export function formatSignalAge(publishedAt: string, now = Date.now()): string {
  const published = Date.parse(publishedAt);
  if (Number.isNaN(published)) return "unknown age";
  const minutes = Math.max(0, (now - published) / 60_000);
  return formatMinutesAgo(minutes);
}

export function formatUtcTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(new Date(iso));
}

export function formatShortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(iso));
}

export function statusLabel(status: SignalStatus): string {
  switch (status) {
    case "active":
      return "Active";
    case "tp1":
      return "TP1 reached";
    case "tp2":
      return "TP2 reached";
    case "tp3":
      return "TP3 reached";
    case "tp4":
      return "TP4 reached";
    case "sl":
      return "Stopped out";
    case "closed":
      return "Closed";
    case "cancelled":
      return "Cancelled";
    case "expired":
      return "Expired";
  }
}

export function statusTone(
  status: SignalStatus,
): "active" | "win" | "loss" | "neutral" {
  if (status === "active") return "active";
  if (status === "sl") return "loss";
  if (status === "cancelled" || status === "expired" || status === "closed") {
    return "neutral";
  }
  return "win";
}

export function targetsReached(status: SignalStatus): number {
  if (status === "tp1") return 1;
  if (status === "tp2") return 2;
  if (status === "tp3") return 3;
  if (status === "tp4") return 4;
  return 0;
}

export function modeLabel(mode: "demo" | "delayed" | "live"): string {
  if (mode === "live") return "Live";
  if (mode === "delayed") return "Delayed";
  return "Demo";
}

export function unitSuffix(unit: Unit): string {
  return unit === "pips" ? "pips" : unit === "%" ? "%" : "pts";
}

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
