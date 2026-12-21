import {
  SearchCompletion,
  SearchTrackerEventStatus,
  type SearchStreamEvent,
  type SearchStreamFailure,
  type SearchStreamTracker,
  type IndexerStat,
} from "@chill-institute/contracts/chill/v4/api_pb";

import { searchResultKey } from "./search";
import { trackerIdKey, type TrackerLiveStatus, type TrackerOutcome } from "./trackers";
import type { SearchResult } from "./types";

export type SearchStreamPhase =
  | "idle"
  | "streaming"
  | "preview"
  | "revealed"
  | "complete"
  | "failed"
  | "canceled";

export type SearchStreamFailureInfo = {
  code: string;
  message: string;
  retryable: boolean;
};

export type SearchStreamState = {
  phase: SearchStreamPhase;
  streamId: string | null;
  query: string;
  lastSequence: bigint;
  selectedTrackerIds: string[];
  trackers: TrackerOutcome[];
  results: SearchResult[];
  receivedTrackerEvent: boolean;
  frozenCount: number | null;
  completion: SearchCompletion | null;
  totalResults: bigint | null;
  error: SearchStreamFailureInfo | null;
};

export type SearchStreamAction =
  | { type: "start"; query: string; streamId: string }
  | { type: "event"; streamId: string; event: SearchStreamEvent }
  | { type: "reveal" }
  | { type: "cancel"; streamId: string }
  | { type: "fail"; streamId: string; failure: SearchStreamFailureInfo };

export type SearchStreamView = {
  phase: SearchStreamPhase;
  results: SearchResult[];
  allResults: readonly SearchResult[];
  hiddenCount: number;
  trackers: TrackerOutcome[];
  totalCount: number;
  pendingCount: number;
  nonEmptyResolvedCount: number;
  failedCount: number;
  hasPending: boolean;
  complete: boolean;
  error: SearchStreamFailureInfo | null;
  firstError: null;
  canReveal: boolean;
  fallbackToClassic: boolean;
};

export function initialSearchStreamState(): SearchStreamState {
  return {
    phase: "idle",
    streamId: null,
    query: "",
    lastSequence: 0n,
    selectedTrackerIds: [],
    trackers: [],
    results: [],
    receivedTrackerEvent: false,
    frozenCount: null,
    completion: null,
    totalResults: null,
    error: null,
  };
}

export function isSearchStreamTerminalPhase(phase: SearchStreamPhase) {
  return phase === "complete" || phase === "failed" || phase === "canceled";
}

const isTerminalPhase = isSearchStreamTerminalPhase;

function trackerStatusFromEvent(status: SearchTrackerEventStatus): TrackerLiveStatus | undefined {
  switch (status) {
    case SearchTrackerEventStatus.PENDING:
      return "pending";
    case SearchTrackerEventStatus.STARTED:
      return "searching";
    case SearchTrackerEventStatus.SUCCEEDED:
      return "succeeded";
    case SearchTrackerEventStatus.EMPTY:
      return "empty";
    case SearchTrackerEventStatus.LATE:
      return "late";
    case SearchTrackerEventStatus.FAILED:
      return "error";
    case SearchTrackerEventStatus.CANCELED:
      return "canceled";
    case SearchTrackerEventStatus.SKIPPED:
      return "skipped";
    case SearchTrackerEventStatus.UNSPECIFIED:
      return undefined;
  }
}

function newTracker(id: string): TrackerOutcome {
  return {
    id,
    failed: false,
    count: 0,
    pending: true,
    late: false,
    status: "searching",
  };
}

function appendUniqueResults(existing: SearchResult[], incoming: readonly SearchResult[]) {
  if (incoming.length === 0) return { results: existing, added: 0 };
  const seen = new Set(existing.map(searchResultKey));
  const results = [...existing];
  let added = 0;
  for (const result of incoming) {
    const key = searchResultKey(result);
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(result);
    added += 1;
  }
  return added > 0 ? { results, added } : { results: existing, added: 0 };
}

function uniqueIncomingCount(incoming: readonly SearchResult[]) {
  return new Set(incoming.map(searchResultKey)).size;
}

function elapsedFromTrackerEvent(event: SearchStreamTracker) {
  const elapsed = event.elapsedMs ?? event.stat?.elapsedMs;
  return elapsed !== undefined && elapsed > 0 ? elapsed : undefined;
}

function resolveTrackerStatus(
  previous: TrackerLiveStatus | undefined,
  incoming: TrackerLiveStatus | undefined,
): TrackerLiveStatus | undefined {
  if (incoming === undefined) return previous;
  if (previous === "succeeded") return incoming === "error" ? "error" : "succeeded";
  if (previous === "error" && incoming !== "succeeded") return "error";
  if (
    (incoming === "pending" || incoming === "searching") &&
    previous !== undefined &&
    previous !== "pending" &&
    previous !== "searching"
  ) {
    return previous;
  }
  return incoming;
}

