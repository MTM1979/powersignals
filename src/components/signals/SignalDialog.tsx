import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { MarketConfig, Signal } from "../../data/types";
import { copyText } from "../../utils/clipboard";
import {
  formatMinutesAgo,
  formatPrice,
  formatUtcTime,
  statusLabel,
  statusTone,
} from "../../utils/format";
import { Modal } from "../ui/Modal";
import { signalPlan } from "./SignalCard";
import { cn } from "../../utils/cn";

interface SignalDialogProps {
  signal: Signal | null;
  market: MarketConfig;
  onClose: () => void;
}

export function SignalDialog({ signal, market, onClose }: SignalDialogProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [signal?.id]);

  if (!signal) return null;
  const tone = statusTone(signal.status);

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
      title={`${signal.symbol} ${signal.side} plan`}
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
        <span className={cn("side-badge", `side-badge--${signal.side.toLowerCase()}`)}>
          {signal.side}
        </span>
        <span className={cn("status-pill", `status-pill--${tone}`)}>
          {statusLabel(signal.status)}
        </span>
        <span className="dialog-meta">
          {signal.timeframe} · {signal.session ?? "Global"} ·{" "}
          {formatUtcTime(signal.publishedAt)} ({formatMinutesAgo(signal.minutesAgo)})
        </span>
      </div>

      <div className="dialog-ladder">
        <div className="dialog-level dialog-level--entry">
          <span>Entry</span>
          <strong>{formatPrice(signal.entry, signal.precision)}</strong>
        </div>
        <div className="dialog-level dialog-level--stop">
          <span>Protective stop</span>
          <strong>{formatPrice(signal.stop, signal.precision)}</strong>
        </div>
        {signal.targets.map((target, index) => (
          <div key={`${signal.id}-dialog-tp-${index}`} className="dialog-level">
            <span>Take profit {index + 1}</span>
            <strong>{formatPrice(target, signal.precision)}</strong>
          </div>
        ))}
      </div>

      <div className="dialog-grid">
        <div>
          <h3>Setup rationale</h3>
          <p>{signal.note}</p>
        </div>
        <div className="dialog-facts">
          <div>
            <span>Reward-to-risk</span>
            <strong>{signal.riskReward.toFixed(1)}R</strong>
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
        </div>
      </div>

      <div className="dialog-note">
        <strong>Informational only.</strong> This is sample data from a
        demonstration project. It is not a recommendation to buy or sell, and it
        does not account for your account size or risk tolerance.
      </div>
    </Modal>
  );
}
