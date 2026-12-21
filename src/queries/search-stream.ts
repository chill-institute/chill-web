import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Code, ConnectError } from "@connectrpc/connect";
import { useQueryClient } from "@tanstack/react-query";
import type { SearchStreamEvent } from "@chill-institute/contracts/chill/v4/api_pb";

import { useApi } from "@/auth/api-context";
import { useAuth } from "@/auth/auth";
import { localizeError } from "@/auth/errors";
import type { SearchMode } from "@/lib/search-mode";
import {
  initialSearchStreamState,
  isSearchStreamTerminalPhase,
  reduceSearchStream,
  selectSearchStreamView,
  type SearchStreamAction,
  type SearchStreamFailureInfo,
  type SearchStreamState,
} from "@/lib/search-stream";
import type { UserIndexer } from "@/lib/types";
import { cacheLastSearchTrackers } from "@/queries/search";

export type SearchStreamClient = {
  searchStream: (query: string, signal?: AbortSignal) => AsyncIterable<SearchStreamEvent>;
};

export type SearchStreamSession = {
  getState: () => SearchStreamState;
  start: (input: { query: string; mode: SearchMode; client: SearchStreamClient }) => Promise<void>;
  abort: () => void;
  reveal: () => void;
  subscribe: (listener: () => void) => () => void;
};

const incompleteFailure: SearchStreamFailureInfo = {
  code: "incomplete",
  message: "Search ended before completing.",
  retryable: true,
};

function failureCodeFromError(error: ConnectError) {
  switch (error.code) {
    case Code.InvalidArgument:
      return "invalid_argument";
    case Code.Unauthenticated:
      return "unauthenticated";
    case Code.PermissionDenied:
      return "permission_denied";
    case Code.ResourceExhausted:
      return "resource_exhausted";
    default:
      return "transport";
  }
}

function failureFromError(error: unknown): SearchStreamFailureInfo {
  if (error instanceof ConnectError) {
    const retryable =
      error.code !== Code.InvalidArgument &&
      error.code !== Code.Unauthenticated &&
      error.code !== Code.PermissionDenied;
    return {
      code: failureCodeFromError(error),
      message: localizeError(error).message,
      retryable,
    };
  }
  return {
    code: "transport",
    message: localizeError(error).message,
    retryable: true,
  };
}

export function createSearchStreamSession(): SearchStreamSession {
  let state = initialSearchStreamState();
  let counter = 0;
  let active: { streamId: string; controller: AbortController } | null = null;
  const listeners = new Set<() => void>();

  function emit() {
    for (const listener of listeners) listener();
  }

  function apply(action: SearchStreamAction) {
    const next = reduceSearchStream(state, action);
    if (next === state) return;
    state = next;
    emit();
  }

  function abort() {
    const current = active;
    if (!current) return;
    active = null;
    current.controller.abort();
    apply({ type: "cancel", streamId: current.streamId });
  }

  function start({
    query,
    mode,
    client,
  }: {
    query: string;
    mode: SearchMode;
    client: SearchStreamClient;
  }): Promise<void> {
    if (mode !== "redesign") {
      abort();
      return Promise.resolve();
    }
    abort();
    const streamId = String(++counter);
    const controller = new AbortController();
    active = { streamId, controller };
    apply({ type: "start", query, streamId });
    const run = async () => {
      try {
        for await (const event of client.searchStream(query, controller.signal)) {
          if (controller.signal.aborted || active?.streamId !== streamId) return;
          apply({ type: "event", streamId, event });
          if (isSearchStreamTerminalPhase(state.phase)) return;
        }
        if (controller.signal.aborted || active?.streamId !== streamId) return;
        if (!isSearchStreamTerminalPhase(state.phase)) {
          apply({ type: "fail", streamId, failure: incompleteFailure });
        }
      } catch (error) {
        if (controller.signal.aborted || active?.streamId !== streamId) return;
        apply({ type: "fail", streamId, failure: failureFromError(error) });
      } finally {
        if (active?.streamId === streamId) active = null;
      }
    };
    return run();
  }

  return {
    getState: () => state,
    start,
    abort,
    reveal: () => apply({ type: "reveal" }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useSearchStream({
  query,
  enabledIndexers,
  generation,
  mode,
  enabled,
}: {
  query: string;
  enabledIndexers: readonly UserIndexer[];
  generation: number;
  mode: SearchMode;
  enabled: boolean;
}) {
  const api = useApi();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const [session] = useState(createSearchStreamSession);
  const client = useMemo<SearchStreamClient>(
    () => ({
      searchStream: (searchQuery, signal) => api.searchStream(searchQuery, undefined, signal),
    }),
    [api],
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const sourceKey = JSON.stringify([
    generation,
    enabledIndexers.map((indexer) => indexer.id).sort(),
  ]);
  const active =
    mode === "redesign" &&
    enabled &&
    auth.isAuthenticated &&
    query.length > 0 &&
    enabledIndexers.length > 0 &&
    state.query === query;

  useLayoutEffect(() => {
    if (
      mode !== "redesign" ||
      !enabled ||
      !auth.isAuthenticated ||
      query.length === 0 ||
      enabledIndexers.length === 0
    ) {
      session.abort();
      return;
    }
    void session.start({ query, mode, client });
    return () => {
      session.abort();
    };
  }, [
    auth.isAuthenticated,
    client,
    enabled,
    enabledIndexers.length,
    mode,
    query,
    session,
    sourceKey,
  ]);

  useLayoutEffect(() => {
    if (!active) return;
    if (state.phase !== "complete" && state.phase !== "failed") return;
    if (state.selectedTrackerIds.length === 0) return;
    cacheLastSearchTrackers(queryClient, state.trackers);
  }, [active, queryClient, state.phase, state.selectedTrackerIds.length, state.trackers]);

  const view = selectSearchStreamView(
    active ? state : initialSearchStreamState(),
    enabledIndexers.length,
  );
  return {
    ...view,
    reveal: session.reveal,
  };
}
