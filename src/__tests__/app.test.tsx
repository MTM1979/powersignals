import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppRoutes } from "../App";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const PAGES: Array<{ path: string; heading: RegExp }> = [
  { path: "/signals/forex", heading: /forex signals built around/i },
  { path: "/signals/crypto", heading: /crypto signals for a market that/i },
  { path: "/signals/indices-global", heading: /global index signals timed to/i },
  { path: "/signals/indices-us", heading: /us index signals with/i },
  { path: "/signals/gold-silver", heading: /gold and silver signals/i },
  { path: "/trading-bots/gold-silver", heading: /a metals bot that keeps/i },
  { path: "/trading-bots/forex", heading: /a forex bot for the sessions/i },
  { path: "/extensions", heading: /live signals, by market and by broker/i },
];

describe("Powersignals routes", () => {
  it.each(PAGES)("renders the $path page with one H1", ({ path, heading }) => {
    renderAt(path);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent(heading);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("redirects the root route to the forex desk", () => {
    renderAt("/");
    expect(
      screen.getByRole("heading", { level: 1, name: /forex signals built around/i }),
    ).toBeInTheDocument();
  });

  it("redirects an unknown route to the forex desk", () => {
    renderAt("/not-a-real-page");
    expect(
      screen.getByRole("heading", { level: 1, name: /forex signals built around/i }),
    ).toBeInTheDocument();
  });

  it("exposes exactly the seven product pages in the shared footer", () => {
    renderAt("/signals/forex");
    const footer = screen.getByRole("contentinfo");
    const hrefs = within(footer)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));

    for (const page of PAGES) {
      expect(hrefs).toContain(page.path);
    }

    expect(hrefs).not.toContain("/");
    expect(hrefs).not.toContain("/pricing");
  });

  it("keeps the risk disclosure visible in the footer", () => {
    renderAt("/signals/forex");
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent(/not financial advice/i);
    expect(footer).toHaveTextContent(/not affiliated with SignalBots, Deriv or Exness/i);
  });

  it("exposes the Extensions tab in the shared header", () => {
    renderAt("/signals/forex");
    const banner = screen.getByRole("banner");
    const link = within(banner).getByRole("link", { name: "Extensions" });
    expect(link).toHaveAttribute("href", "/extensions");
  });
});

describe("signal board interactions", () => {
  it("filters the board down to stopped-out plans", async () => {
    const user = userEvent.setup();
    renderAt("/signals/forex");

    const status = await screen.findByRole("combobox", { name: /status/i });
    await user.selectOptions(status, "stopped");

    const cards = screen.getAllByTestId("signal-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveTextContent(/stopped out/i);
  });

  it("resets filters when the reset control is used", async () => {
    const user = userEvent.setup();
    renderAt("/signals/forex");

    await user.selectOptions(
      await screen.findByRole("combobox", { name: /status/i }),
      "active",
    );
    expect(screen.getAllByTestId("signal-card").length).toBeLessThan(11);

    await user.click(screen.getByRole("button", { name: /reset filters/i }));
    expect(screen.getAllByTestId("signal-card")).toHaveLength(11);
  });

  it("opens and closes a signal detail dialog", async () => {
    const user = userEvent.setup();
    renderAt("/signals/forex");

    const card = await screen.findByRole("article", { name: /EUR\/USD SELL/i });
    await user.click(within(card).getByRole("button", { name: /view setup/i }));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleName(/EUR\/USD SELL plan/i);
    expect(within(dialog).getByText(/informational only/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /close dialog/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("expands a closed FAQ answer", async () => {
    const user = userEvent.setup();
    renderAt("/signals/forex");

    const question = screen.getByRole("button", { name: /which pairs are covered/i });
    expect(question).toHaveAttribute("aria-expanded", "false");

    await user.click(question);
    expect(question).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector(".faq-answer")).toBeInTheDocument();
  });
});

describe("browser companion setup", () => {
  it("advances through the setup steps", async () => {
    const user = userEvent.setup();
    renderAt("/trading-bots/forex");

    expect(screen.getByText("Step 1 of 4")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /next/i }));
    expect(screen.getByText("Step 2 of 4")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Create the local vault" }),
    ).toBeInTheDocument();
  });

  it("states the no-auto-trading boundary", () => {
    renderAt("/trading-bots/forex");
    expect(
      screen.getByText(/does not execute, route, size, copy or close a broker order/i),
    ).toBeInTheDocument();
  });
});
