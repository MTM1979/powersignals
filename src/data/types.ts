export type MarketKey =
  | "forex"
  | "crypto"
  | "indices-global"
  | "indices-us"
  | "gold-silver";

export type Timeframe = "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "1d";

export type SignalDirection = "BUY" | "SELL" | "WAIT";

export type SignalStatus =
  | "active"
  | "tp1"
  | "tp2"
  | "tp3"
  | "tp4"
  | "sl"
  | "closed"
  | "cancelled"
  | "expired";

/**
 * How fresh the signal feed is. Every surfaced signal carries one label.
 * Demo and simulated are not market observations; delayed data is labelled by
 * its provider; historical data comes from a completed backtest period.
 */
export type SignalMode = "demo" | "delayed" | "live" | "simulated" | "historical";

export type ConfidenceBand = "very_strong" | "strong" | "moderate" | "no_trade";

export type CandleState =
  | "intrabar"
  | "candle_confirmed"
  | "higher_timeframe_confirmed";

export type LifecycleState =
  | "NEW"
  | "VALIDATING"
  | "ACTIVE"
  | "TARGET_1_HIT"
  | "TARGET_2_HIT"
  | "TARGET_3_HIT"
  | "STOP_LOSS_HIT"
  | "EXPIRED"
  | "CANCELLED";

export interface SignalScoreComponent {
  key: string;
  label: string;
  weight: number;
  score: number;
  weighted: number;
  group: string;
  note: string;
}

/** Deterministic setup score. Never a probability of winning. */
export interface SignalScore {
  direction: SignalDirection;
  confidence: number;
  band: ConfidenceBand;
  bandLabel: string;
  publishable: boolean;
  components: SignalScoreComponent[];
  conflicts: string[];
  correlationPenalty: number;
  explanation: string;
  disclaimer: string;
}

export interface SignalLifecycleEvent {
  signalId: string;
  from: LifecycleState | null;
  to: LifecycleState;
  at: string;
  price: number | null;
  reason: string;
  candleTime: string | null;
  sequence: number;
}

/**
 * Optional quantitative detail added by the local engine. Legacy demo signals
 * do not carry it. `to_summary()` omits the heavier fields, so every field
 * beyond the core score block is optional.
 */
export interface SignalEngine {
  strategy: string;
  strategyLabel: string;
  confidence: number;
  confidenceBand: ConfidenceBand;
  confidenceLabel: string;
  lifecycleState: LifecycleState;
  candleState: CandleState;
  candleStateLabel: string;
  feedMode: SignalMode;
  feedLabel: string;
  dataAt: string | null;
  updatedAt: string;
  stale: boolean;
  publishedCandleAt?: string | null;
  expiresAt?: string | null;
  atr?: number;
  spreadCost?: number;
  instrumentKey?: string;
  evidence?: string[];
  overrides?: string[];
  score?: SignalScore;
  events?: SignalLifecycleEvent[];
}

export type Unit = "pips" | "%" | "pts";

/**
 * Authoring format for the deterministic demo feed. The generator turns this
 * into the canonical Signal shape with explicit stop and take-profit levels.
 * WAIT ideas intentionally carry no levels.
 */
export interface SignalSpec {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  direction: SignalDirection;
  entry?: number;
  /** Distance used to derive the protective stop and four target levels. */
  atr?: number;
  precision: number;
  status: SignalStatus;
  minutesAgo: number;
  session?: string;
  note: string;
}

/** Canonical signal contract shared by ingestion, storage and presentation. */
export interface Signal {
  id: string;
  market: MarketKey;
  symbol: string;
  direction: SignalDirection;
  timeframe: Timeframe;
  entry: number | null;
  stopLoss: number | null;
  takeProfits: number[];
  precision: number;
  status: SignalStatus;
  /** ISO-8601 instant. The UI always renders it in UTC. */
  publishedAt: string;
  riskReward: number | null;
  mode: SignalMode;
  source: string;
  session?: string;
  note: string;
  /** Present on engine-generated signals; absent on the bundled demo feed. */
  engine?: SignalEngine;
}

/** One normalized market row returned by the engine overview endpoint. */
export interface MarketQuote {
  key: string;
  displayName: string;
  market: MarketKey;
  marketLabel: string;
  kind: string;
  provider: string;
  providerSymbol: string;
  feedMode: SignalMode;
  feedLabel: string;
  price: number | null;
  precision: number;
  priceAt: string | null;
  dayChangePct: number | null;
  trend: number | null;
  trendLabel: string;
  bias: SignalDirection | null;
  confidence: number | null;
  confidenceBand: ConfidenceBand | null;
  confidenceLabel: string | null;
  atr: number | null;
  volatility: number | null;
  session: string;
  instrumentSessionOpen: boolean;
  stale: boolean;
  closedCandleAt: string | null;
  volumeAvailable: boolean;
  newsFilterAvailable: boolean;
  rejection: string | null;
}

