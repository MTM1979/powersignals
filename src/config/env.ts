import type { SignalMode } from "../data/types";

export interface SignalEnvironment {
  /** Optional HTTPS JSON feed. Empty means the deterministic demo feed. */
  feedUrl: string | null;
  feedMode: SignalMode;
  warnings: string[];
}

const MODES: readonly SignalMode[] = ["demo", "delayed", "live"];

function isLocalHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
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
  const rawMode = (env.VITE_SIGNAL_FEED_MODE ?? "demo").trim().toLowerCase();

  let feedMode: SignalMode = "demo";
  if (MODES.includes(rawMode as SignalMode)) {
    feedMode = rawMode as SignalMode;
  } else {
    warnings.push(
      `VITE_SIGNAL_FEED_MODE="${rawMode}" is not demo, delayed or live; using demo.`,
    );
  }

  let feedUrl: string | null = null;
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalHost(parsed.hostname))) {
        warnings.push("The signal feed URL must use HTTPS outside local development.");
      } else {
        feedUrl = parsed.toString();
      }
    } catch {
      warnings.push("The configured signal feed URL is not a valid URL.");
    }
  }

  if (feedUrl && feedMode === "demo") {
    warnings.push(
      "A remote feed is configured but the mode is still demo; the deterministic demo feed is used. Set VITE_SIGNAL_FEED_MODE to delayed or live after verifying the feed.",
    );
    feedUrl = null;
  }
  if (!feedUrl && feedMode !== "demo") {
    warnings.push(
      `No feed URL is configured, so the ${feedMode} label cannot be verified; using the demo feed.`,
    );
    feedMode = "demo";
  }

  return { feedUrl, feedMode, warnings };
}
