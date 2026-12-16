import type { SignalMode } from "../data/types";

export interface SignalEnvironment {
  /** Optional HTTPS JSON feed. Empty means the bundled feed unless an engine URL is set. */
  feedUrl: string | null;
  /** Optional local engine base URL. The engine declares its own feed mode. */
  engineUrl: string | null;
  feedMode: SignalMode;
  warnings: string[];
}

const MODES: readonly SignalMode[] = [
  "demo",
  "delayed",
  "live",
  "simulated",
  "historical",
];

function isLocalHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

function parseBaseUrl(
  raw: string,
  label: string,
  warnings: string[],
): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalHost(parsed.hostname))) {
      warnings.push(`${label} must use HTTPS outside local development.`);
      return null;
    }
    parsed.hash = "";
    parsed.search = "";
    const normalized = parsed.toString().replace(/\/+$/, "");
    return normalized;
  } catch {
    warnings.push(`${label} is not a valid URL.`);
    return null;
  }
}

/**
 * Read build-time configuration without ever treating a VITE_ variable as a
 * secret. Vite inlines these values into the client bundle, so tokens and
 * broker credentials must stay out of them.
 */
export function readSignalEnvironment(
  env: Record<string, string | undefined> = import.meta.env,
): SignalEnvironment {
  const warnings: string[] = [];
  const rawUrl = (env.VITE_SIGNAL_FEED_URL ?? "").trim();
  const rawEngine = (env.VITE_ENGINE_URL ?? "").trim();
  const rawMode = (env.VITE_SIGNAL_FEED_MODE ?? "demo").trim().toLowerCase();

  let feedMode: SignalMode = "demo";
  if (MODES.includes(rawMode as SignalMode)) {
    feedMode = rawMode as SignalMode;
  } else {
    warnings.push(
      `VITE_SIGNAL_FEED_MODE="${rawMode}" is not a known mode; using demo.`,
    );
  }

  let feedUrl = parseBaseUrl(rawUrl, "The signal feed URL", warnings);
  let engineUrl = parseBaseUrl(rawEngine, "The engine URL", warnings);

  if (feedUrl && engineUrl) {
    warnings.push(
      "Both a remote feed and a local engine are configured; the remote feed takes precedence and the engine URL is ignored.",
    );
    engineUrl = null;
  }

  if (feedUrl && feedMode === "demo") {
    warnings.push(
      "A remote feed is configured but the mode is still demo; the deterministic demo feed is used. Set VITE_SIGNAL_FEED_MODE after verifying the feed.",
    );
    feedUrl = null;
  }
  if (!feedUrl && !engineUrl && feedMode !== "demo") {
    warnings.push(
      `No feed URL or engine URL is configured, so the ${feedMode} label cannot be verified; using the demo feed.`,
    );
    feedMode = "demo";
  }

  return { feedUrl, engineUrl, feedMode, warnings };
}
