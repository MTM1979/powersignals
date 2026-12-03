import { useMemo } from "react";
import type { CSSProperties } from "react";
import type { MarketConfig } from "../data/types";
import { getSignals } from "../data/markets";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { SignalHero } from "../components/signals/SignalHero";
import { PerformanceSection } from "../components/signals/PerformanceSection";
import { SignalBoard } from "../components/signals/SignalBoard";
import { FaqSection } from "../components/signals/FaqSection";
import { Stories } from "../components/signals/Stories";
import { TrackRecordSection } from "../components/signals/TrackRecordSection";
import { Coverage } from "../components/signals/Coverage";
import { Playbooks } from "../components/signals/Playbooks";
import { FinalCta } from "../components/signals/FinalCta";

export function SignalPage({ market }: { market: MarketConfig }) {
  useDocumentTitle(market.seoTitle, market.seoDescription);
  const signals = useMemo(() => getSignals(market), [market]);

  return (
    <div
      className="page page--signal"
      style={{ "--accent": market.accent } as CSSProperties}
    >
      <SignalHero market={market} signals={signals} />
      <PerformanceSection market={market} />
      <SignalBoard market={market} signals={signals} />
      <FaqSection faqs={market.faqs} label={market.label} />
      <Stories stories={market.stories} />
      <TrackRecordSection market={market} />
      <Coverage market={market} />
      <Playbooks playbooks={market.playbooks} />
      <FinalCta market={market} />
    </div>
  );
}
