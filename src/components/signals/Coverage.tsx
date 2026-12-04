import { ArrowRight, Link2, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import type { MarketConfig } from "../../data/types";
import { SectionHeader } from "../ui/SectionHeader";

export function Coverage({ market }: { market: MarketConfig }) {
  const botHref =
    market.key === "forex"
      ? "/trading-bots/forex"
      : market.key === "gold-silver"
        ? "/trading-bots/gold-silver"
        : null;

  return (
    <section className="section section--coverage" id="coverage">
      <div className="container">
        <SectionHeader
          eyebrow="Works with your workflow"
          title={market.coverage.heading}
          description={market.coverage.description}
        />
        <div className="coverage-panel">
          <div className="coverage-main">
            <div className="coverage-icon">
              <Link2 size={24} aria-hidden="true" />
            </div>
            <div>
              <h3>Keep the platform, add the plan</h3>
              <p>
                The signal board is independent of any broker. The optional
                browser companion adds a local account label and surfaces the
                latest plans; it never places orders and shows a read-only Deriv
                balance only when the linked token allows it.
              </p>
            </div>
          </div>
          <div className="coverage-side">
            <span className="coverage-label">Compatible references</span>
            <div className="broker-chips">
              {market.coverage.brokers.map((broker) => (
                <span className="broker-chip" key={broker}>
                  {broker}
                </span>
              ))}
            </div>
            <div className="coverage-assurance">
              <ShieldCheck size={15} aria-hidden="true" />
              Local, encrypted, manual
            </div>
            {botHref && (
              <Link to={botHref} className="text-link">
                See the browser companion <ArrowRight size={14} />
              </Link>
            )}
          </div>
        </div>
        <p className="coverage-disclaimer">
          Broker names describe optional local linking flows only. Availability,
          API terms and account eligibility are not verified by this demo. Never
          share a broker password with an extension.
        </p>
      </div>
    </section>
  );
}
