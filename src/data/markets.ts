import type { MarketConfig, MarketKey, Signal } from "./types";
import { buildSignal, generateDemoSignals } from "../signals/generator";

export { buildSignal };

const forex: MarketConfig = {
  key: "forex",
  slug: "forex",
  label: "Forex",
  shortLabel: "FX",
  kicker: "Forex desk · London / New York",
  titleLead: "Forex signals built around",
  titleAccent: "the session.",
  description:
    "Nine major and cross pairs, four timeframes and a complete plan on every card. Read the structure, compare the levels, and keep the order ticket in your hands.",
  accent: "#5eead4",
  unit: "pips",
  winRate: 78,
  avgRR: 2.4,
  profitFactor: 1.91,
  sampleSize: 126,
  netReturn: "+1,284 pips",
  sevenDayReturnPct: 4.8,
  seed: 811,
  dailyScale: 62,
  dailyBias: 0.68,
  heroFeatures: [
    "Session-aware entries",
    "Stop and four targets",
    "Nine pairs on one board",
  ],
  signals: [
    {
      id: "PS-FX-2401",
      symbol: "EUR/USD",
      timeframe: "1h",
      direction: "SELL",
      entry: 1.0868,
      atr: 0.00032,
      precision: 5,
      status: "active",
      minutesAgo: 18,
      session: "London",
      note: "The pair swept the Asian high and rejected the prior range midpoint. The setup looks for a rotation back through the opening balance area.",
    },
    {
      id: "PS-FX-2402",
      symbol: "GBP/USD",
      timeframe: "5m",
      direction: "BUY",
      entry: 1.2714,
      atr: 0.00028,
      precision: 5,
      status: "tp1",
      minutesAgo: 34,
      session: "London",
      note: "A London pullback held above the session VWAP. Momentum and the short-term structure stayed aligned after the first target.",
    },
    {
      id: "PS-FX-2403",
      symbol: "USD/JPY",
      timeframe: "4h",
      direction: "BUY",
      entry: 154.82,
      atr: 0.42,
      precision: 3,
      status: "tp2",
      minutesAgo: 95,
      session: "Tokyo",
      note: "The swing setup followed a higher-low sequence on the four-hour chart, with the stop tucked below the most recent demand shelf.",
    },
    {
      id: "PS-FX-2404",
      symbol: "AUD/USD",
      timeframe: "30m",
      direction: "SELL",
      entry: 0.6582,
      atr: 0.00026,
      precision: 5,
      status: "active",
      minutesAgo: 7,
      session: "Asia",
      note: "A failed breakout above the weekly range high left a clean rejection. The plan treats the level as resistance until structure changes.",
    },
    {
      id: "PS-FX-2405",
      symbol: "USD/CHF",
      timeframe: "1h",
      direction: "BUY",
      entry: 0.8824,
      atr: 0.0003,
      precision: 5,
      status: "tp3",
      minutesAgo: 140,
      session: "London",
      note: "The entry sat on a retest of a broken order block. The trade has already cleared three targets and is being managed around the remainder.",
    },
    {
      id: "PS-FX-2406",
      symbol: "EUR/JPY",
      timeframe: "4h",
      direction: "SELL",
      entry: 168.34,
      atr: 0.55,
      precision: 3,
      status: "sl",
      minutesAgo: 220,
      session: "Tokyo",
      note: "The swing idea was invalidated when price reclaimed the prior lower high. The stop was fixed before publication and was honoured.",
    },
    {
      id: "PS-FX-2407",
      symbol: "GBP/JPY",
      timeframe: "5m",
      direction: "BUY",
      entry: 197.86,
      atr: 0.38,
      precision: 3,
      status: "tp1",
      minutesAgo: 12,
      session: "London",
      note: "A quick continuation setup after a break of the opening range. The first target paid quickly; the stop remains at the original level.",
    },
    {
      id: "PS-FX-2408",
      symbol: "EUR/CHF",
      timeframe: "30m",
      direction: "BUY",
      entry: 0.9582,
      atr: 0.00024,
      precision: 5,
      status: "tp2",
      minutesAgo: 260,
      session: "Frankfurt",
      note: "The cross held a tight consolidation above the prior day's value area. Two targets have been reached with the trend still intact.",
    },
    {
      id: "PS-FX-2409",
      symbol: "GBP/CHF",
      timeframe: "1h",
      direction: "SELL",
      entry: 1.1204,
      atr: 0.00042,
      precision: 5,
      status: "active",
      minutesAgo: 48,
      session: "London",
      note: "The setup fades a lower-high retest after a liquidity sweep. Risk is fixed above the swing point that would invalidate the idea.",
    },
    {
      id: "PS-FX-2410",
      symbol: "USD/CAD",
      timeframe: "1h",
      direction: "WAIT",
      precision: 5,
      status: "active",
      minutesAgo: 4,
      session: "London",
      note: "Price is compressing between the London opening range and the prior day's value high. No entry is published until one side breaks and retests. This is a watching brief, not a trade.",
    },
    {
      id: "PS-FX-2411",
      symbol: "NZD/USD",
      timeframe: "30m",
      direction: "BUY",
      entry: 0.5921,
      atr: 0.00024,
      precision: 5,
      status: "cancelled",
      minutesAgo: 185,
      session: "Asia",
      note: "The idea was withdrawn before activation when the session failed to hold its opening range. No order should be placed from a cancelled plan.",
    },
  ],
  stories: [
    {
      eyebrow: "Method",
      title: "Structure comes before the entry",
      body: "Every plan starts with the same question: where did price take liquidity, and what did it leave behind? The entry is only published after a break, a retest, or a clean rejection confirms the idea.",
      bullets: [
        "Liquidity sweeps and failed breaks",
        "Break of structure and change of character",
        "Entry zones mapped before publication",
      ],
      visual: "structure",
    },
    {
      eyebrow: "Trading pace",
      title: "Choose the clock that fits your day",
      body: "A five-minute continuation and a four-hour swing should not be traded with the same stop distance or the same screen time. The timeframe label is part of the plan, not an afterthought.",
      bullets: [
        "Scalp, intraday and swing horizons",
        "Stop distance matched to the timeframe",
        "One board with consistent level formatting",
      ],
      visual: "timeframes",
    },
    {
      eyebrow: "Risk",
      title: "The stop is written before the trade",
      body: "A signal without an invalidation point is just an opinion. Each card carries a fixed stop and four staged targets, so the reward-to-risk is visible before you decide whether the setup belongs in your account.",
      bullets: [
        "Fixed invalidation for every setup",
        "Four targets with a defined sequence",
        "Position sizing remains your decision",
      ],
      visual: "risk",
    },
    {
      eyebrow: "Sessions",
      title: "Built for the handoff between desks",
      body: "The London open and the New York overlap produce different behaviour from the Asian range. The board records the session context so a setup can be reviewed against the hours it was designed for.",
      bullets: [
        "Tokyo, London and New York context",
        "Opening-range and overlap filters",
        "A feed that stays readable across sessions",
      ],
      visual: "session",
    },
    {
      eyebrow: "Workflow",
      title: "Automation that keeps you in command",
      body: "The browser companion can place the signal beside your broker tab and copy the complete plan. It does not place orders, request withdrawals, or decide your position size.",
      bullets: [
        "Signals surfaced in the extension",
        "One-click copy of entry, stop and targets",
        "Manual confirmation at the broker",
      ],
      visual: "automation",
    },
  ],
  faqs: [
    {
      question: "How often are forex signals published?",
      answer:
        "The demo board shows a mix of active and recently closed setups across the session. In a live desk, publication depends on a valid structure and not on a fixed quota. A quiet market can produce fewer signals.",
    },
    {
      question: "Which pairs are covered?",
      answer:
        "The forex desk covers EUR/USD, GBP/USD, USD/JPY, AUD/USD, USD/CHF, EUR/JPY, GBP/JPY, EUR/CHF and GBP/CHF. The board is designed to make the whole set comparable without opening nine separate pages.",
    },
    {
      question: "What is included in each signal?",
      answer:
        "Every signal card includes the direction, entry, protective stop, four take-profit levels, timeframe, publication time and current status. The detail dialog adds the setup rationale and the fixed reward-to-risk.",
    },
    {
      question: "Are the signals live?",
      answer:
        "This repository is a demonstration. Prices and statuses are illustrative sample data, not a live market feed. The interface is built so a real feed can replace the sample data without changing the page structure.",
    },
    {
      question: "How should I size a position?",
      answer:
        "Position size is a personal risk decision. A common approach is to risk a small, fixed percentage of account equity per idea and calculate size from the distance between entry and stop. Nothing on this site calculates or recommends a size for you.",
    },
    {
      question: "Can I use my existing broker?",
      answer:
        "The pages are broker-agnostic. The optional browser companion can store a local Deriv or Exness reference; neither integration places orders. Check that your broker and account type permit the instruments you intend to trade.",
    },
    {
      question: "Does the extension trade for me?",
      answer:
        "No. The extension surfaces signals, stores linked account details locally in encrypted form, and helps you copy a plan. It has no order-entry, withdrawal or account-management capability.",
    },
    {
      question: "Is this financial advice?",
      answer:
        "No. Powersignals is an informational demonstration. Signals describe a technical idea, not a recommendation to buy or sell. Trading foreign exchange carries substantial risk and past outcomes do not predict future results.",
    },
  ],
  playbooks: [
    {
      label: "Session scalper",
      title: "One pair, one window",
      body: "Pick the London open, filter the board to five-minute setups, and review only the pairs that respect the opening range. A narrow routine is easier to repeat than a wide watchlist.",
      tags: ["5m", "London", "One screen"],
    },
    {
      label: "Swing planner",
      title: "Let the four-hour chart lead",
      body: "Use the higher-timeframe context to decide whether a shorter setup is with or against the swing. The board keeps the timeframe visible so the two horizons do not get mixed together.",
      tags: ["4h", "Structure", "Fewer alerts"],
    },
    {
      label: "Risk-first operator",
      title: "Start with the invalidation",
      body: "Read the stop before the targets. If the distance does not fit your risk budget, the setup is not a fit for the account, no matter how convincing the story sounds.",
      tags: ["Stop first", "Fixed risk", "Journal"],
    },
  ],
  coverage: {
    heading: "Use the desk beside the broker you already have",
    description:
      "The web app is independent of any broker. The optional browser companion adds a local link for Deriv and Exness, with clear limits documented in the repository.",
    brokers: ["Deriv", "Exness", "MT4 / MT5"],
  },
  seoTitle: "Powersignals — Forex signals and session playbooks",
  seoDescription:
    "Structured forex signal ideas across nine major and cross pairs, with entry, stop, four targets and a privacy-first broker companion.",
};

