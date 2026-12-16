import { useCallback, useEffect, useState } from "react";
import type { MarketConfig, MarketQuote, Signal, SignalMode } from "../data/types";
import { loadSignalFeed, type SignalFeed, type SignalFeedLoader } from "./feed";
import { parseEngineSignalEvent, parseEngineStatus, parseMarketQuote } from "./engine";

export type SignalStreamStatus =
  | "static"
  | "connecting"
  | "live"
  | "reconnecting"
  | "offline";

export interface SignalFeedResult {
  status: "loading" | "ready" | "error";
  feed: SignalFeed | null;
  error: string | null;
  reload: () => void;
  /** Optional so controlled loaders and tests can omit live-stream state. */
  streamStatus?: SignalStreamStatus;
  lastEventAt?: string | null;
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; feed: SignalFeed }
  | { status: "error"; error: string };

function streamMode(signals: Signal[], fallback: SignalMode): SignalMode {
  const modes = new Set(signals.map((signal) => signal.mode));
  if (modes.size === 1) return [...modes][0] ?? fallback;
  return fallback;
}

function sortSignals(signals: Signal[]): Signal[] {
  return [...signals].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  );
}

function mergeSignal(signals: Signal[], incoming: Signal): Signal[] {
  const index = signals.findIndex((signal) => signal.id === incoming.id);
  if (index === -1) return sortSignals([incoming, ...signals]);
  const next = [...signals];
  next[index] = incoming;
  return sortSignals(next);
}

function mergeQuote(feed: SignalFeed, quote: MarketQuote): SignalFeed {
  if (!feed.market) return feed;
  const index = feed.market.instruments.findIndex((row) => row.key === quote.key);
  const instruments = [...feed.market.instruments];
  if (index === -1) instruments.push(quote);
  else instruments[index] = quote;
  return {
    ...feed,
    market: {
      ...feed.market,
      generatedAt: new Date().toISOString(),
      instruments,
    },
  };
}

function isStreamEvent(value: MessageEvent<string>): boolean {
  return typeof value.data === "string" && value.data.length > 0;
}

export function useSignalFeed(
  market: MarketConfig,
  loader: SignalFeedLoader = loadSignalFeed,
): SignalFeedResult {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<SignalStreamStatus>("static");
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    setStreamUrl(null);
    setStreamStatus("static");

    loader(market, { signal: controller.signal })
      .then((feed) => {
        if (controller.signal.aborted) return;
        setState({ status: "ready", feed });
        setStreamUrl(feed.engine?.streamUrl ?? null);
        setStreamStatus(feed.engine?.streamUrl ? "connecting" : "static");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          error:
            error instanceof Error && error.message
              ? error.message
              : "The signal feed could not be loaded.",
        });
      });

    return () => controller.abort();
  }, [attempt, loader, market]);

  useEffect(() => {
    if (!streamUrl || typeof EventSource === "undefined") {
      setStreamStatus((current) => (current === "connecting" ? "offline" : current));
      return;
    }

    const source = new EventSource(streamUrl);
    setStreamStatus("connecting");

    const touch = () => setLastEventAt(new Date().toISOString());

    const onSignal = (event: MessageEvent<string>) => {
      if (!isStreamEvent(event)) return;
      try {
        const parsed = parseEngineSignalEvent(JSON.parse(event.data));
        if (!parsed.ok) return;
        const incoming = parsed.signal;
        if (incoming.market !== market.key) return;
        touch();
        setState((previous) => {
          if (previous.status !== "ready") return previous;
          const signals = mergeSignal(previous.feed.signals, incoming);
          return {
            status: "ready",
            feed: {
              ...previous.feed,
              signals,
              mode: streamMode(signals, previous.feed.mode),
              loadedAt: new Date().toISOString(),
            },
          };
        });
      } catch {
        // A malformed event is ignored; the next snapshot reload recovers.
      }
    };

    const onQuote = (event: MessageEvent<string>) => {
      if (!isStreamEvent(event)) return;
      try {
        const quote = parseMarketQuote(JSON.parse(event.data));
        if (!quote || quote.market !== market.key) return;
        touch();
        setState((previous) => {
          if (previous.status !== "ready") return previous;
          return { status: "ready", feed: mergeQuote(previous.feed, quote) };
        });
      } catch {
        // Ignore malformed quotes.
      }
    };

    const onStatus = (event: MessageEvent<string>) => {
      if (!isStreamEvent(event)) return;
      try {
        const status = parseEngineStatus(JSON.parse(event.data));
        if (!status) return;
        touch();
        setState((previous) => {
          if (previous.status !== "ready" || !previous.feed.engine) return previous;
          return {
            status: "ready",
            feed: {
              ...previous.feed,
              engine: {
                ...previous.feed.engine,
                feedMode: status.feedMode,
                feedLabel: status.feedLabel,
                status,
              },
            },
          };
        });
      } catch {
        // Ignore malformed status events.
      }
    };

    const onGap = () => {
      // The replay buffer could not cover the gap. Refetch the snapshot rather
      // than guessing which signals changed.
      setAttempt((value) => value + 1);
    };

    source.onopen = () => {
      setStreamStatus("live");
      touch();
    };
    source.onerror = () => {
      setStreamStatus("reconnecting");
    };
    source.addEventListener("signal.created", onSignal as EventListener);
    source.addEventListener("signal.updated", onSignal as EventListener);
    source.addEventListener("market.quote", onQuote as EventListener);
    source.addEventListener("engine.status", onStatus as EventListener);
    source.addEventListener("stream.gap", onGap as EventListener);

    return () => {
      source.removeEventListener("signal.created", onSignal as EventListener);
      source.removeEventListener("signal.updated", onSignal as EventListener);
      source.removeEventListener("market.quote", onQuote as EventListener);
      source.removeEventListener("engine.status", onStatus as EventListener);
      source.removeEventListener("stream.gap", onGap as EventListener);
      source.close();
    };
  }, [market.key, streamUrl]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  return {
    status: state.status,
    feed: state.status === "ready" ? state.feed : null,
    error: state.status === "error" ? state.error : null,
    reload,
    streamStatus,
    lastEventAt,
  };
}
