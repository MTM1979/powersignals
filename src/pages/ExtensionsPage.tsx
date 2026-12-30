import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  CircleAlert,
  Radio,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  BROKER_CAPABILITIES,
  BROKER_LIST,
  EXTENSION_MARKET_ORDER,
  brokerById,
  type BrokerId,
} from "../data/extensions";
import { MARKETS } from "../data/markets";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import {
  useExtensionFeed,
  type ExtensionFeedResult,
} from "../signals/useExtensionFeed";
import type { ExtensionFeedLoader } from "../signals/extensionsFeed";
import type { Signal } from "../data/types";
import { SectionHeader } from "../components/ui/SectionHeader";
import { cn } from "../utils/cn";
import {
  formatPrice,
  formatSignalAge,
  formatUtcTime,
  modeDescription,
  modeLabel,
  statusLabel,
  statusTone,
} from "../utils/format";

function streamLabel(status: ExtensionFeedResult["streamStatus"]): string {
  switch (status) {
    case "live":
      return "Stream live";
    case "connecting":
      return "Connecting";
    case "reconnecting":
      return "Reconnecting";
    case "offline":
      return "Stream offline";
    default:
      return "Snapshot";
  }
}

function latestLine(signal: Signal): string {
  if (signal.direction === "WAIT") return "Watching — no levels yet";
  return `Entry ${formatPrice(signal.entry, signal.precision)} · SL ${formatPrice(
    signal.stopLoss,
    signal.precision,
  )}`;
}

function MarketCard({
  marketKey,
  brokerName,
  signals,
  loading,
}: {
  marketKey: (typeof EXTENSION_MARKET_ORDER)[number];
  brokerName: string;
  signals: Signal[];
  loading: boolean;
}) {
  const market = MARKETS[marketKey];
  const active = signals.filter((signal) => signal.status === "active");
  const latest = signals[0] ?? null;

  return (
    <article
      className="ext-market-card"
      data-testid={`extension-market-${marketKey}`}
      style={{ "--accent": market.accent } as CSSProperties}
      aria-label={`${market.label} live signals for ${brokerName}`}
    >
      <div className="ext-market-head">
        <div>
          <span className="ext-market-kicker">{market.shortLabel}</span>
          <h3>{market.label}</h3>
        </div>
        <span className="ext-market-count">
          <strong>{loading ? "…" : active.length}</strong>
          <span>active</span>
        </span>
      </div>

      <div className="ext-market-stats">
        <span>{loading ? "Loading feed" : `${signals.length} published setups`}</span>
        <span>{brokerName} · manual execution</span>
      </div>

      {latest ? (
        <div className="ext-market-latest">
          <div className="ext-market-symbol">
            <strong>{latest.symbol}</strong>
            <span
              className={cn(
                "side-badge",
                `side-badge--${latest.direction.toLowerCase()}`,
              )}
            >
              {latest.direction}
            </span>
            <span
              className={cn(
                "status-pill",
                `status-pill--${statusTone(latest.status)}`,
              )}
            >
              {statusLabel(latest.status)}
            </span>
          </div>
          <p className="ext-market-levels">{latestLine(latest)}</p>
          <div className="ext-market-meta">
            <span>{latest.timeframe}</span>
            <span>{formatUtcTime(latest.publishedAt)}</span>
            <span>{formatSignalAge(latest.publishedAt)}</span>
            <span>{modeLabel(latest.mode)}</span>
          </div>
        </div>
      ) : (
        <p className="ext-market-empty">
          {loading
            ? "Loading live setups…"
            : "No published setups on the feed for this market right now."}
        </p>
      )}

      <Link
        to={`/signals/${market.slug}#signal-board`}
        className="ext-market-link"
      >
        Open {market.label} desk <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </article>
  );
}

