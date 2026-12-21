import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vite-plus/test";
import {
  IndexerStatSchema,
  SearchCompletion,
  SearchResultSchema,
  SearchStreamDoneSchema,
  SearchStreamErrorSchema,
  SearchStreamEventSchema,
  SearchStreamFailureSchema,
  SearchStreamPreviewReadySchema,
  SearchStreamStartedSchema,
  SearchStreamTrackerSchema,
  SearchTrackerEventStatus,
  type SearchStreamEvent,
} from "@chill-institute/contracts/chill/v4/api_pb";

import {
  hiddenSearchStreamResultCount,
  initialSearchStreamState,
  reduceSearchStream,
  selectSearchStreamView,
  visibleSearchStreamResults,
  type SearchStreamState,
} from "./search-stream";
import { trackerLiveStatus } from "./trackers";

const streamId = "stream-1";

function result(id: string, link = `https://example.test/${id}`) {
  return create(SearchResultSchema, {
    id,
    title: `Release ${id}`,
    indexer: "yts",
    source: "YTS",
    link,
    peers: 10n,
    seeders: 5n,
    size: 100n,
    uploadedAt: "2025-01-01T00:00:00Z",
  });
}

function started(sequence: number, trackerIds: string[]) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "started",
      value: create(SearchStreamStartedSchema, { query: "dune", trackerIds }),
    },
  });
}

function tracker(
  sequence: number,
  trackerId: string,
  status: SearchTrackerEventStatus,
  options: {
    results?: ReturnType<typeof result>[];
    elapsedMs?: number;
    errorMessage?: string;
    stat?: ReturnType<typeof indexerStat>;
  } = {},
) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "tracker",
      value: create(SearchStreamTrackerSchema, {
        trackerId,
        status,
        results: options.results ?? [],
        elapsedMs: options.elapsedMs,
        errorMessage: options.errorMessage ?? "",
        stat: options.stat,
      }),
    },
  });
}

function previewReady(sequence: number) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "previewReady",
      value: create(SearchStreamPreviewReadySchema, {
        selectedTrackers: 3,
        nonemptyTrackers: 2,
        quorum: 2,
      }),
    },
  });
}

function done(
  sequence: number,
  totalResults: bigint,
  indexerStats: ReturnType<typeof indexerStat>[] = [],
) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "done",
      value: create(SearchStreamDoneSchema, {
        completion: SearchCompletion.FINAL,
        totalResults,
        indexerStats,
      }),
    },
  });
}

function indexerStat(id: string, resultCount: number, elapsedMs = 0, error = "") {
  return create(IndexerStatSchema, { id, name: id, resultCount, elapsedMs, error });
}

function failure(sequence: number, options: { retryable?: boolean; message?: string } = {}) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "error",
      value: create(SearchStreamErrorSchema, {
        failure: create(SearchStreamFailureSchema, {
          code: "internal",
          message: options.message ?? "Search failed.",
          retryable: options.retryable ?? true,
        }),
        completion: SearchCompletion.PARTIAL,
        totalResults: 2n,
      }),
    },
  });
}

function start(query = "dune", id = streamId) {
  return reduceSearchStream(initialSearchStreamState(), { type: "start", streamId: id, query });
}

function apply(state: SearchStreamState, events: SearchStreamEvent[], id = streamId) {
  return events.reduce(
    (current, event) => reduceSearchStream(current, { type: "event", streamId: id, event }),
    state,
  );
}

function trackerById(state: SearchStreamState, id: string) {
  const found = state.trackers.find((item) => item.id === id);
  if (!found) throw new Error(`Missing tracker ${id}`);
  return found;
}

