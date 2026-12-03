import type { CSSProperties } from "react";
import type { BotConfig } from "../data/types";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { BotHero } from "../components/bots/BotHero";
import { BotSetup } from "../components/bots/BotSetup";
import { BotCoverage } from "../components/bots/BotCoverage";
import { BotFeatures } from "../components/bots/BotFeatures";
import { BotLimits } from "../components/bots/BotLimits";
import { BotSessions } from "../components/bots/BotSessions";
import { BotStrategies } from "../components/bots/BotStrategies";
import { Playbooks } from "../components/signals/Playbooks";
import { FaqSection } from "../components/signals/FaqSection";
import { BotRelated } from "../components/bots/BotRelated";
import { BotFinalCta } from "../components/bots/BotFinalCta";

export function BotPage({ bot }: { bot: BotConfig }) {
  useDocumentTitle(bot.seoTitle, bot.seoDescription);

  return (
    <div
      className="page page--bot"
      style={{ "--accent": bot.accent } as CSSProperties}
    >
      <BotHero bot={bot} />
      <BotSetup bot={bot} />
      <BotCoverage bot={bot} />
      <BotFeatures bot={bot} />
      <BotLimits bot={bot} />
      <BotSessions bot={bot} />
      <BotStrategies bot={bot} />
      <Playbooks playbooks={bot.playbooks} />
      <FaqSection faqs={bot.faqs} label={bot.label} />
      <BotRelated bot={bot} />
      <BotFinalCta bot={bot} />
    </div>
  );
}
