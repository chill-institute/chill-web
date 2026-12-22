import { createContext, useLayoutEffect } from "react";
import {
  skipToken,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { useApi } from "@/auth/api-context";
import { useAuth } from "@/auth/auth";
import { isIgnorableAbortError } from "@/auth/errors";
import { searchResultKey } from "@/lib/search";
import { trackerIdKey, type TrackerOutcome } from "@/lib/trackers";
import type { SearchResult, UserIndexer } from "@/lib/types";
import { SEARCH_QUERY_KEY } from "@/queries/keys";

const lastSearchKey = ["last-search-trackers"] as const;
export const LiveTrackers = createContext<readonly TrackerOutcome[] | undefined>(undefined);

function useLastSearchTrackers() {
  return useQuery<TrackerOutcome[]>({ queryKey: lastSearchKey, queryFn: skipToken }).data;
}

function useSearchQueries(
  query: string,
  enabledIndexers: UserIndexer[],
  generation: number,
  enabled = true,
) {
  const api = useApi();
  const auth = useAuth();
  const client = useQueryClient();

  const search = useQueries({
    queries: enabledIndexers.map((indexer) => ({
      queryKey: [...SEARCH_QUERY_KEY, generation, query, indexer.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.search(query, indexer.id, signal),
      enabled: enabled && auth.isAuthenticated && query.length > 0,
    })),
    combine: (queries) => {
      const pendingCount = queries.filter((q) => q.isLoading).length;
      const resolvedCount = queries.length - pendingCount;
      const trackers = queries.map<TrackerOutcome>((q, index) => {
        const indexer = enabledIndexers[index];
        const indexerKey = trackerIdKey(indexer.id);
        const stat =
          q.data?.indexerStats.find((item) => trackerIdKey(item.id) === indexerKey) ??
          q.data?.indexerStats[0];
        const pending = q.isLoading;
        return {
          id: indexer.id,
          failed:
            (q.error !== null && !isIgnorableAbortError(q.error)) ||
            !!q.data?.indexerStats.some((item) => item.error.trim() !== ""),
          count: q.data?.results.length ?? 0,
          ...(stat && stat.elapsedMs > 0 ? { elapsedMs: stat.elapsedMs } : {}),
          pending,
          late: pending && resolvedCount > 0,
        };
      });
      const nonEmptyResolvedCount = queries.filter(
        (q) => !q.isLoading && (q.data?.results?.length ?? 0) > 0,
      ).length;
      const firstError =
        queries.find((q) => q.error && !isIgnorableAbortError(q.error))?.error ?? null;

      const seen = new Set<string>();
      const results: SearchResult[] = [];
      for (const q of queries) {
        for (const r of q.data?.results ?? []) {
          const key = searchResultKey(r);
          if (!seen.has(key)) {
            seen.add(key);
            results.push(r);
          }
        }
      }

      return {
        results,
        pendingCount,
        nonEmptyResolvedCount,
        totalCount: queries.length,
        hasPending: pendingCount > 0,
        firstError,
        trackers,
        failedCount: trackers.filter((tracker) => tracker.failed).length,
        complete: queries.every(
          (q) => q.isSuccess || (q.isError && !isIgnorableAbortError(q.error)),
        ),
      };
    },
  });

  useLayoutEffect(() => {
    if (!enabled || !auth.isAuthenticated || !query || !search.totalCount || !search.complete)
      return;
    cacheLastSearchTrackers(client, search.trackers);
  }, [
    auth.isAuthenticated,
    client,
    enabled,
    query,
    search.complete,
    search.totalCount,
    search.trackers,
  ]);

  return search;
}

function cacheLastSearchTrackers(client: QueryClient, trackers: readonly TrackerOutcome[]) {
  const previous = client.getQueryData<TrackerOutcome[]>(lastSearchKey);
  if (previous && JSON.stringify(previous) === JSON.stringify(trackers)) return;
  client.setQueryData(lastSearchKey, trackers);
}

export { cacheLastSearchTrackers, useLastSearchTrackers, useSearchQueries };
