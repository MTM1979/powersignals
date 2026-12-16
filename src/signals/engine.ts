import type {
  ConfidenceBand,
  EngineProviderStatus,
  EngineSessions,
  EngineStatus,
  MarketKey,
  MarketOverview,
  MarketQuote,
  SignalDirection,
  SignalMode,
} from "../data/types";
import { parseSignal } from "./schema";

export interface EngineFeedMeta {
  baseUrl: string;
  streamUrl: string;
  feedMode: SignalMode;
  feedLabel: string;
  generatedAt: string | null;
  volumeAvailable: boolean;
  disclaimer: string;
  status: EngineStatus | null;
}

export interface EngineEndpoints {
  feedUrl: string;
  overviewUrl: string;
  statusUrl: string;
  streamUrl: string;
}

const MODES: readonly SignalMode[] = [
  "demo",
  "delayed",
  "live",
  "simulated",
  "historical",
];

const MARKETS: readonly MarketKey[] = [
  "forex",
  "crypto",
  "indices-global",
  "indices-us",
  "gold-silver",
];

const BANDS: readonly ConfidenceBand[] = [
  "very_strong",
  "strong",
  "moderate",
  "no_trade",
];

export function engineEndpoints(
  baseUrl: string,
  market: MarketKey,
): EngineEndpoints {
  const base = baseUrl.replace(/\/+$/, "");
  return {
    feedUrl: `${base}/api/v1/signals?format=feed&market=${encodeURIComponent(market)}&limit=250`,
    overviewUrl: `${base}/api/v1/market/overview?market=${encodeURIComponent(market)}`,
    statusUrl: `${base}/api/v1/engine`,
    streamUrl: `${base}/api/v1/stream?channels=signals,engine,market`,
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown, max = 240, fallback = ""): string {
  return typeof value === "string" && value.length <= max ? value : fallback;
}

function nullableText(value: unknown, max = 240): string | null {
  return typeof value === "string" && value.length <= max ? value : null;
}

function iso(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function integer(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isInteger(value) ? value : fallback;
}

function boolean(value: unknown): boolean {
  return value === true;
}

function mode(value: unknown, fallback: SignalMode = "simulated"): SignalMode {
  return typeof value === "string" && (MODES as readonly string[]).includes(value)
    ? (value as SignalMode)
    : fallback;
}

function market(value: unknown): MarketKey | null {
  return typeof value === "string" && (MARKETS as readonly string[]).includes(value)
    ? (value as MarketKey)
    : null;
}

export function parseEngineSessions(value: unknown): EngineSessions | null {
  const data = record(value);
  if (!data) return null;
  const newsFilter = record(data.newsFilter);
  const windows = Array.isArray(data.windows) ? data.windows : [];
  return {
    at: iso(data.at) ?? new Date(0).toISOString(),
    active: Array.isArray(data.active)
      ? data.active.filter((item): item is string => typeof item === "string").slice(0, 8)
      : [],
    label: text(data.label, 80, "Unavailable"),
    newsFilter: {
      available: boolean(newsFilter?.available),
      label: text(newsFilter?.label, 40, "Unavailable"),
      reason: text(
        newsFilter?.reason,
        400,
        "No verified economic-calendar provider is configured.",
      ),
    },
    windows: windows.slice(0, 8).flatMap((item) => {
      const window = record(item);
      if (!window) return [];
      return [
        {
          key: text(window.key, 40),
          label: text(window.label, 40),
          timezone: text(window.timezone, 60),
          localStart: text(window.localStart, 10),
          localEnd: text(window.localEnd, 10),
          active: boolean(window.active),
        },
      ];
    }),
  };
}

function parseProviderStatus(value: unknown): EngineProviderStatus | null {
  const data = record(value);
  if (!data) return null;
  return {
    provider: text(data.provider, 60, "unknown"),
    state: text(data.state, 40, "unknown"),
    feedMode: mode(data.feedMode),
    feedLabel: text(data.feedLabel, 40, "Simulated"),
    connectedAt: iso(data.connectedAt),
    lastMessageAt: iso(data.lastMessageAt),
    lastTickAt: iso(data.lastTickAt),
    lastError: nullableText(data.lastError, 400),
    reconnects: integer(data.reconnects),
    stale: boolean(data.stale),
    note: text(data.note, 400),
  };
}

export function parseEngineStatus(value: unknown): EngineStatus | null {
  const data = record(value);
  if (!data) return null;
  const storage = record(data.storage);
  const stream = record(data.stream);
  const policy = record(data.policy);
  return {
    version: text(data.version, 40, "unknown"),
    startedAt: iso(data.startedAt),
    uptimeSeconds: integer(data.uptimeSeconds),
    running: boolean(data.running),
    startedSuccessfully: boolean(data.startedSuccessfully),
    provider: text(data.provider, 60, "unknown"),
    providerStatus: parseProviderStatus(data.providerStatus),
    feedMode: mode(data.feedMode),
    feedLabel: text(data.feedLabel, 40, "Simulated"),
    instruments: integer(data.instruments),
    lastAnalysisAt: iso(data.lastAnalysisAt),
    lastProviderError: nullableText(data.lastProviderError, 400),
    session:
      parseEngineSessions(data.session) ?? {
        at: new Date(0).toISOString(),
        active: [],
        label: "Unavailable",
        newsFilter: {
          available: false,
          label: "Unavailable",
          reason: "No verified economic-calendar provider is configured.",
        },
        windows: [],
      },
    storage: {
      candles: integer(storage?.candles),
      signals: integer(storage?.signals),
      events: integer(storage?.events),
      activeSignals: integer(storage?.activeSignals),
      notifications: integer(storage?.notifications),
      database: text(storage?.database, 260),
    },
    stream: {
      clients: integer(stream?.clients),
      maxClients: integer(stream?.maxClients),
      published: integer(stream?.published),
      dropped: integer(stream?.dropped),
      replaySize: integer(stream?.replaySize),
      lastEventId: integer(stream?.lastEventId),
    },
    policy: {
      liveExecution: boolean(policy?.liveExecution),
      brokerConnection: boolean(policy?.brokerConnection),
      confidenceIsProbability: boolean(policy?.confidenceIsProbability),
      volumeFabricated: boolean(policy?.volumeFabricated),
      newsFilterAvailable: boolean(policy?.newsFilterAvailable),
    },
  };
}

export function parseMarketQuote(value: unknown): MarketQuote | null {
  const data = record(value);
  if (!data) return null;
  const marketKey = market(data.market);
  const key = text(data.key, 40);
  if (!marketKey || !key) return null;
  const feedMode = mode(data.feedMode);
  const band = data.confidenceBand;
  const bias = data.bias;
  return {
    key,
    displayName: text(data.displayName, 80, key),
    market: marketKey,
    marketLabel: text(data.marketLabel, 60),
    kind: text(data.kind, 40),
    provider: text(data.provider, 60),
    providerSymbol: text(data.providerSymbol, 60),
    feedMode,
    feedLabel: text(data.feedLabel, 40, "Simulated"),
    price: number(data.price),
    precision: integer(data.precision, 4),
    priceAt: iso(data.priceAt),
    dayChangePct: number(data.dayChangePct),
    trend: number(data.trend),
    trendLabel: text(data.trendLabel, 40, "unavailable"),
    bias:
      bias === "BUY" || bias === "SELL" || bias === "WAIT"
        ? (bias as SignalDirection)
        : null,
    confidence: number(data.confidence),
    confidenceBand:
      typeof band === "string" && (BANDS as readonly string[]).includes(band)
        ? (band as ConfidenceBand)
        : null,
    confidenceLabel: nullableText(data.confidenceLabel, 40),
    atr: number(data.atr),
    volatility: number(data.volatility),
    session: text(data.session, 80),
    instrumentSessionOpen: boolean(data.instrumentSessionOpen),
    stale: boolean(data.stale),
    closedCandleAt: iso(data.closedCandleAt),
    volumeAvailable: boolean(data.volumeAvailable),
    newsFilterAvailable: boolean(data.newsFilterAvailable),
    rejection: nullableText(data.rejection, 400),
  };
}

export function parseMarketOverview(value: unknown): MarketOverview | null {
  const data = record(value);
  if (!data) return null;
  const rows = Array.isArray(data.instruments) ? data.instruments : [];
  const sessions = parseEngineSessions(data.sessions);
  if (!sessions) return null;
  return {
    generatedAt: iso(data.generatedAt) ?? new Date(0).toISOString(),
    provider: text(data.provider, 60),
    feedMode: mode(data.feedMode),
    feedLabel: text(data.feedLabel, 40, "Simulated"),
    stale: integer(data.stale),
    instruments: rows
      .slice(0, 100)
      .flatMap((row) => {
        const parsed = parseMarketQuote(row);
        return parsed ? [parsed] : [];
      }),
    sessions,
    volumeNote: text(data.volumeNote, 400),
  };
}

/** Parse an SSE `signal.created` / `signal.updated` payload. */
export function parseEngineSignalEvent(value: unknown): ReturnType<typeof parseSignal> {
  const data = record(value);
  if (!data) {
    return { ok: false, issues: [{ path: "$", message: "Event payload must be an object." }] };
  }
  return parseSignal(data.signal);
}

export function parseEngineMeta(value: unknown): {
  feedMode: SignalMode;
  feedLabel: string;
  generatedAt: string | null;
  volumeAvailable: boolean;
  disclaimer: string;
} {
  const data = record(value) ?? {};
  return {
    feedMode: mode(data.feedMode),
    feedLabel: text(data.feedLabel, 40, "Simulated"),
    generatedAt: iso(data.generatedAt),
    volumeAvailable: boolean(data.volumeAvailable),
    disclaimer: text(
      data.disclaimer,
      600,
      "Signals are deterministic technical setups, not recommendations. No order is placed.",
    ),
  };
}
