import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, Menu, X } from "lucide-react";
import { BOT_LIST } from "../data/bots";
import { MARKET_LIST } from "../data/markets";
import { cn } from "../utils/cn";
import { Logo } from "./Logo";

type MenuKey = "signals" | "bots" | null;

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Header() {
  const location = useLocation();
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navRef = useRef<HTMLDivElement>(null);
  const signalsId = useId();
  const botsId = useId();

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle("nav-locked", mobileOpen);
    return () => document.body.classList.remove("nav-locked");
  }, [mobileOpen]);

  const ctaHref = location.pathname.startsWith("/trading-bots/gold-silver")
    ? "/signals/gold-silver#signal-board"
    : location.pathname.startsWith("/trading-bots/forex")
      ? "/signals/forex#signal-board"
      : `${location.pathname}#signal-board`;

  return (
    <header className="site-header">
      <div className="header-inner">
        <Logo />
        <div className="desktop-nav" ref={navRef}>
          <div className="nav-group">
            <button
              type="button"
              className={cn(
                "nav-trigger",
                openMenu === "signals" && "is-open",
                location.pathname.startsWith("/signals") && "is-current",
              )}
              aria-expanded={openMenu === "signals"}
              aria-controls={signalsId}
              onClick={() =>
                setOpenMenu((current) => (current === "signals" ? null : "signals"))
              }
            >
              Signal desks
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            <div
              id={signalsId}
              className={cn("nav-panel", openMenu === "signals" && "is-open")}
            >
              <div className="nav-panel-head">
                <span className="eyebrow">Five signal desks</span>
                <span className="nav-panel-note">One consistent plan format</span>
              </div>
              <div className="nav-panel-grid">
                {MARKET_LIST.map((market) => (
                  <Link
                    key={market.key}
                    to={`/signals/${market.slug}`}
                    className={cn(
                      "nav-link-card",
                      isActive(location.pathname, `/signals/${market.slug}`) &&
                        "is-active",
                    )}
                  >
                    <span
                      className="nav-link-dot"
                      style={{ background: market.accent }}
                    />
                    <span>
                      <strong>{market.label}</strong>
                      <small>{market.kicker.split(" · ")[0]}</small>
                    </span>
                  </Link>
                ))}
              </div>
              <Link to="/signals/forex#signal-board" className="nav-panel-cta">
                Open the demo board
              </Link>
            </div>
          </div>

          <div className="nav-group">
            <button
              type="button"
              className={cn(
                "nav-trigger",
                openMenu === "bots" && "is-open",
                location.pathname.startsWith("/trading-bots") && "is-current",
              )}
              aria-expanded={openMenu === "bots"}
              aria-controls={botsId}
              onClick={() =>
                setOpenMenu((current) => (current === "bots" ? null : "bots"))
              }
            >
              Browser bots
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            <div
              id={botsId}
              className={cn("nav-panel nav-panel--bots", openMenu === "bots" && "is-open")}
            >
              <div className="nav-panel-head">
                <span className="eyebrow">Broker companion</span>
                <span className="nav-panel-note">Manual execution, by design</span>
              </div>
              <div className="nav-panel-grid nav-panel-grid--stack">
                {BOT_LIST.map((bot) => (
                  <Link
                    key={bot.key}
                    to={`/trading-bots/${bot.slug}`}
                    className={cn(
                      "nav-link-card",
                      isActive(location.pathname, `/trading-bots/${bot.slug}`) &&
                        "is-active",
                    )}
                  >
                    <span
                      className="nav-link-dot"
                      style={{ background: bot.accent }}
                    />
                    <span>
                      <strong>{bot.label}</strong>
                      <small>{bot.kicker.split(" · ")[0]}</small>
                    </span>
                  </Link>
                ))}
              </div>
              <div className="nav-panel-foot">
                <span className="status-dot" />
                Encrypted local vault · no auto-trading
              </div>
            </div>
          </div>

          <Link
            to="/extensions"
            className={cn(
              "nav-trigger",
              location.pathname.startsWith("/extensions") && "is-current",
            )}
            aria-current={location.pathname.startsWith("/extensions") ? "page" : undefined}
          >
            Extensions
          </Link>
        </div>

        <div className="header-actions">
          <Link to={ctaHref} className="button button--small header-cta">
            {location.pathname.startsWith("/trading-bots")
              ? "View signals"
              : "Open board"}
          </Link>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      <div
        id="mobile-nav"
        className={cn("mobile-nav", mobileOpen && "is-open")}
        aria-hidden={!mobileOpen}
      >
        <div className="mobile-nav-inner">
          <div className="mobile-group">
            <span className="eyebrow">Signal desks</span>
            {MARKET_LIST.map((market) => (
              <Link
                key={market.key}
                to={`/signals/${market.slug}`}
                className="mobile-link"
                tabIndex={mobileOpen ? 0 : -1}
              >
                <span
                  className="nav-link-dot"
                  style={{ background: market.accent }}
                />
                <span>{market.label}</span>
                <small>{market.shortLabel}</small>
              </Link>
            ))}
          </div>
          <div className="mobile-group">
            <span className="eyebrow">Browser bots</span>
            {BOT_LIST.map((bot) => (
              <Link
                key={bot.key}
                to={`/trading-bots/${bot.slug}`}
                className="mobile-link"
                tabIndex={mobileOpen ? 0 : -1}
              >
                <span className="nav-link-dot" style={{ background: bot.accent }} />
                <span>{bot.label}</span>
                <small>Manual</small>
              </Link>
            ))}
          </div>
          <div className="mobile-group">
            <span className="eyebrow">Extensions</span>
            <Link
              to="/extensions"
              className="mobile-link"
              tabIndex={mobileOpen ? 0 : -1}
            >
              <span className="nav-link-dot" style={{ background: "#facc15" }} />
              <span>By Market — Deriv &amp; Exness</span>
              <small>Live</small>
            </Link>
          </div>
          <div className="mobile-note">
            <strong>Signals are informational.</strong>
            <span>No auto-trading. Broker links stay encrypted in your browser.</span>
          </div>
        </div>
      </div>
    </header>
  );
}
