import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FolderOpen,
  KeyRound,
  Link2,
  PanelsTopLeft,
  ShieldCheck,
} from "lucide-react";
import type { BotConfig } from "../../data/types";
import { SectionHeader } from "../ui/SectionHeader";
import { cn } from "../../utils/cn";

function SetupVisual({ step, bot }: { step: number; bot: BotConfig }) {
  if (step === 0) {
    return (
      <div className="setup-visual setup-visual--browser">
        <div className="setup-browser-bar">
          <span className="chrome-dot chrome-dot--red" />
          <span className="chrome-dot chrome-dot--amber" />
          <span className="chrome-dot chrome-dot--green" />
          <span>chrome://extensions</span>
        </div>
        <div className="setup-browser-body">
          <div className="setup-browser-toggle">
            <span>Developer mode</span>
            <i className="toggle is-on" aria-hidden="true" />
          </div>
          <div className="setup-load-card">
            <FolderOpen size={22} aria-hidden="true" />
            <div>
              <strong>Load unpacked</strong>
              <span>extension/</span>
            </div>
            <span className="setup-load-status">Ready</span>
          </div>
          <p>No build step is required for the browser extension.</p>
        </div>
      </div>
    );
  }

  if (step === 1) {
    return (
      <div className="setup-visual setup-visual--vault">
        <div className="vault-flow">
          <div className="vault-node">
            <KeyRound size={18} aria-hidden="true" />
            <span>Passphrase</span>
            <small>never stored</small>
          </div>
          <span className="vault-arrow">→</span>
          <div className="vault-node vault-node--accent">
            <ShieldCheck size={18} aria-hidden="true" />
            <span>PBKDF2</span>
            <small>310,000 rounds</small>
          </div>
          <span className="vault-arrow">→</span>
          <div className="vault-node">
            <span className="vault-lock">AES</span>
            <span>256-GCM</span>
            <small>local only</small>
          </div>
        </div>
        <div className="vault-storage">
          <span>chrome.storage.local</span>
          <strong>ciphertext + salt + IV</strong>
        </div>
      </div>
    );
  }

  if (step === 2) {
    return (
      <div className="setup-visual setup-visual--brokers">
        <div className="setup-broker-card">
          <div className="setup-broker-head">
            <strong>Deriv</strong>
            <span className="status-pill status-pill--win">Verified token</span>
          </div>
          <p>API token checked over the WebSocket endpoint. Account label encrypted locally.</p>
          <span className="setup-broker-note">Account label only</span>
        </div>
        <div className="setup-broker-card setup-broker-card--muted">
          <div className="setup-broker-head">
            <strong>Exness</strong>
            <span className="status-pill status-pill--active">Local profile</span>
          </div>
          <p>Account reference stored locally. No public retail API is assumed or called.</p>
          <span className="setup-broker-note">Unverified by design</span>
        </div>
      </div>
    );
  }

  return (
    <div className="setup-visual setup-visual--overlay">
      <div className="mini-overlay">
        <div className="mini-overlay-head">
          <span>
            <span className="status-dot status-dot--live" /> Powersignals
          </span>
          <span>Demo</span>
        </div>
        <div className="mini-overlay-signal">
          <span className="side-badge side-badge--buy">BUY</span>
          <strong>{bot.market === "gold-silver" ? "XAU/USD" : "EUR/USD"}</strong>
          <span>{bot.market === "gold-silver" ? "1h" : "5m"}</span>
          <span className="mini-overlay-entry">Entry 4,152.30</span>
        </div>
        <div className="mini-overlay-foot">
          <PanelsTopLeft size={13} aria-hidden="true" />
          Beside the broker chart
        </div>
      </div>
      <div className="setup-overlay-note">
        <Link2 size={17} aria-hidden="true" />
        <span>
          The overlay is additive. It does not read, modify or click the broker's
          interface.
        </span>
      </div>
    </div>
  );
}

export function BotSetup({ bot }: { bot: BotConfig }) {
  const [step, setStep] = useState(0);
  const active = bot.setup[step];

  if (!active) return null;

  return (
    <section className="section section--setup" id="setup">
      <div className="container">
        <SectionHeader
          eyebrow="Step-by-step setup"
          title="From source folder to a locked local vault"
          description="The extension is intentionally simple to load and intentionally limited in what it can do. Follow the four steps and keep the browser's developer-mode warning in view."
          align="center"
        />

        <div className="setup-shell">
          <div className="setup-steps" role="tablist" aria-label="Extension setup steps">
            {bot.setup.map((item, index) => (
              <button
                key={item.title}
                type="button"
                role="tab"
                id={`setup-tab-${index}`}
                aria-selected={step === index}
                aria-controls={`setup-panel-${index}`}
                className={cn("setup-step", step === index && "is-active")}
                onClick={() => setStep(index)}
              >
                <span className="setup-step-number">
                  {step > index ? <Check size={14} /> : index + 1}
                </span>
                <span>
                  <small>Step {index + 1}</small>
                  <strong>{item.title}</strong>
                </span>
              </button>
            ))}
            <div className="setup-progress">
              <span style={{ width: `${((step + 1) / bot.setup.length) * 100}%` }} />
            </div>
          </div>

          <div
            className="setup-content"
            role="tabpanel"
            id={`setup-panel-${step}`}
            aria-labelledby={`setup-tab-${step}`}
          >
            <div className="setup-content-head">
              <span className="eyebrow">Step {step + 1} of {bot.setup.length}</span>
              <h3>{active.title}</h3>
              <p>{active.summary}</p>
            </div>
            <div className="setup-content-grid">
              <div>
                <ol className="setup-detail-list">
                  {active.details.map((detail) => (
                    <li key={detail}>
                      <span className="check-dot" aria-hidden="true">✓</span>
                      {detail}
                    </li>
                  ))}
                </ol>
                <div className="setup-checklist">
                  <span className="setup-checklist-title">Checks</span>
                  {active.checklist.map((item) => (
                    <span key={item}>
                      <ShieldCheck size={13} aria-hidden="true" /> {item}
                    </span>
                  ))}
                </div>
              </div>
              <SetupVisual step={step} bot={bot} />
            </div>
            <div className="setup-nav">
              <button
                type="button"
                className="button button--ghost button--small"
                disabled={step === 0}
                onClick={() => setStep((value) => Math.max(0, value - 1))}
              >
                <ArrowLeft size={14} aria-hidden="true" /> Previous
              </button>
              <span>
                {step + 1} / {bot.setup.length}
              </span>
              <button
                type="button"
                className="button button--small"
                disabled={step === bot.setup.length - 1}
                onClick={() =>
                  setStep((value) => Math.min(bot.setup.length - 1, value + 1))
                }
              >
                Next <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