const crypto: MarketConfig = {
  key: "crypto",
  slug: "crypto",
  label: "Crypto",
  shortLabel: "Crypto",
  kicker: "Crypto desk · 24 / 7",
  titleLead: "Crypto signals for a market that",
  titleAccent: "never closes.",
  description:
    "BTC, ETH and liquid alts on one continuous board. Volatility-aware stops, staged targets and a clean review trail keep the round-the-clock tape from turning into noise.",
  accent: "#a78bfa",
  unit: "%",
  winRate: 74,
  avgRR: 2.7,
  profitFactor: 1.84,
  sampleSize: 98,
  netReturn: "+22.4%",
  sevenDayReturnPct: 6.1,
  seed: 244,
  dailyScale: 2.4,
  dailyBias: 0.65,
  heroFeatures: [
    "Round-the-clock coverage",
    "Volatility-aware stops",
    "Eight liquid markets",
  ],
  signals: [
    {
      id: "PS-CR-3101",
      symbol: "BTC/USD",
      timeframe: "1h",
      direction: "BUY",
      entry: 96420,
      atr: 380,
      precision: 2,
      status: "active",
      minutesAgo: 22,
      note: "Bitcoin reclaimed a short-term range high and held the retest. The stop sits below the swing that would turn the breakout into a failed move.",
    },
    {
      id: "PS-CR-3102",
      symbol: "ETH/USD",
      timeframe: "4h",
      direction: "SELL",
      entry: 3420.5,
      atr: 28.4,
      precision: 2,
      status: "tp2",
      minutesAgo: 75,
      note: "Ether rejected the upper half of its multi-day range. The swing idea targets the value area low and has already cleared two staged targets.",
    },
    {
      id: "PS-CR-3103",
      symbol: "SOL/USD",
      timeframe: "30m",
      direction: "BUY",
      entry: 198.42,
      atr: 2.8,
      precision: 2,
      status: "active",
      minutesAgo: 9,
      note: "A tight consolidation above the prior breakout level offered a defined risk. Momentum is constructive while the base remains intact.",
    },
    {
      id: "PS-CR-3104",
      symbol: "XRP/USD",
      timeframe: "1h",
      direction: "SELL",
      entry: 2.318,
      atr: 0.032,
      precision: 4,
      status: "tp1",
      minutesAgo: 41,
      note: "The setup fades a lower-high retest after a sweep of the session high. The first target has been reached; the original stop is unchanged.",
    },
    {
      id: "PS-CR-3105",
      symbol: "BNB/USD",
      timeframe: "4h",
      direction: "BUY",
      entry: 642.8,
      atr: 9.6,
      precision: 2,
      status: "tp3",
      minutesAgo: 180,
      note: "BNB held a higher low at the previous breakout shelf. The trend continuation plan has cleared three targets and is managing the runner.",
    },
    {
      id: "PS-CR-3106",
      symbol: "DOGE/USD",
      timeframe: "5m",
      direction: "BUY",
      entry: 0.3824,
      atr: 0.0062,
      precision: 4,
      status: "tp1",
      minutesAgo: 14,
      note: "A fast continuation after the opening range broke. The first target paid; the trade is now a free option with the stop at the original level.",
    },
    {
      id: "PS-CR-3107",
      symbol: "ADA/USD",
      timeframe: "30m",
      direction: "SELL",
      entry: 0.912,
      atr: 0.018,
      precision: 4,
      status: "sl",
      minutesAgo: 260,
      note: "The rejection failed when price reclaimed the range midpoint. The fixed stop was hit and the idea was closed without widening risk.",
    },
    {
      id: "PS-CR-3108",
      symbol: "AVAX/USD",
      timeframe: "1h",
      direction: "BUY",
      entry: 42.8,
      atr: 1.1,
      precision: 2,
      status: "active",
      minutesAgo: 52,
      note: "A higher-low retest at the prior demand zone keeps the intraday structure constructive. The plan is invalidated below the swing low.",
    },
    {
      id: "PS-CR-3109",
      symbol: "ETH/USD",
      timeframe: "4h",
      direction: "WAIT",
      precision: 1,
      status: "active",
      minutesAgo: 9,
      note: "The four-hour range is still unresolved and funding is elevated. The desk is waiting for a clean break and retest instead of guessing the next direction.",
    },
  ],
  stories: [
    {
      eyebrow: "Coverage",
      title: "A liquid universe, not a thousand tickers",
      body: "The crypto desk focuses on eight markets with enough depth to support a defined entry and exit. A smaller universe makes the board easier to review and the sample easier to compare.",
      bullets: [
        "BTC, ETH and six liquid alts",
        "One consistent level format",
        "Coverage that does not need a watchlist",
      ],
      visual: "scanner",
    },
    {
      eyebrow: "Volatility",
      title: "Stops that respect the asset",
      body: "Bitcoin and a large-cap altcoin do not share the same noise profile. The stop distance is derived from the setup's own volatility, not copied from a forex template.",
      bullets: [
        "Volatility-scaled invalidation",
        "Targets staged across the expected range",
        "No widening after publication",
      ],
      visual: "volatility",
    },
    {
      eyebrow: "Always open",
      title: "A process for the hours you sleep",
      body: "Crypto does not wait for a bell. The board keeps the publication time, status and levels visible so an idea can be reviewed after the fact instead of reconstructed from memory.",
      bullets: [
        "UTC timestamps on every card",
        "Status updates from active to closed",
        "A review trail that survives the session",
      ],
      visual: "timeframes",
    },
    {
      eyebrow: "Risk",
      title: "Four targets, one invalidation",
      body: "Staged exits can reduce the temptation to improvise. Each target is defined before publication, and the stop is the single line that decides whether the idea was right.",
      bullets: [
        "Entry and stop fixed at publication",
        "Four pre-defined take-profit levels",
        "Reward-to-risk visible before entry",
      ],
      visual: "risk",
    },
    {
      eyebrow: "Workflow",
      title: "From board to broker, with a confirmation",
      body: "The optional extension can show the latest ideas beside a broker tab and copy the complete plan. It never signs an order or asks for a withdrawal permission.",
      bullets: [
        "Signals available in the popup",
        "Copy levels in one action",
        "You confirm every order",
      ],
      visual: "automation",
    },
  ],
  faqs: [
    {
      question: "Which crypto markets are covered?",
      answer:
        "The demo board covers BTC/USD, ETH/USD, SOL/USD, XRP/USD, BNB/USD, DOGE/USD, ADA/USD and AVAX/USD. The set is deliberately limited to markets with liquid, continuous pricing.",
    },
    {
      question: "Do crypto signals run on weekends?",
      answer:
        "The page is designed for a continuous market, so timestamps use UTC and the board does not assume a weekday close. This repository uses sample data; a production feed would define its own publication schedule.",
    },
    {
      question: "How are crypto stops calculated?",
      answer:
        "The stop is derived from the setup's volatility and placed beyond the level that would invalidate the structure. It is fixed before publication and is not widened if price moves against the idea.",
    },
    {
      question: "What does the percentage unit mean?",
      answer:
        "Performance on the crypto desk is expressed as a percentage of the hypothetical entry price, not as a pip count. It is a way to compare moves across assets with very different prices.",
    },
    {
      question: "Can I use the extension with a crypto exchange?",
      answer:
        "The included companion links Deriv and Exness only. It can surface and copy signals while you use another venue, but it does not connect to, read, or trade on a crypto exchange.",
    },
    {
      question: "Are the results shown hypothetical?",
      answer:
        "Yes. The performance chart, monthly table and calculator use illustrative sample outcomes. They are not a live track record, an audited statement, or a promise of future returns.",
    },
    {
      question: "Does the app place trades?",
      answer:
        "No. The app and the browser extension are informational tools. They do not hold exchange keys, place orders, move funds, or manage positions.",
    },
    {
      question: "Is crypto trading suitable for everyone?",
      answer:
        "No. Crypto markets can gap, thin out and move violently. Only risk capital should be considered, and nothing here is financial advice.",
    },
  ],
  playbooks: [
    {
      label: "Round-the-clock",
      title: "Set two review windows",
      body: "Instead of watching every candle, review the board at a fixed UTC time and again before the next session. The timestamp on each card makes the gap visible.",
      tags: ["UTC", "Two checks", "Less screen time"],
    },
    {
      label: "Volatility aware",
      title: "Read the stop distance first",
      body: "A wider stop is not automatically safer. Compare the distance with the target structure and decide whether the position still fits the risk budget.",
      tags: ["ATR", "Stop first", "Position size"],
    },
    {
      label: "Post-trade review",
      title: "Keep the full sequence",
      body: "Record the entry, the first reaction and the final status. A small sample reviewed honestly is more useful than a large sample remembered selectively.",
      tags: ["Journal", "Sample", "Process"],
    },
  ],
  coverage: {
    heading: "A crypto board that stays broker-agnostic",
    description:
      "Read the signals here and execute wherever you already trade. The optional browser companion supports local Deriv and Exness links; it is not a crypto exchange integration.",
    brokers: ["Deriv", "Exness", "Your existing venue"],
  },
  seoTitle: "Powersignals — Crypto signals for a 24/7 market",
  seoDescription:
    "Structured crypto signal ideas across BTC, ETH and liquid alts, with volatility-aware stops, four targets and a transparent demo track record.",
};

