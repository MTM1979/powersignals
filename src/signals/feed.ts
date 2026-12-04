import type { MarketConfig, Signal, SignalMode } from "../data/types";
import { readSignalEnvironment } from "../config/env";
import { generateDemoSignals } from "./generator";
import { ingestSignals, type DuplicateSignal, type RejectedSignal } from "./schema";
import { readStoredSignals } from "./storage";

export interface SignalFeed {
  signals: Signal[];
  mode: SignalMode;
  source: "demo" | "local-cache" | "remote";
  loadedAt: string;
  warnings: string[];
  rejected: RejectedSignal[];
  duplicates: DuplicateSignal[];
}

export type SignalFeedLoader = (
  market: MarketConfig,
  options?: { signal?: AbortSignal },
) => Promise<SignalFeed>;

const MAX_REMOTE_BYTES = 1_000_000;

class FeedLimitError extends Error {}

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

function combinedMode(signals: Signal[]): SignalMode {
  const modes = new Set(signals.map((signal) => signal.mode));
  if (modes.size === 1) return [...modes][0] ?? "demo";
  // A mixed batch has no single feed claim. Keep the conservative demo label
  // while each card still carries its own mode.
  return "demo";
}

async function loadRemoteFeed(
  market: MarketConfig,
  url: string,
  mode: SignalMode,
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

  const rawSignals =
    Array.isArray(payload)
      ? payload
      : typeof payload === "object" && payload !== null && Array.isArray((payload as { signals?: unknown }).signals)
        ? (payload as { signals: unknown[] }).signals
        : null;

  if (!rawSignals) {
    throw new Error("The configured signal feed did not contain a signal list.");
  }

  const result = ingestSignals(rawSignals);
  if (result.error) throw new Error(result.error);

  const marketSignals = result.signals
    .filter((item) => item.market === market.key)
    .map((item) => ({ ...item, mode }));

  if (marketSignals.length === 0 && result.rejected.length > 0) {
    throw new Error("The configured signal feed contained no valid signals for this desk.");
  }

  const warnings: string[] = [];
  const invalid = result.rejected.length + result.duplicates.length + result.truncated;
  if (invalid > 0) {
    warnings.push(
      `${invalid} feed entr${invalid === 1 ? "y was" : "ies were"} rejected as invalid or duplicate.`,
    );
  }

  return {
    signals: marketSignals.sort(byPublishTime),
    mode,
    source: "remote",
    loadedAt: new Date().toISOString(),
    warnings,
    rejected: result.rejected,
    duplicates: result.duplicates,
  };
}

/**
 * Load one desk feed. A remote feed replaces the demo list; without one the
 * deterministic samples are combined with any validated local cache.
 */
export const loadSignalFeed: SignalFeedLoader = async (market, options = {}) => {
  const environment = readSignalEnvironment();
  const warnings = [...environment.warnings];

  if (environment.feedUrl) {
    return loadRemoteFeed(
      market,
      environment.feedUrl,
      environment.feedMode,
      options.signal,
    );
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
    mode: combinedMode(result.signals),
    source: storedForMarket.length > 0 ? "local-cache" : "demo",
    loadedAt: new Date().toISOString(),
    warnings,
    rejected: result.rejected,
    duplicates: result.duplicates,
  };
};
