import type {
  MarketKey,
  Signal,
  SignalDirection,
  SignalMode,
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

const MODES: readonly SignalMode[] = ["demo", "delayed", "live"];

const MAX_ID = 40;
const MAX_SYMBOL = 24;
const MAX_NOTE = 600;
const MAX_SOURCE = 80;
const MAX_SESSION = 40;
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

function issue(path: string, message: string): SignalIssue {
  return { path, message };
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
    issues.push(issue("mode", "Mode must be demo, delayed or live."));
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
    if (!Array.isArray(takeProfits) || takeProfits.length !== 4) {
      issues.push(issue("takeProfits", "Provide exactly four take-profit levels."));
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
      levels.length === 4 &&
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
      levels.length === 4 &&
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
