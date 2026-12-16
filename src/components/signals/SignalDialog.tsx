import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { MarketConfig, Signal } from "../../data/types";
import { copyText } from "../../utils/clipboard";
import {
  confidenceTone,
  formatPrice,
  formatRiskReward,
  formatSignalAge,
  formatUtcTime,
  modeDescription,
  modeLabel,
  statusLabel,
  statusTone,
} from "../../utils/format";
import { Modal } from "../ui/Modal";
import { signalPlan } from "./SignalCard";
import { cn } from "../../utils/cn";

interface SignalDialogProps {
  signal: Signal | null;
  market: MarketConfig;
  now?: number;
  onClose: () => void;
}

export function SignalDialog({
  signal,
  market,
  now = Date.now(),
  onClose,
}: SignalDialogProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [signal?.id]);

  if (!signal) return null;
  const tone = statusTone(signal.status);
  const isWait = signal.direction === "WAIT";

  const handleCopy = async () => {
    if (await copyText(signalPlan(signal))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      eyebrow={`${market.label} · ${signal.id}`}
      title={`${signal.symbol} ${signal.direction} plan`}
      footer={
        <>
          <button type="button" className="button button--ghost" onClick={onClose}>
            Close
          </button>
          <button type="button" className="button" onClick={handleCopy}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Copied" : "Copy plan"}
          </button>
        </>
      }
    >
      <div className="dialog-summary">
        <span
          className={cn(
            "side-badge",
            `side-badge--${signal.direction.toLowerCase()}`,
          )}
        >
          {signal.direction}
        </span>
        <span className={cn("status-pill", `status-pill--${tone}`)}>
          {statusLabel(signal.status)}
        </span>
        <span className={cn("mode-chip", `mode-chip--${signal.mode}`)}>
          {modeLabel(signal.mode)} feed
        </span>
        <span className="dialog-meta">
          {signal.timeframe} · {signal.session ?? "Global"} ·{" "}
          {formatUtcTime(signal.publishedAt)} ({formatSignalAge(signal.publishedAt, now)})
        </span>
      </div>

      {isWait ? (
        <div className="dialog-wait">
          <strong>No levels are published yet.</strong>
          <p>
            This is a watching brief. Entry, stop loss and take profit remain
            undefined until the setup confirms. Do not convert a WAIT idea into
            an order.
          </p>
        </div>
      ) : (
        <div className="dialog-ladder">
          <div className="dialog-level dialog-level--entry">
            <span>Entry</span>
            <strong>{formatPrice(signal.entry, signal.precision)}</strong>
          </div>
          <div className="dialog-level dialog-level--stop">
            <span>Stop loss</span>
            <strong>{formatPrice(signal.stopLoss, signal.precision)}</strong>
          </div>
          {signal.takeProfits.map((target, index) => (
            <div key={`${signal.id}-dialog-tp-${index}`} className="dialog-level">
              <span>Take profit {index + 1}</span>
              <strong>{formatPrice(target, signal.precision)}</strong>
            </div>
          ))}
        </div>
      )}

      <div className="dialog-grid">
        <div>
          <h3>Setup rationale</h3>
          <p>{signal.note}</p>
        </div>
        <div className="dialog-facts">
          <div>
            <span>Risk/reward</span>
            <strong>{formatRiskReward(signal.riskReward)}</strong>
          </div>
          <div>
            <span>Timeframe</span>
            <strong>{signal.timeframe}</strong>
          </div>
          <div>
            <span>Session</span>
            <strong>{signal.session ?? "Global"}</strong>
          </div>
          <div>
            <span>Status</span>
            <strong>{statusLabel(signal.status)}</strong>
          </div>
          <div>
            <span>Feed</span>
            <strong>{modeLabel(signal.mode)}</strong>
          </div>
          <div>
            <span>Source</span>
            <strong>{signal.source}</strong>
          </div>
        </div>
      </div>

      {signal.engine && (
        <div className="engine-detail" data-testid="engine-detail">
          <div className="engine-detail-head">
            <div>
              <h3>Quantitative setup</h3>
              <p className="engine-disclaimer">
                Confidence is a deterministic 0–100 setup score, not a
                probability of winning and not a performance forecast.
              </p>
            </div>
            <span
              className={cn(
                "confidence-chip",
                `confidence-chip--${confidenceTone(signal.engine.confidenceBand)}`,
              )}
            >
              <strong>{signal.engine.confidence}</strong>
              <span>/100 · {signal.engine.confidenceLabel}</span>
            </span>
          </div>

          <div className="dialog-facts engine-facts">
            <div>
              <span>Strategy</span>
              <strong>{signal.engine.strategyLabel}</strong>
            </div>
            <div>
              <span>Confirmation</span>
              <strong>{signal.engine.candleStateLabel}</strong>
            </div>
            <div>
              <span>Lifecycle</span>
              <strong>{signal.engine.lifecycleState.replaceAll("_", " ")}</strong>
            </div>
            <div>
              <span>Data as of</span>
              <strong>
                {signal.engine.dataAt ? formatUtcTime(signal.engine.dataAt) : "—"}
              </strong>
            </div>
            <div>
              <span>ATR</span>
              <strong>
                {typeof signal.engine.atr === "number"
                  ? formatPrice(signal.engine.atr, signal.precision)
                  : "—"}
              </strong>
            </div>
            <div>
              <span>Spread cost</span>
              <strong>
                {typeof signal.engine.spreadCost === "number"
                  ? formatPrice(signal.engine.spreadCost, signal.precision)
                  : "—"}
              </strong>
            </div>
            <div>
              <span>Expires</span>
              <strong>
                {signal.engine.expiresAt
                  ? formatUtcTime(signal.engine.expiresAt)
                  : "—"}
              </strong>
            </div>
            <div>
              <span>Data quality</span>
              <strong>{signal.engine.stale ? "Stale" : "Current"}</strong>
            </div>
          </div>

          {signal.engine.score && signal.engine.score.components.length > 0 && (
            <div className="engine-score">
              <h4>Score components</h4>
              <div className="score-table" role="table" aria-label="Confidence score components">
                <div className="score-row score-row--head" role="row">
                  <span role="columnheader">Component</span>
                  <span role="columnheader">Weight</span>
                  <span role="columnheader">Score</span>
                </div>
                {signal.engine.score.components.map((component) => (
                  <div className="score-row" role="row" key={component.key}>
                    <span role="cell" title={component.note}>
                      {component.label}
                    </span>
                    <span role="cell">{Math.round(component.weight * 100)}%</span>
                    <span role="cell">{Math.round(component.score * 100)}</span>
                  </div>
                ))}
              </div>
              {signal.engine.score.explanation && (
                <p className="engine-explanation">
                  {signal.engine.score.explanation}
                </p>
              )}
              {signal.engine.score.conflicts.length > 0 && (
                <p className="engine-conflict">
                  Conflicts: {signal.engine.score.conflicts.join("; ")}
                </p>
              )}
            </div>
          )}

          {signal.engine.evidence && signal.engine.evidence.length > 0 && (
            <div className="engine-evidence">
              <h4>Evidence</h4>
              <ul>
                {signal.engine.evidence.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {signal.engine.overrides && signal.engine.overrides.length > 0 && (
            <p className="engine-override">
              Strategy overrides: {signal.engine.overrides.join("; ")}
            </p>
          )}

          {signal.engine.events && signal.engine.events.length > 0 && (
            <div className="engine-timeline">
              <h4>Lifecycle</h4>
              <ol>
                {signal.engine.events.map((event) => (
                  <li key={`${event.sequence}-${event.to}-${event.at}`}>
                    <span className="timeline-state">
                      {event.to.replaceAll("_", " ")}
                    </span>
                    <span className="timeline-time">
                      {formatUtcTime(event.at)}
                    </span>
                    <span className="timeline-reason">{event.reason}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      <div className="dialog-note">
        <strong>Informational only.</strong>{" "}
        <strong>{modeLabel(signal.mode)} feed.</strong>{" "}
        {modeDescription(signal.mode)}{" "}
        It is not a recommendation to buy or sell and does not account for your
        account size or risk tolerance.
        <span className="dialog-news-filter">
          News-risk filtering is unavailable because no verified
          economic-calendar provider is configured.
        </span>
      </div>
    </Modal>
  );
}
