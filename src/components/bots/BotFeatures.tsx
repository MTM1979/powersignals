import {
  ClipboardCopy,
  Filter,
  Link2,
  LockKeyhole,
  MousePointerClick,
  PanelsTopLeft,
  ShieldAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { BotConfig, FeatureIcon } from "../../data/types";
import { SectionHeader } from "../ui/SectionHeader";

const ICONS: Record<FeatureIcon, LucideIcon> = {
  vault: LockKeyhole,
  overlay: PanelsTopLeft,
  filter: Filter,
  copy: ClipboardCopy,
  link: Link2,
  confirm: MousePointerClick,
};

export function BotFeatures({ bot }: { bot: BotConfig }) {
  return (
    <section className="section section--features" id="features">
      <div className="container">
        <SectionHeader
          eyebrow="Built for discipline"
          title="Six controls, one clear boundary"
          description="The companion is deliberately narrow. It helps with the parts that benefit from automation and leaves the parts that require judgement with you."
          align="center"
        />
        <div className="feature-grid">
          {bot.features.map((feature, index) => {
            const Icon = ICONS[feature.icon];
            return (
              <article className="feature-card" key={feature.title}>
                <div className="feature-card-top">
                  <span className="feature-icon">
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <span className="feature-index">0{index + 1}</span>
                </div>
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </article>
            );
          })}
        </div>
        <div className="boundary-callout">
          <ShieldAlert size={20} aria-hidden="true" />
          <div>
            <strong>The boundary is explicit.</strong>
            <span>
              Powersignals does not execute, route, size, copy or close a broker
              order. It does not read positions or statements; a linked Deriv
              token can show a read-only balance when Deriv permits it. Every
              order is a manual decision in the broker's own interface.
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
