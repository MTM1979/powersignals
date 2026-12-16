import type {
  CandleState,
  ConfidenceBand,
  LifecycleState,
  MarketKey,
  Signal,
  SignalDirection,
  SignalEngine,
  SignalLifecycleEvent,
  SignalMode,
  SignalScore,
  SignalStatus,
  Timeframe,
} from "../data/types";

export interface SignalIssue {
  path: string;
  message: string;
}

export type SignalParseResult =
  | { ok: true; signal: Signal }
  | { ok: false; issues: SignalIssue[] };

export interface RejectedSignal {
  index: number;
  id: string | null;
  issues: SignalIssue[];
}

export interface DuplicateSignal {
  index: number;
  id: string;
  reason: "id" | "content";
}

export interface IngestResult {
  signals: Signal[];
  rejected: RejectedSignal[];
  duplicates: DuplicateSignal[];
  truncated: number;
  error: string | null;
}

const MARKETS: readonly MarketKey[] = [
  "forex",
  "crypto",
  "indices-global",
  "indices-us",
  "gold-silver",
];

const TIMEFRAMES: readonly Timeframe[] = [
  "1m",
  "5m",
  "15m",
  "30m",
  "1h",
  "4h",
  "1d",
];

const DIRECTIONS: readonly SignalDirection[] = ["BUY", "SELL", "WAIT"];

const STATUSES: readonly SignalStatus[] = [
  "active",
  "tp1",
  "tp2",
  "tp3",
  "tp4",
  "sl",
  "closed",
  "cancelled",
  "expired",
];

const MODES: readonly SignalMode[] = [
  "demo",
  "delayed",
  "live",
  "simulated",
  "historical",
];

const CONFIDENCE_BANDS: readonly ConfidenceBand[] = [
  "very_strong",
  "strong",
  "moderate",
  "no_trade",
];

const CANDLE_STATES: readonly CandleState[] = [
  "intrabar",
  "candle_confirmed",
  "higher_timeframe_confirmed",
];

const LIFECYCLE_STATES: readonly LifecycleState[] = [
  "NEW",
  "VALIDATING",
  "ACTIVE",
  "TARGET_1_HIT",
  "TARGET_2_HIT",
  "TARGET_3_HIT",
  "STOP_LOSS_HIT",
  "EXPIRED",
  "CANCELLED",
];

const MAX_ID = 40;
const MAX_SYMBOL = 24;
const MAX_NOTE = 600;
const MAX_SOURCE = 80;
const MAX_SESSION = 40;
const MAX_ENGINE_TEXT = 240;
const MAX_ENGINE_LONG_TEXT = 2000;
const MAX_ENGINE_EVENTS = 100;
const MAX_ENGINE_COMPONENTS = 16;
const DEFAULT_MAX_SIGNALS = 250;
const FUTURE_TOLERANCE_MS = 5 * 60_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): value is T {
  return (
    typeof value === "string" && (allowed as readonly string[]).includes(value)
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function issue(path: string, message: string): SignalIssue {
  return { path, message };
}

function readEngineText(
  record: Record<string, unknown>,
  key: string,
  path: string,
  max: number,
  issues: SignalIssue[],
): string {
  const value = record[key];
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    issues.push(issue(path, `Expected a non-empty string of at most ${max} characters.`));
    return "";
  }
  return value;
}

function readEngineInteger(
  record: Record<string, unknown>,
  key: string,
  path: string,
  min: number,
  max: number,
  issues: SignalIssue[],
): number {
  const value = record[key];
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    issues.push(issue(path, `Expected an integer from ${min} to ${max}.`));
    return min;
  }
  return value as number;
}

function readEngineIso(
  record: Record<string, unknown>,
  key: string,
  path: string,
  issues: SignalIssue[],
  nullable: boolean,
): string | null {
  const value = record[key];
  if (nullable && value === null) return null;
  if (!isIsoTimestamp(value)) {
    issues.push(issue(path, "Expected an ISO-8601 timestamp."));
    return null;
  }
  return value;
}

function readStringList(
  value: unknown,
  path: string,
  maxItems: number,
  maxLength: number,
  issues: SignalIssue[],
): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > maxItems) {
    issues.push(issue(path, `Expected at most ${maxItems} text entries.`));
    return undefined;
  }
  const out: string[] = [];
  for (const [index, entry] of value.entries()) {
    if (typeof entry !== "string" || entry.length > maxLength) {
      issues.push(issue(`${path}.${index}`, `Expected text of at most ${maxLength} characters.`));
      return undefined;
    }
    out.push(entry);
  }
  return out;
}

