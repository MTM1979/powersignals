import type { BotConfig } from "./types";

const sharedSetup = [
  {
    title: "Load the extension",
    summary:
      "The extension is a source folder, not a store download. Load it once in developer mode and it stays available across restarts.",
    details: [
      "Open the browser's extension manager.",
      "Enable Developer mode and choose Load unpacked.",
      "Select the extension/ folder from this repository.",
      "Pin Powersignals to the toolbar for quick access.",
    ],
    checklist: [
      "Chromium browser (Chrome, Edge, Brave or Opera)",
      "No build step required for the unpacked extension",
      "Review the manifest before granting any permission",
    ],
  },
  {
    title: "Create the local vault",
    summary:
      "Broker data is sealed with a passphrase-derived key. The passphrase is never stored, and the vault is never written to a synced store.",
    details: [
      "Choose a passphrase of at least 10 characters.",
      "The extension derives a key with PBKDF2-SHA-256 and a random salt.",
      "Each broker entry is encrypted with AES-256-GCM and a unique IV.",
      "The derived key lives in service-worker memory only.",
    ],
    checklist: [
      "chrome.storage.local is used; chrome.storage.sync is never touched",
      "Closing the service worker locks the vault",
      "Forgetting the passphrase requires a vault reset and relinking",
    ],
  },
  {
    title: "Link a broker",
    summary:
      "Deriv can be verified with an API token. Exness is a local account reference because no verified public retail API is documented for this use case.",
    details: [
      "Deriv: create an API token with the narrowest scope available, then verify it over the official WebSocket endpoint.",
      "The extension validates the token, keeps it only in service-worker memory for the read-only session, and stores only an encrypted account label.",
      "Exness: enter an account number and server name; the extension cannot verify or query it.",
      "No password, withdrawal permission or trading permission is requested.",
    ],
    checklist: [
      "Never paste a broker password into any extension form",
      "Prefer a read-only Deriv token and revoke it when you are finished",
      "Exness linking is explicitly marked unverified",
    ],
  },
  {
    title: "Put the board beside the chart",
    summary:
      "Open a supported broker page and use the floating panel, or open the popup for filters, account status and copy actions.",
    details: [
      "The content panel appears on Deriv and Exness pages.",
      "Filter the popup by market to focus on forex or metals.",
      "Copy the complete entry, stop and target plan.",
      "Confirm every order in the broker's own interface.",
    ],
    checklist: [
      "The extension never clicks a broker order button",
      "The extension never reads positions or statements; a Deriv balance is read-only and only shown when the token allows it",
      "The extension never moves funds",
    ],
  },
];

const sharedFeatures: BotConfig["features"] = [
  {
    icon: "vault",
    title: "Encrypted local vault",
    body: "PBKDF2-SHA-256 derives a key from your passphrase; AES-256-GCM seals each broker entry. No plaintext credential is written to disk and no synced storage is used.",
  },
  {
    icon: "overlay",
    title: "Signals beside the chart",
    body: "A compact floating panel shows the latest supported signals on Deriv and Exness pages, without scraping or changing the broker's interface.",
  },
  {
    icon: "filter",
    title: "Market filters",
    body: "Switch between all signals, forex, metals, crypto and indices in the popup. The board is small enough to scan before the next session.",
  },
  {
    icon: "copy",
    title: "One-action copy",
    body: "Copy the symbol, direction, entry, stop and four targets as a clean text plan. Paste it into your own notes or order ticket.",
  },
  {
    icon: "link",
    title: "Two explicit broker paths",
    body: "Deriv uses token verification. Exness uses a local profile with a clear unverified label. The difference is visible in the interface and the docs.",
  },
  {
    icon: "confirm",
    title: "Manual confirmation",
    body: "The companion never submits an order. It surfaces the plan and leaves the execution decision, size and confirmation to you.",
  },
];

const sharedFaqs: BotConfig["faqs"] = [
  {
    question: "Does the bot place trades automatically?",
    answer:
      "No. The Powersignals companion surfaces signals, stores a local broker reference and copies a plan. It has no order-entry, position-management, withdrawal or funds-transfer capability.",
  },
  {
    question: "Which browsers are supported?",
    answer:
      "The extension targets Chromium-based browsers: Chrome, Edge, Brave and Opera. It uses Manifest V3 and is loaded unpacked from the extension/ folder. Firefox is not part of this build.",
  },
  {
    question: "Does the extension store my broker password?",
    answer:
      "No. It never asks for a password. Deriv linking uses an API token; Exness linking uses an account reference and server name. Do not paste a password into any field.",
  },
  {
    question: "What exactly can the Deriv link do?",
    answer:
      "It verifies an API token against Deriv's WebSocket endpoint and stores the returned account label, currency and account type in the encrypted vault. While connected it can subscribe to the read-only balance when the token allows it. It never reads positions, statements or trade history, and never requests a trade, transfer or withdrawal.",
  },
  {
    question: "What exactly can the Exness link do?",
    answer:
      "It stores an account number, server name and account type locally so the popup can label the link. Exness does not provide a verified public retail API for this use case in the project, so the extension cannot confirm the account or read any account data.",
  },
  {
    question: "Where is the encrypted data stored?",
    answer:
      "Only in chrome.storage.local for the current browser profile. The vault is never written to chrome.storage.sync, a remote server, or the web app. The derived key is held in service-worker memory and is lost when the worker is suspended.",
  },
  {
    question: "What happens if I forget the vault passphrase?",
    answer:
      "The encrypted entries cannot be recovered. Use the reset action in the popup to delete the local vault, then create a new one and relink the broker. The reset affects only this extension's local storage.",
  },
  {
    question: "Is the signal feed live?",
    answer:
      "No. This repository is a demonstration. The extension ships with a small sample snapshot of the web app's illustrative signals. A production feed would need its own authenticated source and freshness policy.",
  },
  {
    question: "Is this financial advice?",
    answer:
      "No. Signals are informational technical scenarios, not recommendations. Automated or manual trading carries substantial risk, and past performance does not predict future results.",
  },
];

