import { create } from "@bufbuild/protobuf";
import { describe, expect, it, vi } from "vite-plus/test";
import { Code, ConnectError } from "@connectrpc/connect";
import {
  SearchCompletion,
  SearchResultSchema,
  SearchSettingsSchema,
  SearchStreamDoneSchema,
  SearchStreamErrorSchema,
  SearchStreamEventSchema,
  SearchStreamFailureSchema,
  SearchStreamStartedSchema,
  SearchStreamTrackerSchema,
  SearchTrackerEventStatus,
  UserSettingsSchema,
  type SearchStreamEvent,
  type UserSettings,
} from "@chill-institute/contracts/chill/v4/api_pb";

import { selectSearchMode } from "@/lib/search-mode";
import { selectSearchStreamView } from "@/lib/search-stream";
import { createSearchStreamSession, type SearchStreamClient } from "@/queries/search-stream";

function settingsWith(searchRedesign?: boolean): UserSettings {
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, searchRedesign === undefined ? {} : { searchRedesign }),
  });
}

function result(id: string) {
  return create(SearchResultSchema, {
    id,
    title: `Release ${id}`,
    indexer: "yts",
    source: "YTS",
    link: `https://example.test/${id}`,
    peers: 1n,
    seeders: 1n,
    size: 1n,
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
  results: ReturnType<typeof result>[] = [],
) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "tracker",
      value: create(SearchStreamTrackerSchema, {
        trackerId,
        status,
        results,
      }),
    },
  });
}

function done(sequence: number, totalResults: bigint) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "done",
      value: create(SearchStreamDoneSchema, {
        completion: SearchCompletion.FINAL,
        totalResults,
      }),
    },
  });
}

function failure(sequence: number, message: string, retryable = true) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "error",
      value: create(SearchStreamErrorSchema, {
        failure: create(SearchStreamFailureSchema, {
          code: "internal",
          message,
          retryable,
        }),
        completion: SearchCompletion.PARTIAL,
        totalResults: 1n,
      }),
    },
  });
}

type StreamCall = {
  query: string;
  signal: AbortSignal | undefined;
  push: (event: SearchStreamEvent) => void;
  end: () => void;
  fail: (error: unknown) => void;
};

function controllableClient() {
  const calls: StreamCall[] = [];
  const client: SearchStreamClient = {
    searchStream: (query, signal) => {
      const queue: SearchStreamEvent[] = [];
      let ended = false;
      let hasFailure = false;
      let failureValue: unknown;
      let closed = false;
      let waiter: {
        resolve: (value: IteratorResult<SearchStreamEvent>) => void;
        reject: (reason: unknown) => void;
      } | null = null;

      const settle = () => {
        if (!waiter) return;
        const current = waiter;
        if (queue.length > 0) {
          waiter = null;
          current.resolve({ value: queue.shift()!, done: false });
          return;
        }
        if (hasFailure) {
          waiter = null;
          hasFailure = false;
          current.reject(failureValue);
          return;
        }
        if (ended || closed || signal?.aborted) {
          waiter = null;
          current.resolve({ value: undefined, done: true });
        }
      };
      const close = () => {
        closed = true;
        settle();
      };
      signal?.addEventListener("abort", close, { once: true });
      calls.push({
        query,
        signal,
        push: (event) => {
          if (closed) return;
          queue.push(event);
          settle();
        },
        end: () => {
          ended = true;
          settle();
        },
        fail: (error) => {
          failureValue = error;
          hasFailure = true;
          settle();
        },
      });
      return {
        [Symbol.asyncIterator]() {
          return {
            next: () => {
              if (queue.length > 0) {
                return Promise.resolve({ value: queue.shift()!, done: false });
              }
              if (hasFailure) {
                hasFailure = false;
                return Promise.reject(failureValue);
              }
              if (ended || closed || signal?.aborted) {
                return Promise.resolve({ value: undefined, done: true });
              }
              return new Promise<IteratorResult<SearchStreamEvent>>((resolve, reject) => {
                waiter = { resolve, reject };
              });
            },
            return: () => {
              closed = true;
              if (waiter) {
                const current = waiter;
                waiter = null;
                current.resolve({ value: undefined, done: true });
              }
              return Promise.resolve({ value: undefined, done: true });
            },
          };
        },
      };
    },
  };
  return { calls, client };
}

