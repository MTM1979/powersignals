/**
 * Local engine bridge for the companion.
 *
 * The engine is optional. When it is not running, the bundled demonstration
 * snapshot remains the source. Nothing here executes an order: the engine only
 * publishes deterministic technical plans.
 */

import { ENGINE_STREAM_URL, ENGINE_URL } from "./config.js";
import { MARKET_LABELS } from "./signals.js";

const MODES = new Set(["demo", "delayed", "live", "simulated", "historical"]);
const DIRECTIONS = new Set(["BUY", "SELL", "WAIT"]);
const TIMEFRAMES = new Set(["1m", "5m", "15m", "30m", "1h", "4h", "1d"]);
const STATUSES = new Set([
  "active",
  "tp1",
  "tp2",
  "tp3",
  "tp4",
  "sl",
  "closed",
  "cancelled",
  "expired",
]);
const BANDS = new Set(["very_strong", "strong", "moderate", "no_trade"]);
const LIFECYCLE = new Set([
  "NEW",
  "VALIDATING",
  "ACTIVE",
  "TARGET_1_HIT",
  "TARGET_2_HIT",
  "TARGET_3_HIT",
  "STOP_LOSS_HIT",
  "EXPIRED",
  "CANCELLED",
]);
const CANDLE_STATES = new Set([
  "intrabar",
  "candle_confirmed",
  "higher_timeframe_confirmed",
]);

export const ENGINE_LIMITS = Object.freeze({
  maxSignals: 300,
  timeoutMs: 6_000,
  snapshotTtlMs: 20_000,
  maxReconnects: 8,
});

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value, max = 240, fallback = "") {
  return typeof value === "string" && value.length <= max ? value : fallback;
}

function numberOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function integer(value, fallback = 0) {
  return Number.isInteger(value) ? value : fallback;
}

function isoOrNull(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? value
    : null;
}

/**
 * Normalize one engine signal into the fields the popup renders. Unknown
 * fields are dropped instead of being forwarded blindly.
 */
export function normalizeEngineSignal(value) {
  if (!isRecord(value)) return null;
  const id = text(value.id, 64);
  const market = text(value.market, 40);
  const symbol = text(value.symbol, 40);
  const direction = value.direction;
  const timeframe = value.timeframe;
  const status = value.status;
  const mode = value.mode;
  const publishedAt = isoOrNull(value.publishedAt);
  const precision = Number.isInteger(value.precision) ? value.precision : 4;
  const entry = numberOrNull(value.entry);
  const stopLoss = numberOrNull(value.stopLoss);
  const riskReward = numberOrNull(value.riskReward);
  const takeProfits = Array.isArray(value.takeProfits)
    ? [...value.takeProfits]
    : null;

  if (!id || !market || !(market in MARKET_LABELS) || !symbol) return null;
  if (!DIRECTIONS.has(direction) || !TIMEFRAMES.has(timeframe)) return null;
  if (!STATUSES.has(status) || !MODES.has(mode) || !publishedAt) return null;
  if (precision < 0 || precision > 8) return null;
  if (!takeProfits) return null;
  if (direction !== "WAIT" && (takeProfits.length < 3 || takeProfits.length > 4)) {
    return null;
  }
  if (direction === "WAIT" && takeProfits.length !== 0) return null;
  if (
    takeProfits.some(
      (target) => typeof target !== "number" || !Number.isFinite(target) || target <= 0,
    )
  ) {
    return null;
  }

  const rawEngine = isRecord(value.engine) ? value.engine : null;
  const engine = rawEngine
    ? {
        strategyLabel: text(rawEngine.strategyLabel, 60),
        confidence: Number.isInteger(rawEngine.confidence)
          ? Math.max(0, Math.min(100, rawEngine.confidence))
          : null,
        confidenceBand: BANDS.has(rawEngine.confidenceBand)
          ? rawEngine.confidenceBand
          : null,
        confidenceLabel: text(rawEngine.confidenceLabel, 40),
        candleStateLabel: text(rawEngine.candleStateLabel, 60),
        candleState: CANDLE_STATES.has(rawEngine.candleState)
          ? rawEngine.candleState
          : null,
        lifecycleState: LIFECYCLE.has(rawEngine.lifecycleState)
          ? rawEngine.lifecycleState
          : null,
        feedMode: MODES.has(rawEngine.feedMode) ? rawEngine.feedMode : null,
        feedLabel: text(rawEngine.feedLabel, 40),
        stale: rawEngine.stale === true,
        updatedAt: isoOrNull(rawEngine.updatedAt),
      }
    : null;

  return {
    id,
    market,
    symbol,
    direction,
    timeframe,
    entry,
    stopLoss,
    takeProfits,
    precision,
    status,
    publishedAt,
    riskReward,
    mode,
    source: text(value.source, 80, "Local engine"),
    session: text(value.session, 40) || undefined,
    note: text(value.note, 600),
    engine,
  };
}

