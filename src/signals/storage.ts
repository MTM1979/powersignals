import type { Signal } from "../data/types";
import { ingestSignals } from "./schema";

export const SIGNAL_STORAGE_KEY = "powersignals.signal-feed.v1";
export const SIGNAL_STORAGE_VERSION = 1;

export interface StoredFeedPayload {
  version: number;
  savedAt: string;
  signals: Signal[];
}

export interface StoredFeedRead {
  signals: Signal[];
  warning: string | null;
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Read a locally stored feed. Corrupt or foreign records are ignored rather
 * than trusted, and the reason is surfaced to the caller for display.
 */
export function readStoredSignals(storage: Storage | null = defaultStorage()): StoredFeedRead {
  if (!storage) return { signals: [], warning: null };

  let raw: string | null;
  try {
    raw = storage.getItem(SIGNAL_STORAGE_KEY);
  } catch {
    return { signals: [], warning: "Local signal storage is not available in this browser." };
  }
  if (!raw) return { signals: [], warning: null };

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { signals: [], warning: "The local signal cache was unreadable and was ignored." };
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload) ||
    (payload as { version?: unknown }).version !== SIGNAL_STORAGE_VERSION
  ) {
    return { signals: [], warning: "The local signal cache has an unsupported version and was ignored." };
  }

  const result = ingestSignals((payload as { signals?: unknown }).signals);
  if (result.error) {
    return { signals: [], warning: "The local signal cache did not contain a signal list." };
  }

  const rejected = result.rejected.length + result.duplicates.length + result.truncated;
  return {
    signals: result.signals,
    warning:
      rejected > 0
        ? `The local signal cache contained ${rejected} invalid or duplicate entr${rejected === 1 ? "y" : "ies"}; they were ignored.`
        : null,
  };
}

export function writeStoredSignals(
  signals: Signal[],
  storage: Storage | null = defaultStorage(),
): { ok: true } | { ok: false; error: string } {
  if (!storage) {
    return { ok: false, error: "Local signal storage is not available in this browser." };
  }

  const result = ingestSignals(signals);
  if (
    result.error ||
    result.rejected.length > 0 ||
    result.duplicates.length > 0 ||
    result.truncated > 0
  ) {
    return { ok: false, error: "Only valid, unique signals can be written to local storage." };
  }

  const payload: StoredFeedPayload = {
    version: SIGNAL_STORAGE_VERSION,
    savedAt: new Date().toISOString(),
    signals: result.signals,
  };

  try {
    storage.setItem(SIGNAL_STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch {
    return { ok: false, error: "The local signal cache could not be written." };
  }
}

export function clearStoredSignals(storage: Storage | null = defaultStorage()): void {
  try {
    storage?.removeItem(SIGNAL_STORAGE_KEY);
  } catch {
    // Clearing a local convenience cache is best effort.
  }
}
