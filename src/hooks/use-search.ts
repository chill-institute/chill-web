import { useMemo } from "react";
import { useMutationState, useQueryClient } from "@tanstack/react-query";
import { getSearchUpdateToast, useFastestMode } from "@/hooks/use-fastest-mode";
import { useSearchFilters } from "@/hooks/use-search-filters";
import { selectSearchMode } from "@/lib/search-mode";
import { trackerIdKey } from "@/lib/trackers";
import { combineQueries } from "@/queries/combine";
import { useIndexersQuery } from "@/queries/indexers";
import { useSearchQueries } from "@/queries/search";
import { startSearchGeneration, useSearchGeneration } from "@/queries/search-generation";
import { useSearchStream } from "@/queries/search-stream";
import { useSettingsQuery } from "@/queries/settings";
import {
  settingsSaveWritesSearchRedesign,
  USER_SETTINGS_MUTATION_KEY,
  type SettingsSave,
  type SettingsSaveContext,
} from "@/queries/settings-mutation";
import { useSonnerToastDescriptor } from "@/ui/hooks/use-sonner-toast";
import { SearchResultDisplayBehavior, toChillSettings, type UserIndexer } from "@/lib/types";
import { formatSearchResults } from "@/lib/search";

function useEnabledIndexers(
  indexers: readonly UserIndexer[] | undefined,
  disabledIds: readonly string[] | undefined,
) {
  return useMemo(() => {
    const disabled = new Set(disabledIds?.map(trackerIdKey));
    return (
      indexers?.filter((indexer) => indexer.enabled && !disabled.has(trackerIdKey(indexer.id))) ??
      []
    );
  }, [indexers, disabledIds]);
}

export function useSearch(submittedQuery: string) {
  const queryClient = useQueryClient();
  const configQuery = useSettingsQuery();
  const indexersQuery = useIndexersQuery();
  const searchReady = configQuery.status === "success" && !configQuery.isPlaceholderData;
  const pending = useMutationState({
    filters: { mutationKey: USER_SETTINGS_MUTATION_KEY, status: "pending" },
    select: ({ state }) => ({
      previous: (state.context as SettingsSaveContext | undefined)?.previousSettings?.search,
      writesMode: settingsSaveWritesSearchRedesign(state.variables as SettingsSave | undefined),
    }),
  });
  const modeChange = pending.find((save) => save.writesMode);
  const searchMode = selectSearchMode(
    searchReady
      ? { search: modeChange ? modeChange.previous : configQuery.data.search }
      : undefined,
  );
  const controls = useSearchFilters(configQuery, submittedQuery);
  const { filters, settings: appSettings } = controls;
  const enabledIndexers = useEnabledIndexers(indexersQuery.data, appSettings?.disabledIndexerIds);
  const confirmed = pending.find((save) => save.previous?.disabledIndexerIds !== undefined)
    ?.previous?.disabledIndexerIds;
  const streamEnabledIndexers = useEnabledIndexers(
    indexersQuery.data,
    confirmed ?? appSettings?.disabledIndexerIds,
  );
  const searchGeneration = useSearchGeneration();
  const searchSourceKey = useMemo(
    () => JSON.stringify([searchGeneration, enabledIndexers.map((indexer) => indexer.id).sort()]),
    [searchGeneration, enabledIndexers],
  );

  const streamSearch = useSearchStream({
    query: submittedQuery,
    enabledIndexers: streamEnabledIndexers,
    generation: searchGeneration,
    mode: searchMode,
  });
  const usingStream = searchMode === "redesign" && !streamSearch.fallbackToClassic;
  const classicSearchState = useSearchQueries(
    submittedQuery,
    enabledIndexers,
    searchGeneration,
    searchReady && !usingStream,
  );
  const searchState = usingStream ? streamSearch : classicSearchState;
  const streamActive =
    usingStream &&
    searchReady &&
    submittedQuery.length > 0 &&
    enabledIndexers.length > 0 &&
    streamEnabledIndexers.length > 0;
  const streamError = streamActive ? streamSearch.error : null;
  const behavior = appSettings?.searchResultDisplayBehavior;
  const isFastestMode = !usingStream && behavior === SearchResultDisplayBehavior.FASTEST;
  const fastestMode = useFastestMode(
    isFastestMode,
    submittedQuery,
    classicSearchState,
    searchSourceKey,
  );
  const displayedResults = isFastestMode ? fastestMode.results : searchState.results;

  const formattedResults = useMemo(
    () =>
      formatSearchResults(
        displayedResults,
        filters.resolution,
        filters.codec,
        filters.other,
        filters.sortBy,
        filters.sortDirection,
      ),
    [
      displayedResults,
      filters.resolution,
      filters.codec,
      filters.other,
      filters.sortBy,
      filters.sortDirection,
    ],
  );

  const { hiddenCount, reveal } = streamSearch;
  const { dispatch, toast } = fastestMode;
  const update =
    streamActive && hiddenCount > 0 ? getSearchUpdateToast(submittedQuery, hiddenCount) : toast;
  const { id, kind, message, action } = update ?? {};
  const label = action?.label;
  const query = action?.intent.query;
  const updateToast = useMemo(() => {
    if (!id || !kind || !message || !label || !query) return null;
    return {
      action: { label, onClick: streamActive ? reveal : () => dispatch({ query, tag: "showAll" }) },
      id,
      kind,
      message,
      position: "bottom-center" as const,
    };
  }, [dispatch, id, kind, label, message, query, reveal, streamActive]);
  useSonnerToastDescriptor(updateToast);

  const renderPhase = (() => {
    if (!submittedQuery) return "idle";
    if (!searchReady) return "loading";
    if (!enabledIndexers.length) return "no-trackers";
    if (isFastestMode ? fastestMode.state.tag === "loading" : searchState.hasPending)
      return "loading";
    if (formattedResults.length) return "results";
    if (displayedResults.length) return "filter-empty";
    if (searchState.failedCount > 0) return "failed";
    return "empty";
  })();

  const setup = combineQueries(configQuery, indexersQuery);
  function retry() {
    if (setup.status === "error") {
      if (configQuery.isError) void configQuery.refetch();
      if (indexersQuery.isError) void indexersQuery.refetch();
    } else if (renderPhase === "no-trackers") void indexersQuery.refetch();
    else startSearchGeneration(queryClient);
  }
  return {
    status: renderPhase,
    results: formattedResults,
    count: displayedResults.length,
    trackers: streamActive ? streamSearch.trackers : undefined,
    error: streamError,
    firstError: searchState.firstError,
    someAvailable: searchState.failedCount < searchState.totalCount,
    retry,
    controls,
    setup:
      setup.status === "success"
        ? ({
            status: setup.status,
            hasTrackers: setup.data[1].length > 0,
            titleBehavior: toChillSettings(setup.data[0]).searchResultTitleBehavior,
          } as const)
        : setup,
    refreshing:
      setup.status === "error"
        ? configQuery.isRefetching || indexersQuery.isRefetching
        : indexersQuery.isFetching,
  } as const;
}
