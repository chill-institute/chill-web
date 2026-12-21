import { useMemo, useRef, useState } from "react";
import { Link, getRouteApi, useRouter, useLocation } from "@tanstack/react-router";
import { useMutationState, useQueryClient } from "@tanstack/react-query";
import { Code, ConnectError } from "@connectrpc/connect";
import { match } from "ts-pattern";

import { SignInRedirect } from "@/auth/components/sign-in-redirect";
import { UserErrorAlert } from "@/auth/components/user-error-alert";
import { isBackendUnavailableError, isRateLimitedError, localizeError } from "@/auth/errors";
import { SearchStreamError } from "@/components/search-stream-notices";
import { SearchTrackerModal } from "@/components/search-tracker-modal";
import { recoveryTriggerId, settingsMask } from "@/components/shell-settings-menu";
import { Button } from "@/ui/components/ui/button";
import { QuickFilters } from "@/components/quick-filters";
import { SearchLoading } from "@/components/search-loading";
import { SearchResults } from "@/components/search-results";
import { SearchShell } from "@/components/search-shell";
import { useAuth } from "@/auth/auth";
import { EmptyState } from "@/ui/components/empty-state";
import { useFastestMode } from "@/hooks/use-fastest-mode";
import { useGroupReleases } from "@/hooks/use-group-releases";
import { useSearchFilters } from "@/hooks/use-search-filters";
import { defaultSortDirection, formatSearchResults, normalizeQuery } from "@/lib/search";
import { isSearchRedesignEnabled } from "@/lib/search-mode";
import { trackerIdKey } from "@/lib/trackers";
import {
  applyChillSettingsPatch,
  SearchResultDisplayBehavior,
  SortDirection,
  toChillSettings,
  type ChillSettings,
} from "@/lib/types";
import { combineQueries } from "@/queries/combine";
import { useIndexersQuery } from "@/queries/indexers";
import { useLastSearchTrackers, useSearchQueries } from "@/queries/search";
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

const routeApi = getRouteApi("/search");