function parseSignalScore(
  input: unknown,
  issues: SignalIssue[],
): SignalScore | undefined {
  if (input === undefined) return undefined;
  if (!isRecord(input)) {
    issues.push(issue("engine.score", "Score metadata must be an object."));
    return undefined;
  }

  const direction = input.direction;
  if (direction !== "BUY" && direction !== "SELL") {
    issues.push(issue("engine.score.direction", "Score direction must be BUY or SELL."));
  }
  const band = input.band;
  if (!isOneOf(band, CONFIDENCE_BANDS)) {
    issues.push(issue("engine.score.band", "Unknown confidence band."));
  }
  const confidence = readEngineInteger(input, "confidence", "engine.score.confidence", 0, 100, issues);
  const correlationPenalty = readEngineInteger(
    input,
    "correlationPenalty",
    "engine.score.correlationPenalty",
    0,
    100,
    issues,
  );
  if (typeof input.publishable !== "boolean") {
    issues.push(issue("engine.score.publishable", "Publishable must be a boolean."));
  }

  const components: SignalScore["components"] = [];
  if (!Array.isArray(input.components) || input.components.length > MAX_ENGINE_COMPONENTS) {
    issues.push(issue("engine.score.components", "Components must be a bounded array."));
  } else {
    for (const [index, raw] of input.components.entries()) {
      const path = `engine.score.components.${index}`;
      if (!isRecord(raw)) {
        issues.push(issue(path, "A score component must be an object."));
        continue;
      }
      const weight = raw.weight;
      const score = raw.score;
      const weighted = raw.weighted;
      if (!isFiniteNumber(weight) || weight < 0 || weight > 1) {
        issues.push(issue(`${path}.weight`, "Weight must be between 0 and 1."));
      }
      if (!isFiniteNumber(score) || score < 0 || score > 1) {
        issues.push(issue(`${path}.score`, "Score must be between 0 and 1."));
      }
      if (!isFiniteNumber(weighted) || weighted < 0 || weighted > 1) {
        issues.push(issue(`${path}.weighted`, "Weighted score must be between 0 and 1."));
      }
      components.push({
        key: readEngineText(raw, "key", `${path}.key`, 60, issues),
        label: readEngineText(raw, "label", `${path}.label`, 80, issues),
        weight: isFiniteNumber(weight) ? weight : 0,
        score: isFiniteNumber(score) ? score : 0,
        weighted: isFiniteNumber(weighted) ? weighted : 0,
        group: readEngineText(raw, "group", `${path}.group`, 40, issues),
        note: readEngineText(raw, "note", `${path}.note`, MAX_ENGINE_TEXT, issues),
      });
    }
  }

  return {
    direction: direction === "BUY" || direction === "SELL" ? direction : "BUY",
    confidence,
    band: isOneOf(band, CONFIDENCE_BANDS) ? band : "no_trade",
    bandLabel: readEngineText(input, "bandLabel", "engine.score.bandLabel", 40, issues),
    publishable: input.publishable === true,
    components,
    conflicts: readStringList(input.conflicts, "engine.score.conflicts", 20, MAX_ENGINE_TEXT, issues) ?? [],
    correlationPenalty,
    explanation: readEngineText(
      input,
      "explanation",
      "engine.score.explanation",
      MAX_ENGINE_LONG_TEXT,
      issues,
    ),
    disclaimer: readEngineText(input, "disclaimer", "engine.score.disclaimer", 300, issues),
  };
}

function parseLifecycleEvent(
  input: unknown,
  index: number,
  issues: SignalIssue[],
): SignalLifecycleEvent | null {
  const path = `engine.events.${index}`;
  if (!isRecord(input)) {
    issues.push(issue(path, "A lifecycle event must be an object."));
    return null;
  }
  const to = input.to;
  if (!isOneOf(to, LIFECYCLE_STATES)) {
    issues.push(issue(`${path}.to`, "Unknown lifecycle state."));
  }
  const from = input.from;
  if (from !== null && !isOneOf(from, LIFECYCLE_STATES)) {
    issues.push(issue(`${path}.from`, "Unknown lifecycle state."));
  }
  const price = input.price;
  if (price !== null && (!isFiniteNumber(price) || price <= 0)) {
    issues.push(issue(`${path}.price`, "Event price must be positive or null."));
  }
  return {
    signalId: readEngineText(input, "signalId", `${path}.signalId`, MAX_ID, issues),
    from: from === null ? null : isOneOf(from, LIFECYCLE_STATES) ? from : null,
    to: isOneOf(to, LIFECYCLE_STATES) ? to : "NEW",
    at: readEngineIso(input, "at", `${path}.at`, issues, false) ?? "",
    price: isFiniteNumber(price) && price > 0 ? price : null,
    reason: readEngineText(input, "reason", `${path}.reason`, 300, issues),
    candleTime: readEngineIso(input, "candleTime", `${path}.candleTime`, issues, true),
    sequence: readEngineInteger(input, "sequence", `${path}.sequence`, 0, 1_000_000, issues),
  };
}