const indicesGlobal: MarketConfig = {
  key: "indices-global",
  slug: "indices-global",
  label: "Global indices",
  shortLabel: "Global",
  kicker: "Global index desk · Frankfurt / London / Tokyo",
  titleLead: "Global index signals timed to",
  titleAccent: "the opening bell.",
  description:
    "DAX, FTSE 100, Nikkei 225 and Euro Stoxx 50 setups with the session handoff in view. One board for the cash open, the overlap and the close.",
  accent: "#60a5fa",
  unit: "pts",
  winRate: 71,
  avgRR: 2.2,
  profitFactor: 1.72,
  sampleSize: 84,
  netReturn: "+1,846 pts",
  sevenDayReturnPct: 3.9,
  seed: 517,
  dailyScale: 38,
  dailyBias: 0.64,
  heroFeatures: [
    "Four global benchmarks",
    "Session-aware timing",
    "Cash and futures context",
  ],
  signals: [
    {
      id: "PS-GL-4101",
      symbol: "DAX 40",
      timeframe: "1h",
      direction: "BUY",
      entry: 20420.5,
      atr: 62,
      precision: 2,
      status: "active",
      minutesAgo: 28,
      session: "Frankfurt",
      note: "The index held the prior value-area low and reclaimed the opening range. The plan looks for continuation into the London overlap.",
    },
    {
      id: "PS-GL-4102",
      symbol: "FTSE 100",
      timeframe: "4h",
      direction: "SELL",
      entry: 8280.2,
      atr: 24,
      precision: 2,
      status: "tp1",
      minutesAgo: 96,
      session: "London",
      note: "A lower high formed beneath the weekly range top. The first target has been reached; the swing stop remains above the rejection.",
    },
    {
      id: "PS-GL-4103",
      symbol: "Nikkei 225",
      timeframe: "30m",
      direction: "BUY",
      entry: 39480,
      atr: 120,
      precision: 2,
      status: "tp2",
      minutesAgo: 150,
      session: "Tokyo",
      note: "The Tokyo open produced a clean break and retest of the prior day's high. Two targets have been reached in the continuation move.",
    },
    {
      id: "PS-GL-4104",
      symbol: "Euro Stoxx 50",
      timeframe: "1h",
      direction: "SELL",
      entry: 5010.8,
      atr: 18,
      precision: 2,
      status: "active",
      minutesAgo: 11,
      session: "Frankfurt",
      note: "The setup fades a failed push into the morning high. The invalidation sits above the sweep that would restore the upside structure.",
    },
    {
      id: "PS-GL-4105",
      symbol: "DAX 40",
      timeframe: "5m",
      direction: "BUY",
      entry: 20455,
      atr: 22,
      precision: 2,
      status: "tp1",
      minutesAgo: 8,
      session: "Frankfurt",
      note: "A fast opening-range continuation with a tight invalidation. The first target was reached quickly and the runner is being managed.",
    },
    {
      id: "PS-GL-4106",
      symbol: "FTSE 100",
      timeframe: "1h",
      direction: "BUY",
      entry: 8296.4,
      atr: 14,
      precision: 2,
      status: "sl",
      minutesAgo: 210,
      session: "London",
      note: "The index failed to hold above the retest level and the fixed stop was hit. No adjustment was made after publication.",
    },
  ],
  stories: [
    {
      eyebrow: "Session map",
      title: "Every index has a different clock",
      body: "The Nikkei reacts to the Tokyo open, the DAX to Frankfurt, and the FTSE to London. The board keeps the session label beside the setup so the timing is part of the review.",
      bullets: [
        "Tokyo, Frankfurt and London context",
        "Opening-range and overlap notes",
        "UTC timestamps across regions",
      ],
      visual: "session",
    },
    {
      eyebrow: "Structure",
      title: "Cash versus futures, made explicit",
      body: "Index products can price differently depending on the venue and contract. The plan records the reference market and avoids pretending that every feed is interchangeable.",
      bullets: [
        "Reference market on each signal",
        "Gap and rollover awareness",
        "No hidden contract assumptions",
      ],
      visual: "structure",
    },
    {
      eyebrow: "Risk",
      title: "Point-based stops, not vague zones",
      body: "Index moves are quoted in points, so the invalidation is too. A fixed stop and four staged targets make the trade comparable across four very different benchmarks.",
      bullets: [
        "Fixed point-based invalidation",
        "Four staged targets",
        "Reward-to-risk shown on the card",
      ],
      visual: "risk",
    },
    {
      eyebrow: "Volatility",
      title: "A quiet open is still information",
      body: "Not every session deserves a trade. When the opening range is compressed or the spread is wide, the board can stay quiet rather than forcing a setup into a poor environment.",
      bullets: [
        "Range and volatility filters",
        "Spread-aware review",
        "Fewer, clearer ideas",
      ],
      visual: "volatility",
    },
    {
      eyebrow: "Workflow",
      title: "A portable board for a global session",
      body: "The optional browser companion keeps the latest ideas beside a broker tab and copies the full plan. It does not execute, route, or size an index trade.",
      bullets: [
        "Signals in the extension popup",
        "One-click copy of the levels",
        "Manual execution at your venue",
      ],
      visual: "automation",
    },
  ],
  faqs: [
    {
      question: "Which global indices are covered?",
      answer:
        "The demo board covers Germany's DAX 40, the UK's FTSE 100, Japan's Nikkei 225 and the Euro Stoxx 50. Each setup names the reference market and the session it was designed for.",
    },
    {
      question: "Are these cash indices or futures?",
      answer:
        "The board is written to keep the reference market visible. A broker may quote a cash index, a futures contract or a synthetic product, and those can differ around the open and close. Confirm the instrument on your platform.",
    },
    {
      question: "Why is timing more important for indices?",
      answer:
        "Index liquidity and volatility cluster around the cash open and the session overlap. A setup that makes sense at the Frankfurt open can be stale by the London close, which is why publication time is part of the card.",
    },
    {
      question: "What does the point unit mean?",
      answer:
        "Performance is expressed in index points rather than pips or percentages. The unit is consistent across the four benchmarks, but the cash value of a point depends on the product you trade.",
    },
    {
      question: "Can I trade these with Deriv or Exness?",
      answer:
        "Availability depends on the broker, account type and product. The extension can store a local Deriv or Exness reference, but it does not confirm that a particular index is offered or that your account is eligible.",
    },
    {
      question: "Do you trade the gap?",
      answer:
        "The sample board avoids assuming that a weekend or overnight gap will fill. A gap can invalidate a setup before the next session, and the fixed stop is the relevant risk boundary.",
    },
    {
      question: "Is the extension required?",
      answer:
        "No. Every page works without it. The extension is an optional convenience for surfacing signals and storing a local broker reference.",
    },
    {
      question: "Are these signals financial advice?",
      answer:
        "No. They are technical demonstrations for review. Index trading can involve leverage, gaps and rapid losses, and past performance does not indicate future results.",
    },
  ],
  playbooks: [
    {
      label: "Open specialist",
      title: "Trade the first hour only",
      body: "Filter the board to the session you know and review the opening range before taking anything. The rest of the day can be a separate decision.",
      tags: ["Open", "One session", "Patience"],
    },
    {
      label: "Cross-market reader",
      title: "Compare the handoff",
      body: "Look at how the DAX and FTSE react to the same London flow. A relative read can make a single-index setup easier to judge.",
      tags: ["London", "Relative", "Context"],
    },
    {
      label: "Gap planner",
      title: "Check the overnight print",
      body: "Before acting on a level, confirm where the product actually opened. A gap can turn a clean retest into a different trade entirely.",
      tags: ["Gap", "Reference market", "Stop"],
    },
  ],
  coverage: {
    heading: "One board for four time zones",
    description:
      "The global index desk is built to be read across sessions. The optional companion stores only local broker references and never places an index order.",
    brokers: ["Deriv", "Exness", "MT4 / MT5"],
  },
  seoTitle: "Powersignals — Global index signals across three sessions",
  seoDescription:
    "DAX, FTSE 100, Nikkei 225 and Euro Stoxx 50 signal ideas with fixed stops, four targets and session-aware context.",
};

