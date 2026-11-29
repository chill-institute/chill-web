import { skipToken, useQuery, type QueryClient } from "@tanstack/react-query";

const SEARCH_GENERATION_QUERY_KEY = ["search-generation"] as const;

export function searchGeneration(queryClient: QueryClient) {
  return queryClient.getQueryData<number>(SEARCH_GENERATION_QUERY_KEY) ?? 0;
}

export function startSearchGeneration(queryClient: QueryClient) {
  queryClient.setQueryDefaults(SEARCH_GENERATION_QUERY_KEY, { gcTime: Infinity });
  queryClient.setQueryData<number>(SEARCH_GENERATION_QUERY_KEY, (generation = 0) => generation + 1);
}

export function useSearchGeneration() {
  const { data } = useQuery<number>({
    queryKey: SEARCH_GENERATION_QUERY_KEY,
    queryFn: skipToken,
    gcTime: Infinity,
  });
  return data ?? 0;
}