function parseSignalEngine(
  input: unknown,
): { engine?: SignalEngine; issues: SignalIssue[] } {
  if (input === undefined) return { issues: [] };
  if (!isRecord(input)) {
    return { issues: [issue("engine", "Engine metadata must be an object.")] };
  }

  const issues: SignalIssue[] = [];
  const confidenceBand = input.confidenceBand;
  const candleState = input.candleState;
  const lifecycleState = input.lifecycleState;
  const feedMode = input.feedMode;

  const engine: SignalEngine = {
    strategy: readEngineText(input, "strategy", "engine.strategy", 60, issues),
    strategyLabel: readEngineText(input, "strategyLabel", "engine.strategyLabel", 60, issues),
    confidence: readEngineInteger(input, "confidence", "engine.confidence", 0, 100, issues),
    confidenceBand: isOneOf(confidenceBand, CONFIDENCE_BANDS) ? confidenceBand : "no_trade",
    confidenceLabel: readEngineText(input, "confidenceLabel", "engine.confidenceLabel", 40, issues),
    lifecycleState: isOneOf(lifecycleState, LIFECYCLE_STATES) ? lifecycleState : "NEW",
    candleState: isOneOf(candleState, CANDLE_STATES) ? candleState : "intrabar",
    candleStateLabel: readEngineText(input, "candleStateLabel", "engine.candleStateLabel", 60, issues),
    feedMode: isOneOf(feedMode, MODES) ? feedMode : "demo",
    feedLabel: readEngineText(input, "feedLabel", "engine.feedLabel", 40, issues),
    dataAt: readEngineIso(input, "dataAt", "engine.dataAt", issues, true),
    updatedAt: readEngineIso(input, "updatedAt", "engine.updatedAt", issues, false) ?? "",
    stale: input.stale === true,
  };

  if (!isOneOf(confidenceBand, CONFIDENCE_BANDS)) {
    issues.push(issue("engine.confidenceBand", "Unknown confidence band."));
  }
  if (!isOneOf(candleState, CANDLE_STATES)) {
    issues.push(issue("engine.candleState", "Unknown candle state."));
  }
  if (!isOneOf(lifecycleState, LIFECYCLE_STATES)) {
    issues.push(issue("engine.lifecycleState", "Unknown lifecycle state."));
  }
  if (!isOneOf(feedMode, MODES)) {
    issues.push(issue("engine.feedMode", "Unknown engine feed mode."));
  }
  if (typeof input.stale !== "boolean") {
    issues.push(issue("engine.stale", "Stale must be a boolean."));
  }
  if (input.publishedCandleAt !== undefined) {
    engine.publishedCandleAt = readEngineIso(
      input,
      "publishedCandleAt",
      "engine.publishedCandleAt",
      issues,
      true,
    );
  }
  if (input.expiresAt !== undefined) {
    engine.expiresAt = readEngineIso(input, "expiresAt", "engine.expiresAt", issues, true);
  }
  for (const key of ["atr", "spreadCost"] as const) {
    if (input[key] === undefined) continue;
    const value = input[key];
    if (!isFiniteNumber(value) || value < 0 || value > 1e12) {
      issues.push(issue(`engine.${key}`, "Expected a non-negative finite number."));
    } else {
      engine[key] = value;
    }
  }
  if (input.instrumentKey !== undefined) {
    engine.instrumentKey = readEngineText(
      input,
      "instrumentKey",
      "engine.instrumentKey",
      MAX_ID,
      issues,
    );
  }
  const evidence = readStringList(input.evidence, "engine.evidence", 30, MAX_ENGINE_LONG_TEXT, issues);
  if (evidence) engine.evidence = evidence;
  const overrides = readStringList(input.overrides, "engine.overrides", 20, MAX_ENGINE_TEXT, issues);
  if (overrides) engine.overrides = overrides;

  const score = parseSignalScore(input.score, issues);
  if (score) engine.score = score;

  if (input.events !== undefined) {
    if (!Array.isArray(input.events) || input.events.length > MAX_ENGINE_EVENTS) {
      issues.push(issue("engine.events", "Events must be a bounded array."));
    } else {
      const events: SignalLifecycleEvent[] = [];
      for (const [index, raw] of input.events.entries()) {
        const event = parseLifecycleEvent(raw, index, issues);
        if (event) events.push(event);
      }
      engine.events = events;
    }
  }

  if (issues.length > 0) return { issues };
  return { engine, issues };
}

