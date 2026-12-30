import type { MarketKey } from "./types";

export type BrokerId = "deriv" | "exness";

/**
 * Broker profiles for the Extensions hub. The signal feed is broker-agnostic
 * market data from the local engine; only the account-link capability differs
 * between the two brokers.
 */
export interface BrokerProfile {
  id: BrokerId;
  name: string;
  initials: string;
  accent: string;
  tagline: string;
  /** Where the live signal data actually comes from. */
  feedSource: string;
  /** What the browser extension can do with this broker. */
  accountLink: string;
  accountLinkBadge: string;
  execution: string;
  setupNote: string;
}

export const BROKER_LIST: readonly BrokerProfile[] = [
  {
    id: "deriv",
    name: "Deriv",
    initials: "D",
    accent: "#ff444f",
    tagline: "Live public market data and a read-only account companion.",
    feedSource:
      "Live public Deriv market data streamed by the local engine. The engine never authenticates or places a contract.",
    accountLink:
      "Optional read-only PAT + OTP session. The popup requests the account list and balance subscription only; the demo account is selected first as a safety default.",
    accountLinkBadge: "Read-only account link available",
    execution: "Manual in the Deriv interface. The extension has no order-entry API.",
    setupNote:
      "Load the unpacked extension, create the encrypted vault, then optionally link a Deriv account with your own App ID and PAT.",
  },
  {
    id: "exness",
    name: "Exness",
    initials: "E",
    accent: "#facc15",
    tagline: "Live engine signals with a clearly labelled local reference.",
    feedSource:
      "Live signals from the same local engine public market-data feed. This is not an Exness price feed and no Exness API is called.",
    accountLink:
      "The extension stores an encrypted local reference only. It does not connect to Exness, read a balance or verify the account.",
    accountLinkBadge: "Local reference only — no Exness API",
    execution: "Manual in the Exness interface. The extension cannot see or trade the account.",
    setupNote:
      "Load the unpacked extension and add an optional local reference. Treat it as a label, never enter a password or one-time code.",
  },
] as const;

export function brokerById(id: BrokerId): BrokerProfile {
  return BROKER_LIST.find((broker) => broker.id === id) ?? BROKER_LIST[0]!;
}

export interface BrokerCapabilityRow {
  label: string;
  deriv: string;
  exness: string;
  tone: "ok" | "warn" | "neutral";
}

export const BROKER_CAPABILITIES: readonly BrokerCapabilityRow[] = [
  {
    label: "Live signal feed",
    deriv: "Live engine feed (Deriv public market data)",
    exness: "Live engine feed (same public market data, broker-agnostic)",
    tone: "ok",
  },
  {
    label: "Markets covered",
    deriv: "Forex, crypto, global & US indices, gold & silver",
    exness: "Forex, crypto, global & US indices, gold & silver",
    tone: "ok",
  },
  {
    label: "Browser extension account link",
    deriv: "Read-only PAT + OTP session (demo-first)",
    exness: "Encrypted local reference only",
    tone: "warn",
  },
  {
    label: "Balance read",
    deriv: "Read-only balance subscription",
    exness: "Not available",
    tone: "warn",
  },
  {
    label: "Order execution",
    deriv: "None — every order is manual",
    exness: "None — every order is manual",
    tone: "neutral",
  },
  {
    label: "Password requested",
    deriv: "No",
    exness: "No",
    tone: "ok",
  },
] as const;

export const EXTENSION_MARKET_ORDER: readonly MarketKey[] = [
  "forex",
  "crypto",
  "gold-silver",
  "indices-global",
  "indices-us",
];
