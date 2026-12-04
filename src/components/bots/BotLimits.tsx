import { Check, X } from "lucide-react";
import type { BotConfig } from "../../data/types";
import { SectionHeader } from "../ui/SectionHeader";

export function BotLimits({ bot }: { bot: BotConfig }) {
  return (
    <section className="section section--limits" id="limits">
      <div className="container">
        <SectionHeader
          eyebrow="Integration limits"
          title="What the companion can and cannot do"
          description="The distinction matters more than the feature list. Read this before linking any account."
          align="center"
        />
        <div className="limits-grid">
          <div className="limits-card limits-card--can">
            <div className="limits-head">
              <span className="limits-icon"><Check size={18} /></span>
              <h3>What it can do</h3>
            </div>
            <ul>
              <li>Store a local, encrypted broker reference in this browser profile.</li>
              <li>Verify a Deriv API token over the public WebSocket endpoint.</li>
              <li>Show a sample snapshot of {bot.label.toLowerCase()} signals in the popup and overlay.</li>
              <li>Filter the board by market and copy a complete trade plan.</li>
              <li>Show whether the vault is locked, unlocked or empty.</li>
            </ul>
          </div>
          <div className="limits-card limits-card--cannot">
            <div className="limits-head">
              <span className="limits-icon"><X size={18} /></span>
              <h3>What it cannot do</h3>
            </div>
            <ul>
              <li>Place, modify, close or cancel any broker order.</li>
              <li>Read positions, statements or trade history. A read-only Deriv balance appears only when the linked token allows it.</li>
              <li>Withdraw, deposit or transfer funds.</li>
              <li>Verify an Exness account or call an Exness trading API.</li>
              <li>Guarantee that a broker API remains available or permitted.</li>
              <li>Replace your own risk assessment or financial advice.</li>
            </ul>
          </div>
        </div>
        <p className="limits-note">
          Deriv API availability, app-ID permissions and terms are not verified
          for production use. Exness does not provide a verified public retail API
          in this project. The Exness link is a local profile only, not a live
          account connection.
        </p>
      </div>
    </section>
  );
}
