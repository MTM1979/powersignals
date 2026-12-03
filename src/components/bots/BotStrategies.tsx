import type { BotConfig } from "../../data/types";
import { SectionHeader } from "../ui/SectionHeader";

export function BotStrategies({ bot }: { bot: BotConfig }) {
  return (
    <section className="section section--strategies" id="strategies">
      <div className="container">
        <SectionHeader
          eyebrow="Signal framework"
          title="How the companion frames a setup"
          description="The board does not predict the next tick. It applies the same three questions to each market before a plan is published."
          align="center"
        />
        <div className="strategy-grid">
          {bot.strategies.map((strategy) => (
            <article className="strategy-card" key={strategy.title}>
              <span className="strategy-tag">{strategy.tag}</span>
              <h3>{strategy.title}</h3>
              <p>{strategy.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