const goldSilverBot: BotConfig = {
  key: "gold-silver",
  slug: "gold-silver",
  market: "gold-silver",
  label: "Gold & silver bot",
  kicker: "Browser companion · Metals desk",
  titleLead: "A metals bot that keeps",
  titleAccent: "the decision with you.",
  description:
    "Link Deriv or Exness locally, keep XAU/USD and XAG/USD signals beside your broker tab, and copy a complete plan without leaving the page. Powersignals surfaces and organises; you confirm every order.",
  accent: "#fbbf24",
  stats: [
    { label: "Metals covered", value: "2" },
    { label: "Targets per plan", value: "4" },
    { label: "Vault encryption", value: "AES-256" },
    { label: "Automatic orders", value: "0" },
  ],
  browsers: ["Chrome", "Edge", "Brave", "Opera"],
  setup: sharedSetup,
  coverage: {
    heading: "Two metals, two volatility profiles",
    description:
      "Gold and silver do not share a stop distance. The metals board labels each setup with its own timeframe and session context so the two charts are not treated as interchangeable.",
    symbols: [
      {
        symbol: "XAU/USD",
        name: "Spot gold",
        note: "London and New York sessions; wider absolute ranges and headline sensitivity.",
      },
      {
        symbol: "XAG/USD",
        name: "Spot silver",
        note: "Faster percentage moves and thinner liquidity; instrument-specific invalidation.",
      },
    ],
  },
  features: sharedFeatures,
  sessions: [
    {
      label: "London open",
      time: "08:00 UTC",
      detail:
        "The first clean liquidity window for metals. Spreads can widen at the open, so the panel is a reference, not an instruction to click.",
    },
    {
      label: "New York overlap",
      time: "13:30 UTC",
      detail:
        "US data and the cash equity open can produce the widest metals range. Review the spread before treating a level as actionable.",
    },
    {
      label: "Late session",
      time: "18:00 UTC",
      detail:
        "A quieter window with different liquidity. Existing plans can be reviewed, but a new entry may not have the same participation.",
    },
  ],
  strategies: [
    {
      tag: "01 · Structure",
      title: "Find the level that matters",
      body: "The board starts with the prior value area, the session range and the liquidity that price has already taken. A level is only published when the invalidation is clear.",
    },
    {
      tag: "02 · Volatility",
      title: "Give the stop room to breathe",
      body: "Gold and silver stops are scaled to the instrument's own range. The target sequence is set at publication so the reward-to-risk is visible before the first tick.",
    },
    {
      tag: "03 · Session",
      title: "Know when not to act",
      body: "A scheduled release or a wide spread can make a clean chart untradeable. The panel keeps the timestamp and session visible so the context travels with the level.",
    },
  ],
  faqs: sharedFaqs,
  playbooks: [
    {
      label: "Demo week",
      title: "Run the panel without an order",
      body: "Keep the overlay open for a full London week and compare the published levels with the actual reaction. No broker order is needed to evaluate the workflow.",
      tags: ["Preview", "No order", "Review"],
    },
    {
      label: "London only",
      title: "One session, one metal",
      body: "Choose gold or silver for the London window and ignore the other chart until the review. A narrower routine makes the volatility difference easier to see.",
      tags: ["London", "Focus", "One metal"],
    },
    {
      label: "Skip journal",
      title: "Record the setups you leave",
      body: "A skipped signal is still a data point. Note why you stood aside, then compare that reason with the outcome after the session.",
      tags: ["Journal", "Discipline", "Review"],
    },
  ],
  related: [
    {
      title: "Gold & silver signals",
      href: "/signals/gold-silver",
      description:
        "The full XAU/USD and XAG/USD board with filters, a performance view and a complete FAQ.",
    },
    {
      title: "Forex bot",
      href: "/trading-bots/forex",
      description:
        "The same browser companion applied to nine major and cross pairs across three sessions.",
    },
    {
      title: "Forex signals",
      href: "/signals/forex",
      description:
        "The underlying forex board, with session-aware setups and a monthly results table.",
    },
  ],
  seoTitle: "Powersignals — Gold & silver browser companion",
  seoDescription:
    "A privacy-first metals signal companion for Chromium browsers with encrypted local broker linking for Deriv and Exness.",
};

