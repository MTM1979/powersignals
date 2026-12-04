import type {
  MarketConfig,
  MarketKey,
  Signal,
  SignalSpec,
} from "../data/types";

const TARGET_MULTIPLES = [1, 1.8, 2.6, 3.4] as const;

const round = (value: number, precision: number): number =>
  Number(value.toFixed(precision));

/**
 * Turn an authoring spec into the canonical signal contract.
 *
 * The demo feed is deterministic for a given generation instant. It is
 * explicitly labelled `demo` and never claims to be a live market feed.
 */
export function buildSignal(
  market: MarketKey,
  spec: SignalSpec,
  now = Date.now(),
): Signal {
  const publishedAt = new Date(now - spec.minutesAgo * 60_000).toISOString();
  const base = {
    id: spec.id,
    market,
    symbol: spec.symbol,
    direction: spec.direction,
    timeframe: spec.timeframe,
    precision: spec.precision,
    status: spec.status,
    publishedAt,
    mode: "demo" as const,
    source: "Powersignals deterministic demo generator",
    session: spec.session,
    note: spec.note,
  };

  if (spec.direction === "WAIT") {
    return {
      ...base,
      entry: null,
      stopLoss: null,
      takeProfits: [],
      riskReward: null,
    };
  }

  const { entry, atr } = spec;
  if (
    typeof entry !== "number" ||
    typeof atr !== "number" ||
    !Number.isFinite(entry) ||
    !Number.isFinite(atr) ||
    entry <= 0 ||
    atr <= 0
  ) {
    throw new Error(
      `Signal ${spec.id} needs a positive entry and ATR for a directional plan.`,
    );
  }

  const sign = spec.direction === "BUY" ? 1 : -1;
  const risk = atr * 1.15;
  const stopLoss = round(entry - sign * risk, spec.precision);
  const takeProfits = TARGET_MULTIPLES.map((multiple) =>
    round(entry + sign * risk * multiple, spec.precision),
  );

  return {
    ...base,
    entry,
    stopLoss,
    takeProfits,
    riskReward: 3.4,
  };
}

export function generateDemoSignals(
  market: MarketConfig,
  now = Date.now(),
): Signal[] {
  return market.signals.map((spec) => buildSignal(market.key, spec, now));
}
