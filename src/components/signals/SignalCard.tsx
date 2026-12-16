import { useEffect, useRef, useState } from "react";
import { Check, Clock3, Copy, Maximize2 } from "lucide-react";
import type { MarketConfig, Signal } from "../../data/types";
import { copyText } from "../../utils/clipboard";
import {
  confidenceTone,
  formatPrice,
  formatRiskReward,
  formatSignalAge,
  formatUtcTime,
  modeLabel,
  statusLabel,
  statusTone,
  targetsReached,
} from "../../utils/format";
import { cn } from "../../utils/cn";

interface SignalCardProps {
  signal: Signal;
  market: MarketConfig;
  now?: number;
  onOpen: (signal: Signal) => void;
}

export function signalPlan(signal: Signal): string {
  const lines = [
    `${signal.symbol} ${signal.direction} - ${signal.timeframe} - ${modeLabel(signal.mode)} feed`,
  ];

  if (signal.direction === "WAIT") {
    lines.push("No entry, stop or take-profit level is published for this idea.");
  } else {
    lines.push(`Entry ${formatPrice(signal.entry, signal.precision)}`);
    lines.push(`Stop loss ${formatPrice(signal.stopLoss, signal.precision)}`);
    for (let index = 0; index < signal.takeProfits.length; index += 1) {
      lines.push(
        `TP${index + 1} ${formatPrice(signal.takeProfits[index] ?? null, signal.precision)}`,
      );
    }
  }

  lines.push(
    `Risk/reward ${formatRiskReward(signal.riskReward)}`,
    `Published ${formatUtcTime(signal.publishedAt)}`,
    `Status ${statusLabel(signal.status)}`,
  );

  if (signal.engine) {
    lines.push(
      `Strategy ${signal.engine.strategyLabel}`,
      `Confidence ${signal.engine.confidence}/100 (${signal.engine.confidenceLabel}) - deterministic setup score, not a win probability`,
      `Confirmation ${signal.engine.candleStateLabel}`,
      `Data ${modeLabel(signal.engine.feedMode)}${signal.engine.stale ? " - stale" : ""}`,
    );
  }

  lines.push(
    `Plan ${signal.id} - not financial advice. Place every order manually.`,
  );
  return lines.join("\n");
}

export function SignalCard({ signal, market, now = Date.now(), onOpen }: SignalCardProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reached = targetsReached(signal.status);
  const tone = statusTone(signal.status);
  const isWait = signal.direction === "WAIT";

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
      className={cn("signal-card", `signal-card--${signal.direction.toLowerCase()}`)}
      aria-label={`${signal.symbol} ${signal.direction} signal, ${statusLabel(signal.status)}, ${modeLabel(signal.mode)} feed`}
      data-testid="signal-card"
      data-timeframe={signal.timeframe}
      data-direction={signal.direction}
      data-mode={signal.mode}
    >
      <div className="signal-card-top">
        <div>
          <div className="signal-symbol-row">
            <h3>{signal.symbol}</h3>
            <span
              className={cn(
                "side-badge",
                `side-badge--${signal.direction.toLowerCase()}`,
              )}
            >
              {signal.direction}
            </span>
          </div>
          <div className="signal-meta">
            <span>{signal.timeframe}</span>
            <span className="meta-sep" aria-hidden="true" />
            <span>{signal.session ?? "Global"}</span>
            <span className="meta-sep" aria-hidden="true" />
            <span>R/R {formatRiskReward(signal.riskReward)}</span>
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
        <span className="signal-age">{formatSignalAge(signal.publishedAt, now)}</span>
      </div>

      {signal.engine && (
        <div className="engine-strip" aria-label="Engine metadata">
          <span
            className={cn(
              "confidence-chip",
              `confidence-chip--${confidenceTone(signal.engine.confidenceBand)}`,
            )}
            title="Deterministic setup score. This is not a win probability."
          >
            <strong>{signal.engine.confidence}</strong>
            <span>/100 · {signal.engine.confidenceLabel}</span>
          </span>
          <span className="engine-strategy">{signal.engine.strategyLabel}</span>
          <span className="engine-candle">{signal.engine.candleStateLabel}</span>
          {signal.engine.stale && <span className="stale-chip">Stale data</span>}
        </div>
      )}

      <div className="level-grid">
        <div className="level-cell level-cell--entry">
          <span>Entry</span>
          <strong>{formatPrice(signal.entry, signal.precision)}</strong>
        </div>
        <div className="level-cell level-cell--stop">
          <span>Stop loss</span>
          <strong>{formatPrice(signal.stopLoss, signal.precision)}</strong>
        </div>
        {signal.takeProfits.map((target, index) => (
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

      {isWait ? (
        <p className="signal-wait-note">
          Watching brief only. No entry is valid until the range resolves.
        </p>
      ) : (
        <div className="signal-progress" aria-hidden="true">
          {signal.takeProfits.map((_, index) => (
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
      )}

      <div className="signal-card-foot">
        <span className="signal-id">
          {signal.id} · {modeLabel(signal.mode)} ·{" "}
          {market.unit === "pips" ? "pip plan" : "level plan"}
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
