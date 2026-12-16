import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MARKETS } from "../data/markets";
import { generateDemoSignals } from "../signals/generator";
import { SignalDashboard } from "../components/signals/SignalDashboard";
import type { SignalFeedResult } from "../signals/useSignalFeed";

const forex = MARKETS.forex;

function readyFeed(overrides: Partial<SignalFeedResult["feed"]> = {}): SignalFeedResult {
  const signals = generateDemoSignals(forex);
  return {
    status: "ready",
    error: null,
    reload: vi.fn(),
    feed: {
      signals,
      mode: "demo",
      source: "demo",
      loadedAt: new Date().toISOString(),
      warnings: [],
      rejected: [],
      duplicates: [],
      ...overrides,
    },
  };
}

function renderDashboard(feed: SignalFeedResult) {
  return render(<SignalDashboard market={forex} feed={feed} />);
}

describe("integrated signal dashboard", () => {
  it("shows a loading skeleton while the feed is pending", () => {
    renderDashboard({ status: "loading", feed: null, error: null, reload: vi.fn() });

    expect(screen.getByTestId("dashboard-loading")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("signal-card")).not.toBeInTheDocument();
  });

  it("shows an actionable error state and retries", async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    renderDashboard({
      status: "error",
      feed: null,
      error: "The feed could not be reached.",
      reload,
    });

    expect(screen.getByTestId("dashboard-error")).toHaveTextContent(
      /could not be reached/i,
    );
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("shows an empty state when the feed has no valid plans", () => {
    renderDashboard(readyFeed({ signals: [] }));

    expect(screen.getByTestId("dashboard-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("signal-card")).not.toBeInTheDocument();
  });

  it("labels every card as demo data and exposes the full risk plan", () => {
    renderDashboard(readyFeed());

    expect(screen.getByText(/deterministic sample data/i)).toBeInTheDocument();
    const cards = screen.getAllByTestId("signal-card");
    expect(cards.length).toBeGreaterThan(0);

    for (const card of cards) {
      expect(card).toHaveAttribute("data-mode", "demo");
      expect(within(card).getByText("Entry")).toBeInTheDocument();
      expect(within(card).getByText("Stop loss")).toBeInTheDocument();
      if (card.getAttribute("data-direction") === "WAIT") {
        expect(within(card).queryByText("TP1")).not.toBeInTheDocument();
      } else {
        expect(within(card).getByText("TP4")).toBeInTheDocument();
      }
    }
  });

  it("renders WAIT ideas without inventing entry or stop levels", () => {
    renderDashboard(readyFeed());

    const wait = screen.getByRole("article", { name: /USD\/CAD WAIT/i });
    expect(within(wait).getByText(/watching brief only/i)).toBeInTheDocument();
    expect(wait).toHaveTextContent("—");
    expect(wait).not.toHaveTextContent(/\d+\.\d{5}/);
  });

  it("searches and filters by direction and status", async () => {
    const user = userEvent.setup();
    renderDashboard(readyFeed());

    const search = screen.getByRole("searchbox", { name: /search signals/i });
    await user.type(search, "GBP/CHF");
    expect(screen.getAllByTestId("signal-card")).toHaveLength(1);
    expect(screen.getByTestId("signal-card")).toHaveTextContent("GBP/CHF");

    await user.clear(search);
    await user.click(screen.getByRole("button", { name: "Wait" }));
    const waitCards = screen.getAllByTestId("signal-card");
    expect(waitCards).toHaveLength(1);
    expect(waitCards[0]).toHaveAttribute("data-direction", "WAIT");

    const direction = screen.getByRole("group", { name: /filter by direction/i });
    await user.click(within(direction).getByRole("button", { name: "All" }));
    await user.selectOptions(
      screen.getByRole("combobox", { name: /status/i }),
      "closed",
    );
    const closed = screen.getAllByTestId("signal-card");
    expect(closed).toHaveLength(1);
    expect(closed[0]).toHaveTextContent(/cancelled/i);
  });

  it("opens a WAIT detail dialog and closes it again", async () => {
    const user = userEvent.setup();
    renderDashboard(readyFeed());

    const wait = screen.getByRole("article", { name: /USD\/CAD WAIT/i });
    await user.click(within(wait).getByRole("button", { name: /view setup/i }));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleName(/USD\/CAD WAIT plan/i);
    expect(within(dialog).getByText(/no levels are published yet/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/do not convert a wait idea/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /close dialog/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
