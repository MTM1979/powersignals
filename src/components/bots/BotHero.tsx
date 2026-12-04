import { ArrowRight, Check, Laptop, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import type { CSSProperties } from "react";
import type { BotConfig } from "../../data/types";
import { MARKETS, getSignals } from "../../data/markets";
import { formatPrice, statusLabel } from "../../utils/format";
import { Breadcrumb } from "../ui/Breadcrumb";

export function BotHero({ bot }: { bot: BotConfig }) {
  const market = MARKETS[bot.market];
  const signals = getSignals(market)
    .filter(
      (signal) =>
        signal.direction !== "WAIT" &&
        (signal.status === "active" || signal.status.startsWith("tp")),
    )
    .slice(0, 2);

  return (
    <section
      className="hero bot-hero"
      style={{ "--accent": bot.accent } as CSSProperties}
    >
      <div className="hero-grid" aria-hidden="true" />
      <div className="container">
        <Breadcrumb
          current={bot.label}
          parent={{ label: "Browser bots", href: "/trading-bots/forex" }}
        />
        <div className="bot-hero-copy">
          <span className="hero-kicker">
            <span className="status-dot status-dot--live" />
            {bot.kicker}
            <span className="hero-kicker-divider" aria-hidden="true" />
            Chromium preview
          </span>
          <h1>
            {bot.titleLead} <span className="accent-text">{bot.titleAccent}</span>
          </h1>
          <p className="hero-description">{bot.description}</p>
          <div className="hero-actions hero-actions--center">
            <a href="#setup" className="button">
              Open the setup guide <ArrowRight size={16} aria-hidden="true" />
            </a>
            <Link to={`/signals/${market.slug}`} className="button button--ghost">
              Browse {market.label.toLowerCase()} signals
            </Link>
          </div>
          <div className="browser-row">
            <span className="browser-row-label">
              <Laptop size={14} aria-hidden="true" /> Load unpacked in
            </span>
            {bot.browsers.map((browser) => (
              <span className="browser-chip" key={browser}>
                {browser}
              </span>
            ))}
          </div>
        </div>

        <div className="bot-console">
          <div className="bot-console-chrome">
            <span className="chrome-dot chrome-dot--red" />
            <span className="chrome-dot chrome-dot--amber" />
            <span className="chrome-dot chrome-dot--green" />
            <span className="chrome-address">broker tab · powersignals overlay</span>
            <span className="chrome-badge">
              <ShieldCheck size={12} aria-hidden="true" /> local
            </span>
          </div>
          <div className="bot-console-body">
            <div className="bot-console-head">
              <div>
                <span className="eyebrow">Powersignals overlay</span>
                <strong>Latest {market.label.toLowerCase()} plans</strong>
              </div>
              <span className="live-chip">Preview</span>
            </div>
            <div className="overlay-signals">
              {signals.map((signal) => (
                <div className="overlay-signal" key={signal.id}>
                  <span
                    className={`side-badge side-badge--${signal.direction.toLowerCase()}`}
                  >
                    {signal.direction}
                  </span>
                  <div>
                    <strong>{signal.symbol}</strong>
                    <span>
                      {signal.timeframe} · {statusLabel(signal.status)}
                    </span>
                  </div>
                  <div className="overlay-entry">
                    <span>Entry</span>
                    <strong>{formatPrice(signal.entry, signal.precision)}</strong>
                  </div>
                </div>
              ))}
            </div>
            <div className="bot-console-foot">
              <span>
                <Check size={14} aria-hidden="true" /> Copy plan
              </span>
              <span>
                <Check size={14} aria-hidden="true" /> Vault locked
              </span>
              <span>
                <Check size={14} aria-hidden="true" /> You confirm
              </span>
            </div>
          </div>
        </div>

        <div className="bot-stats">
          {bot.stats.map((stat) => (
            <div className="bot-stat" key={stat.label}>
              <strong>{stat.value}</strong>
              <span>{stat.label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
