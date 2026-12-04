import { useCallback, useEffect, useState } from "react";
import type { MarketConfig } from "../data/types";
import { loadSignalFeed, type SignalFeed, type SignalFeedLoader } from "./feed";

export interface SignalFeedResult {
  status: "loading" | "ready" | "error";
  feed: SignalFeed | null;
  error: string | null;
  reload: () => void;
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; feed: SignalFeed }
  | { status: "error"; error: string };

export function useSignalFeed(
  market: MarketConfig,
  loader: SignalFeedLoader = loadSignalFeed,
): SignalFeedResult {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });

    loader(market, { signal: controller.signal })
      .then((feed) => {
        if (!controller.signal.aborted) setState({ status: "ready", feed });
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

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  return {
    status: state.status,
    feed: state.status === "ready" ? state.feed : null,
    error: state.status === "error" ? state.error : null,
    reload,
  };
}
