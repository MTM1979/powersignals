import type { MarketConfig, MarketKey, Unit } from "./types";
import { hashString } from "../utils/format";

export interface DailyPoint {
  date: Date;
  value: number;
  label: string;
}

export interface MonthlyRow {
  label: string;
  total: number;
  values: number[];
}

export interface EquityPoint {
  date: Date;
  value: number;
}

interface MarketHistory {
  dates: Date[];
  series: Record<string, number[]>;
  symbols: string[];
}

const DAY_MS = 86_400_000;
const HISTORY_DAYS = 150;
const historyCache = new Map<MarketKey, MarketHistory>();

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function utcMidnight(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function getSymbols(market: MarketConfig): string[] {
  return [...new Set(market.signals.map((signal) => signal.symbol))];
}

function getHistory(market: MarketConfig): MarketHistory {
  const cached = historyCache.get(market.key);
  if (cached) return cached;

  const symbols = getSymbols(market);
  const today = utcMidnight(new Date());
  const dates = Array.from({ length: HISTORY_DAYS }, (_, index) => {
    return new Date(today.getTime() - (HISTORY_DAYS - 1 - index) * DAY_MS);
  });

  const precision = market.unit === "%" ? 2 : 1;
  const series: Record<string, number[]> = {};

  symbols.forEach((symbol, symbolIndex) => {
    const random = mulberry32(market.seed + hashString(symbol) + symbolIndex * 17);
    series[symbol] = dates.map(() => {
      const positive = random() < market.dailyBias;
      const magnitude = positive
        ? 0.25 + random() * 0.95
        : 0.2 + random() * 0.75;
      const value = (positive ? 1 : -1) * magnitude * market.dailyScale;
      return Number(value.toFixed(precision));
    });
  });

  const history = { dates, series, symbols };
  historyCache.set(market.key, history);
  return history;
}

export function getMarketSymbols(market: MarketConfig): string[] {
  return getHistory(market).symbols;
}

export function buildDailyPoints(
  market: MarketConfig,
  selectedSymbols: string[],
  days: number,
): DailyPoint[] {
  const history = getHistory(market);
  const symbols =
    selectedSymbols.length > 0 ? selectedSymbols : history.symbols;
  const precision = market.unit === "%" ? 2 : 1;
  const start = Math.max(0, history.dates.length - days);

  return history.dates.slice(start).map((date, offset) => {
    const index = start + offset;
    const value = symbols.reduce((total, symbol) => {
      return total + (history.series[symbol]?.[index] ?? 0);
    }, 0);
    return {
      date,
      value: Number(value.toFixed(precision)),
      label: new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(date),
    };
  });
}

export function buildMonthlyRows(market: MarketConfig): MonthlyRow[] {
  const history = getHistory(market);
  const precision = market.unit === "%" ? 2 : 1;
  const groups = new Map<string, number[]>();

  history.dates.forEach((date, index) => {
    const key = `${date.getUTCFullYear()}-${date.getUTCMonth()}`;
    const current = groups.get(key) ?? [];
    current.push(index);
    groups.set(key, current);
  });

  const now = new Date();
  const currentKey = `${now.getUTCFullYear()}-${now.getUTCMonth()}`;
  const ordered = [...groups.entries()].reverse().slice(0, 4);

  return ordered.map(([key, indices]) => {
    const values = history.symbols.map((symbol) => {
      const total = indices.reduce((sum, index) => {
        return sum + (history.series[symbol]?.[index] ?? 0);
      }, 0);
      return Number(total.toFixed(precision));
    });
    const total = Number(
      values.reduce((sum, value) => sum + value, 0).toFixed(precision),
    );
    const [year, month] = key.split("-").map(Number);
    const label =
      key === currentKey
        ? "Month to date"
        : new Intl.DateTimeFormat("en-US", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(Date.UTC(year ?? 0, month ?? 0, 1)));

    return { label, total, values };
  });
}

export function buildEquityPoints(
  market: MarketConfig,
  days: number,
): EquityPoint[] {
  const points = buildDailyPoints(market, [], days);
  let running = 0;
  return points.map((point) => {
    running += point.value;
    return { date: point.date, value: Number(running.toFixed(2)) };
  });
}

export interface DailySummary {
  net: number;
  best: number;
  worst: number;
  positiveDays: number;
  totalDays: number;
}

export function summarizeDaily(points: DailyPoint[]): DailySummary {
  const values = points.map((point) => point.value);
  const net = values.reduce((sum, value) => sum + value, 0);
  return {
    net: Number(net.toFixed(2)),
    best: values.length ? Math.max(...values) : 0,
    worst: values.length ? Math.min(...values) : 0,
    positiveDays: values.filter((value) => value > 0).length,
    totalDays: values.length,
  };
}

export interface EquitySummary {
  total: number;
  maxDrawdown: number;
  peak: number;
  low: number;
}

export function summarizeEquity(points: EquityPoint[]): EquitySummary {
  let peak = 0;
  let maxDrawdown = 0;
  let low = 0;
  points.forEach((point) => {
    peak = Math.max(peak, point.value);
    low = Math.min(low, point.value);
    maxDrawdown = Math.max(maxDrawdown, peak - point.value);
  });
  return {
    total: points.at(-1)?.value ?? 0,
    maxDrawdown,
    peak,
    low,
  };
}

export function formatPerformanceValue(value: number, unit: Unit): string {
  const suffix = unit === "pips" ? " pips" : unit === "%" ? "%" : " pts";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(unit === "%" ? 2 : 1)}${suffix}`;
}