const forexBot: BotConfig = {
  key: "forex",
  slug: "forex",
  market: "forex",
  label: "Forex bot",
  kicker: "Browser companion · Forex desk",
  titleLead: "A forex bot for the sessions",
  titleAccent: "you actually trade.",
  description:
    "Nine major and cross pairs, four timeframes and a local broker link in one compact panel. Follow the Tokyo, London and New York handoffs without handing over order execution.",
  accent: "#5eead4",
  stats: [
    { label: "Pairs covered", value: "9" },
    { label: "Sessions mapped", value: "3" },
    { label: "Timeframes", value: "4" },
    { label: "Automatic orders", value: "0" },
  ],
  browsers: ["Chrome", "Edge", "Brave", "Opera"],
  setup: sharedSetup,
  coverage: {
    heading: "Nine pairs across three sessions",
    description:
      "The forex board covers the majors and the main crosses. The panel filters by market and keeps the timeframe label beside every plan so a five-minute continuation is not confused with a four-hour swing.",
    symbols: [
      {
        symbol: "EUR/USD · GBP/USD",
        name: "Core majors",
        note: "London and New York liquidity, with the cleanest spread profile in the set.",
      },
      {
        symbol: "USD/JPY · EUR/JPY · GBP/JPY",
        name: "Yen crosses",
        note: "Tokyo context and larger absolute ranges; precision and stop distance are adjusted.",
      },
      {
        symbol: "AUD/USD · USD/CHF · EUR/CHF · GBP/CHF",
        name: "Commodity and Swiss crosses",
        note: "Different session personalities and liquidity windows, shown on the same board.",
      },
    ],
  },
  features: sharedFeatures,
  sessions: [
    {
      label: "Tokyo",
      time: "00:00 UTC",
      detail:
        "The Asian range often sets the reference for the London open. Yen pairs and AUD/USD usually deserve the first look.",
    },
    {
      label: "London",
      time: "08:00 UTC",
      detail:
        "The largest liquidity handoff of the day. Opening-range breaks and failed sweeps are common, and spreads can move quickly.",
    },
    {
      label: "New York",
      time: "13:30 UTC",
      detail:
        "US data and the equity open can extend or reverse the London move. The overlap is a separate context, not a repeat of the morning.",
    },
  ],
  strategies: [
    {
      tag: "01 · Session",
      title: "Read the handoff",
      body: "The board tags the session that produced the setup. A London continuation and a Tokyo range fade are different ideas even when the pair is the same.",
    },
    {
      tag: "02 · Structure",
      title: "Wait for the retest",
      body: "A break is not an entry by itself. The plan waits for a retest, a rejection or a change of character that leaves a clear invalidation.",
    },
    {
      tag: "03 · Risk",
      title: "Fix the stop first",
      body: "Every plan carries a protective stop and four staged targets. The reward-to-risk is visible before the trade, and position size remains your decision.",
    },
  ],
  faqs: sharedFaqs,
  playbooks: [
    {
      label: "London desk",
      title: "One window, one pair",
      body: "Choose the London open and a single major. Review the plan, compare the spread and leave the rest of the board for the next session.",
      tags: ["London", "One pair", "Routine"],
    },
    {
      label: "Session handoff",
      title: "Compare Tokyo and London",
      body: "Use the Asian range as context for the London open. A break of that range is more useful when you know where it came from.",
      tags: ["Tokyo", "London", "Context"],
    },
    {
      label: "Risk budget",
      title: "Let the stop choose the size",
      body: "Calculate position size from the fixed stop distance and your own risk budget. If the result is too small to be practical, the setup may not be a fit.",
      tags: ["Stop", "Size", "Budget"],
    },
  ],
  related: [
    {
      title: "Forex signals",
      href: "/signals/forex",
      description:
        "The full nine-pair board with filters, session context and a monthly results table.",
    },
    {
      title: "Gold & silver bot",
      href: "/trading-bots/gold-silver",
      description:
        "The same privacy-first companion focused on XAU/USD and XAG/USD.",
    },
    {
      title: "Gold & silver signals",
      href: "/signals/gold-silver",
      description:
        "The metals signal board, with volatility-aware stops and four targets.",
    },
  ],
  seoTitle: "Powersignals — Forex browser companion",
  seoDescription:
    "A privacy-first forex signal companion for Chromium browsers, with session filters and encrypted local broker linking for Deriv and Exness.",
};

export const BOTS: Record<BotConfig["key"], BotConfig> = {
  "gold-silver": goldSilverBot,
  forex: forexBot,
};

export const BOT_LIST: BotConfig[] = [goldSilverBot, forexBot];
