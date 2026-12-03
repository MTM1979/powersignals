import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { BotConfig } from "../../data/types";
import { SectionHeader } from "../ui/SectionHeader";

export function BotRelated({ bot }: { bot: BotConfig }) {
  return (
    <section className="section section--related" id="related">
      <div className="container">
        <SectionHeader
          eyebrow="Keep exploring"
          title="More from the same board"
          description="The browser companion is one part of the product. These are the related signal desks and the other companion."
        />
        <div className="related-grid">
          {bot.related.map((item) => (
            <Link to={item.href} className="related-card" key={item.href}>
              <div>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </div>
              <span className="related-arrow">
                <ArrowUpRight size={18} aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