export function ExtensionsPage({ loader }: { loader?: ExtensionFeedLoader }) {
  useDocumentTitle(
    "Extensions — live signals by market for Deriv and Exness | Powersignals",
    "Live market signals by market and broker extension status for Deriv and Exness. Read-only companion, manual execution, no auto-trading.",
  );
  const feed = useExtensionFeed(loader);
  const [brokerId, setBrokerId] = useState<BrokerId>("deriv");
  const broker = brokerById(brokerId);
  const mode = feed.feed?.mode ?? null;
  const engineStatus = feed.feed?.status ?? null;
  const provider = engineStatus?.providerStatus ?? null;
  const stale = Boolean(provider?.stale);
  const running = engineStatus?.running ?? false;
  const loading = feed.status === "loading";
  const liveReady = feed.status === "ready";

  return (
    <div className="page page--extensions">
      <section className="ext-hero">
        <div className="container ext-hero-grid">
          <div className="ext-hero-copy">
            <span className="eyebrow">Extensions</span>
            <h1>
              Live signals, <span>by market</span> and by broker.
            </h1>
            <p>
              One live engine feed powers every market desk. Choose Deriv or
              Exness to see how the browser companion works with each broker —
              the signal data is live public market data, while account access
              stays read-only or local-only. Every order remains manual.
            </p>
            <div className="ext-hero-actions">
              <Link
                to={`/signals/${MARKETS.forex.slug}#signal-board`}
                className="button"
              >
                Open the live board
              </Link>
              <Link to="/trading-bots/forex#setup" className="button button--ghost">
                Extension setup
              </Link>
            </div>
          </div>

          <aside
            className="ext-status-card"
            data-testid="extension-feed-status"
            aria-label="Live feed status"
          >
            <div className="ext-status-head">
              <div>
                <span className="eyebrow">Feed status</span>
                <strong>
                  {mode ? `${modeLabel(mode)} feed` : loading ? "Loading…" : "Unavailable"}
                </strong>
              </div>
              <button
                type="button"
                className="icon-button icon-button--small"
                onClick={feed.reload}
                aria-label="Refresh extension feed"
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="ext-status-chips">
              <span
                className={cn(
                  "mode-chip",
                  mode ? `mode-chip--${mode}` : "mode-chip--demo",
                )}
              >
                {mode ? modeLabel(mode) : "No mode"}
              </span>
              <span
                className={cn(
                  "stream-chip",
                  `stream-chip--${feed.streamStatus}`,
                )}
              >
                <Radio size={12} aria-hidden="true" />
                {streamLabel(feed.streamStatus)}
              </span>
              <span
                className={cn(
                  "engine-health",
                  stale
                    ? "engine-health--warn"
                    : running
                      ? "engine-health--ok"
                      : "engine-health--down",
                )}
              >
                {stale ? "Stale data" : running ? "Engine running" : "Engine offline"}
              </span>
            </div>

            <dl className="ext-status-facts">
              <div>
                <dt>Provider</dt>
                <dd>
                  {engineStatus
                    ? `${engineStatus.provider} · ${provider?.state ?? "unknown"}`
                    : feed.feed
                      ? feed.feed.source
                      : "—"}
                </dd>
              </div>
              <div>
                <dt>Last analysis</dt>
                <dd>
                  {engineStatus?.lastAnalysisAt
                    ? formatUtcTime(engineStatus.lastAnalysisAt)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Signals on feed</dt>
                <dd>{liveReady ? feed.feed?.signals.length ?? 0 : "—"}</dd>
              </div>
              <div>
                <dt>Last event</dt>
                <dd>
                  {feed.lastEventAt ? formatUtcTime(feed.lastEventAt) : "—"}
                </dd>
              </div>
            </dl>

            {mode && (
              <p className="ext-status-note">{modeDescription(mode)}</p>
            )}
            <p className="ext-status-note">
              <ShieldCheck size={13} aria-hidden="true" /> No broker connection
              or order execution from this page.
            </p>
          </aside>
        </div>
      </section>

      {feed.status === "error" && (
        <section className="section ext-error-section">
          <div className="container">
            <div className="ext-error" role="alert" data-testid="extension-feed-error">
              <CircleAlert size={18} aria-hidden="true" />
              <div>
                <strong>Live feed unavailable</strong>
                <p>{feed.error}</p>
                <p>
                  Start the local engine with <code>npm run engine</code>, then
                  refresh. No demo data is substituted while the engine is
                  unreachable.
                </p>
              </div>
              <button type="button" className="button button--small" onClick={feed.reload}>
                Try again
              </button>
            </div>
          </div>
        </section>
      )}

      {feed.feed && feed.feed.warnings.length > 0 && (
        <section className="section ext-warning-section">
          <div className="container">
            <div className="dashboard-warning" role="status">
              {feed.feed.warnings.map((warning) => (
                <span key={warning}>{warning}</span>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section ext-brokers" id="brokers">
        <div className="container">
          <SectionHeader
            eyebrow="Broker support"
            title="Deriv and Exness, clearly separated"
            description="Both brokers share the same live engine signal feed. What differs is the account link: Deriv exposes a documented read-only PAT + OTP flow, while Exness has no verified public API in this build and stays a local reference."
          />

          <div
            className="ext-broker-switch"
            role="tablist"
            aria-label="Choose a broker"
          >
            {BROKER_LIST.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`broker-tab-${item.id}`}
                aria-selected={item.id === brokerId}
                aria-controls={`broker-panel-${item.id}`}
                tabIndex={item.id === brokerId ? 0 : -1}
                className={cn(
                  "ext-broker-tab",
                  item.id === brokerId && "is-active",
                )}
                style={{ "--accent": item.accent } as CSSProperties}
                onClick={() => setBrokerId(item.id)}
              >
                <span className="ext-broker-mark" aria-hidden="true">
                  {item.initials}
                </span>
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.id === "deriv" ? "Read-only account link" : "Local reference only"}</small>
                </span>
              </button>
            ))}
          </div>

          <div
            className="ext-broker-card"
            role="tabpanel"
            id={`broker-panel-${broker.id}`}
            aria-labelledby={`broker-tab-${broker.id}`}
            style={{ "--accent": broker.accent } as CSSProperties}
            data-testid="extension-broker-panel"
          >
            <div className="ext-broker-main">
              <div className="ext-broker-title">
                <span className="ext-broker-mark ext-broker-mark--large" aria-hidden="true">
                  {broker.initials}
                </span>
                <div>
                  <span className="ext-broker-badge">{broker.accountLinkBadge}</span>
                  <h3>{broker.name} extension</h3>
                  <p>{broker.tagline}</p>
                </div>
              </div>
              <dl className="ext-broker-facts">
                <div>
                  <dt>Signal feed</dt>
                  <dd>{broker.feedSource}</dd>
                </div>
                <div>
                  <dt>Account link</dt>
                  <dd>{broker.accountLink}</dd>
                </div>
                <div>
                  <dt>Execution</dt>
                  <dd>{broker.execution}</dd>
                </div>
              </dl>
            </div>
            <div className="ext-broker-side">
              <div className="ext-broker-live">
                <Activity size={15} aria-hidden="true" />
                <div>
                  <span>Signal feed for {broker.name}</span>
                  <strong>
                    {mode ? `${modeLabel(mode)} · ${feed.feed?.feedLabel ?? "engine"}` : loading ? "Checking…" : "Unavailable"}
                  </strong>
                </div>
              </div>
              <p>{broker.setupNote}</p>
              <Link to="/trading-bots/forex#setup" className="button button--small">
                Companion setup <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="ext-capability-wrap">
            <table className="ext-capability-table">
              <caption className="sr-only">
                Deriv and Exness capability comparison
              </caption>
              <thead>
                <tr>
                  <th scope="col">Capability</th>
                  <th scope="col">Deriv</th>
                  <th scope="col">Exness</th>
                </tr>
              </thead>
              <tbody>
                {BROKER_CAPABILITIES.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.deriv}</td>
                    <td>{row.exness}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section ext-markets" id="by-market">
        <div className="container">
          <SectionHeader
            eyebrow="By Market"
            title="Live signals, grouped by market"
            description={`Every card below reads the same live engine feed selected for ${broker.name}. Active counts update as the engine streams new setups; nothing is generated in the browser.`}
            actions={
              <span className="ext-market-mode">
                <span
                  className={cn(
                    "mode-chip",
                    mode ? `mode-chip--${mode}` : "mode-chip--demo",
                  )}
                >
                  {mode ? modeLabel(mode) : loading ? "Loading" : "Unavailable"}
                </span>
              </span>
            }
          />

          <div className="ext-market-grid">
            {EXTENSION_MARKET_ORDER.map((key) => (
              <MarketCard
                key={key}
                marketKey={key}
                brokerName={broker.name}
                signals={feed.feed?.byMarket[key] ?? []}
                loading={loading}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="section ext-final">
        <div className="container ext-final-inner">
          <div>
            <span className="eyebrow">Ready to read the plan?</span>
            <h2>Open a market desk or load the local companion.</h2>
          </div>
          <div className="ext-final-actions">
            <Link to="/signals/forex#signal-board" className="button">
              Open the signal board
            </Link>
            <Link to="/trading-bots/forex" className="button button--ghost">
              Browser extension guide
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
