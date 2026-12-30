/**
 * Floating signal companion for Deriv and Exness pages.
 *
 * The overlay lives in an isolated shadow root and only appends its own host
 * element. It does not read, scrape, click or restyle the broker interface.
 */
(() => {
  if (window.top !== window) return;

  const HOST_ID = "powersignals-companion-host";
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText =
    "all: initial; position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      .ps-root {
        width: min(330px, calc(100vw - 32px));
        color: #e8eef8;
        background: linear-gradient(180deg, #0d1a2e, #07101f);
        border: 1px solid rgba(148, 163, 184, 0.24);
        border-radius: 16px;
        box-shadow: 0 24px 60px rgba(2, 6, 14, 0.55);
        font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
        font-size: 12px;
        line-height: 1.45;
        overflow: hidden;
        -webkit-font-smoothing: antialiased;
      }
      .ps-bar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 11px;
        background: rgba(6, 13, 25, 0.65);
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      }
      .ps-logo { width: 24px; height: 24px; flex-shrink: 0; display: block; }
      .ps-title {
        display: flex;
        flex-direction: column;
        min-width: 0;
        line-height: 1.15;
      }
      .ps-title strong { font-size: 12px; letter-spacing: -0.01em; }
      .ps-title small {
        font-size: 8px;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: #6b7f99;
      }
      .ps-bar-spacer { flex: 1; }
      .ps-icon {
        width: 24px;
        height: 24px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 6px;
        border: 1px solid rgba(148, 163, 184, 0.16);
        background: rgba(148, 163, 184, 0.05);
        color: #8da0b9;
        font-size: 13px;
        line-height: 1;
        cursor: pointer;
        font-family: inherit;
      }
      .ps-icon:hover { color: #e8eef8; border-color: rgba(148, 163, 184, 0.32); }
      .ps-icon:focus-visible { outline: 2px solid #5eead4; outline-offset: 2px; }
      .ps-body { padding: 10px 11px 11px; }
      .ps-root[data-open="false"] .ps-body { display: none; }
      .ps-note {
        display: flex;
        align-items: center;
        gap: 5px;
        margin-bottom: 8px;
        padding: 5px 7px;
        border-radius: 6px;
        background: rgba(245, 158, 11, 0.05);
        border: 1px solid rgba(245, 158, 11, 0.14);
        color: #8da0b9;
        font-size: 8.5px;
      }
      .ps-note strong { color: #f59e0b; font-weight: 600; }
      .ps-list { display: grid; gap: 5px; }
      .ps-signal {
        padding: 7px 8px;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.13);
        background: rgba(3, 8, 18, 0.4);
      }
      .ps-signal-top {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .ps-signal-top strong { font-size: 10.5px; }
      .ps-side {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 34px;
        height: 15px;
        border-radius: 3px;
        font-size: 7.5px;
        font-weight: 700;
        letter-spacing: 0.07em;
      }
      .ps-side--buy { color: #062f24; background: #5eead4; }
      .ps-side--sell { color: #3d0714; background: #fb7185; }
      .ps-side--wait { color: #3a2604; background: #fbbf24; }
      .ps-tf {
        padding: 0 4px;
        border-radius: 3px;
        font-size: 7.5px;
        color: #6b7f99;
        background: rgba(148, 163, 184, 0.08);
      }
      .ps-status { margin-left: auto; font-size: 7.5px; font-weight: 600; color: #34d399; }
      .ps-status--active { color: #7dd3fc; }
      .ps-status--loss { color: #fb7185; }
      .ps-status--neutral { color: #6b7f99; }
      .ps-wait {
        margin-top: 6px;
        padding: 4px 6px;
        border-left: 2px solid rgba(251, 191, 36, 0.55);
        background: rgba(251, 191, 36, 0.05);
        font-size: 8px;
        line-height: 1.45;
        color: #8da0b9;
      }
      .ps-levels {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 5px 8px;
        margin-top: 5px;
        font-size: 7.5px;
        color: #6b7f99;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .ps-levels span { display: flex; flex-direction: column; }
      .ps-levels strong {
        font-size: 9.5px;
        font-weight: 500;
        letter-spacing: 0;
        text-transform: none;
        color: #c3cfe0;
        font-variant-numeric: tabular-nums;
      }
      .ps-levels span:nth-child(2) strong { color: #fb7185; }
      .ps-meta {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 8px;
        margin-top: 6px;
        font-size: 7.5px;
        color: #6b7f99;
      }
      .ps-meta span { white-space: nowrap; }
      .ps-empty {
        padding: 16px 10px;
        text-align: center;
        font-size: 9.5px;
        color: #6b7f99;
      }
      .ps-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px solid rgba(148, 163, 184, 0.12);
        font-size: 8px;
        color: #6b7f99;
      }
      .ps-foot a {
        color: #5eead4;
        font-weight: 600;
        text-decoration: none;
        white-space: nowrap;
      }
      .ps-foot a:hover { text-decoration: underline; text-underline-offset: 2px; }
      @media (prefers-reduced-motion: reduce) {
        * { transition-duration: 0.001ms !important; animation-duration: 0.001ms !important; }
      }
    </style>
    <div class="ps-root" data-open="true" role="complementary" aria-label="Powersignals signal companion">
      <div class="ps-bar">
        <svg class="ps-logo" viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="ps-overlay-gradient" x1="6" y1="6" x2="34" y2="34">
              <stop offset="0" stop-color="#5eead4"></stop>
              <stop offset="1" stop-color="#fbbf24"></stop>
            </linearGradient>
          </defs>
          <rect width="40" height="40" rx="12" fill="url(#ps-overlay-gradient)"></rect>
          <path d="M12 27.5V12.5h7.2c4.4 0 7.3 2.4 7.3 6.2 0 4-3 6.5-7.5 6.5h-3.1v2.3H12Z" fill="#07101f"></path>
          <path d="M18.4 20.4h2.6c1.6 0 2.7-.7 2.7-2.1 0-1.3-1.1-2-2.7-2h-2.6v4.1Z" fill="url(#ps-overlay-gradient)"></path>
          <circle cx="29.5" cy="27.5" r="2.5" fill="#07101f"></circle>
        </svg>
        <span class="ps-title">
          <strong>Powersignals</strong>
          <small id="ps-mode">Signal companion</small>
        </span>
        <span class="ps-bar-spacer"></span>
        <button type="button" class="ps-icon" data-action="toggle" aria-label="Collapse signals">−</button>
        <button type="button" class="ps-icon" data-action="close" aria-label="Hide Powersignals">×</button>
      </div>
      <div class="ps-body">
        <div class="ps-note" id="ps-note"><strong>Loading.</strong> Checking the local signal feed. No orders are placed.</div>
        <div class="ps-list" id="ps-list">
          <div class="ps-empty">Loading signals…</div>
        </div>
        <div class="ps-foot">
          <span>You confirm every order</span>
          <a id="ps-board-link" href="#" target="_blank" rel="noopener noreferrer">Full board ↗</a>
        </div>
      </div>
    </div>
  `;

  const root = shadow.querySelector(".ps-root");
  const list = shadow.querySelector("#ps-list");
  const boardLink = shadow.querySelector("#ps-board-link");
  const modeEl = shadow.querySelector("#ps-mode");
  const noteEl = shadow.querySelector("#ps-note");
  const toggle = shadow.querySelector('[data-action="toggle"]');
  const close = shadow.querySelector('[data-action="close"]');

  function setSource({ source, engine }) {
    const isEngine = source === "engine";
    const mode = engine?.feedMode;
    const feedLabel = engine?.feedLabel || modeLabel(mode);
    root.dataset.source = isEngine ? "engine" : "demo";

    if (isEngine) {
      modeEl.textContent = `${feedLabel} companion`;
      noteEl.replaceChildren(
        Object.assign(document.createElement("strong"), {
          textContent: `${feedLabel}.`,
        }),
        document.createTextNode(
          mode === "live"
            ? " Local engine feed labelled live by its provider. No orders are placed."
            : " Local engine feed. Labels are shown as declared by the engine. No orders are placed.",
        ),
      );
      return;
    }

    modeEl.textContent = "Demo companion";
    noteEl.replaceChildren(
      Object.assign(document.createElement("strong"), { textContent: "Demo." }),
      document.createTextNode(" Sample plans, not live prices. No orders are placed."),
    );
  }

  function setBoardLink(appUrl, boardPath) {
    if (typeof appUrl === "string" && typeof boardPath === "string") {
      boardLink.href = `${appUrl}${boardPath}`;
      return;
    }
    boardLink.removeAttribute("href");
    boardLink.textContent = "Board link unavailable";
  }

  function setOpen(open) {
    root.dataset.open = String(open);
    toggle.textContent = open ? "−" : "+";
    toggle.setAttribute("aria-label", open ? "Collapse signals" : "Expand signals");
  }

  toggle.addEventListener("click", () => {
    setOpen(root.dataset.open !== "true");
  });

  close.addEventListener("click", () => {
    host.remove();
  });

  function formatPrice(value, precision) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    return new Intl.NumberFormat("en-US", {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    }).format(value);
  }

  function tone(status) {
    if (status === "active") return "active";
    if (status === "sl") return "loss";
    if (status === "closed" || status === "cancelled" || status === "expired") {
      return "neutral";
    }
    return "win";
  }

  function label(status) {
    if (status === "active") return "Active";
    if (status === "sl") return "Stopped";
    if (status === "closed") return "Closed";
    if (status === "cancelled") return "Cancelled";
    if (status === "expired") return "Expired";
    if (typeof status === "string" && status.startsWith("tp")) {
      return `${status.toUpperCase()} reached`;
    }
    return "Unknown";
  }

  function modeLabel(mode) {
    if (mode === "live") return "Live";
    if (mode === "delayed") return "Delayed";
    if (mode === "simulated") return "Simulated";
    if (mode === "historical") return "Historical";
    return "Demo";
  }

  function formatAge(publishedAt) {
    const publishedMs = Date.parse(publishedAt);
    if (Number.isNaN(publishedMs)) return "unknown age";
    const minutes = Math.max(0, (Date.now() - publishedMs) / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${Math.round(minutes)}m ago`;
    if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
    return `${Math.round(minutes / (60 * 24))}d ago`;
  }

  function formatTime(publishedAt) {
    const date = new Date(publishedAt);
    if (Number.isNaN(date.getTime())) return "Unknown time";
    return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }

  function signalNode(signal) {
    const wrapper = document.createElement("div");
    wrapper.className = "ps-signal";

    const top = document.createElement("div");
    top.className = "ps-signal-top";

    const side = document.createElement("span");
    side.className = `ps-side ps-side--${signal.direction.toLowerCase()}`;
    side.textContent = signal.direction;

    const symbol = document.createElement("strong");
    symbol.textContent = signal.symbol;

    const timeframe = document.createElement("span");
    timeframe.className = "ps-tf";
    timeframe.textContent = signal.timeframe;

    const status = document.createElement("span");
    status.className = `ps-status ps-status--${tone(signal.status)}`;
    status.textContent = label(signal.status);

    top.append(side, symbol, timeframe, status);

    const levels = document.createElement("div");
    levels.className = "ps-levels";

    const entries = [
      ["Entry", formatPrice(signal.entry, signal.precision)],
      ["Stop loss", formatPrice(signal.stopLoss, signal.precision)],
      ...[0, 1, 2, 3].map((index) => [
        `TP${index + 1}`,
        formatPrice(signal.takeProfits[index], signal.precision),
      ]),
      [
        "R/R",
        signal.riskReward == null ? "—" : `${signal.riskReward.toFixed(1)}R`,
      ],
    ];

    for (const [name, value] of entries) {
      const cell = document.createElement("span");
      cell.textContent = name;
      const strong = document.createElement("strong");
      strong.textContent = value;
      cell.append(strong);
      levels.append(cell);
    }

    const meta = document.createElement("div");
    meta.className = "ps-meta";
    const metaTexts = [
      `${modeLabel(signal.mode)} feed`,
      formatAge(signal.publishedAt),
      formatTime(signal.publishedAt),
    ];
    if (signal.engine) {
      metaTexts.push(
        `${signal.engine.confidence}/100 setup score`,
        signal.engine.strategyLabel,
      );
    }
    for (const text of metaTexts.filter(Boolean)) {
      const item = document.createElement("span");
      item.textContent = text;
      meta.append(item);
    }

    wrapper.append(top, levels, meta);

    if (signal.direction === "WAIT") {
      const wait = document.createElement("div");
      wait.className = "ps-wait";
      wait.textContent = "Watching brief only. No entry, stop or target is published yet.";
      wrapper.append(wait);
    }

    return wrapper;
  }

  function renderSignals(signals, source) {
    list.replaceChildren();
    if (!signals.length) {
      const empty = document.createElement("div");
      empty.className = "ps-empty";
      empty.textContent =
        source === "engine"
          ? "No engine setups are published right now."
          : "No demo plans available right now.";
      list.append(empty);
      return;
    }
    for (const signal of signals.slice(0, 4)) {
      list.append(signalNode(signal));
    }
  }

  try {
    chrome.runtime.sendMessage({ type: "GET_SIGNALS", market: "all" }, (response) => {
      if (chrome.runtime.lastError || !response?.ok) {
        setBoardLink(null, null);
        list.replaceChildren();
        const empty = document.createElement("div");
        empty.className = "ps-empty";
        empty.textContent =
          "Signals unavailable. Open the Powersignals popup or reload the page.";
        list.append(empty);
        return;
      }
      setSource(response);
      setBoardLink(response.appUrl, response.boardPath);
      renderSignals(response.signals ?? [], response.source);
    });
  } catch {
    setBoardLink(null, null);
    list.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "ps-empty";
    empty.textContent = "Reload the page after reloading the extension.";
    list.append(empty);
  }

  document.documentElement.append(host);
})();
