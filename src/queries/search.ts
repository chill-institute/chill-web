import { useQueries } from "@tanstack/react-query";

import { useApi } from "@/auth/api-context";
import { useAuth } from "@/auth/auth";
import { isIgnorableAbortError } from "@/auth/errors";
import { searchResultKey } from "@/lib/search";
import type { SearchResult, UserIndexer } from "@/lib/types";
import { SEARCH_QUERY_KEY } from "@/queries/keys";

export function useSearchQueries(
  query: string,
  enabledIndexers: UserIndexer[],
  generation: number,
) {
  const api = useApi();
  const auth = useAuth();

  return useQueries({
    queries: enabledIndexers.map((indexer) => ({
      queryKey: [...SEARCH_QUERY_KEY, generation, query, indexer.id],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.search(query, indexer.id, signal),
      enabled: auth.isAuthenticated && query.length > 0,
    })),
    combine: (queries) => {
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
        failedCount: queries.filter(
          (q) =>
            (q.error && !isIgnorableAbortError(q.error)) ||
            q.data?.indexerStats.some((stat) => stat.error.trim() !== ""),
        ).length,
      };
    },
  });
}
