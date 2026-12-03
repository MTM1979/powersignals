import { useEffect, useRef, useState } from "react";
import { Check, Clock3, Copy, Maximize2 } from "lucide-react";
import type { MarketConfig, Signal } from "../../data/types";
import { copyText } from "../../utils/clipboard";
import {
  formatMinutesAgo,
  formatPrice,
  formatUtcTime,
  statusLabel,
  statusTone,
  targetsReached,
} from "../../utils/format";
import { cn } from "../../utils/cn";

interface SignalCardProps {
  signal: Signal;
  market: MarketConfig;
  onOpen: (signal: Signal) => void;
}

export function signalPlan(signal: Signal): string {
  return [
    `${signal.symbol} ${signal.side} · ${signal.timeframe}`,
    `Entry ${formatPrice(signal.entry, signal.precision)}`,
    `Stop ${formatPrice(signal.stop, signal.precision)}`,
    ...signal.targets.map(
      (target, index) =>
        `TP${index + 1} ${formatPrice(target, signal.precision)}`,
    ),
    `Plan ${signal.id} · informational only`,
  ].join("\n");
}

export function SignalCard({ signal, market, onOpen }: SignalCardProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reached = targetsReached(signal.status);
  const tone = statusTone(signal.status);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyText(signalPlan(signal));
    if (!ok) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  };

  return (
    <article
      className={cn("signal-card", `signal-card--${signal.side.toLowerCase()}`)}
      aria-label={`${signal.symbol} ${signal.side} signal, ${statusLabel(signal.status)}`}
      data-testid="signal-card"
      data-timeframe={signal.timeframe}
    >
      <div className="signal-card-top">
        <div>
          <div className="signal-symbol-row">
            <h3>{signal.symbol}</h3>
            <span className={cn("side-badge", `side-badge--${signal.side.toLowerCase()}`)}>
              {signal.side}
            </span>
          </div>
          <div className="signal-meta">
            <span>{signal.timeframe}</span>
            <span className="meta-sep" aria-hidden="true" />
            <span>{signal.session ?? "Global"}</span>
          </div>
        </div>
        <span className={cn("status-pill", `status-pill--${tone}`)}>
          {tone === "active" && <span className="status-dot status-dot--live" />}
          {statusLabel(signal.status)}
        </span>
      </div>

      <div className="signal-time">
        <Clock3 size={13} aria-hidden="true" />
        <span>{formatUtcTime(signal.publishedAt)}</span>
        <span className="signal-age">{formatMinutesAgo(signal.minutesAgo)}</span>
      </div>

      <div className="level-grid">
        <div className="level-cell level-cell--entry">
          <span>Entry</span>
          <strong>{formatPrice(signal.entry, signal.precision)}</strong>
        </div>
        <div className="level-cell level-cell--stop">
          <span>Stop</span>
          <strong>{formatPrice(signal.stop, signal.precision)}</strong>
        </div>
        {signal.targets.map((target, index) => (
          <div
            key={`${signal.id}-tp-${index}`}
            className={cn(
              "level-cell level-cell--target",
              reached > index && "is-reached",
            )}
          >
            <span>TP{index + 1}</span>
            <strong>{formatPrice(target, signal.precision)}</strong>
          </div>
        ))}
      </div>

      <div className="signal-progress" aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <span
            key={index}
            className={cn(
              "signal-progress-segment",
              reached > index && "is-filled",
              signal.status === "sl" && "is-loss",
            )}
          />
        ))}
      </div>

      <div className="signal-card-foot">
        <span className="signal-id">
          {signal.id} · {market.unit === "pips" ? "pip plan" : "level plan"}
        </span>
        <div className="signal-actions">
          <button
            type="button"
            className="text-button"
            onClick={() => onOpen(signal)}
          >
            View setup <Maximize2 size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button icon-button--small"
            onClick={handleCopy}
            aria-label={copied ? "Plan copied" : `Copy ${signal.symbol} plan`}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </button>
        </div>
      </div>
    </article>
  );
}
