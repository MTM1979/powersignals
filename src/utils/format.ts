import type { SignalStatus, Unit } from "../data/types";

const priceFormatters = new Map<number, Intl.NumberFormat>();

export function formatPrice(value: number, precision: number): string {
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
  }
}

export function statusTone(status: SignalStatus): "active" | "win" | "loss" {
  if (status === "active") return "active";
  return status === "sl" ? "loss" : "win";
}

export function targetsReached(status: SignalStatus): number {
  if (status === "active" || status === "sl") return 0;
  return Number(status.slice(2));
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
