import { useCallback, useEffect, useState } from "react";
import type { MarketKey, Signal } from "../data/types";
import {
  loadExtensionsFeed,
  type ExtensionFeed,
  type ExtensionFeedLoader,
} from "./extensionsFeed";
import { parseEngineSignalEvent, parseEngineStatus } from "./engine";
import type { SignalStreamStatus } from "./useSignalFeed";

export interface ExtensionFeedResult {
  status: "loading" | "ready" | "error";
  feed: ExtensionFeed | null;
  error: string | null;
  reload: () => void;
  streamStatus: SignalStreamStatus;
  lastEventAt: string | null;
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; feed: ExtensionFeed }
  | { status: "error"; error: string };

function sortSignals(signals: Signal[]): Signal[] {
  return [...signals].sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  );
}

function upsertSignal(feed: ExtensionFeed, incoming: Signal): ExtensionFeed {
  const existing = feed.signals.findIndex((signal) => signal.id === incoming.id);
  const signals = [...feed.signals];
  if (existing === -1) signals.push(incoming);
  else signals[existing] = incoming;
  const sorted = sortSignals(signals);
  const marketSignals = sorted.filter((signal) => signal.market === incoming.market);
  return {
    ...feed,
    signals: sorted,
    byMarket: {
      ...feed.byMarket,
      [incoming.market]: marketSignals,
    },
    loadedAt: new Date().toISOString(),
  };
}

function isStreamEvent(value: MessageEvent<string>): boolean {
  return typeof value.data === "string" && value.data.length > 0;
}

export function useExtensionFeed(
  loader: ExtensionFeedLoader = loadExtensionsFeed,
): ExtensionFeedResult {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] =
    useState<SignalStreamStatus>("static");
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    setStreamUrl(null);
    setStreamStatus("static");

    loader({ signal: controller.signal })
      .then((feed) => {
        if (controller.signal.aborted) return;
        setState({ status: "ready", feed });
        setStreamUrl(feed.streamUrl);
        setStreamStatus(feed.streamUrl ? "connecting" : "static");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          error:
            error instanceof Error && error.message
              ? error.message
              : "The live signal feed could not be loaded.",
        });
      });

    return () => controller.abort();
  }, [attempt, loader]);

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
        touch();
        setState((previous) => {
          if (previous.status !== "ready") return previous;
          return {
            status: "ready",
            feed: upsertSignal(previous.feed, parsed.signal),
          };
        });
      } catch {
        // Malformed events are ignored; the next snapshot reload recovers.
      }
    };

    const onStatus = (event: MessageEvent<string>) => {
      if (!isStreamEvent(event)) return;
      try {
        const status = parseEngineStatus(JSON.parse(event.data));
        if (!status) return;
        touch();
        setState((previous) => {
          if (previous.status !== "ready") return previous;
          return {
            status: "ready",
            feed: {
              ...previous.feed,
              mode: status.feedMode,
              feedLabel: status.feedLabel,
              status,
            },
          };
        });
      } catch {
        // Ignore malformed status events.
      }
    };

    const onGap = () => setAttempt((value) => value + 1);

    source.onopen = () => {
      setStreamStatus("live");
      touch();
    };
    source.onerror = () => {
      setStreamStatus("reconnecting");
    };
    source.addEventListener("signal.created", onSignal as EventListener);
    source.addEventListener("signal.updated", onSignal as EventListener);
    source.addEventListener("engine.status", onStatus as EventListener);
    source.addEventListener("stream.gap", onGap as EventListener);

    return () => {
      source.removeEventListener("signal.created", onSignal as EventListener);
      source.removeEventListener("signal.updated", onSignal as EventListener);
      source.removeEventListener("engine.status", onStatus as EventListener);
      source.removeEventListener("stream.gap", onGap as EventListener);
      source.close();
    };
  }, [streamUrl]);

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

export function activeKeys(byMarket: Record<MarketKey, Signal[]>): MarketKey[] {
  return (Object.keys(byMarket) as MarketKey[]).filter(
    (key) => byMarket[key].length > 0,
  );
}
