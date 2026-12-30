import { Link } from "react-router-dom";
import { ArrowUp } from "lucide-react";
import { BOT_LIST } from "../data/bots";
import { MARKET_LIST } from "../data/markets";
import { Logo } from "./Logo";

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-glow" aria-hidden="true" />
      <div className="footer-inner">
        <div className="footer-brand">
          <Logo />
          <p>
            Structured signal ideas, a readable track record and a privacy-first
            broker companion. Built as an original demonstration project.
          </p>
          <span className="footer-badge">
            <span className="status-dot" />
            Local-first · no auto-trading
          </span>
        </div>

        <div className="footer-column">
          <h3>Signal desks</h3>
          {MARKET_LIST.map((market) => (
            <Link key={market.key} to={`/signals/${market.slug}`}>
              {market.label}
            </Link>
          ))}
        </div>

        <div className="footer-column">
          <h3>Browser bots</h3>
          {BOT_LIST.map((bot) => (
            <Link key={bot.key} to={`/trading-bots/${bot.slug}`}>
              {bot.label}
            </Link>
          ))}
          <Link to="/extensions">Extensions by market</Link>
          <Link to="/signals/forex#signal-board">Signal board</Link>
          <Link to="/trading-bots/forex#setup">Extension setup</Link>
        </div>

        <div className="footer-column footer-column--wide">
          <h3>Before you trade</h3>
          <p>
            Signals are informational technical scenarios, not financial advice.
            They do not account for your objectives, experience or account size.
            Leveraged trading can lose more than your initial deposit.
          </p>
          <p>
            This project is not affiliated with SignalBots, Deriv or Exness.
            Broker names are used only to describe the optional local linking
            flows. Deriv and Exness API availability and terms are not verified
            for production use.
          </p>
        </div>
      </div>

      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Powersignals. Demonstration project.</span>
        <span>
          Past performance is not indicative of future results. Automated and
          manual trading carry substantial risk.
        </span>
        <button
          type="button"
          className="back-to-top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          Back to top <ArrowUp size={14} aria-hidden="true" />
        </button>
      </div>
    </footer>
  );
}
