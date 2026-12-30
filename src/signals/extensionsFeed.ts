import type {
  EngineStatus,
  MarketKey,
  Signal,
  SignalMode,
} from "../data/types";
import { readSignalEnvironment } from "../config/env";
import { MARKETS, MARKET_LIST } from "../data/markets";
import { generateDemoSignals } from "./generator";
import { engineEndpoints, parseEngineMeta, parseEngineStatus } from "./engine";
import {
  ingestSignals,
  type DuplicateSignal,
  type RejectedSignal,
} from "./schema";

export interface ExtensionFeed {
  signals: Signal[];
  byMarket: Record<MarketKey, Signal[]>;
  mode: SignalMode;
  feedLabel: string;
  source: "engine" | "demo";
  streamUrl: string | null;
  status: EngineStatus | null;
  generatedAt: string | null;
  loadedAt: string;
  warnings: string[];
  rejected: RejectedSignal[];
  duplicates: DuplicateSignal[];
}

export type ExtensionFeedLoader = (options?: {
  signal?: AbortSignal;
}) => Promise<ExtensionFeed>;

const ENGINE_TIMEOUT_MS = 8_000;
const MODES: readonly SignalMode[] = [
  "demo",
  "delayed",
  "live",
  "simulated",
  "historical",
];

function parseMode(value: unknown): SignalMode | null {
  return typeof value === "string" && (MODES as readonly string[]).includes(value)
    ? (value as SignalMode)
    : null;
}

function composeSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal | undefined {
  if (typeof AbortSignal === "undefined") return signal;
  if (typeof AbortSignal.timeout !== "function") return signal;
  const timeout = AbortSignal.timeout(timeoutMs);
  if (typeof AbortSignal.any === "function" && signal) {
    return AbortSignal.any([signal, timeout]);
  }
  return signal ?? timeout;
}

async function requestJson(
  url: string,
  signal: AbortSignal | undefined,
  label: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: composeSignal(signal, ENGINE_TIMEOUT_MS),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(`${label} could not be reached.`);
  }
  if (!response.ok) {
    throw new Error(`${label} returned HTTP ${response.status}.`);
  }
  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new Error(`${label} could not be read.`);
  }
  if (new TextEncoder().encode(text).byteLength > 1_000_000) {
    throw new Error(`${label} exceeded the 1 MB response limit.`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} returned unreadable JSON.`);
  }
}

function emptyByMarket(): Record<MarketKey, Signal[]> {
  return {
    forex: [],
    crypto: [],
    "indices-global": [],
    "indices-us": [],
    "gold-silver": [],
  };
}

function groupByMarket(signals: Signal[]): Record<MarketKey, Signal[]> {
  const grouped = emptyByMarket();
  for (const signal of signals) {
    grouped[signal.market]?.push(signal);
  }
  for (const key of Object.keys(grouped) as MarketKey[]) {
    grouped[key].sort(
      (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
    );
  }
  return grouped;
}

function rawSignalsFromPayload(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.signals)) return record.signals;
  }
  return null;
}

function demoExtensionFeed(warnings: string[]): ExtensionFeed {
  const signals = MARKET_LIST.flatMap((market) =>
    generateDemoSignals(market).map((signal) => ({ ...signal, mode: "demo" as const })),
  ).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return {
    signals,
    byMarket: groupByMarket(signals),
    mode: "demo",
    feedLabel: "Demo",
    source: "demo",
    streamUrl: null,
    status: null,
    generatedAt: new Date().toISOString(),
    loadedAt: new Date().toISOString(),
    warnings: [
      ...warnings,
      "No local engine URL is configured; showing deterministic demo signals, not live data.",
    ],
    rejected: [],
    duplicates: [],
  };
}

export const loadExtensionsFeed: ExtensionFeedLoader = async (options = {}) => {
  const environment = readSignalEnvironment();
  const warnings = [...environment.warnings];
  const baseUrl = environment.engineUrl;

  if (!baseUrl) {
    return demoExtensionFeed(warnings);
  }

  const endpoints = engineEndpoints(baseUrl, "forex");
  const feedUrl = `${baseUrl}/api/v1/signals?format=feed&limit=300`;
  const [feedResult, statusResult] = await Promise.allSettled([
    requestJson(feedUrl, options.signal, "The local engine signal feed"),
    requestJson(endpoints.statusUrl, options.signal, "The local engine status"),
  ]);

  if (feedResult.status === "rejected") {
    const reason =
      feedResult.reason instanceof Error
        ? feedResult.reason.message
        : String(feedResult.reason);
    throw new Error(
      `${reason} Start the engine with "npm run engine" or point VITE_ENGINE_URL at the running service.`,
    );
  }
  if (options.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const rawSignals = rawSignalsFromPayload(feedResult.value);
  if (!rawSignals) {
    throw new Error("The local engine feed did not contain a signal list.");
  }
  const parsed = ingestSignals(rawSignals);
  if (parsed.error) {
    throw new Error(parsed.error);
  }

  const status =
    statusResult.status === "fulfilled"
      ? parseEngineStatus(statusResult.value)
      : null;
  const meta = parseEngineMeta(feedResult.value);
  const mode: SignalMode =
    status?.feedMode ??
    parseMode((feedResult.value as Record<string, unknown> | null)?.feedMode) ??
    meta.feedMode;

  const signals = [...parsed.signals].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  );

  const invalid = parsed.rejected.length + parsed.duplicates.length + parsed.truncated;
  if (invalid > 0) {
    warnings.push(
      `${invalid} engine entr${invalid === 1 ? "y was" : "ies were"} rejected as invalid or duplicate.`,
    );
  }
  if (statusResult.status === "rejected") {
    warnings.push(
      "Engine status is unavailable, so provider freshness and stream state cannot be shown.",
    );
  }
  if (status?.providerStatus?.stale && mode === "live") {
    warnings.push(
      "The engine declares live data, but its provider watchdog reports stale market data.",
    );
  }
  if (status?.providerStatus?.lastError && status.providerStatus.state !== "connected") {
    warnings.push(
      `Provider state: ${status.providerStatus.state}. ${status.providerStatus.lastError}`,
    );
  }
  if (status && !status.running) {
    warnings.push(
      "The engine process is reachable but its background loops are not running.",
    );
  }

  return {
    signals,
    byMarket: groupByMarket(signals),
    mode,
    feedLabel: status?.feedLabel ?? meta.feedLabel,
    source: "engine",
    streamUrl: endpoints.streamUrl,
    status,
    generatedAt: meta.generatedAt,
    loadedAt: new Date().toISOString(),
    warnings,
    rejected: parsed.rejected,
    duplicates: parsed.duplicates,
  };
};

export function marketForSignal(signal: Signal) {
  return MARKETS[signal.market];
}
