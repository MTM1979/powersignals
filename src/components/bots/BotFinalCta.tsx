import { ArrowRight, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import type { BotConfig } from "../../data/types";
import { MARKETS } from "../../data/markets";

export function BotFinalCta({ bot }: { bot: BotConfig }) {
  const market = MARKETS[bot.market];
  return (
    <section className="section section--cta" id="get-started">
      <div className="container">
        <div className="cta-panel" style={{ borderColor: `${bot.accent}33` }}>
          <div className="cta-glow" style={{ background: bot.accent }} aria-hidden="true" />
          <span className="eyebrow">
            <span className="status-dot status-dot--live" />
            {bot.label}
          </span>
          <h2>Put the board beside your broker tab.</h2>
          <p>
            Load the extension, create a local vault and decide whether the
            companion fits your routine. The order button stays yours.
          </p>
          <div className="cta-actions">
            <Link to={`/signals/${market.slug}#signal-board`} className="button">
              Open {market.label.toLowerCase()} signals{" "}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <a href="#setup" className="button button--ghost">
              Review the setup
            </a>
          </div>
          <div className="cta-risk">
            <ShieldAlert size={15} aria-hidden="true" />
            No auto-trading. Signals are informational, not financial advice.
          </div>
        </div>
      </div>
    </section>
  );
}