export function SearchPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const settingsOpen = useLocation({ select: (location) => !!location.state.settings });
  const searchParams = routeApi.useSearch();
  const auth = useAuth();
  const submittedQuery = normalizeQuery(searchParams.q ?? "");

  const configQuery = useSettingsQuery();
  const indexersQuery = useIndexersQuery();
  const lastSearch = useLastSearchTrackers();
  const searchReady = configQuery.status === "success" && !configQuery.isPlaceholderData;
  const pendingSaveSearchRedesign = useMutationState({
    filters: { mutationKey: USER_SETTINGS_MUTATION_KEY, status: "pending" },
    select: (mutation) =>
      settingsSaveWritesSearchRedesign(mutation.state.variables as SettingsSave | undefined)
        ? {
            searchRedesign:
              (mutation.state.context as SettingsSaveContext | undefined)?.previousSettings?.search
                ?.searchRedesign === true,
          }
        : null,
  }).find((entry): entry is { searchRedesign: boolean } => entry !== null);
  const redesigned =
    searchReady &&
    (pendingSaveSearchRedesign
      ? pendingSaveSearchRedesign.searchRedesign
      : isSearchRedesignEnabled(configQuery.data));
  const searchMode = redesigned ? "redesign" : "classic";
  const [trackerModalOpen, setTrackerModalOpen] = useState(false);
  const [confirmedDisabledIndexerIds, setConfirmedDisabledIndexerIds] = useState<string[] | null>(
    null,
  );
  const pendingSaveDisabledIndexerIds = useMutationState({
    filters: { mutationKey: USER_SETTINGS_MUTATION_KEY, status: "pending" },
    select: (mutation) =>
      (mutation.state.context as SettingsSaveContext | undefined)?.previousSettings?.search
        ?.disabledIndexerIds,
  });
  const trackerReturnFocus = useRef<HTMLElement | null>(null);
  const {
    filters,
    settings: appSettings,
    save: saveConfigMutation,
    setResolution,
    setCodec,
    setSort: setLocalSort,
    clearFilters,
  } = useSearchFilters(configQuery, submittedQuery);
  const [groupReleases, setGroupReleases] = useGroupReleases();

  const enabledIndexers = useMemo(() => {
    const disabled = new Set((appSettings?.disabledIndexerIds ?? []).map(trackerIdKey));
    return (indexersQuery.data ?? []).filter(
      (indexer) => indexer.enabled && !disabled.has(trackerIdKey(indexer.id)),
    );
  }, [indexersQuery.data, appSettings?.disabledIndexerIds]);
  const pendingDisabledIndexerIds = pendingSaveDisabledIndexerIds.find(
    (ids): ids is string[] => ids !== undefined,
  );
  const confirmedDisabledList =
    confirmedDisabledIndexerIds ?? pendingDisabledIndexerIds ?? appSettings?.disabledIndexerIds;
  const streamEnabledIndexers = useMemo(() => {
    const disabled = new Set((confirmedDisabledList ?? []).map(trackerIdKey));
    return (indexersQuery.data ?? []).filter(
      (indexer) => indexer.enabled && !disabled.has(trackerIdKey(indexer.id)),
    );
  }, [indexersQuery.data, confirmedDisabledList]);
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
    enabled: searchReady && redesigned,
  });
  const streamFallback = redesigned && searchReady && streamSearch.fallbackToClassic;
  const usingStream = redesigned && !streamFallback;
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
  const fastestMode = useFastestMode(isFastestMode, submittedQuery, searchState, searchSourceKey);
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

  const fastestToastActionLabel = fastestMode.toast?.action.label ?? null;
  const fastestToastIntentQuery = fastestMode.toast?.action.intent.query ?? null;
  const fastestToastId = fastestMode.toast?.id ?? null;
  const fastestToastKind = fastestMode.toast?.kind ?? null;
  const fastestToastMessage = fastestMode.toast?.message ?? null;
  const dispatchFastestIntent = fastestMode.dispatch;
  const fastestToastDescriptor = useMemo(() => {
    if (
      !fastestToastActionLabel ||
      !fastestToastIntentQuery ||
      !fastestToastId ||
      !fastestToastKind ||
      !fastestToastMessage
    ) {
      return null;
    }
    return {
      action: {
        label: fastestToastActionLabel,
        onClick: () => dispatchFastestIntent({ query: fastestToastIntentQuery, tag: "showAll" }),
      },
      id: fastestToastId,
      kind: fastestToastKind,
      message: fastestToastMessage,
      position: "bottom-center" as const,
    };
  }, [
    dispatchFastestIntent,
    fastestToastActionLabel,
    fastestToastId,
    fastestToastIntentQuery,
    fastestToastKind,
    fastestToastMessage,
  ]);

  const { hiddenCount, reveal } = streamSearch;
  const streamToast = useMemo(() => {
    if (!streamActive || !hiddenCount) return null;
    return {
      action: { label: "Update", onClick: reveal },
      id: "search-stream",
      kind: "default" as const,
      message: `Found ${hiddenCount} more ${hiddenCount === 1 ? "result" : "results"}`,
      position: "bottom-center" as const,
    };
  }, [streamActive, hiddenCount, reveal]);
  useSonnerToastDescriptor(streamToast ?? fastestToastDescriptor);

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

  function setSort(nextSortBy: ChillSettings["sortBy"]) {
    const nextDirection =
      filters.sortBy === nextSortBy
        ? filters.sortDirection === SortDirection.ASC
          ? SortDirection.DESC
          : SortDirection.ASC
        : defaultSortDirection(nextSortBy);
    setLocalSort({ sortBy: nextSortBy, sortDirection: nextDirection });
  }

  if (!auth.isAuthenticated) {
    return <SignInRedirect />;
  }

  const combined = combineQueries(configQuery, indexersQuery);

  const content = match(combined)
    .with({ status: "pending" }, () => (submittedQuery.length > 0 ? <SearchLoading /> : null))
    .with({ status: "error" }, (q) => (
      <div className="mx-auto w-full max-w-2xl">
        <UserErrorAlert
          error={q.error}
          pending={configQuery.isRefetching || indexersQuery.isRefetching}
          onRetry={() => {
            if (configQuery.isError) void configQuery.refetch();
            if (indexersQuery.isError) void indexersQuery.refetch();
          }}
        />
      </div>
    ))
    .with({ status: "success" }, ({ data: [config, indexers] }) => {
      const effective = toChillSettings(config);
      const renderContent = match(renderPhase)
        .with("idle", () => null)
        .with("loading", () => <SearchLoading />)
        .with("no-trackers", () => (
          <EmptyState
            icon="📡"
            title={indexers.length ? "no trackers enabled." : "no trackers available."}
            description={indexers.length ? "Pick a tracker so we know where to look." : undefined}
            action={
              indexers.length ? (
                <Button
                  id={recoveryTriggerId}
                  size="sm"
                  onClick={(event) => {
                    if (redesigned) {
                      trackerReturnFocus.current = event.currentTarget;
                      setTrackerModalOpen(true);
                      return;
                    }
                    void router.navigate({
                      to: ".",
                      search: true,
                      hash: true,
                      ...settingsMask({ section: "trackers", origin: "recovery", depth: 1 }),
                    });
                  }}
                >
                  tracker settings
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={indexersQuery.isFetching}
                  onClick={() => void indexersQuery.refetch()}
                >
                  try again
                </Button>
              )
            }
          />
        ))
        .with("failed", () => {
          if (usingStream) {
            const message =
              streamError?.message ??
              (searchState.failedCount < searchState.totalCount
                ? "No matches found. Some sources were unavailable."
                : "Search is temporarily unavailable.");
            return (
              <EmptyState
                icon="📡"
                title={message}
                action={
                  streamError && !streamError.retryable ? undefined : (
                    <Button size="sm" onClick={() => startSearchGeneration(queryClient)}>
                      try again
                    </Button>
                  )
                }
              />
            );
          }
          const error = searchState.firstError;
          if (
            error instanceof ConnectError &&
            error.code === Code.InvalidArgument &&
            (error.metadata.get("chill-error-code") === "invalid_query" ||
              error.rawMessage === "invalid query")
          ) {
            return <UserErrorAlert className="mx-auto w-full max-w-2xl" error={error} />;
          }
          const message =
            searchState.failedCount < searchState.totalCount
              ? "No matches found. Some sources were unavailable."
              : isBackendUnavailableError(error) || isRateLimitedError(error)
                ? localizeError(error).message.toLowerCase()
                : "Search is temporarily unavailable.";
          return (
            <EmptyState
              icon="📡"
              title={message}
              action={
                <Button size="sm" onClick={() => startSearchGeneration(queryClient)}>
                  try again
                </Button>
              }
            />
          );
        })
        .with("empty", () => (
          <EmptyState
            icon="🤠"
            title="Well, we found absolutely nothing."
            description={
              <>
                Try just the title. Or how about{" "}
                <Link
                  className="decoration-fg-4 hover-hover:hover:text-fg-1 hover-hover:hover:decoration-fg-1 inline-block underline decoration-1 underline-offset-3 transition-[color,translate,text-decoration-color] duration-fast hover:-translate-y-px"
                  to="/search"
                  search={{ q: "The Matrix" }}
                >
                  The Matrix?
                </Link>
              </>
            }
            action={
              <Button
                size="sm"
                onClick={() => {
                  const field = document.getElementById("search-global");
                  if (field instanceof HTMLInputElement) {
                    field.focus();
                    field.select();
                  }
                }}
              >
                edit search
              </Button>
            }
          />
        ))
        .with("filter-empty", () => (
          <EmptyState
            icon="🤨"
            title={
              displayedResults.length === 1
                ? "We found one release."
                : `We found ${displayedResults.length} releases.`
            }
            description={
              displayedResults.length === 1
                ? "Your filters ruled it out."
                : displayedResults.length === 2
                  ? "Your filters ruled out both."
                  : "Your filters ruled them all out."
            }
            action={
              <Button size="sm" onClick={clearFilters}>
                clear filters
              </Button>
            }
          />
        ))
        .with("results", () => (
          <SearchResults
            results={formattedResults}
            sortBy={filters.sortBy}
            sortDirection={filters.sortDirection}
            titleBehavior={effective.searchResultTitleBehavior}
            groupReleases={groupReleases}
            onSort={setSort}
          />
        ))
        .exhaustive();

      return (
        <>
          {streamActive && streamError && displayedResults.length > 0 ? (
            <SearchStreamError
              error={streamError}
              onRetry={() => startSearchGeneration(queryClient)}
              className="mx-auto w-full max-w-7xl"
            />
          ) : null}
          {renderContent}
          {redesigned ? (
            <SearchTrackerModal
              settings={configQuery.data}
              open={trackerModalOpen}
              onOpenChange={setTrackerModalOpen}
              returnFocusRef={trackerReturnFocus}
              indexers={indexers}
              disabledIndexerIds={effective.disabledIndexerIds}
              onChange={(disabledIndexerIds) => {
                const previousConfirmed = confirmedDisabledList ?? [];
                setConfirmedDisabledIndexerIds(previousConfirmed);
                saveConfigMutation.mutate(
                  (settings) => applyChillSettingsPatch(settings, { disabledIndexerIds }),
                  {
                    onSettled: () => setConfirmedDisabledIndexerIds(null),
                  },
                );
              }}
              disabled={saveConfigMutation.isPending}
              lastSearch={lastSearch}
              liveTrackers={
                submittedQuery.length > 0 && enabledIndexers.length > 0
                  ? searchState.trackers
                  : undefined
              }
            />
          ) : null}
          {!settingsOpen && saveConfigMutation.error ? (
            <UserErrorAlert
              className="mx-auto mt-4 w-full max-w-2xl"
              error={saveConfigMutation.error}
            />
          ) : null}
        </>
      );
    })
    .exhaustive();

  return (
    <SearchShell contentWidth="wide">
      <section
        data-page="search"
        className="flex flex-col gap-3 lg:gap-6"
        aria-busy={combined.status === "pending"}
      >
        <h1 className="sr-only">Search results</h1>
        {submittedQuery.length > 0 ? (
          <QuickFilters
            trackerAction={
              redesigned ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={combined.status !== "success"}
                  onClick={(event) => {
                    trackerReturnFocus.current = event.currentTarget;
                    setTrackerModalOpen(true);
                  }}
                >
                  trackers
                </Button>
              ) : null
            }
            className="lg:px-2.5"
            filters={filters}
            disabled={combined.status !== "success"}
            onResolutionChange={setResolution}
            onCodecChange={setCodec}
            onSortChange={setLocalSort}
            groupReleases={{ enabled: groupReleases, onChange: setGroupReleases }}
          />
        ) : null}
        {content}
      </section>
    </SearchShell>
  );
}
