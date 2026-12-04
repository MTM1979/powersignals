import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { MarketConfig, Signal } from "../../data/types";
import { copyText } from "../../utils/clipboard";
import {
  formatPrice,
  formatRiskReward,
  formatSignalAge,
  formatUtcTime,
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
          {[0, 1, 2, 3].map((index) => (
            <div key={`${signal.id}-dialog-tp-${index}`} className="dialog-level">
              <span>Take profit {index + 1}</span>
              <strong>
                {formatPrice(signal.takeProfits[index] ?? null, signal.precision)}
              </strong>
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

      <div className="dialog-note">
        <strong>Informational only.</strong>{" "}
        <strong>
          {signal.mode === "live"
            ? "Live feed claim."
            : signal.mode === "delayed"
              ? "Delayed feed."
              : "Demo feed."}
        </strong>{" "}
        {signal.mode === "live"
          ? "Live labelling is supplied by the configured feed operator and is not independently verified by this demonstration."
          : signal.mode === "delayed"
            ? "This data is supplied by the configured feed operator and is declared delayed. Freshness is not independently verified by this demonstration."
            : "This is illustrative sample data, not a live price or an execution record."}{" "}
        It is not a recommendation to buy or sell and does not account for your
        account size or risk tolerance.
      </div>
    </Modal>
  );
}