/**
 * Parse one unknown payload into the canonical signal contract.
 *
 * Unknown keys are dropped so a feed cannot smuggle presentation state into
 * the application. WAIT ideas must not carry levels; directional ideas must
 * carry a complete, geometrically valid stop and four take-profit levels.
 */
export function parseSignal(
  input: unknown,
  options: { now?: number } = {},
): SignalParseResult {
  if (!isRecord(input)) {
    return { ok: false, issues: [issue("$", "A signal must be an object.")] };
  }

  const issues: SignalIssue[] = [];
  const id = input.id;
  const market = input.market;
  const symbol = input.symbol;
  const direction = input.direction;
  const timeframe = input.timeframe;
  const precision = input.precision;
  const status = input.status;
  const publishedAt = input.publishedAt;
  const entry = input.entry;
  const stopLoss = input.stopLoss;
  const takeProfits = input.takeProfits;
  const riskReward = input.riskReward;
  const mode = input.mode;
  const source = input.source;
  const session = input.session;
  const note = input.note;
  const engineInput = input.engine;

  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(id) ||
    id.length > MAX_ID
  ) {
    issues.push(issue("id", "Use 3-40 letters, numbers, dashes or underscores."));
  }
  if (!isOneOf(market, MARKETS)) {
    issues.push(issue("market", "Unknown market."));
  }
  if (
    typeof symbol !== "string" ||
    symbol.length === 0 ||
    symbol.length > MAX_SYMBOL ||
    !/^[A-Za-z0-9][A-Za-z0-9/._ -]*$/.test(symbol)
  ) {
    issues.push(issue("symbol", "Use a short instrument label such as EUR/USD."));
  }
  if (!isOneOf(direction, DIRECTIONS)) {
    issues.push(issue("direction", "Direction must be BUY, SELL or WAIT."));
  }
  if (!isOneOf(timeframe, TIMEFRAMES)) {
    issues.push(issue("timeframe", "Unknown timeframe."));
  }
  if (!isOneOf(status, STATUSES)) {
    issues.push(issue("status", "Unknown signal status."));
  }
  if (!isOneOf(mode, MODES)) {
    issues.push(
      issue("mode", "Mode must be demo, delayed, live, simulated or historical."),
    );
  }
  if (
    !Number.isInteger(precision) ||
    (precision as number) < 0 ||
    (precision as number) > 8
  ) {
    issues.push(issue("precision", "Precision must be an integer from 0 to 8."));
  }
  if (
    typeof publishedAt !== "string" ||
    Number.isNaN(Date.parse(publishedAt))
  ) {
    issues.push(issue("publishedAt", "Publish time must be an ISO-8601 timestamp."));
  } else {
    const publishedMs = Date.parse(publishedAt);
    const now = options.now ?? Date.now();
    if (publishedMs > now + FUTURE_TOLERANCE_MS) {
      issues.push(issue("publishedAt", "Publish time cannot be in the future."));
    }
  }
  if (
    direction !== "WAIT" &&
    (!isFiniteNumber(riskReward) || riskReward < 0.1 || riskReward > 50)
  ) {
    issues.push(issue("riskReward", "Risk/reward must be between 0.1 and 50."));
  }
  if (
    typeof source !== "string" ||
    source.trim().length === 0 ||
    source.length > MAX_SOURCE
  ) {
    issues.push(issue("source", "Source must be a non-empty short label."));
  }
  if (session !== undefined && (typeof session !== "string" || session.length > MAX_SESSION)) {
    issues.push(issue("session", "Session must be a short label."));
  }
  if (typeof note !== "string" || note.length > MAX_NOTE) {
    issues.push(issue("note", "Note must be a string of at most 600 characters."));
  }

  const levels: number[] = [];
  if (direction === "WAIT") {
    if (entry !== null || stopLoss !== null) {
      issues.push(issue("entry", "A WAIT idea must not publish entry or stop levels."));
    }
    if (!Array.isArray(takeProfits) || takeProfits.length !== 0) {
      issues.push(issue("takeProfits", "A WAIT idea must not publish take-profit levels."));
    }
    if (riskReward !== null) {
      issues.push(issue("riskReward", "A WAIT idea has no risk/reward yet."));
    }
    if (status === "tp1" || status === "tp2" || status === "tp3" || status === "tp4" || status === "sl") {
      issues.push(issue("status", "A WAIT idea cannot have a trade outcome."));
    }
  } else if (direction === "BUY" || direction === "SELL") {
    if (!isFiniteNumber(entry) || entry <= 0) {
      issues.push(issue("entry", "Directional signals need a positive entry."));
    }
    if (!isFiniteNumber(stopLoss) || stopLoss <= 0) {
      issues.push(issue("stopLoss", "Directional signals need a positive stop loss."));
    }
    if (!Array.isArray(takeProfits) || (takeProfits.length !== 3 && takeProfits.length !== 4)) {
      issues.push(issue("takeProfits", "Provide three or four take-profit levels."));
    } else {
      for (const [index, target] of takeProfits.entries()) {
        if (!isFiniteNumber(target) || target <= 0) {
          issues.push(issue(`takeProfits.${index}`, "Take profit must be positive."));
        } else {
          levels.push(target);
        }
      }
    }

    if (
      isFiniteNumber(entry) &&
      isFiniteNumber(stopLoss) &&
      (levels.length === 3 || levels.length === 4) &&
      direction === "BUY"
    ) {
      if (stopLoss >= entry) {
        issues.push(issue("stopLoss", "A BUY stop must sit below entry."));
      }
      if (levels.some((target, index) => target <= entry || (index > 0 && target <= (levels[index - 1] ?? 0)))) {
        issues.push(issue("takeProfits", "BUY targets must rise above entry in order."));
      }
    }
    if (
      isFiniteNumber(entry) &&
      isFiniteNumber(stopLoss) &&
      (levels.length === 3 || levels.length === 4) &&
      direction === "SELL"
    ) {
      if (stopLoss <= entry) {
        issues.push(issue("stopLoss", "A SELL stop must sit above entry."));
      }
      if (levels.some((target, index) => target >= entry || (index > 0 && target >= (levels[index - 1] ?? 0)))) {
        issues.push(issue("takeProfits", "SELL targets must fall below entry in order."));
      }
    }
  }

  const engineResult = parseSignalEngine(engineInput);
  issues.push(...engineResult.issues);

  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    signal: {
      id: id as string,
      market: market as MarketKey,
      symbol: symbol as string,
      direction: direction as SignalDirection,
      timeframe: timeframe as Timeframe,
      entry: entry as number | null,
      stopLoss: stopLoss as number | null,
      takeProfits: direction === "WAIT" ? [] : levels,
      precision: precision as number,
      status: status as SignalStatus,
      publishedAt: publishedAt as string,
      riskReward: riskReward as number | null,
      mode: mode as SignalMode,
      source: source as string,
      session: session as string | undefined,
      note: note as string,
      engine: engineResult.engine,
    },
  };
}

