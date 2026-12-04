import type { CSSProperties } from "react";
import type { MarketConfig } from "../data/types";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useSignalFeed } from "../signals/useSignalFeed";
import type { SignalFeedLoader } from "../signals/feed";
import { SignalHero } from "../components/signals/SignalHero";
import { PerformanceSection } from "../components/signals/PerformanceSection";
import { SignalDashboard } from "../components/signals/SignalDashboard";
import { FaqSection } from "../components/signals/FaqSection";
import { Stories } from "../components/signals/Stories";
import { TrackRecordSection } from "../components/signals/TrackRecordSection";
import { Coverage } from "../components/signals/Coverage";
import { Playbooks } from "../components/signals/Playbooks";
import { FinalCta } from "../components/signals/FinalCta";

export function SignalPage({
  market,
  loader,
}: {
  market: MarketConfig;
  /** Test or deployment hook for a controlled feed loader. */
  loader?: SignalFeedLoader;
}) {
  useDocumentTitle(market.seoTitle, market.seoDescription);
  const feed = useSignalFeed(market, loader);
  const signals = feed.feed?.signals ?? [];

  return (
    <div
      className="page page--signal"
      style={{ "--accent": market.accent } as CSSProperties}
    >
      <SignalHero
        market={market}
        signals={signals}
        mode={feed.feed?.mode ?? null}
      />
      <PerformanceSection market={market} />
      <SignalDashboard market={market} feed={feed} />
      <FaqSection faqs={market.faqs} label={market.label} />
      <Stories stories={market.stories} />
      <TrackRecordSection market={market} />
      <Coverage market={market} />
      <Playbooks playbooks={market.playbooks} />
      <FinalCta market={market} />
    </div>
  );
}