/** Normalize a feed payload; duplicate ids keep the newest publication. */
export function normalizeEngineSnapshot(value) {
  if (!isRecord(value) || !Array.isArray(value.signals)) return null;
  const byId = new Map();
  for (const raw of value.signals.slice(0, ENGINE_LIMITS.maxSignals)) {
    const signal = normalizeEngineSignal(raw);
    if (!signal) continue;
    const existing = byId.get(signal.id);
    if (
      !existing ||
      Date.parse(signal.publishedAt) >= Date.parse(existing.publishedAt)
    ) {
      byId.set(signal.id, signal);
    }
  }
  return {
    signals: [...byId.values()].sort(
      (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
    ),
    feedMode: MODES.has(value.feedMode) ? value.feedMode : "simulated",
    feedLabel: text(value.feedLabel, 40, "Simulated"),
    generatedAt: isoOrNull(value.generatedAt),
    source: text(value.source, 80, "engine"),
    disclaimer: text(
      value.disclaimer,
      600,
      "Deterministic technical setups. Not recommendations and not an execution record.",
    ),
  };
}

function engineFeedUrl(baseUrl) {
  return `${baseUrl.replace(/\/+$/, "")}/api/v1/signals?format=feed&limit=${ENGINE_LIMITS.maxSignals}`;
}

async function fetchSnapshot(baseUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ENGINE_LIMITS.timeoutMs);
  try {
    const response = await fetch(engineFeedUrl(baseUrl), {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`The local engine returned HTTP ${response.status}.`);
    }
    const payload = await response.json();
    const snapshot = normalizeEngineSnapshot(payload);
    if (!snapshot) throw new Error("The local engine returned no signal list.");
    return snapshot;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Holds the latest engine snapshot and keeps one WebSocket open while the
 * service worker lives. Service workers may be suspended at any time; the next
 * call to `ensureFresh` rebuilds state from the HTTP snapshot.
 */
export class EngineFeed {
  constructor({
    baseUrl = ENGINE_URL,
    streamUrl = ENGINE_STREAM_URL,
    onChange = null,
  } = {}) {
    this.baseUrl = baseUrl;
    this.streamUrl = streamUrl;
    this.onChange = onChange;
    this.signals = [];
    this.meta = null;
    this.loadedAt = 0;
    this.inFlight = null;
    this.socket = null;
    this.started = false;
    this.reconnects = 0;
    this.reconnectTimer = null;
    this.lastEventAt = null;
    this.error = null;
  }

  describe() {
    return {
      enabled: true,
      url: this.baseUrl,
      available: Boolean(this.meta),
      source: this.meta?.source ?? null,
      feedMode: this.meta?.feedMode ?? null,
      feedLabel: this.meta?.feedLabel ?? null,
      generatedAt: this.meta?.generatedAt ?? null,
      disclaimer: this.meta?.disclaimer ?? null,
      stale: this.meta
        ? Date.now() - Date.parse(this.meta.generatedAt ?? 0) > 120_000
        : true,
      connected: this.socket?.readyState === 1,
      reconnects: this.reconnects,
      lastEventAt: this.lastEventAt,
      error: this.error,
    };
  }

  snapshot() {
    return this.meta
      ? {
          signals: [...this.signals],
          meta: { ...this.meta },
          status: this.describe(),
        }
      : null;
  }

  async ensureFresh({ force = false } = {}) {
    if (!force && this.meta && Date.now() - this.loadedAt < ENGINE_LIMITS.snapshotTtlMs) {
      return this.snapshot();
    }
    if (this.inFlight) return this.inFlight;

    this.inFlight = fetchSnapshot(this.baseUrl)
      .then((snapshot) => {
        this.replace(snapshot);
        this.error = null;
        return this.snapshot();
      })
      .catch((cause) => {
        this.error =
          cause instanceof Error && cause.message
            ? cause.message
            : "The local engine could not be reached.";
        if (!this.meta) this.signals = [];
        return this.snapshot();
      })
      .finally(() => {
        this.inFlight = null;
      });

    return this.inFlight;
  }

  replace(snapshot) {
    this.signals = snapshot.signals;
    this.meta = {
      feedMode: snapshot.feedMode,
      feedLabel: snapshot.feedLabel,
      generatedAt: snapshot.generatedAt ?? new Date().toISOString(),
      source: snapshot.source,
      disclaimer: snapshot.disclaimer,
    };
    this.loadedAt = Date.now();
    this.notify();
  }

  notify() {
    try {
      this.onChange?.();
    } catch {
      // A failed notifier must not break feed state.
    }
  }

  merge(signal) {
    const index = this.signals.findIndex((entry) => entry.id === signal.id);
    const next = [...this.signals];
    if (index === -1) next.push(signal);
    else next[index] = signal;
    this.signals = next.sort(
      (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
    );
    this.lastEventAt = new Date().toISOString();
    this.notify();
  }

  async start() {
    if (this.started) return;
    this.started = true;
    await this.ensureFresh();
    this.connect();
  }

  stop() {
    this.started = false;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.socket) {
      try {
        this.socket.close(1000, "Companion stopped.");
      } catch {
        // The socket may already be closing.
      }
      this.socket = null;
    }
  }

  connect() {
    if (
      !this.started ||
      this.socket ||
      typeof WebSocket === "undefined" ||
      !this.streamUrl
    ) {
      return;
    }

    let socket;
    try {
      socket = new WebSocket(this.streamUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.addEventListener("open", () => {
      this.reconnects = 0;
      this.error = null;
      this.notify();
    });

    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string" || event.data.length > 200_000) return;
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!isRecord(payload)) return;
      if (payload.type === "heartbeat" || payload.type === "stream.ready") {
        this.lastEventAt = new Date().toISOString();
        this.notify();
        return;
      }
      if (payload.type === "stream.gap") {
        this.ensureFresh({ force: true });
        return;
      }
      if (
        payload.type !== "signal.created" &&
        payload.type !== "signal.updated"
      ) {
        return;
      }
      const data = isRecord(payload.data) ? payload.data : null;
      const signal = normalizeEngineSignal(data?.signal);
      if (signal) this.merge(signal);
    });

    const detach = () => {
      if (this.socket === socket) this.socket = null;
      this.notify();
      if (this.started) this.scheduleReconnect();
    };
    socket.addEventListener("close", detach);
    socket.addEventListener("error", () => {
      try {
        socket.close();
      } catch {
        // Already closing.
      }
    });
  }

  scheduleReconnect() {
    if (!this.started || this.reconnects >= ENGINE_LIMITS.maxReconnects) return;
    const delay = Math.min(30_000, 1_000 * 2 ** this.reconnects);
    this.reconnects += 1;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      // Re-snapshot after a gap so missed lifecycle changes are reconciled
      // before the socket resumes.
      this.ensureFresh({ force: true }).finally(() => this.connect());
    }, delay);
  }
}
