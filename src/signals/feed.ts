import type {
  MarketConfig,
  MarketOverview,
  Signal,
  SignalMode,
} from "../data/types";
import { readSignalEnvironment } from "../config/env";
import { generateDemoSignals } from "./generator";
import {
  engineEndpoints,
  parseEngineMeta,
  parseEngineStatus,
  parseMarketOverview,
  type EngineFeedMeta,
} from "./engine";
import { ingestSignals, type DuplicateSignal, type RejectedSignal } from "./schema";
import { readStoredSignals } from "./storage";

export interface SignalFeed {
  signals: Signal[];
  mode: SignalMode;
  source: "demo" | "local-cache" | "remote" | "engine";
  loadedAt: string;
  warnings: string[];
  rejected: RejectedSignal[];
  duplicates: DuplicateSignal[];
  engine?: EngineFeedMeta | null;
  market?: MarketOverview | null;
}

export type SignalFeedLoader = (
  market: MarketConfig,
  options?: { signal?: AbortSignal },
) => Promise<SignalFeed>;

const MAX_REMOTE_BYTES = 1_000_000;
const ENGINE_TIMEOUT_MS = 8_000;
const MODES: readonly SignalMode[] = [
  "demo",
  "delayed",
  "live",
  "simulated",
  "historical",
];

class FeedLimitError extends Error {}

function parseMode(value: unknown): SignalMode | null {
  return typeof value === "string" && (MODES as readonly string[]).includes(value)
    ? (value as SignalMode)
    : null;
}

function modeLabel(mode: SignalMode): string {
  return mode.charAt(0).toUpperCase() + mode.slice(1);
}

async function readBoundedText(response: Response): Promise<string> {
  const declared = Number(response.headers?.get?.("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > MAX_REMOTE_BYTES) {
    throw new FeedLimitError("The configured signal feed exceeded the 1 MB response limit.");
  }

  const body = response.body;
  if (!body) {
    // Test doubles and older clients may not expose a readable stream.
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_REMOTE_BYTES) {
      throw new FeedLimitError("The configured signal feed exceeded the 1 MB response limit.");
    }
    return text;
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_REMOTE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new FeedLimitError("The configured signal feed exceeded the 1 MB response limit.");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock?.();
  }
}

function byPublishTime(a: Signal, b: Signal): number {
  return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
}

function combinedMode(signals: Signal[], fallback: SignalMode): SignalMode {
  const modes = new Set(signals.map((signal) => signal.mode));
  if (modes.size === 1) return [...modes][0] ?? fallback;
  if (modes.size === 0) return fallback;
  // A mixed batch has no single freshness claim. Keep the payload's declared
  // mode rather than mislabelling the whole feed as demo.
  return fallback;
}

interface ParsedFeed {
  signals: Signal[];
  rejected: RejectedSignal[];
  duplicates: DuplicateSignal[];
  truncated: number;
  declaredMode: SignalMode | null;
  generatedAt: string | null;
  feedMode: SignalMode | null;
  feedLabel: string | null;
  volumeAvailable: boolean;
  disclaimer: string | null;
}

function parseFeedPayload(value: unknown): ParsedFeed | null {
  const payload =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  const rawSignals = Array.isArray(value)
    ? value
    : payload && Array.isArray(payload.signals)
      ? (payload.signals as unknown[])
      : null;
  if (!rawSignals) return null;

  const result = ingestSignals(rawSignals);
  if (result.error) return null;

  const meta = parseEngineMeta(payload);
  return {
    signals: result.signals,
    rejected: result.rejected,
    duplicates: result.duplicates,
    truncated: result.truncated,
    declaredMode: parseMode(payload?.mode),
    generatedAt: meta.generatedAt,
    feedMode: payload ? parseMode(payload.feedMode) : null,
    feedLabel: payload ? (typeof payload.feedLabel === "string" ? payload.feedLabel : null) : null,
    volumeAvailable: meta.volumeAvailable,
    disclaimer: payload && typeof payload.disclaimer === "string" ? payload.disclaimer : null,
  };
}

function invalidCount(parsed: ParsedFeed): number {
  return parsed.rejected.length + parsed.duplicates.length + parsed.truncated;
}

async function loadRemoteFeed(
  market: MarketConfig,
  url: string,
  configuredMode: SignalMode,
  signal?: AbortSignal,
): Promise<SignalFeed> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("The configured signal feed could not be reached.");
  }

  if (!response.ok) {
    throw new Error(`The configured signal feed returned HTTP ${response.status}.`);
  }

  let text: string;
  try {
    text = await readBoundedText(response);
  } catch (error) {
    if (error instanceof FeedLimitError) throw error;
    throw new Error("The configured signal feed could not be read.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("The configured signal feed returned unreadable JSON.");
  }

  const parsed = parseFeedPayload(payload);
  if (!parsed) {
    throw new Error("The configured signal feed did not contain a signal list.");
  }

  const marketSignals = parsed.signals
    .filter((item) => item.market === market.key)
    .sort(byPublishTime);
  const declared = parsed.declaredMode ?? parsed.feedMode ?? configuredMode;
  const mode = combinedMode(marketSignals, declared);

  const warnings: string[] = [];
  const invalid = invalidCount(parsed);
  if (invalid > 0) {
    warnings.push(
      `${invalid} feed entr${invalid === 1 ? "y was" : "ies were"} rejected as invalid or duplicate.`,
    );
  }
  if (
    configuredMode !== "demo" &&
    marketSignals.length > 0 &&
    mode !== configuredMode
  ) {
    warnings.push(
      `The configured feed mode was ${modeLabel(configuredMode)}, but the payload declares ${modeLabel(mode)} data. Each signal keeps its declared label.`,
    );
  }
  if (marketSignals.length === 0 && parsed.rejected.length > 0) {
    throw new Error("The configured signal feed contained no valid signals for this desk.");
  }

  return {
    signals: marketSignals,
    mode,
    source: "remote",
    loadedAt: new Date().toISOString(),
    warnings,
    rejected: parsed.rejected,
    duplicates: parsed.duplicates,
    engine: null,
    market: null,
  };
}