function contentKey(signal: Signal): string {
  return [
    signal.market,
    signal.symbol.toUpperCase(),
    signal.direction,
    Date.parse(signal.publishedAt),
  ].join("|");
}

/**
 * Validate and de-duplicate a batch. Invalid entries are reported rather than
 * dropped silently, and the first occurrence wins on duplicate ids or content.
 */
export function ingestSignals(
  input: unknown,
  options: { now?: number; maxSignals?: number } = {},
): IngestResult {
  if (!Array.isArray(input)) {
    return {
      signals: [],
      rejected: [],
      duplicates: [],
      truncated: 0,
      error: "The signal feed must be an array.",
    };
  }

  const maxSignals = options.maxSignals ?? DEFAULT_MAX_SIGNALS;
  const signals: Signal[] = [];
  const rejected: RejectedSignal[] = [];
  const duplicates: DuplicateSignal[] = [];
  const ids = new Set<string>();
  const content = new Set<string>();
  const entries = input.slice(0, maxSignals);

  for (const [index, raw] of entries.entries()) {
    const parsed = parseSignal(raw, { now: options.now });
    if (!parsed.ok) {
      rejected.push({
        index,
        id:
          isRecord(raw) && typeof raw.id === "string" ? raw.id : null,
        issues: parsed.issues,
      });
      continue;
    }

    const signal = parsed.signal;
    const idKey = signal.id.toLowerCase();
    if (ids.has(idKey)) {
      duplicates.push({ index, id: signal.id, reason: "id" });
      continue;
    }
    const key = contentKey(signal);
    if (content.has(key)) {
      duplicates.push({ index, id: signal.id, reason: "content" });
      continue;
    }

    ids.add(idKey);
    content.add(key);
    signals.push(signal);
  }

  return {
    signals,
    rejected,
    duplicates,
    truncated: Math.max(0, input.length - entries.length),
    error: null,
  };
}