function applyTrackerEvent(tracker: TrackerOutcome, event: SearchStreamTracker): TrackerOutcome {
  const incomingStatus = trackerStatusFromEvent(event.status);
  const elapsedMs = elapsedFromTrackerEvent(event);
  const incomingResults = event.status === SearchTrackerEventStatus.LATE ? [] : event.results;
  const incomingCount = uniqueIncomingCount(incomingResults);
  const count =
    event.status === SearchTrackerEventStatus.LATE ? tracker.count : tracker.count + incomingCount;
  const status = resolveTrackerStatus(tracker.status, incomingStatus);
  return {
    ...tracker,
    status,
    failed: status === "error",
    count,
    pending: status === "pending" || status === "searching",
    late: status === "late",
    ...(elapsedMs !== undefined ? { elapsedMs } : {}),
  };
}

function settleOpenTrackers(trackers: TrackerOutcome[]): TrackerOutcome[] {
  let changed = false;
  const next = trackers.map((tracker) => {
    const open = tracker.status === "pending" || tracker.status === "searching";
    if (!open) return tracker;
    changed = true;
    return {
      ...tracker,
      status: "canceled" as const,
      pending: false,
      late: false,
      failed: false,
    };
  });
  return changed ? next : trackers;
}

function applyIndexerStats(trackers: TrackerOutcome[], stats: readonly IndexerStat[]) {
  if (stats.length === 0) return trackers;
  let changed = false;
  const next = trackers.map((tracker) => {
    const key = trackerIdKey(tracker.id);
    const stat = stats.find((item) => trackerIdKey(item.id) === key);
    if (!stat) return tracker;
    const elapsedMs = stat.elapsedMs > 0 ? stat.elapsedMs : tracker.elapsedMs;
    const failed =
      tracker.status === "canceled" || tracker.status === "skipped" || tracker.status === "late"
        ? tracker.failed
        : tracker.failed || stat.error.trim() !== "";
    if (elapsedMs === tracker.elapsedMs && failed === tracker.failed) {
      return tracker;
    }
    changed = true;
    return {
      ...tracker,
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
      failed,
    };
  });
  return changed ? next : trackers;
}

function failureFromEvent(failure: SearchStreamFailure | undefined): SearchStreamFailureInfo {
  return {
    code: failure?.code || "internal",
    message: failure?.message || "Search failed.",
    retryable: failure?.retryable ?? false,
  };
}

function failState(
  state: SearchStreamState,
  failure: SearchStreamFailureInfo,
  extra: Partial<Pick<SearchStreamState, "completion" | "totalResults">> = {},
): SearchStreamState {
  return {
    ...state,
    phase: "failed",
    trackers: settleOpenTrackers(state.trackers),
    error: failure,
    ...extra,
  };
}

function applySequenceFailure(state: SearchStreamState): SearchStreamState {
  return failState(
    { ...state, trackers: settleOpenTrackers(state.trackers) },
    {
      code: "sequence",
      message: "Search stream arrived out of order.",
      retryable: false,
    },
  );
}

function applyTrackerEventToState(
  state: SearchStreamState,
  event: SearchStreamTracker,
): SearchStreamState {
  const incoming = event.status === SearchTrackerEventStatus.LATE ? [] : event.results;
  const { results } = appendUniqueResults(state.results, incoming);
  const trackerKey = trackerIdKey(event.trackerId);
  const existingIndex = state.trackers.findIndex((item) => trackerIdKey(item.id) === trackerKey);
  const existing = existingIndex >= 0 ? state.trackers[existingIndex] : newTracker(event.trackerId);
  const updated = applyTrackerEvent(existing, event);
  const trackers =
    existingIndex >= 0
      ? state.trackers.map((item, index) => (index === existingIndex ? updated : item))
      : [...state.trackers, updated];
  return {
    ...state,
    results,
    trackers,
    receivedTrackerEvent: true,
  };
}

function applyPreviewReady(state: SearchStreamState): SearchStreamState {
  if (state.frozenCount !== null || state.results.length === 0) return state;
  return {
    ...state,
    phase: state.phase === "streaming" ? "preview" : state.phase,
    frozenCount: state.results.length,
  };
}

