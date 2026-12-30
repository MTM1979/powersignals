import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MARKETS } from "../data/markets";
import { generateDemoSignals } from "../signals/generator";
import { getMarketSymbols } from "../data/performance";
import type {
  EngineFeedMeta,
} from "../signals/engine";
import type {
  EngineStatus,
  MarketOverview,
  MarketQuote,
  Signal,
  SignalEngine,
} from "../data/types";
import { EngineStatusPanel } from "../components/signals/EngineStatusPanel";
import { MarketOverviewPanel } from "../components/signals/MarketOverviewPanel";
import { SignalCard, signalPlan } from "../components/signals/SignalCard";
import { SignalDialog } from "../components/signals/SignalDialog";
import { PerformanceSection } from "../components/signals/PerformanceSection";
import { Modal } from "../components/ui/Modal";
import { copyText } from "../utils/clipboard";

const forex = MARKETS.forex;
const baseSignals = generateDemoSignals(forex);
const baseSignal = baseSignals.find((signal) => signal.direction !== "WAIT")!;
const waitSignal = baseSignals.find((signal) => signal.direction === "WAIT")!;

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const originalExecCommand = document.execCommand;

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", {
    value,
    configurable: true,
  });
}

afterEach(() => {
  if (originalClipboard) {
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  } else {
    delete (navigator as unknown as { clipboard?: unknown }).clipboard;
  }
  document.execCommand = originalExecCommand;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function engineSignal(
  overrides: Partial<Signal> = {},
  engineOverrides: Partial<SignalEngine> = {},
): Signal {
  const signal = { ...baseSignal, ...overrides };
  return {
    ...signal,
    mode: "live",
    status: overrides.status ?? "tp2",
    engine: {
      strategy: "trend_pullback",
      strategyLabel: "Trend pullback",
      confidence: 82,
      confidenceBand: "strong",
      confidenceLabel: "Strong",
      lifecycleState: "TARGET_2_HIT",
      candleState: "candle_confirmed",
      candleStateLabel: "Candle confirmed",
      feedMode: "live",
      feedLabel: "Live",
      dataAt: "2026-01-01T10:00:00.000Z",
      updatedAt: "2026-01-01T10:05:00.000Z",
      stale: true,
      expiresAt: "2026-01-01T12:00:00.000Z",
      atr: 0.0012,
      spreadCost: 0.0001,
      evidence: ["Higher highs", "Volume unavailable"],
      overrides: ["Session filter"],
      score: {
        direction: signal.direction,
        confidence: 82,
        band: "strong",
        bandLabel: "Strong",
        publishable: true,
        components: [
          {
            key: "trend",
            label: "Trend alignment",
            weight: 0.4,
            score: 0.9,
            weighted: 0.36,
            group: "trend",
            note: "Trend note",
          },
        ],
        conflicts: ["RSI divergence"],
        correlationPenalty: 0,
        explanation: "Trend and momentum align.",
        disclaimer: "Score is not probability.",
      },
      events: [
        {
          signalId: signal.id,
          from: "NEW",
          to: "TARGET_2_HIT",
          at: "2026-01-01T10:05:00.000Z",
          price: 1.1,
          reason: "Target 2 reached",
          candleTime: null,
          sequence: 1,
        },
      ],
      ...engineOverrides,
    },
  };
}

function quote(overrides: Partial<MarketQuote> = {}): MarketQuote {
  return {
    key: "EUR/USD",
    displayName: "Euro / US Dollar",
    market: "forex",
    marketLabel: "Forex",
    kind: "forex",
    provider: "deriv",
    providerSymbol: "frxEURUSD",
    feedMode: "live",
    feedLabel: "Live",
    price: 1.105,
    precision: 5,
    priceAt: "2026-01-01T10:00:00.000Z",
    dayChangePct: 0.25,
    trend: 0.4,
    trendLabel: "Bullish",
    bias: "BUY",
    confidence: 72,
    confidenceBand: "strong",
    confidenceLabel: "Strong",
    atr: 0.0012,
    volatility: 0.08,
    session: "London",
    instrumentSessionOpen: true,
    stale: false,
    closedCandleAt: "2026-01-01T09:59:00.000Z",
    volumeAvailable: false,
    newsFilterAvailable: false,
    rejection: null,
    ...overrides,
  };
}

function statusFixture(overrides: Partial<EngineStatus> = {}): EngineStatus {
  return {
    version: "2.0.0",
    startedAt: "2026-01-01T09:00:00.000Z",
    uptimeSeconds: 3600,
    running: true,
    startedSuccessfully: true,
    provider: "deriv",
    providerStatus: {
      provider: "deriv",
      state: "streaming",
      feedMode: "live",
      feedLabel: "Live",
      connectedAt: "2026-01-01T09:00:00.000Z",
      lastMessageAt: "2026-01-01T10:00:00.000Z",
      lastTickAt: "2026-01-01T10:00:00.000Z",
      lastError: null,
      reconnects: 0,
      stale: false,
      note: "Streaming.",
    },
    feedMode: "live",
    feedLabel: "Live",
    instruments: 4,
    lastAnalysisAt: "2026-01-01T10:00:00.000Z",
    lastProviderError: null,
    session: {
      at: "2026-01-01T10:00:00.000Z",
      active: ["london"],
      label: "London",
      newsFilter: {
        available: false,
        label: "Unavailable",
        reason: "No provider.",
      },
      windows: [],
    },
    storage: {
      candles: 33000,
      signals: 12,
      events: 40,
      activeSignals: 5,
      notifications: 0,
      database: "engine.db",
    },
    stream: {
      clients: 3,
      maxClients: 10,
      published: 120,
      dropped: 0,
      replaySize: 60,
      lastEventId: 120,
    },
    policy: {
      liveExecution: false,
      brokerConnection: false,
      confidenceIsProbability: false,
      volumeFabricated: false,
      newsFilterAvailable: false,
    },
    ...overrides,
  };
}

function engineMeta(overrides: Partial<EngineFeedMeta> = {}): EngineFeedMeta {
  return {
    baseUrl: "http://127.0.0.1:8000",
    streamUrl: "http://127.0.0.1:8000/api/v1/stream",
    feedMode: "live",
    feedLabel: "Live",
    generatedAt: "2026-01-01T10:00:00.000Z",
    volumeAvailable: false,
    disclaimer: "Informational signals only. No orders are placed.",
    status: statusFixture(),
    ...overrides,
  };
}

function overviewFixture(overrides: Partial<MarketOverview> = {}): MarketOverview {
  return {
    generatedAt: "2026-01-01T10:00:00.000Z",
    provider: "deriv",
    feedMode: "live",
    feedLabel: "Live",
    stale: 1,
    instruments: [
      quote(),
      quote({
        key: "GBP/USD",
        displayName: "British Pound / US Dollar",
        price: null,
        dayChangePct: -0.4,
        trendLabel: "Bearish",
        confidence: null,
        confidenceBand: null,
        confidenceLabel: null,
        atr: null,
        stale: true,
        instrumentSessionOpen: false,
        rejection: "Spread too wide",
      }),
    ],
    sessions: {
      at: "2026-01-01T10:00:00.000Z",
      active: ["london", "newyork"],
      label: "London / New York overlap",
      newsFilter: {
        available: false,
        label: "Unavailable",
        reason: "No verified calendar provider.",
      },
      windows: [
        {
          key: "london",
          label: "London",
          timezone: "UTC",
          localStart: "08:00",
          localEnd: "16:00",
          active: true,
        },
        {
          key: "asia",
          label: "Asia",
          timezone: "UTC",
          localStart: "00:00",
          localEnd: "08:00",
          active: false,
        },
        {
          key: "newyork",
          label: "New York",
          timezone: "UTC",
          localStart: "13:00",
          localEnd: "21:00",
          active: true,
        },
      ],
    },
    volumeNote: "Tick volume is unavailable from this provider.",
    ...overrides,
  };
}

describe("clipboard utility", () => {
  it("writes through the async clipboard when permitted", async () => {
    const writeText = vi.fn(async () => undefined);
    setClipboard({ writeText });

    await expect(copyText("signal plan")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("signal plan");
  });

  it("falls back to a temporary textarea when async clipboard fails", async () => {
    const writeText = vi.fn(async () => {
      throw new Error("denied");
    });
    setClipboard({ writeText });
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;

    await expect(copyText("fallback")).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("uses the legacy path without clipboard support and reports failures", async () => {
    setClipboard(undefined);
    document.execCommand = vi.fn(() => false);

    await expect(copyText("legacy")).resolves.toBe(false);
    expect(document.querySelector("textarea")).toBeNull();

    document.execCommand = vi.fn(() => {
      throw new Error("blocked");
    });
    await expect(copyText("throws")).resolves.toBe(false);
  });
});

describe("EngineStatusPanel", () => {
  it("renders healthy engine facts, compact numbers and stream state", () => {
    render(
      <EngineStatusPanel
        engine={engineMeta()}
        streamStatus="live"
        lastEventAt="2026-01-01T10:01:00.000Z"
      />,
    );

    const panel = screen.getByTestId("engine-status");
    expect(panel).toHaveTextContent("Quantitative engine");
    expect(panel).toHaveTextContent("Live data");
    expect(panel).toHaveTextContent("deriv provider");
    expect(panel).toHaveTextContent("Stream live");
    expect(panel).toHaveTextContent("Analyzing");
    expect(panel).toHaveTextContent("streaming");
    expect(panel).toHaveTextContent("London");
    expect(panel).toHaveTextContent("Active signals");
    expect(within(panel).getByText("5")).toBeInTheDocument();
    expect(within(panel).getByText("3")).toBeInTheDocument();
    expect(panel).toHaveTextContent("Last event");
    expect(panel).toHaveTextContent("Informational signals only");
    expect(panel.querySelector(".engine-dot")).toHaveClass("is-running");
  });

  it("shows stale provider errors and every stream label", () => {
    const staleMeta = engineMeta({
      status: statusFixture({
        running: true,
        providerStatus: {
          ...statusFixture().providerStatus!,
          stale: true,
          lastError: "Provider connection dropped",
        },
      }),
    });
    const { rerender } = render(
      <EngineStatusPanel engine={staleMeta} streamStatus="reconnecting" />,
    );
    expect(screen.getByTestId("engine-status")).toHaveTextContent("Stale data");
    expect(screen.getByTestId("engine-status")).toHaveTextContent(
      "Provider connection dropped",
    );
    expect(screen.getByTestId("engine-status")).toHaveTextContent("Reconnecting");
    expect(screen.getByTestId("engine-status").querySelector(".engine-dot")).toHaveClass(
      "is-stale",
    );

    rerender(<EngineStatusPanel engine={staleMeta} streamStatus="connecting" />);
    expect(screen.getByTestId("engine-status")).toHaveTextContent("Connecting");
    rerender(<EngineStatusPanel engine={staleMeta} streamStatus="offline" />);
    expect(screen.getByTestId("engine-status")).toHaveTextContent("Stream offline");
    rerender(<EngineStatusPanel engine={staleMeta} streamStatus="static" />);
    expect(screen.getByTestId("engine-status")).toHaveTextContent("Snapshot");
  });

  it("renders unavailable facts when the engine status is missing", () => {
    render(
      <EngineStatusPanel
        engine={engineMeta({ status: null, feedLabel: "Demo" })}
      />,
    );

    const panel = screen.getByTestId("engine-status");
    expect(panel).toHaveTextContent("status unavailable");
    expect(panel).toHaveTextContent("Not running");
    expect(panel).toHaveTextContent("unknown");
    expect(panel).toHaveTextContent("Unavailable");
    expect(panel).not.toHaveTextContent("Stale data");
  });
});

describe("MarketOverviewPanel", () => {
  it("renders instrument rows with freshness, confidence and rejection states", () => {
    render(<MarketOverviewPanel market={overviewFixture()} />);

    const panel = screen.getByTestId("market-overview");
    expect(panel).toHaveTextContent("2 instruments");
    expect(panel).toHaveTextContent("deriv");
    expect(panel).toHaveTextContent("Live data");
    expect(panel).toHaveTextContent("London / New York overlap");
    expect(panel).toHaveTextContent("1 stale");
    expect(panel).toHaveTextContent("London / New York");
    expect(panel).toHaveTextContent("Tick volume is unavailable");
    expect(panel).toHaveTextContent("No verified calendar provider");

    const rows = within(panel).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Euro / US Dollar");
    expect(rows[0]).toHaveTextContent("EUR/USD · forex");
    expect(rows[0]).toHaveTextContent("+0.25%");
    expect(rows[0]).toHaveTextContent("72Strong");
    expect(rows[0]).toHaveTextContent("Open");
    expect(rows[0]).not.toHaveTextContent("No setup");
    expect(rows[1]).toHaveTextContent("British Pound / US Dollar");
    expect(rows[1]).toHaveTextContent("-0.40%");
    expect(rows[1]).toHaveTextContent("—");
    expect(rows[1]).toHaveTextContent("Stale");
    expect(rows[1]).toHaveTextContent("No setup");
    expect(rows[1]!.querySelector(".market-rejection")).toHaveAttribute(
      "title",
      "Spread too wide",
    );
  });

  it("reports outside-session state and closed instruments without active windows", () => {
    const market = overviewFixture({
      instruments: [quote({ instrumentSessionOpen: false, stale: false })],
      sessions: {
        ...overviewFixture().sessions,
        windows: [{ ...overviewFixture().sessions.windows[1]!, active: false }],
      },
    });
    render(<MarketOverviewPanel market={market} />);

    const panel = screen.getByTestId("market-overview");
    expect(panel).toHaveTextContent("Outside major sessions");
    expect(within(panel).getAllByRole("row")[1]).toHaveTextContent("Closed");
  });
});

describe("SignalCard", () => {
  it("builds plans for entry signals, WAIT ideas and engine metadata", () => {
    const entryPlan = signalPlan(engineSignal());
    expect(entryPlan).toContain("Entry");
    expect(entryPlan).toContain("Stop loss");
    expect(entryPlan).toContain("TP1");
    expect(entryPlan).toContain("TP4");
    expect(entryPlan).toContain("Strategy Trend pullback");
    expect(entryPlan).toContain("Confidence 82/100 (Strong)");
    expect(entryPlan).toContain("Data Live - stale");
    expect(entryPlan).toContain("not financial advice");

    const waitPlan = signalPlan(waitSignal);
    expect(waitPlan).toContain(
      "No entry, stop or take-profit level is published for this idea.",
    );
    expect(waitPlan).not.toContain("Entry ");
    expect(waitPlan).not.toContain("Strategy");
  });

  it("renders engine metadata, reached targets and opens details", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const signal = engineSignal();
    render(
      <SignalCard
        signal={signal}
        market={forex}
        now={Date.parse("2026-01-01T10:30:00.000Z")}
        onOpen={onOpen}
      />,
    );

    const card = screen.getByTestId("signal-card");
    expect(card).toHaveAttribute("data-mode", "live");
    expect(card).toHaveAccessibleName(/signal/i);
    expect(card).toHaveTextContent("82/100 · Strong");
    expect(card).toHaveTextContent("Trend pullback");
    expect(card).toHaveTextContent("Candle confirmed");
    expect(card).toHaveTextContent("Stale data");
    expect(card.querySelectorAll(".level-cell--target")).toHaveLength(
      signal.takeProfits.length,
    );
    expect(card.querySelectorAll(".level-cell--target.is-reached")).toHaveLength(2);
    expect(card.querySelectorAll(".signal-progress-segment.is-filled")).toHaveLength(2);

    await user.click(within(card).getByRole("button", { name: /view setup/i }));
    expect(onOpen).toHaveBeenCalledWith(signal);
  });

  it("renders WAIT cards without levels and loss progress for stopped signals", () => {
    const { rerender } = render(
      <SignalCard signal={waitSignal} market={forex} onOpen={vi.fn()} />,
    );
    const waitCard = screen.getByTestId("signal-card");
    expect(waitCard).toHaveTextContent(/watching brief only/i);
    expect(waitCard).toHaveTextContent("—");
    expect(waitCard.querySelector(".signal-progress")).toBeNull();
    expect(waitCard).not.toHaveTextContent("Stale data");

    const stopped = {
      ...baseSignal,
      status: "sl" as const,
      session: undefined,
      engine: undefined,
    };
    rerender(<SignalCard signal={stopped} market={forex} onOpen={vi.fn()} />);
    const stoppedCard = screen.getByTestId("signal-card");
    expect(stoppedCard).toHaveTextContent("Global");
    expect(stoppedCard.querySelector(".signal-progress-segment")).toHaveClass("is-loss");
    expect(stoppedCard).not.toHaveTextContent("Stale data");
  });

  it("copies the plan and resets the copied label after a delay", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => undefined);
    setClipboard({ writeText });
    render(<SignalCard signal={baseSignal} market={forex} onOpen={vi.fn()} />);

    const button = screen.getByRole("button", { name: `Copy ${baseSignal.symbol} plan` });
    await act(async () => {
      fireEvent.click(button);
    });

    expect(writeText).toHaveBeenCalledWith(signalPlan(baseSignal));
    expect(
      screen.getByRole("button", { name: "Plan copied" }),
    ).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(
      screen.getByRole("button", { name: `Copy ${baseSignal.symbol} plan` }),
    ).toBeInTheDocument();
  });

  it("leaves the copy state unchanged when copying fails", async () => {
    setClipboard({ writeText: vi.fn(async () => { throw new Error("no"); }) });
    document.execCommand = vi.fn(() => false);
    render(<SignalCard signal={baseSignal} market={forex} onOpen={vi.fn()} />);
    const button = screen.getByRole("button", { name: `Copy ${baseSignal.symbol} plan` });

    await act(async () => {
      fireEvent.click(button);
    });
    expect(button).toHaveAttribute("aria-label", `Copy ${baseSignal.symbol} plan`);
  });
});

describe("SignalDialog", () => {
  it("renders nothing without a signal", () => {
    const { container } = render(
      <SignalDialog signal={null} market={forex} onClose={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders engine evidence, score components and lifecycle timeline", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const signal = engineSignal();
    render(<SignalDialog signal={signal} market={forex} onClose={onClose} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleName(new RegExp(signal.symbol, "i"));
    expect(dialog).toHaveTextContent(`${forex.label} · ${signal.id}`);
    expect(dialog).toHaveTextContent("Live feed");
    expect(dialog).toHaveTextContent("Setup rationale");
    expect(dialog).toHaveTextContent(signal.note);
    expect(dialog).toHaveTextContent("Risk/reward");
    expect(dialog).toHaveTextContent("Source");

    const engine = within(dialog).getByTestId("engine-detail");
    expect(engine).toHaveTextContent("Quantitative setup");
    expect(engine).toHaveTextContent("82/100 · Strong");
    expect(engine).toHaveTextContent("Trend pullback");
    expect(engine).toHaveTextContent("Candle confirmed");
    expect(engine).toHaveTextContent("TARGET 2 HIT");
    expect(engine).toHaveTextContent("Stale");
    expect(engine).toHaveTextContent("Score components");
    expect(engine).toHaveTextContent("Trend alignment");
    expect(engine).toHaveTextContent("40%");
    expect(engine).toHaveTextContent("90");
    expect(engine).toHaveTextContent("Trend and momentum align.");
    expect(engine).toHaveTextContent("RSI divergence");
    expect(engine).toHaveTextContent("Higher highs");
    expect(engine).toHaveTextContent("Session filter");
    expect(engine).toHaveTextContent("Target 2 reached");

    await user.click(within(dialog).getByRole("button", { name: /^close$/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders a WAIT dialog and minimal engine data with dashes", () => {
    const waitWithEngine = engineSignal(
      { direction: "WAIT", status: "active", takeProfits: [] },
      {
        score: undefined,
        evidence: undefined,
        overrides: undefined,
        events: undefined,
        dataAt: null,
        expiresAt: null,
        atr: undefined,
        spreadCost: undefined,
        stale: false,
      },
    );
    render(<SignalDialog signal={waitWithEngine} market={forex} onClose={vi.fn()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("No levels are published yet.");
    expect(dialog).toHaveTextContent("Do not convert a WAIT idea");
    expect(dialog.querySelector(".dialog-ladder")).toBeNull();
    const engine = within(dialog).getByTestId("engine-detail");
    expect(engine).toHaveTextContent("Current");
    expect(engine.querySelector(".engine-score")).toBeNull();
    expect(engine.querySelector(".engine-evidence")).toBeNull();
    expect(engine.querySelector(".engine-override")).toBeNull();
    expect(engine.querySelector(".engine-timeline")).toBeNull();
    expect(engine).toHaveTextContent("—");
  });

  it("omits engine detail for demo signals and resets copied state on copy", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => undefined);
    setClipboard({ writeText });
    const { rerender } = render(
      <SignalDialog signal={baseSignal} market={forex} onClose={vi.fn()} />,
    );

    expect(screen.queryByTestId("engine-detail")).not.toBeInTheDocument();
    const copyButton = screen.getByRole("button", { name: /copy plan/i });
    await act(async () => {
      fireEvent.click(copyButton);
    });
    expect(writeText).toHaveBeenCalledWith(signalPlan(baseSignal));
    expect(screen.getByRole("button", { name: /copied/i })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(screen.getByRole("button", { name: /copy plan/i })).toBeInTheDocument();

    rerender(<SignalDialog signal={engineSignal()} market={forex} onClose={vi.fn()} />);
    expect(screen.getByTestId("engine-detail")).toBeInTheDocument();
  });

  it("keeps the copy label unchanged when copying fails", async () => {
    setClipboard({ writeText: vi.fn(async () => { throw new Error("no"); }) });
    document.execCommand = vi.fn(() => false);
    render(<SignalDialog signal={baseSignal} market={forex} onClose={vi.fn()} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /copy plan/i }));
    });
    expect(screen.getByRole("button", { name: /copy plan/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copied/i })).not.toBeInTheDocument();
  });
});

describe("Modal", () => {
  function Harness({ open = true, onClose = vi.fn() }: { open?: boolean; onClose?: () => void }) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title="Setup details"
        eyebrow="Forex · PS-1"
        footer={<button type="button">Footer action</button>}
        className="custom-modal"
      >
        <button type="button">Body action</button>
      </Modal>
    );
  }

  it("renders nothing when closed", () => {
    render(<Modal open={false} onClose={vi.fn()} title="Closed">content</Modal>);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("portals content, traps focus, handles Escape and backdrop clicks", () => {
    const onClose = vi.fn();
    const { unmount } = render(<Harness onClose={onClose} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass("modal", "custom-modal");
    expect(dialog).toHaveAccessibleName("Setup details");
    expect(screen.getByText("Forex · PS-1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Body action" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Footer action" })).toBeInTheDocument();

    const closeButton = screen.getByRole("button", { name: "Close dialog" });
    const bodyAction = screen.getByRole("button", { name: "Body action" });
    const footerAction = screen.getByRole("button", { name: "Footer action" });
    expect(closeButton).toHaveFocus();

    footerAction.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(closeButton).toHaveFocus();

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(footerAction).toHaveFocus();

    fireEvent.keyDown(document, { key: "Tab", shiftKey: false });
    footerAction.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(closeButton).toHaveFocus();

    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(closeButton).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    const backdrop = dialog.parentElement!;
    fireEvent.mouseDown(bodyAction);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);

    unmount();
  });

  it("restores body scroll and previous focus on unmount and handles empty focusables", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Open";
    document.body.appendChild(trigger);
    trigger.focus();
    document.body.style.overflow = "auto";

    const { unmount } = render(
      <Modal open onClose={vi.fn()} title="Empty">
        no focusable content
      </Modal>,
    );
    expect(document.body.style.overflow).toBe("hidden");
    const closeButton = screen.getByRole("button", { name: "Close dialog" });
    expect(closeButton).toHaveFocus();

    // Only the close button exists: Tab stays on it without wrapping errors.
    fireEvent.keyDown(document, { key: "Tab" });
    expect(closeButton).toHaveFocus();

    unmount();
    expect(document.body.style.overflow).toBe("auto");
    expect(trigger).toHaveFocus();
    trigger.remove();
    document.body.style.overflow = "";
  });

  it("ignores Tab when the dialog contains no focusable nodes", () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Static">
        static
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    const closeButton = within(dialog).getByRole("button", { name: "Close dialog" });
    closeButton.remove();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("PerformanceSection", () => {
  it("switches range and symbol filters and expands the monthly table", async () => {
    const user = userEvent.setup();
    render(<PerformanceSection market={forex} />);

    expect(screen.getByText(/last 30 sample sessions/i)).toBeInTheDocument();
    const thirty = screen.getByRole("button", { name: "30D" });
    const seven = screen.getByRole("button", { name: "7D" });
    expect(thirty).toHaveAttribute("aria-pressed", "true");
    expect(seven).toHaveAttribute("aria-pressed", "false");

    await user.click(seven);
    expect(seven).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/last 7 sample sessions/i)).toBeInTheDocument();

    const symbols = getMarketSymbols(forex);
    expect(symbols.length).toBeGreaterThan(0);
    const symbolButton = screen.getByRole("button", { name: symbols[0] });
    await user.click(symbolButton);
    expect(symbolButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: /Daily net result chart, 7 sessions/i })).toBeInTheDocument();

    const allButton = screen.getByRole("button", { name: "All symbols" });
    await user.click(allButton);
    expect(allButton).toHaveAttribute("aria-pressed", "true");

    const toggle = screen.getByRole("button", { name: /monthly summary/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const table = screen.getByRole("table");
    expect(table).toHaveTextContent(`Monthly sample results for ${forex.label}`);
    expect(within(table).getByRole("columnheader", { name: "Period" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: symbols[0] })).toBeInTheDocument();
    expect(within(table).getAllByRole("row").length).toBeGreaterThan(1);

    await user.click(toggle);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
