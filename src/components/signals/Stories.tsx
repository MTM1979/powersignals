import type { Story, StoryVisual as StoryVisualKind } from "../../data/types";
import { cn } from "../../utils/cn";

function StructureVisual() {
  return (
    <div className="visual-stage structure-stage" aria-hidden="true">
      <span className="chart-label chart-label--top">Liquidity sweep</span>
      <span className="chart-line chart-line--resistance" />
      <span className="chart-line chart-line--entry" />
      <span className="chart-line chart-line--stop" />
      <div className="candle candle--up" style={{ left: "9%", height: "24%", bottom: "22%" }} />
      <div className="candle candle--down" style={{ left: "20%", height: "16%", bottom: "30%" }} />
      <div className="candle candle--up" style={{ left: "31%", height: "34%", bottom: "18%" }} />
      <div className="candle candle--down" style={{ left: "42%", height: "12%", bottom: "38%" }} />
      <div className="candle candle--up" style={{ left: "53%", height: "44%", bottom: "22%" }} />
      <div className="candle candle--up" style={{ left: "64%", height: "30%", bottom: "36%" }} />
      <div className="candle candle--down" style={{ left: "75%", height: "18%", bottom: "48%" }} />
      <div className="candle candle--up" style={{ left: "86%", height: "26%", bottom: "58%" }} />
      <span className="chart-tag chart-tag--entry">Entry zone</span>
      <span className="chart-tag chart-tag--stop">Invalidation</span>
      <span className="structure-pulse" />
    </div>
  );
}

function TimeframesVisual() {
  const panels = [
    { label: "5m", points: "0,34 18,28 34,32 50,20 68,24 86,10 104,16 120,6" },
    { label: "1h", points: "0,30 18,32 34,24 50,26 68,16 86,20 104,10 120,12" },
    { label: "4h", points: "0,34 18,26 34,30 50,18 68,22 86,12 104,14 120,4" },
  ];
  return (
    <div className="visual-stage timeframes-stage" aria-hidden="true">
      {panels.map((panel, index) => (
        <div className="timeframe-panel" key={panel.label}>
          <span>{panel.label}</span>
          <svg viewBox="0 0 120 40" preserveAspectRatio="none">
            <polyline
              points={panel.points}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.55 + index * 0.2}
            />
          </svg>
          <small>{index === 0 ? "scalp" : index === 1 ? "intraday" : "swing"}</small>
        </div>
      ))}
      <div className="timeframe-axis">
        <span>short hold</span>
        <span>long hold</span>
      </div>
    </div>
  );
}

function RiskVisual() {
  return (
    <div className="visual-stage risk-stage" aria-hidden="true">
      <div className="risk-ladder">
        <div className="risk-row risk-row--target">
          <span>TP4</span>
          <i />
          <strong>3.4R</strong>
        </div>
        <div className="risk-row risk-row--target">
          <span>TP3</span>
          <i />
          <strong>2.6R</strong>
        </div>
        <div className="risk-row risk-row--target">
          <span>TP2</span>
          <i />
          <strong>1.8R</strong>
        </div>
        <div className="risk-row risk-row--target">
          <span>TP1</span>
          <i />
          <strong>1.0R</strong>
        </div>
        <div className="risk-row risk-row--entry">
          <span>Entry</span>
          <i />
          <strong>0R</strong>
        </div>
        <div className="risk-row risk-row--stop">
          <span>Stop</span>
          <i />
          <strong>-1R</strong>
        </div>
      </div>
      <div className="risk-callout">
        <span>Risk</span>
        <strong>fixed before entry</strong>
      </div>
    </div>
  );
}

function SessionVisual() {
  return (
    <div className="visual-stage session-stage" aria-hidden="true">
      <div className="session-clock">
        <span className="session-label session-label--tokyo">Tokyo</span>
        <span className="session-label session-label--london">London</span>
        <span className="session-label session-label--newyork">New York</span>
        <div className="session-track">
          <span className="session-block session-block--asia" />
          <span className="session-block session-block--london" />
          <span className="session-block session-block--overlap" />
          <span className="session-block session-block--ny" />
          <span className="session-marker" />
        </div>
        <div className="session-hours">
          <span>00:00</span>
          <span>08:00</span>
          <span>13:30</span>
          <span>21:00 UTC</span>
        </div>
      </div>
      <div className="session-note">
        <span className="status-dot status-dot--live" />
        Context travels with the level
      </div>
    </div>
  );
}

function ScannerVisual() {
  return (
    <div className="visual-stage scanner-stage" aria-hidden="true">
      <div className="scanner-grid">
        {Array.from({ length: 48 }, (_, index) => (
          <span
            key={index}
            className={cn(
              "scanner-dot",
              [3, 8, 14, 21, 27, 34, 41, 46].includes(index) && "is-lit",
            )}
          />
        ))}
      </div>
      <div className="scanner-ring" />
      <div className="scanner-readout">
        <span>Universe</span>
        <strong>8 liquid markets</strong>
      </div>
    </div>
  );
}

