import { ArrowRight, ShieldAlert } from "lucide-react";
import type { MarketConfig } from "../../data/types";

export function FinalCta({ market }: { market: MarketConfig }) {
  return (
    <section className="section section--cta">
      <div className="container">
        <div className="cta-panel" style={{ borderColor: `${market.accent}33` }}>
          <div className="cta-glow" style={{ background: market.accent }} aria-hidden="true" />
          <span className="eyebrow">
            <span className="status-dot status-dot--live" />
            {market.label} desk
          </span>
          <h2>Put the next plan where you can see it.</h2>
          <p>
            Open the board, compare the levels and decide whether the setup fits
            your own risk budget. The app never executes a trade.
          </p>
          <div className="cta-actions">
            <a href="#signal-board" className="button">
              Open the signal board <ArrowRight size={16} aria-hidden="true" />
            </a>
            <a href="#method" className="button button--ghost">
              Review the method
            </a>
          </div>
          <div className="cta-risk">
            <ShieldAlert size={15} aria-hidden="true" />
            Signals are informational, not financial advice. Trading carries
            substantial risk.
          </div>
        </div>
      </div>
    </section>
  );
}