function composeSignal(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal | undefined {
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
  const text = await readBoundedText(response);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} returned unreadable JSON.`);
  }
}

async function loadEngineFeed(
  market: MarketConfig,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<SignalFeed> {
  const endpoints = engineEndpoints(baseUrl, market.key);
  const [feedResult, statusResult, overviewResult] = await Promise.allSettled([
    requestJson(endpoints.feedUrl, signal, "The local engine signal feed"),
    requestJson(endpoints.statusUrl, signal, "The local engine status"),
    requestJson(endpoints.overviewUrl, signal, "The local engine market overview"),
  ]);

  if (feedResult.status === "rejected") {
    const reason =
      feedResult.reason instanceof Error ? feedResult.reason.message : String(feedResult.reason);
    throw new Error(
      `${reason} Start the engine with "npm run engine" or point VITE_ENGINE_URL at the running service.`,
    );
  }

  const parsed = parseFeedPayload(feedResult.value);
  if (!parsed) {
    throw new Error("The local engine feed did not contain a signal list.");
  }

  const status =
    statusResult.status === "fulfilled" ? parseEngineStatus(statusResult.value) : null;
  const overview =
    overviewResult.status === "fulfilled"
      ? parseMarketOverview(overviewResult.value)
      : null;

  const marketSignals = parsed.signals
    .filter((item) => item.market === market.key)
    .sort(byPublishTime);
  const declared =
    status?.feedMode ?? parsed.feedMode ?? parsed.declaredMode ?? "simulated";
  const mode = combinedMode(marketSignals, declared);

  const warnings: string[] = [];
  const invalid = invalidCount(parsed);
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
  if (overviewResult.status === "rejected") {
    warnings.push("The market overview is temporarily unavailable.");
  }
  if (status?.providerStatus?.stale && mode === "live") {
    warnings.push(
      "The engine declares live data, but its provider watchdog reports stale market data. Treat quotes and signals as stale until it recovers.",
    );
  }
  if (
    status?.providerStatus?.lastError &&
    status.providerStatus.state !== "connected"
  ) {
    warnings.push(`Provider state: ${status.providerStatus.state}. ${status.providerStatus.lastError}`);
  }
  if (status && !status.running) {
    warnings.push(
      "The engine process is reachable but its background loops are not running. Signals will not advance until it is restarted.",
    );
  }

  const meta = parseEngineMeta(feedResult.value);
  return {
    signals: marketSignals,
    mode,
    source: "engine",
    loadedAt: new Date().toISOString(),
    warnings,
    rejected: parsed.rejected,
    duplicates: parsed.duplicates,
    engine: {
      baseUrl,
      streamUrl: endpoints.streamUrl,
      feedMode: status?.feedMode ?? meta.feedMode,
      feedLabel: status?.feedLabel ?? meta.feedLabel,
      generatedAt: meta.generatedAt,
      volumeAvailable: meta.volumeAvailable,
      disclaimer:
        meta.disclaimer ??
        "Signals are deterministic technical setups, not recommendations. No order is placed.",
      status,
    },
    market: overview,
  };
}

/**
 * Load one desk feed. An explicit remote feed takes precedence, then a local
 * engine, then the deterministic samples combined with any validated local
 * cache.
 */
export const loadSignalFeed: SignalFeedLoader = async (market, options = {}) => {
  const environment = readSignalEnvironment();
  const warnings = [...environment.warnings];

  if (environment.feedUrl) {
    const feed = await loadRemoteFeed(
      market,
      environment.feedUrl,
      environment.feedMode,
      options.signal,
    );
    return { ...feed, warnings: [...warnings, ...feed.warnings] };
  }

  if (environment.engineUrl) {
    const feed = await loadEngineFeed(market, environment.engineUrl, options.signal);
    return { ...feed, warnings: [...warnings, ...feed.warnings] };
  }

  const stored = readStoredSignals();
  if (stored.warning) warnings.push(stored.warning);

  const storedForMarket = stored.signals.filter((signal) => signal.market === market.key);
  const demo = generateDemoSignals(market);
  const result = ingestSignals([...storedForMarket, ...demo]);

  if (result.error) throw new Error(result.error);

  const invalid = result.rejected.length + result.duplicates.length + result.truncated;
  if (invalid > 0) {
    warnings.push(
      `${invalid} local entr${invalid === 1 ? "y was" : "ies were"} ignored as invalid or duplicate.`,
    );
  }

  return {
    signals: result.signals.sort(byPublishTime),
    mode: combinedMode(result.signals, "demo"),
    source: storedForMarket.length > 0 ? "local-cache" : "demo",
    loadedAt: new Date().toISOString(),
    warnings,
    rejected: result.rejected,
    duplicates: result.duplicates,
    engine: null,
    market: null,
  };
};