function VolatilityVisual() {
  return (
    <div className="visual-stage volatility-stage" aria-hidden="true">
      <span className="band band--top" />
      <span className="band band--mid" />
      <span className="band band--bottom" />
      <svg viewBox="0 0 420 220" preserveAspectRatio="none">
        <polyline
          points="0,150 30,140 55,155 80,90 110,120 140,70 165,105 195,55 220,92 250,40 280,80 310,52 340,100 370,72 420,110"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="volatility-tag">
        <span>Stop distance</span>
        <strong>scaled to the metal</strong>
      </div>
    </div>
  );
}

function OpeningRangeVisual() {
  return (
    <div className="visual-stage opening-stage" aria-hidden="true">
      <div className="opening-box opening-box--range">
        <span>Opening range</span>
      </div>
      <div className="opening-box opening-box--break">
        <span>Break + retest</span>
      </div>
      <div className="opening-line" />
      <span className="opening-arrow">↗</span>
      <div className="opening-note">Wait for the first clean decision</div>
    </div>
  );
}

function RatioVisual() {
  return (
    <div className="visual-stage ratio-stage" aria-hidden="true">
      <div className="ratio-orbit ratio-orbit--gold">
        <span>XAU</span>
      </div>
      <div className="ratio-orbit ratio-orbit--silver">
        <span>XAG</span>
      </div>
      <div className="ratio-core">
        <span>Ratio</span>
        <strong>94.6</strong>
      </div>
      <p>Context, not a shortcut</p>
    </div>
  );
}

function AutomationVisual() {
  return (
    <div className="visual-stage automation-stage" aria-hidden="true">
      <div className="automation-flow">
        <div className="flow-node">
          <span>01</span>
          <strong>Signal</strong>
        </div>
        <span className="flow-arrow">→</span>
        <div className="flow-node flow-node--accent">
          <span>02</span>
          <strong>Vault</strong>
        </div>
        <span className="flow-arrow">→</span>
        <div className="flow-node">
          <span>03</span>
          <strong>Broker</strong>
        </div>
      </div>
      <div className="automation-confirm">
        <span className="status-dot" />
        You confirm the order
      </div>
    </div>
  );
}

function ReviewVisual() {
  return (
    <div className="visual-stage review-stage" aria-hidden="true">
      <div className="review-list">
        {[
          "Entry recorded",
          "Invalidation fixed",
          "First reaction logged",
          "Outcome reviewed",
        ].map((item, index) => (
          <div className="review-row" key={item}>
            <span className={index < 3 ? "review-check is-done" : "review-check"}>
              {index < 3 ? "✓" : ""}
            </span>
            <span>{item}</span>
          </div>
        ))}
      </div>
      <div className="review-score">
        <span>Sample discipline</span>
        <strong>3 / 4</strong>
      </div>
    </div>
  );
}

export function StoryVisual({ variant }: { variant: StoryVisualKind }) {
  switch (variant) {
    case "structure":
      return <StructureVisual />;
    case "timeframes":
      return <TimeframesVisual />;
    case "risk":
      return <RiskVisual />;
    case "session":
      return <SessionVisual />;
    case "scanner":
      return <ScannerVisual />;
    case "volatility":
      return <VolatilityVisual />;
    case "opening-range":
      return <OpeningRangeVisual />;
    case "ratio":
      return <RatioVisual />;
    case "automation":
      return <AutomationVisual />;
    case "review":
      return <ReviewVisual />;
  }
}

export function Stories({ stories }: { stories: Story[] }) {
  return (
    <section className="section section--stories" id="method">
      <div className="container">
        <div className="stories-heading">
          <span className="eyebrow">
            <span className="eyebrow-line" aria-hidden="true" />
            Method
          </span>
          <h2>How the desk reads a market</h2>
          <p>
            Five repeatable ideas sit behind the board. They describe a review
            process, not a guarantee, and they never replace your own risk
            limits.
          </p>
        </div>
        <div className="stories-list">
          {stories.map((story, index) => (
            <article
              className={cn("story-row", index % 2 === 1 && "story-row--reverse")}
              key={story.title}
            >
              <div className="story-copy">
                <div className="story-kicker">
                  <span className="story-index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="eyebrow">{story.eyebrow}</span>
                </div>
                <h3>{story.title}</h3>
                <p>{story.body}</p>
                <ul className="check-list">
                  {story.bullets.map((bullet) => (
                    <li key={bullet}>
                      <span className="check-dot" aria-hidden="true">
                        ✓
                      </span>
                      {bullet}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="story-art">
                <StoryVisual variant={story.visual} />
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