const indicesUs: MarketConfig = {
  key: "indices-us",
  slug: "indices-us",
  label: "US indices",
  shortLabel: "US",
  kicker: "US index desk · New York",
  titleLead: "US index signals with",
  titleAccent: "the close in mind.",
  description:
    "Dow, Nasdaq and S&P 500 setups built around the New York open and the cash close. Clear levels, fixed invalidation, and no pretending the last hour behaves like the first.",
  accent: "#f59e0b",
  unit: "pts",
  winRate: 76,
  avgRR: 2.1,
  profitFactor: 1.88,
  sampleSize: 91,
  netReturn: "+1,412 pts",
  sevenDayReturnPct: 4.2,
  seed: 733,
  dailyScale: 34,
  dailyBias: 0.67,
  heroFeatures: [
    "Three US benchmarks",
    "Cash-open context",
    "Close-aware risk",
  ],
  signals: [
    {
      id: "PS-US-5101",
      symbol: "US30",
      timeframe: "1h",
      direction: "SELL",
      entry: 44820,
      atr: 95,
      precision: 2,
      status: "active",
      minutesAgo: 19,
      session: "New York",
      note: "The Dow rejected the prior day's high after a failed breakout. The plan looks for a rotation toward the opening value area.",
    },
    {
      id: "PS-US-5102",
      symbol: "NAS100",
      timeframe: "4h",
      direction: "BUY",
      entry: 21240,
      atr: 110,
      precision: 2,
      status: "tp2",
      minutesAgo: 130,
      session: "New York",
      note: "The Nasdaq held a higher low above the breakout shelf. Two targets have been reached in the swing continuation.",
    },
    {
      id: "PS-US-5103",
      symbol: "SPX500",
      timeframe: "30m",
      direction: "BUY",
      entry: 6120.5,
      atr: 18,
      precision: 2,
      status: "tp1",
      minutesAgo: 44,
      session: "New York",
      note: "A clean opening-range break and retest offered a defined invalidation. The first target has been reached.",
    },
    {
      id: "PS-US-5104",
      symbol: "US30",
      timeframe: "5m",
      direction: "BUY",
      entry: 44760,
      atr: 38,
      precision: 2,
      status: "active",
      minutesAgo: 6,
      session: "New York",
      note: "A fast continuation after the first pullback held above the session midpoint. The stop sits below the pullback low.",
    },
    {
      id: "PS-US-5105",
      symbol: "NAS100",
      timeframe: "1h",
      direction: "SELL",
      entry: 21180,
      atr: 55,
      precision: 2,
      status: "sl",
      minutesAgo: 240,
      session: "New York",
      note: "The fade failed when the index reclaimed the opening range high. The fixed stop was hit and the idea closed.",
    },
    {
      id: "PS-US-5106",
      symbol: "SPX500",
      timeframe: "4h",
      direction: "SELL",
      entry: 6145,
      atr: 22,
      precision: 2,
      status: "active",
      minutesAgo: 70,
      session: "New York",
      note: "A lower-high rejection at the prior weekly close keeps the swing idea valid. The invalidation is above the reclaim level.",
    },
  ],
  stories: [
    {
      eyebrow: "Opening range",
      title: "The first thirty minutes set the terms",
      body: "US index behaviour often changes after the cash open. The board separates the opening range from the rest of the day and treats a failed break differently from a clean continuation.",
      bullets: [
        "Cash-open reference points",
        "Opening-range break and retest",
        "No assumed overnight follow-through",
      ],
      visual: "opening-range",
    },
    {
      eyebrow: "Composition",
      title: "Three indices, three personalities",
      body: "The Nasdaq leans on large technology names, the Dow is price-weighted, and the S&P 500 is broader. A setup on one is not automatically transferable to another.",
      bullets: [
        "Separate structure for each index",
        "Sector and weighting context",
        "No copy-paste levels",
      ],
      visual: "structure",
    },
    {
      eyebrow: "Risk",
      title: "Fixed points, fixed invalidation",
      body: "Every US index plan carries a point-based stop and four targets. The distance is set before publication so the reward-to-risk can be judged on the same terms each time.",
      bullets: [
        "Point-based stop distance",
        "Four staged targets",
        "No widening after publication",
      ],
      visual: "risk",
    },
    {
      eyebrow: "The close",
      title: "The last hour is a different market",
      body: "Liquidity, spreads and volatility can shift into the cash close. A setup designed for the morning may not be appropriate later, and the board keeps the publication time visible.",
      bullets: [
        "Session-aware timestamps",
        "Close and overlap context",
        "A clear point to stand down",
      ],
      visual: "session",
    },
    {
      eyebrow: "Workflow",
      title: "Keep the board beside the broker tab",
      body: "The optional companion can show recent US index ideas in a floating panel and copy a complete plan. It does not place, size or route an order.",
      bullets: [
        "Overlay on supported broker pages",
        "Copy entry, stop and targets",
        "Manual confirmation at the venue",
      ],
      visual: "automation",
    },
  ],
  faqs: [
    {
      question: "Which US indices are covered?",
      answer:
        "The demo board covers US30, NAS100 and SPX500. Each signal names the reference index and the session context; your broker's product may track a different contract.",
    },
    {
      question: "Are the levels for futures or cash?",
      answer:
        "The board is instrument-aware but broker-agnostic. A cash index, a futures contract and a synthetic product can quote different prices, so confirm the mapping on your platform before using a level.",
    },
    {
      question: "Why focus on the cash open?",
      answer:
        "The New York cash open brings a concentration of volume and news flow. Many index setups are built around the opening range, but the board also includes slower swing ideas when the structure supports them.",
    },
    {
      question: "What does a point-based stop mean?",
      answer:
        "The stop is expressed as a distance in index points rather than a percentage or pip count. The cash value of that distance depends on the contract or CFD you trade.",
    },
    {
      question: "Can I use the extension with a US index account?",
      answer:
        "The companion links Deriv and Exness references only. It does not verify that your account offers a specific US index product or that the contract specifications match the demo levels.",
    },
    {
      question: "Do you hold trades overnight?",
      answer:
        "The demo includes both intraday and swing-style examples. A live desk would state its holding policy per setup; this repository does not provide a live execution service.",
    },
    {
      question: "How are the performance figures calculated?",
      answer:
        "The figures are illustrative sample outcomes generated for the demo. They are not an audited track record and should not be used to estimate future returns.",
    },
    {
      question: "Is this financial advice?",
      answer:
        "No. The page is an educational demonstration. Leveraged index trading can lose more than the initial deposit in some products, and past performance is not a guide to future results.",
    },
  ],
  playbooks: [
    {
      label: "Open-to-close",
      title: "One session, one review",
      body: "Use the cash open as the start and the close as the stop point. A defined window makes it easier to leave the screen when the setup is no longer fresh.",
      tags: ["Cash open", "Close", "Routine"],
    },
    {
      label: "Relative strength",
      title: "Compare the three",
      body: "When the Nasdaq leads and the Dow lags, the same headline can produce different structures. Compare before choosing which index to follow.",
      tags: ["NAS100", "US30", "Relative"],
    },
    {
      label: "Contract checker",
      title: "Confirm the product first",
      body: "Read the contract specification before applying a point-based stop. The index level is only one part of the trade; the multiplier and trading hours matter too.",
      tags: ["Specification", "Points", "Risk"],
    },
  ],
  coverage: {
    heading: "A US board that respects the contract",
    description:
      "Use the levels as a reference, then confirm the product on your platform. The optional companion supports local Deriv and Exness references but does not execute index trades.",
    brokers: ["Deriv", "Exness", "MT4 / MT5"],
  },
  seoTitle: "Powersignals — US index signals for the New York session",
  seoDescription:
    "US30, NAS100 and SPX500 signal ideas with fixed point-based stops, four targets and cash-session context.",
};