describe("search stream state machine", () => {
  it("streams tracker events, freezes the preview, reveals with update, and finishes on done", () => {
    let state = apply(start(), [
      started(1, ["yts", "rarbg", "slow"]),
      tracker(2, "yts", SearchTrackerEventStatus.STARTED),
      tracker(3, "yts", SearchTrackerEventStatus.SUCCEEDED, {
        results: [result("a")],
        elapsedMs: 420,
      }),
      tracker(4, "rarbg", SearchTrackerEventStatus.SUCCEEDED, {
        results: [result("b")],
        elapsedMs: 210,
      }),
    ]);

    expect(selectSearchStreamView(state).results.map((item) => item.id)).toEqual(["a", "b"]);
    expect(selectSearchStreamView(state).hasPending).toBe(true);
    expect(trackerById(state, "yts")).toMatchObject({
      status: "succeeded",
      count: 1,
      elapsedMs: 420,
      failed: false,
      pending: false,
    });
    expect(trackerLiveStatus(trackerById(state, "yts"))).toBe("done · 1 result · 420ms");
    expect(trackerById(state, "slow")).toMatchObject({ status: "searching", pending: true });

    state = apply(state, [previewReady(5)]);
    const frozen = selectSearchStreamView(state);
    expect(frozen.phase).toBe("preview");
    expect(frozen.hasPending).toBe(false);
    expect(frozen.results.map((item) => item.id)).toEqual(["a", "b"]);
    expect(frozen.hiddenCount).toBe(0);
    expect(state.frozenCount).toBe(2);

    state = apply(state, [
      tracker(6, "slow", SearchTrackerEventStatus.SUCCEEDED, {
        results: [result("c")],
        elapsedMs: 50,
      }),
    ]);
    const accumulated = selectSearchStreamView(state);
    expect(state.results.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(accumulated.results.map((item) => item.id)).toEqual(["a", "b"]);
    expect(accumulated.hiddenCount).toBe(1);
    expect(accumulated.canReveal).toBe(true);
    expect(visibleSearchStreamResults(state).map((item) => item.id)).toEqual(["a", "b"]);
    expect(hiddenSearchStreamResultCount(state)).toBe(1);

    state = reduceSearchStream(state, { type: "reveal" });
    const revealed = selectSearchStreamView(state);
    expect(revealed.phase).toBe("revealed");
    expect(revealed.results.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(revealed.hiddenCount).toBe(0);

    state = apply(state, [done(7, 3n)]);
    const complete = selectSearchStreamView(state);
    expect(complete.phase).toBe("complete");
    expect(complete.complete).toBe(true);
    expect(complete.error).toBeNull();
    expect(complete.hasPending).toBe(false);
    expect(complete.results.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(state.completion).toBe(SearchCompletion.FINAL);
    expect(state.totalResults).toBe(3n);
    expect(apply(state, [previewReady(8)])).toBe(state);
  });

  it("keeps the frozen preview after done until update reveals accumulated results", () => {
    let state = apply(start(), [
      started(1, ["yts", "rarbg", "slow"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
      tracker(3, "rarbg", SearchTrackerEventStatus.SUCCEEDED, { results: [result("b")] }),
      previewReady(4),
      tracker(5, "slow", SearchTrackerEventStatus.SUCCEEDED, { results: [result("c")] }),
      done(6, 3n),
    ]);

    let view = selectSearchStreamView(state);
    expect(view.phase).toBe("complete");
    expect(view.results.map((item) => item.id)).toEqual(["a", "b"]);
    expect(view.hiddenCount).toBe(1);

    state = reduceSearchStream(state, { type: "reveal" });
    view = selectSearchStreamView(state);
    expect(view.phase).toBe("complete");
    expect(view.results.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(view.hiddenCount).toBe(0);
  });

  it("deduplicates results by id and link while keeping distinct indexer links", () => {
    const state = apply(start(), [
      started(1, ["yts", "rarbg"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, {
        results: [
          result("rel-1", "https://tpb.example/dl/1"),
          result("rel-1", "https://tgx.example/dl/1"),
        ],
      }),
      tracker(3, "rarbg", SearchTrackerEventStatus.SUCCEEDED, {
        results: [result("rel-1", "https://tpb.example/dl/1")],
      }),
    ]);

    expect(state.results).toHaveLength(2);
    expect(state.results.map((item) => item.link)).toEqual([
      "https://tpb.example/dl/1",
      "https://tgx.example/dl/1",
    ]);
    expect(selectSearchStreamView(state).results).toHaveLength(2);
  });

  it("aggregates multi-query tracker events monotonically per tracker", () => {
    let state = apply(start(), [
      started(1, ["yts"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, {
        results: [result("a")],
        elapsedMs: 100,
      }),
      tracker(3, "yts", SearchTrackerEventStatus.EMPTY),
    ]);

    expect(trackerById(state, "yts")).toMatchObject({
      status: "succeeded",
      count: 1,
      failed: false,
      pending: false,
    });
    expect(trackerLiveStatus(trackerById(state, "yts"))).toBe("done · 1 result · 100ms");

    state = apply(state, [
      tracker(4, "yts", SearchTrackerEventStatus.SUCCEEDED, {
        results: [result("b")],
        elapsedMs: 200,
      }),
      tracker(5, "yts", SearchTrackerEventStatus.EMPTY),
      tracker(6, "yts", SearchTrackerEventStatus.SKIPPED),
    ]);

    expect(trackerById(state, "yts")).toMatchObject({
      status: "succeeded",
      count: 2,
      elapsedMs: 200,
    });
    expect(state.results.map((item) => item.id)).toEqual(["a", "b"]);
    expect(trackerLiveStatus(trackerById(state, "yts"))).toBe("done · 2 results · 200ms");
  });

  it("keeps server-empty trackers empty with the delivered count instead of raw stats", () => {
    const state = apply(start(), [
      started(1, ["yts"]),
      tracker(2, "yts", SearchTrackerEventStatus.EMPTY, {
        stat: indexerStat("yts", 10, 120),
      }),
    ]);

    expect(trackerById(state, "yts")).toMatchObject({
      status: "empty",
      count: 0,
      elapsedMs: 120,
      failed: false,
      pending: false,
    });
    expect(trackerLiveStatus(trackerById(state, "yts"))).toBe("done · no matches · 120ms");
  });

  it("ignores raw indexer stats counts on done for empty trackers", () => {
    const state = apply(start(), [
      started(1, ["yts", "rarbg"]),
      tracker(2, "yts", SearchTrackerEventStatus.EMPTY),
      done(3, 0n, [indexerStat("yts", 2, 500), indexerStat("rarbg", 0, 100)]),
    ]);

    expect(trackerById(state, "yts")).toMatchObject({
      status: "empty",
      count: 0,
      elapsedMs: 500,
      pending: false,
    });
    expect(trackerLiveStatus(trackerById(state, "yts"))).toBe("done · no matches · 500ms");
    expect(trackerById(state, "rarbg")).toMatchObject({
      status: "canceled",
      count: 0,
    });
  });

  it("keeps delivered tracker counts when done stats report raw pre-shaping totals", () => {
    const state = apply(start(), [
      started(1, ["yts"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, {
        results: [result("a")],
        elapsedMs: 100,
      }),
      done(3, 1n, [indexerStat("yts", 10, 500)]),
    ]);

    expect(trackerById(state, "yts")).toMatchObject({
      status: "succeeded",
      count: 1,
      elapsedMs: 500,
      pending: false,
    });
    expect(trackerLiveStatus(trackerById(state, "yts"))).toBe("done · 1 result · 500ms");
  });

  it("ignores preview_ready before any results arrive", () => {
    let state = apply(start(), [started(1, ["yts"]), previewReady(2)]);
    expect(state.phase).toBe("streaming");
    expect(state.frozenCount).toBeNull();
    expect(selectSearchStreamView(state).hiddenCount).toBe(0);

    state = apply(state, [
      tracker(3, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
    ]);
    expect(selectSearchStreamView(state).results.map((item) => item.id)).toEqual(["a"]);

    state = apply(state, [previewReady(4)]);
    expect(state.phase).toBe("preview");
    expect(state.frozenCount).toBe(1);
  });

  it("shows late status without adding late results or previewing", () => {
    const state = apply(start(), [
      started(1, ["yts", "slow"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
      tracker(3, "slow", SearchTrackerEventStatus.LATE, {
        results: [result("late-result")],
        elapsedMs: 5000,
      }),
    ]);

    expect(state.results.map((item) => item.id)).toEqual(["a"]);
    expect(state.phase).toBe("streaming");
    expect(state.frozenCount).toBeNull();
    expect(selectSearchStreamView(state).hiddenCount).toBe(0);
    const late = trackerById(state, "slow");
    expect(late).toMatchObject({ status: "late", pending: false, failed: false });
    expect(trackerLiveStatus(late)).toBe("late");
  });

  it("keeps late trackers non-failed when done stats report a timeout error", () => {
    const state = apply(start(), [
      started(1, ["slow"]),
      tracker(2, "slow", SearchTrackerEventStatus.LATE, { elapsedMs: 5000 }),
      done(3, 0n, [indexerStat("slow", 0, 5000, "request timed out")]),
    ]);

    const view = selectSearchStreamView(state);
    expect(trackerById(state, "slow")).toMatchObject({
      status: "late",
      count: 0,
      failed: false,
      pending: false,
    });
    expect(view.phase).toBe("complete");
    expect(view.failedCount).toBe(0);
    expect(view.results).toEqual([]);
  });

  it("keeps partial results and reports a terminal error without restarting", () => {
    const state = apply(start(), [
      started(1, ["yts", "rarbg", "slow"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
      tracker(3, "rarbg", SearchTrackerEventStatus.SUCCEEDED, { results: [result("b")] }),
      failure(4, { message: "Search failed halfway." }),
    ]);

    const view = selectSearchStreamView(state);
    expect(view.phase).toBe("failed");
    expect(view.fallbackToClassic).toBe(false);
    expect(view.error).toEqual({
      code: "internal",
      message: "Search failed halfway.",
      retryable: true,
    });
    expect(view.results.map((item) => item.id)).toEqual(["a", "b"]);
    expect(state.completion).toBe(SearchCompletion.PARTIAL);
    expect(state.totalResults).toBe(2n);
    expect(trackerById(state, "slow")).toMatchObject({ status: "canceled", pending: false });
    expect(apply(state, [done(5, 2n)])).toBe(state);
  });

  it("only falls back to classic before any stream event arrives", () => {
    const transportFailure = {
      type: "fail" as const,
      streamId,
      failure: { code: "transport", message: "Not implemented.", retryable: false },
    };
    const beforeStart = reduceSearchStream(start(), transportFailure);
    expect(selectSearchStreamView(beforeStart).fallbackToClassic).toBe(true);

    const afterStarted = reduceSearchStream(
      apply(start(), [started(1, ["yts", "rarbg"])]),
      transportFailure,
    );
    expect(afterStarted.phase).toBe("failed");
    expect(selectSearchStreamView(afterStarted).fallbackToClassic).toBe(false);
  });

  it.each([
    ["InvalidArgument", "invalid_argument"],
    ["Unauthenticated", "unauthenticated"],
    ["PermissionDenied", "permission_denied"],
    ["ResourceExhausted", "resource_exhausted"],
  ])("does not fall back to classic on %s before events", (_name, code) => {
    const state = reduceSearchStream(start(), {
      type: "fail",
      streamId,
      failure: { code, message: "Rejected.", retryable: false },
    });
    expect(state.phase).toBe("failed");
    expect(selectSearchStreamView(state).fallbackToClassic).toBe(false);
  });

  it.each([
    ["Unimplemented", "transport"],
    ["FailedPrecondition", "transport"],
  ])("falls back to classic on %s before events", (_name, code) => {
    const state = reduceSearchStream(start(), {
      type: "fail",
      streamId,
      failure: { code, message: "Fallback.", retryable: false },
    });
    expect(state.phase).toBe("failed");
    expect(selectSearchStreamView(state).fallbackToClassic).toBe(true);
  });

  it("does not fall back after tracker events arrive without results", () => {
    const state = reduceSearchStream(
      apply(start(), [
        started(1, ["yts", "rarbg"]),
        tracker(2, "yts", SearchTrackerEventStatus.EMPTY),
      ]),
      {
        type: "fail",
        streamId,
        failure: { code: "transport", message: "Connection lost.", retryable: true },
      },
    );

    expect(state.phase).toBe("failed");
    expect(state.results).toEqual([]);
    expect(selectSearchStreamView(state).fallbackToClassic).toBe(false);
  });

  it("keeps accumulated partial results behind the preview when a terminal error follows preview_ready", () => {
    let state = apply(start(), [
      started(1, ["yts", "rarbg", "slow"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
      tracker(3, "rarbg", SearchTrackerEventStatus.SUCCEEDED, { results: [result("b")] }),
      previewReady(4),
      tracker(5, "slow", SearchTrackerEventStatus.SUCCEEDED, { results: [result("c")] }),
      failure(6, { retryable: false, message: "Search failed after preview." }),
    ]);

    let view = selectSearchStreamView(state);
    expect(view.phase).toBe("failed");
    expect(view.results.map((item) => item.id)).toEqual(["a", "b"]);
    expect(view.hiddenCount).toBe(1);
    expect(state.results.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(view.error?.retryable).toBe(false);

    state = reduceSearchStream(state, { type: "reveal" });
    view = selectSearchStreamView(state);
    expect(view.results.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  it("fails clearly on duplicate or out-of-order sequences", () => {
    const duplicate = apply(start(), [
      started(1, ["yts"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
    ]);
    const afterDuplicate = apply(duplicate, [
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
    ]);

    expect(afterDuplicate.phase).toBe("failed");
    expect(afterDuplicate.error?.code).toBe("sequence");
    expect(afterDuplicate.results.map((item) => item.id)).toEqual(["a"]);
    expect(apply(afterDuplicate, [done(3, 1n)])).toBe(afterDuplicate);

    const outOfOrder = apply(start(), [
      started(1, ["yts"]),
      tracker(3, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
    ]);
    expect(outOfOrder.phase).toBe("failed");
    expect(outOfOrder.error?.code).toBe("sequence");
    expect(outOfOrder.results).toEqual([]);
  });

  it("tracks live statuses for every tracker event state", () => {
    let state = apply(start(), [
      started(1, ["a", "b", "c", "d", "e", "f", "g"]),
      tracker(2, "a", SearchTrackerEventStatus.STARTED),
      tracker(3, "b", SearchTrackerEventStatus.SUCCEEDED, {
        results: [result("x")],
        elapsedMs: 120,
      }),
      tracker(4, "c", SearchTrackerEventStatus.EMPTY, { elapsedMs: 80 }),
      tracker(5, "d", SearchTrackerEventStatus.FAILED, { errorMessage: "boom" }),
      tracker(6, "e", SearchTrackerEventStatus.CANCELED),
      tracker(7, "f", SearchTrackerEventStatus.SKIPPED),
    ]);

    expect(trackerLiveStatus(trackerById(state, "a"))).toBe("searching");
    expect(trackerLiveStatus(trackerById(state, "b"))).toBe("done · 1 result · 120ms");
    expect(trackerLiveStatus(trackerById(state, "c"))).toBe("done · no matches · 80ms");
    expect(trackerLiveStatus(trackerById(state, "d"))).toBe("error");
    expect(trackerLiveStatus(trackerById(state, "e"))).toBe("canceled");
    expect(trackerLiveStatus(trackerById(state, "f"))).toBe("skipped");
    expect(trackerLiveStatus(trackerById(state, "g"))).toBe("searching");
    expect(selectSearchStreamView(state).failedCount).toBe(1);

    state = apply(state, [done(8, 1n)]);
    expect(trackerById(state, "a")).toMatchObject({ status: "canceled" });
    expect(trackerById(state, "g")).toMatchObject({ status: "canceled" });
  });

  it("reconciles tracker events and indexer stats with case-insensitive ids", () => {
    const state = apply(start(), [
      started(1, ["YTS"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
      done(3, 1n, [indexerStat("Yts", 1, 420)]),
    ]);

    expect(state.trackers).toHaveLength(1);
    expect(trackerById(state, "YTS")).toMatchObject({
      status: "succeeded",
      count: 1,
      elapsedMs: 420,
      failed: false,
    });
  });

  it("cancels the active stream and ignores stale stream events", () => {
    let state = apply(start(), [
      started(1, ["yts", "slow"]),
      tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, { results: [result("a")] }),
    ]);
    state = reduceSearchStream(state, { type: "cancel", streamId });
    expect(state.phase).toBe("canceled");
    expect(trackerById(state, "slow")).toMatchObject({ status: "canceled" });
    expect(state.results.map((item) => item.id)).toEqual(["a"]);

    const afterCancel = apply(state, [done(3, 1n)]);
    expect(afterCancel).toBe(state);

    const next = start("messiah", "stream-2");
    const withStale = apply(next, [done(3, 1n)], streamId);
    expect(withStale).toBe(next);
    expect(withStale.query).toBe("messiah");
    expect(withStale.results).toEqual([]);
    expect(withStale.phase).toBe("streaming");

    const complete = apply(next, [started(1, ["yts"]), done(2, 0n)], "stream-2");
    expect(complete.phase).toBe("complete");
    expect(reduceSearchStream(complete, { type: "cancel", streamId: "stream-2" })).toBe(complete);
  });
});