function applyEvent(state: SearchStreamState, event: SearchStreamEvent): SearchStreamState {
  if (isTerminalPhase(state.phase)) return state;
  const expected = state.lastSequence + 1n;
  if (event.sequence !== expected) return applySequenceFailure(state);
  const withSequence = { ...state, lastSequence: event.sequence };
  switch (event.event.case) {
    case "started": {
      const existing = new Map(
        withSequence.trackers.map((tracker) => [trackerIdKey(tracker.id), tracker]),
      );
      const trackers = event.event.value.trackerIds.map(
        (id) => existing.get(trackerIdKey(id)) ?? newTracker(id),
      );
      return {
        ...withSequence,
        selectedTrackerIds: [...event.event.value.trackerIds],
        trackers,
      };
    }
    case "tracker":
      return applyTrackerEventToState(withSequence, event.event.value);
    case "previewReady":
      return applyPreviewReady(withSequence);
    case "done": {
      const done = event.event.value;
      return {
        ...withSequence,
        phase: "complete",
        completion: done.completion,
        totalResults: done.totalResults,
        trackers: applyIndexerStats(settleOpenTrackers(withSequence.trackers), done.indexerStats),
      };
    }
    case "error": {
      const errorEvent = event.event.value;
      return failState(
        {
          ...withSequence,
          completion: errorEvent.completion,
          totalResults: errorEvent.totalResults,
          trackers: applyIndexerStats(withSequence.trackers, errorEvent.indexerStats),
        },
        failureFromEvent(errorEvent.failure),
        {
          completion: errorEvent.completion,
          totalResults: errorEvent.totalResults,
        },
      );
    }
    case undefined:
      return withSequence;
  }
}

export function reduceSearchStream(
  state: SearchStreamState,
  action: SearchStreamAction,
): SearchStreamState {
  switch (action.type) {
    case "start":
      return {
        ...initialSearchStreamState(),
        phase: "streaming",
        streamId: action.streamId,
        query: action.query,
      };
    case "event":
      if (state.streamId !== action.streamId) return state;
      return applyEvent(state, action.event);
    case "reveal": {
      if (state.frozenCount === null) return state;
      return {
        ...state,
        frozenCount: null,
        phase: state.phase === "preview" ? "revealed" : state.phase,
      };
    }
    case "cancel":
      if (state.streamId !== action.streamId || isTerminalPhase(state.phase)) return state;
      return {
        ...state,
        phase: "canceled",
        trackers: settleOpenTrackers(state.trackers),
      };
    case "fail":
      if (state.streamId !== action.streamId || isTerminalPhase(state.phase)) return state;
      return failState(state, action.failure);
  }
}

export function visibleSearchStreamResults(state: SearchStreamState): SearchResult[] {
  if (state.frozenCount === null || state.frozenCount >= state.results.length) {
    return state.results;
  }
  return state.results.slice(0, state.frozenCount);
}

export function hiddenSearchStreamResultCount(state: SearchStreamState) {
  if (state.frozenCount === null) return 0;
  return Math.max(0, state.results.length - state.frozenCount);
}

const nonFallbackFailureCodes = new Set([
  "invalid_argument",
  "unauthenticated",
  "permission_denied",
  "resource_exhausted",
]);

function searchStreamCanFallBackToClassic(
  state: Pick<
    SearchStreamState,
    "phase" | "lastSequence" | "receivedTrackerEvent" | "results" | "error"
  >,
) {
  return (
    state.phase === "failed" &&
    state.lastSequence === 0n &&
    !state.receivedTrackerEvent &&
    state.results.length === 0 &&
    state.error !== null &&
    !nonFallbackFailureCodes.has(state.error.code)
  );
}

export function selectSearchStreamView(
  state: SearchStreamState,
  fallbackTotalCount = 0,
): SearchStreamView {
  const results = visibleSearchStreamResults(state);
  const hiddenCount = hiddenSearchStreamResultCount(state);
  const failedTrackers = state.trackers.filter((tracker) => tracker.failed).length;
  const failedCount = state.phase === "failed" ? Math.max(1, failedTrackers) : failedTrackers;
  const pendingCount = state.trackers.filter((tracker) => tracker.pending).length;
  const nonEmptyResolvedCount = state.trackers.filter(
    (tracker) => tracker.status === "succeeded" && tracker.count > 0,
  ).length;
  const hasPending = state.phase === "idle" || state.phase === "streaming";
  return {
    phase: state.phase,
    results,
    allResults: state.results,
    hiddenCount,
    trackers: state.trackers,
    totalCount: state.selectedTrackerIds.length || fallbackTotalCount,
    pendingCount,
    nonEmptyResolvedCount,
    failedCount,
    hasPending,
    complete: isTerminalPhase(state.phase),
    error: state.error,
    firstError: null,
    canReveal: hiddenCount > 0,
    fallbackToClassic: searchStreamCanFallBackToClassic(state),
  };
}