const goldSilver: MarketConfig = {
  key: "gold-silver",
  slug: "gold-silver",
  label: "Gold & silver",
  shortLabel: "Metals",
  kicker: "Metals desk · London / New York",
  titleLead: "Gold and silver signals, sized for",
  titleAccent: "metals volatility.",
  description:
    "XAU/USD and XAG/USD plans with stops built around the metal's own range. Follow the London and New York sessions without treating gold like a currency pair.",
  accent: "#fbbf24",
  unit: "pts",
  winRate: 81,
  avgRR: 2.5,
  profitFactor: 2.02,
  sampleSize: 112,
  netReturn: "+$18,420",
  sevenDayReturnPct: 5.6,
  seed: 929,
  dailyScale: 48,
  dailyBias: 0.71,
  heroFeatures: [
    "Two metals, one board",
    "Volatility-based stops",
    "News-spike awareness",
  ],
  signals: [
    {
      id: "PS-MT-6101",
      symbol: "XAU/USD",
      timeframe: "1h",
      direction: "BUY",
      entry: 4152.3,
      atr: 8.2,
      precision: 2,
      status: "active",
      minutesAgo: 15,
      session: "London",
      note: "Gold held the prior session's value-area low and reclaimed the London opening range. The stop sits below the sweep that would invalidate the bid.",
    },
    {
      id: "PS-MT-6102",
      symbol: "XAG/USD",
      timeframe: "5m",
      direction: "SELL",
      entry: 43.91,
      atr: 0.18,
      precision: 2,
      status: "tp1",
      minutesAgo: 33,
      session: "London",
      note: "Silver rejected the top of its overnight range. The first target has been reached; the original stop remains above the rejection high.",
    },
    {
      id: "PS-MT-6103",
      symbol: "XAU/USD",
      timeframe: "4h",
      direction: "SELL",
      entry: 4162.8,
      atr: 11.5,
      precision: 2,
      status: "tp2",
      minutesAgo: 160,
      session: "New York",
      note: "A lower high formed after a failed push into the weekly range. The swing plan has cleared two targets and is managing the remainder.",
    },
    {
      id: "PS-MT-6104",
      symbol: "XAG/USD",
      timeframe: "30m",
      direction: "BUY",
      entry: 43.08,
      atr: 0.12,
      precision: 2,
      status: "sl",
      minutesAgo: 250,
      session: "Asia",
      note: "The range breakout failed and the fixed stop was hit. The idea was closed without moving the invalidation line.",
    },
  ],
  stories: [
    {
      eyebrow: "Volatility",
      title: "A silver stop is not a gold stop",
      body: "The two metals have different ranges, spreads and reactions to the same macro headline. The stop distance is derived from the instrument in front of it, not copied from the other chart.",
      bullets: [
        "Instrument-specific stop distance",
        "Range and spread awareness",
        "No one-size-fits-all levels",
      ],
      visual: "volatility",
    },
    {
      eyebrow: "News",
      title: "Do not chase the first spike",
      body: "Gold and silver can move violently around inflation prints, central-bank headlines and the New York open. The board records the context and avoids presenting a spike as a clean entry by default.",
      bullets: [
        "Publication time on every card",
        "Spike and spread notes",
        "A defined point to stand aside",
      ],
      visual: "session",
    },
    {
      eyebrow: "Structure",
      title: "Levels that survive the noise",
      body: "The metals desk reads liquidity, prior value and the session range before publishing a level. The entry is meant to be a decision point, not a prediction of the next tick.",
      bullets: [
        "Liquidity sweeps and range edges",
        "Session value areas",
        "Break and retest confirmation",
      ],
      visual: "structure",
    },
    {
      eyebrow: "Ratio",
      title: "Gold and silver are a pair, not a twin",
      body: "The gold/silver ratio can provide context, but it does not replace the individual chart. Each setup is judged on its own structure and its own risk distance.",
      bullets: [
        "Relative context, not a shortcut",
        "Separate invalidation for each metal",
        "Two charts, one review board",
      ],
      visual: "ratio",
    },
    {
      eyebrow: "Workflow",
      title: "The plan travels with you",
      body: "The optional browser companion can keep the metals board beside a broker tab and copy the complete plan. It never places a buy or sell order and never asks for a withdrawal-enabled key.",
      bullets: [
        "Metals filter in the extension",
        "Copy entry, stop and four targets",
        "Manual confirmation at the broker",
      ],
      visual: "automation",
    },
  ],
  faqs: [
    {
      question: "Which metals are covered?",
      answer:
        "The demo board covers XAU/USD (gold) and XAG/USD (silver). Each setup is labelled with its own timeframe and session context.",
    },
    {
      question: "Why are metals stops wider than forex stops?",
      answer:
        "Gold and silver typically have larger absolute ranges and can react sharply to news. The stop is scaled to the instrument's volatility so the invalidation is not sitting inside normal noise.",
    },
    {
      question: "Do you trade the news?",
      answer:
        "The board treats scheduled news as context. A setup may be skipped when the spread widens or the first reaction is too chaotic; the demo does not claim to predict the headline outcome.",
    },
    {
      question: "What does the USD unit mean?",
      answer:
        "Performance is expressed in US dollars of hypothetical price movement, not pips. The cash value of a move depends on the contract size and the product you trade.",
    },
    {
      question: "Can I use the extension for metals?",
      answer:
        "The companion can surface the metals signals and copy their levels. It links a local Deriv or Exness reference but does not verify that your account offers the specific metal product.",
    },
    {
      question: "Is silver more volatile than gold?",
      answer:
        "Silver often has a larger percentage range and thinner liquidity, but the relationship is not constant. The setup's own volatility and the current spread matter more than a general label.",
    },
    {
      question: "Are the results guaranteed?",
      answer:
        "No. All performance figures are illustrative sample outcomes. Metals can move against a position quickly, and no signal or stop can eliminate the risk of loss.",
    },
    {
      question: "Is this financial advice?",
      answer:
        "No. Powersignals is an informational demonstration. It does not know your account, objectives or risk tolerance and does not provide personalised advice.",
    },
  ],
  playbooks: [
    {
      label: "London metals",
      title: "One metal, one session",
      body: "Choose gold or silver for the London window and review the other only as context. A single instrument makes the volatility comparison much clearer.",
      tags: ["London", "XAU", "Focus"],
    },
    {
      label: "News-aware",
      title: "Wait for the spread",
      body: "Before acting around a scheduled release, check the spread and the first candle. A level that looks clean on the chart can be untradeable in the first minute.",
      tags: ["News", "Spread", "Patience"],
    },
    {
      label: "Ratio reader",
      title: "Use the ratio as a lens",
      body: "Compare the gold/silver ratio with the two individual structures. If the ratio and the charts disagree, treat that as a reason to slow down, not a signal by itself.",
      tags: ["Ratio", "Context", "Two charts"],
    },
  ],
  coverage: {
    heading: "Metals coverage without a proprietary platform",
    description:
      "Read the board here and use the broker you already have. The optional companion stores a local Deriv or Exness reference and never executes a metals trade.",
    brokers: ["Deriv", "Exness", "MT4 / MT5"],
  },
  seoTitle: "Powersignals — Gold and silver signals with volatility-aware stops",
  seoDescription:
    "XAU/USD and XAG/USD signal ideas with instrument-specific stops, four targets and London/New York context.",
};

export const MARKETS: Record<MarketKey, MarketConfig> = {
  forex,
  crypto,
  "indices-global": indicesGlobal,
  "indices-us": indicesUs,
  "gold-silver": goldSilver,
};

export const MARKET_LIST: MarketConfig[] = [
  forex,
  crypto,
  indicesGlobal,
  indicesUs,
  goldSilver,
];

export const MARKET_BY_SLUG: Record<string, MarketConfig> = Object.fromEntries(
  MARKET_LIST.map((market) => [market.slug, market]),
);

export function getSignals(market: MarketConfig): Signal[] {
  return generateDemoSignals(market);
}

export const ALL_SIGNALS: Signal[] = MARKET_LIST.flatMap((market) =>
  getSignals(market),
);
