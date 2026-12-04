export type MarketKey =
  | "forex"
  | "crypto"
  | "indices-global"
  | "indices-us"
  | "gold-silver";

export type Timeframe = "1m" | "5m" | "15m" | "30m" | "1h" | "4h";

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

/** How fresh the signal feed is. Every surfaced signal carries one label. */
export type SignalMode = "demo" | "delayed" | "live";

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
