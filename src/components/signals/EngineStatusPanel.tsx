import { Activity, Database, Radio, ShieldCheck, TriangleAlert } from "lucide-react";
import type { EngineFeedMeta } from "../../signals/engine";
import type { SignalStreamStatus } from "../../signals/useSignalFeed";
import { formatCompactNumber, formatUtcTime } from "../../utils/format";
import { cn } from "../../utils/cn";

interface EngineStatusPanelProps {
  engine: EngineFeedMeta;
  streamStatus?: SignalStreamStatus;
  lastEventAt?: string | null;
}

function streamLabel(status: SignalStreamStatus | undefined): string {
  switch (status) {
    case "live":
      return "Stream live";
    case "connecting":
      return "Connecting";
    case "reconnecting":
      return "Reconnecting";
    case "offline":
      return "Stream offline";
    default:
      return "Snapshot";
  }
}

export function EngineStatusPanel({
  engine,
  streamStatus = "static",
  lastEventAt,
}: EngineStatusPanelProps) {
  const status = engine.status;
  const provider = status?.providerStatus;
  const stale = Boolean(provider?.stale);
  const running = status?.running ?? false;

  return (
    <div className="engine-panel" data-testid="engine-status">
      <div className="engine-panel-head">
        <div className="engine-panel-title">
          <span
            className={cn("engine-dot", running && !stale && "is-running", stale && "is-stale")}
            aria-hidden="true"
          />
          <div>
            <strong>Quantitative engine</strong>
            <span>
              {engine.baseUrl} · {engine.feedLabel} data ·{" "}
              {status ? `${status.provider} provider` : "status unavailable"}
            </span>
          </div>
        </div>
        <div className="engine-panel-tags">
          <span className={cn("stream-chip", `stream-chip--${streamStatus}`)}>
            <Radio size={12} aria-hidden="true" />
            {streamLabel(streamStatus)}
          </span>
          <span
            className={cn(
              "engine-health",
              stale ? "engine-health--warn" : running ? "engine-health--ok" : "engine-health--down",
            )}
          >
            {stale ? "Stale data" : running ? "Analyzing" : "Not running"}
          </span>
        </div>
      </div>

      <div className="engine-facts">
        <div>
          <span>Provider state</span>
          <strong>{provider?.state ?? "unknown"}</strong>
        </div>
        <div>
          <span>Session</span>
          <strong>{status?.session.label ?? "Unavailable"}</strong>
        </div>
        <div>
          <span>Last analysis</span>
          <strong>
            {status?.lastAnalysisAt ? formatUtcTime(status.lastAnalysisAt) : "—"}
          </strong>
        </div>
        <div>
          <span>Candles</span>
          <strong>{status ? formatCompactNumber(status.storage.candles) : "—"}</strong>
        </div>
        <div>
          <span>Active signals</span>
          <strong>{status?.storage.activeSignals ?? "—"}</strong>
        </div>
        <div>
          <span>Stream clients</span>
          <strong>{status?.stream.clients ?? "—"}</strong>
        </div>
      </div>

      {provider?.lastError && (
        <p className="engine-panel-warning">
          <TriangleAlert size={13} aria-hidden="true" />
          {provider.lastError}
        </p>
      )}

      <div className="engine-policy">
        <span>
          <ShieldCheck size={12} aria-hidden="true" /> No broker connection or order execution
        </span>
        <span>
          <Activity size={12} aria-hidden="true" /> Confidence ≠ win probability
        </span>
        <span>
          <Database size={12} aria-hidden="true" /> Volume unavailable
        </span>
        <span>News filter unavailable</span>
        {lastEventAt && <span>Last event {formatUtcTime(lastEventAt)}</span>}
      </div>

      <p className="engine-panel-note">{engine.disclaimer}</p>
    </div>
  );
}
