import { Clock3 } from "lucide-react";
import type { BotConfig } from "../../data/types";
import { SectionHeader } from "../ui/SectionHeader";

export function BotSessions({ bot }: { bot: BotConfig }) {
  return (
    <section className="section section--sessions" id="sessions">
      <div className="container">
        <SectionHeader
          eyebrow="Session map"
          title="The clock is part of the context"
          description="A level can be clean and still be poorly timed. These are the windows the companion uses to frame the board."
        />
        <div className="session-cards">
          {bot.sessions.map((session, index) => (
            <article className="session-card" key={session.label}>
              <div className="session-card-head">
                <span className="session-index">0{index + 1}</span>
                <Clock3 size={17} aria-hidden="true" />
              </div>
              <span className="session-time">{session.time}</span>
              <h3>{session.label}</h3>
              <p>{session.detail}</p>
            </article>
          ))}
        </div>
        <div className="session-disclaimer">
          Session times are shown in UTC and are illustrative. Broker trading
          hours, instrument availability and daylight-saving shifts vary.
        </div>
      </div>
    </section>
  );
}
