import { useLayoutEffect } from "react";
import { skipToken, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import { useApi } from "@/auth/api-context";
import { useAuth } from "@/auth/auth";
import { isIgnorableAbortError } from "@/auth/errors";
import { searchResultKey } from "@/lib/search";
import type { SearchResult, UserIndexer } from "@/lib/types";
import { SEARCH_QUERY_KEY } from "@/queries/keys";

type TrackerOutcome = {
  id: string;
  failed: boolean;
  count: number;
};

const lastSearchKey = ["last-search-trackers"] as const;

function useLastSearchTrackers() {
  return useQuery<TrackerOutcome[]>({ queryKey: lastSearchKey, queryFn: skipToken }).data;
}

function useSearchQueries(query: string, enabledIndexers: UserIndexer[], generation: number) {
  const api = useApi();
  const auth = useAuth();
  const client = useQueryClient();

  const search = useQueries({
    queries: enabledIndexers.map((indexer) => ({
      queryKey: [...SEARCH_QUERY_KEY, generation, query, indexer.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.search(query, indexer.id, signal),
      enabled: auth.isAuthenticated && query.length > 0,
    })),
    combine: (queries) => {
      const trackers = queries.map<TrackerOutcome>((q, index) => ({
        id: enabledIndexers[index].id,
        failed:
          (q.error !== null && !isIgnorableAbortError(q.error)) ||
          !!q.data?.indexerStats.some((stat) => stat.error.trim() !== ""),
        count: q.data?.results.length ?? 0,
      }));
      const pendingCount = queries.filter((q) => q.isLoading).length;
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
    if (!auth.isAuthenticated || !query || !search.totalCount || !search.complete) return;
    const previous = client.getQueryData<TrackerOutcome[]>(lastSearchKey);
    if (previous && JSON.stringify(previous) === JSON.stringify(search.trackers)) return;
    client.setQueryData(lastSearchKey, search.trackers);
  }, [auth.isAuthenticated, client, query, search.complete, search.totalCount, search.trackers]);

  return search;
}

export { useLastSearchTrackers, useSearchQueries };