async function flush() {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe("search stream session", () => {
  it("never calls SearchStream in classic mode for absent or false searchRedesign", async () => {
    const { client, calls } = controllableClient();
    const searchStream = vi.fn(client.searchStream);
    const session = createSearchStreamSession();
    const streamClient = { searchStream };
    const classicSettings = [
      undefined,
      create(UserSettingsSchema, {}),
      settingsWith(),
      settingsWith(false),
    ];

    for (const settings of classicSettings) {
      const mode = selectSearchMode(settings);
      expect(mode).toBe("classic");
      await session.start({ query: "dune", mode, client: streamClient });
    }

    expect(searchStream).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(session.getState().phase).toBe("idle");

    const mode = selectSearchMode(settingsWith(true));
    expect(mode).toBe("redesign");
    const finished = session.start({ query: "dune", mode, client: streamClient });
    expect(searchStream).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    calls[0].push(started(1, ["yts"]));
    calls[0].push(done(2, 0n));
    await finished;
    expect(session.getState().phase).toBe("complete");
  });

  it("keeps partial results and shows an error when a terminal error event arrives", async () => {
    const { client, calls } = controllableClient();
    const searchStream = vi.fn(client.searchStream);
    const session = createSearchStreamSession();
    const streamClient = { searchStream };

    const finished = session.start({ query: "dune", mode: "redesign", client: streamClient });
    expect(searchStream).toHaveBeenCalledTimes(1);
    calls[0].push(started(1, ["yts", "slow"]));
    calls[0].push(tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [result("a")]));
    calls[0].push(failure(3, "Search failed halfway."));
    await finished;

    const state = session.getState();
    expect(searchStream).toHaveBeenCalledTimes(1);
    expect(state.phase).toBe("failed");
    expect(state.results.map((item) => item.id)).toEqual(["a"]);
    expect(state.error).toEqual({
      code: "internal",
      message: "Search failed halfway.",
      retryable: true,
    });
    expect(state.trackers.find((item) => item.id === "slow")).toMatchObject({
      status: "canceled",
    });
  });

  it("surfaces an unrequested canceled stream and keeps partial results", async () => {
    const { client, calls } = controllableClient();
    const searchStream = vi.fn(client.searchStream);
    const session = createSearchStreamSession();
    const streamClient = { searchStream };

    const finished = session.start({
      query: "dune",
      mode: "redesign",
      client: streamClient,
    });
    calls[0].push(started(1, ["yts", "slow"]));
    calls[0].push(tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [result("a")]));
    calls[0].fail(new ConnectError("stream canceled", Code.Canceled));
    await finished;

    const state = session.getState();
    expect(searchStream).toHaveBeenCalledTimes(1);
    expect(state.phase).toBe("failed");
    expect(state.results.map((item) => item.id)).toEqual(["a"]);
    expect(state.error).not.toBeNull();
    expect(state.trackers.find((item) => item.id === "slow")).toMatchObject({
      status: "canceled",
    });
  });

  it("keeps partial results when the transport fails after events", async () => {
    const { client, calls } = controllableClient();
    const searchStream = vi.fn(client.searchStream);
    const session = createSearchStreamSession();
    const streamClient = { searchStream };

    const finished = session.start({ query: "dune", mode: "redesign", client: streamClient });
    calls[0].push(started(1, ["yts", "slow"]));
    calls[0].push(tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [result("a")]));
    calls[0].fail(new ConnectError("network down", Code.Unavailable));
    await finished;

    const state = session.getState();
    expect(searchStream).toHaveBeenCalledTimes(1);
    expect(state.phase).toBe("failed");
    expect(state.results.map((item) => item.id)).toEqual(["a"]);
    expect(state.error?.message).toBe("Service temporarily unavailable. Please try again shortly.");
  });

  it("cancels the prior stream and ignores stale events when a new query starts", async () => {
    const { client, calls } = controllableClient();
    const session = createSearchStreamSession();

    const first = session.start({ query: "dune", mode: "redesign", client });
    await flush();
    calls[0].push(started(1, ["yts", "slow"]));
    calls[0].push(tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [result("a")]));
    await flush();
    expect(session.getState().results.map((item) => item.id)).toEqual(["a"]);

    const second = session.start({ query: "messiah", mode: "redesign", client });
    expect(calls[0].signal?.aborted).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[1].query).toBe("messiah");
    expect(session.getState()).toMatchObject({
      phase: "streaming",
      query: "messiah",
    });
    expect(session.getState().results).toEqual([]);

    calls[0].push(tracker(3, "slow", SearchTrackerEventStatus.SUCCEEDED, [result("stale")]));
    calls[0].push(done(4, 2n));
    await flush();
    expect(session.getState().query).toBe("messiah");
    expect(session.getState().results).toEqual([]);

    calls[1].push(started(1, ["yts"]));
    calls[1].push(tracker(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [result("new")]));
    calls[1].push(done(3, 1n));
    await Promise.all([first, second]);

    expect(session.getState()).toMatchObject({ phase: "complete", query: "messiah" });
    expect(session.getState().results.map((item) => item.id)).toEqual(["new"]);
  });

  it.each([
    ["InvalidArgument", Code.InvalidArgument],
    ["Unauthenticated", Code.Unauthenticated],
    ["PermissionDenied", Code.PermissionDenied],
    ["ResourceExhausted", Code.ResourceExhausted],
  ])("does not fall back to classic on %s before events", async (_name, code) => {
    const { client, calls } = controllableClient();
    const session = createSearchStreamSession();
    const finished = session.start({ query: "dune", mode: "redesign", client });
    await flush();
    calls[0].fail(new ConnectError("rejected", code));
    await finished;

    const state = session.getState();
    expect(state.phase).toBe("failed");
    expect(state.error?.retryable).toBe(code !== Code.ResourceExhausted ? false : true);
    expect(selectSearchStreamView(state).fallbackToClassic).toBe(false);
  });

  it.each([
    ["Unimplemented", Code.Unimplemented],
    ["FailedPrecondition", Code.FailedPrecondition],
  ])("falls back to classic on %s before events", async (_name, code) => {
    const { client, calls } = controllableClient();
    const session = createSearchStreamSession();
    const finished = session.start({ query: "dune", mode: "redesign", client });
    await flush();
    calls[0].fail(new ConnectError("unsupported", code));
    await finished;

    const state = session.getState();
    expect(state.phase).toBe("failed");
    expect(selectSearchStreamView(state).fallbackToClassic).toBe(true);
  });

  it("does not fall back after Started even on an unsupported error", async () => {
    const { client, calls } = controllableClient();
    const session = createSearchStreamSession();
    const finished = session.start({ query: "dune", mode: "redesign", client });
    await flush();
    calls[0].push(started(1, ["yts"]));
    await flush();
    calls[0].fail(new ConnectError("unsupported", Code.Unimplemented));
    await finished;

    const state = session.getState();
    expect(state.phase).toBe("failed");
    expect(state.lastSequence).toBe(1n);
    expect(selectSearchStreamView(state).fallbackToClassic).toBe(false);
  });

  it("aborts the active stream on explicit abort", async () => {
    const { client, calls } = controllableClient();
    const session = createSearchStreamSession();
    const startedPromise = session.start({ query: "dune", mode: "redesign", client });
    await flush();
    const signal = calls[0].signal;
    expect(signal?.aborted).toBe(false);

    session.abort();
    await startedPromise;

    expect(signal?.aborted).toBe(true);
    expect(session.getState().phase).toBe("canceled");
  });
});