export interface MarketOverview {
  generatedAt: string;
  provider: string;
  feedMode: SignalMode;
  feedLabel: string;
  stale: number;
  instruments: MarketQuote[];
  sessions: EngineSessions;
  volumeNote: string;
}

export interface EngineSessionWindow {
  key: string;
  label: string;
  timezone: string;
  localStart: string;
  localEnd: string;
  active: boolean;
}

export interface EngineSessions {
  at: string;
  active: string[];
  label: string;
  newsFilter: {
    available: boolean;
    label: string;
    reason: string;
  };
  windows: EngineSessionWindow[];
}

export interface EngineProviderStatus {
  provider: string;
  state: string;
  feedMode: SignalMode;
  feedLabel: string;
  connectedAt: string | null;
  lastMessageAt: string | null;
  lastTickAt: string | null;
  lastError: string | null;
  reconnects: number;
  stale: boolean;
  note: string;
}

/** Subset of `/api/v1/engine` used by the dashboard status strip. */
export interface EngineStatus {
  version: string;
  startedAt: string | null;
  uptimeSeconds: number;
  running: boolean;
  startedSuccessfully: boolean;
  provider: string;
  providerStatus: EngineProviderStatus | null;
  feedMode: SignalMode;
  feedLabel: string;
  instruments: number;
  lastAnalysisAt: string | null;
  lastProviderError: string | null;
  session: EngineSessions;
  storage: {
    candles: number;
    signals: number;
    events: number;
    activeSignals: number;
    notifications: number;
    database: string;
  };
  stream: {
    clients: number;
    maxClients: number;
    published: number;
    dropped: number;
    replaySize: number;
    lastEventId: number;
  };
  policy: {
    liveExecution: boolean;
    brokerConnection: boolean;
    confidenceIsProbability: boolean;
    volumeFabricated: boolean;
    newsFilterAvailable: boolean;
  };
}

export type StoryVisual =
  | "structure"
  | "timeframes"
  | "risk"
  | "session"
  | "scanner"
  | "review"
  | "automation"
  | "volatility"
  | "opening-range"
  | "ratio";

export interface Story {
  eyebrow: string;
  title: string;
  body: string;
  bullets: string[];
  visual: StoryVisual;
}

export interface Faq {
  question: string;
  answer: string;
}

export interface Playbook {
  label: string;
  title: string;
  body: string;
  tags: string[];
}

export interface MarketConfig {
  key: MarketKey;
  slug: string;
  label: string;
  shortLabel: string;
  kicker: string;
  titleLead: string;
  titleAccent: string;
  description: string;
  accent: string;
  unit: Unit;
  winRate: number;
  avgRR: number;
  profitFactor: number;
  sampleSize: number;
  netReturn: string;
  sevenDayReturnPct: number;
  seed: number;
  dailyScale: number;
  dailyBias: number;
  heroFeatures: string[];
  signals: SignalSpec[];
  stories: Story[];
  faqs: Faq[];
  playbooks: Playbook[];
  coverage: {
    heading: string;
    description: string;
    brokers: string[];
  };
  seoTitle: string;
  seoDescription: string;
}

export type FeatureIcon =
  | "vault"
  | "overlay"
  | "filter"
  | "copy"
  | "link"
  | "confirm";

export interface BotConfig {
  key: "gold-silver" | "forex";
  slug: string;
  market: MarketKey;
  label: string;
  kicker: string;
  titleLead: string;
  titleAccent: string;
  description: string;
  accent: string;
  stats: Array<{ label: string; value: string }>;
  browsers: string[];
  setup: Array<{
    title: string;
    summary: string;
    details: string[];
    checklist: string[];
  }>;
  coverage: {
    heading: string;
    description: string;
    symbols: Array<{ symbol: string; name: string; note: string }>;
  };
  features: Array<{ title: string; body: string; icon: FeatureIcon }>;
  sessions: Array<{ label: string; time: string; detail: string }>;
  strategies: Array<{ tag: string; title: string; body: string }>;
  faqs: Faq[];
  playbooks: Playbook[];
  related: Array<{ title: string; href: string; description: string }>;
  seoTitle: string;
  seoDescription: string;
}
