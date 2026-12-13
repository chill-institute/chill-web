import { useMemo, useState } from "react";
import { Link, getRouteApi } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Code, ConnectError } from "@connectrpc/connect";
import { match } from "ts-pattern";

import { SignInRedirect } from "@/auth/components/sign-in-redirect";
import { UserErrorAlert } from "@/auth/components/user-error-alert";
import { isBackendUnavailableError, isRateLimitedError, localizeError } from "@/auth/errors";
import { IndexersSection } from "@/components/settings-panel/indexers-section";
import { SettingsModal } from "@/ui/components/settings-modal";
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
import {
  applyChillSettingsPatch,
  SearchResultDisplayBehavior,
  SortDirection,
  toChillSettings,
  type ChillSettings,
} from "@/lib/types";
import { combineQueries } from "@/queries/combine";
import { useIndexersQuery } from "@/queries/indexers";
import { useSearchQueries } from "@/queries/search";
import { startSearchGeneration, useSearchGeneration } from "@/queries/search-generation";
import { useSaveSettings, useSettingsQuery } from "@/queries/settings";
import { useSonnerToastDescriptor } from "@/ui/hooks/use-sonner-toast";

const routeApi = getRouteApi("/search");

export function SearchPage() {
  const queryClient = useQueryClient();
  const [trackersOpen, setTrackersOpen] = useState(false);
  const searchParams = routeApi.useSearch();
  const auth = useAuth();
  const submittedQuery = normalizeQuery(searchParams.q ?? "");

  const configQuery = useSettingsQuery();
  const indexersQuery = useIndexersQuery();
  const appSettings = useMemo(
    () => (configQuery.data ? toChillSettings(configQuery.data) : undefined),
    [configQuery.data],
  );
  const {
    filters,
    setCodec,
    setResolution,
    setSort: setLocalSort,
  } = useSearchFilters(appSettings, submittedQuery);
  const saveConfigMutation = useSaveSettings();
  const [groupReleases, setGroupReleases] = useGroupReleases();

  function patchConfig(patch: Partial<ChillSettings>) {
    if (!configQuery.data) return;
    saveConfigMutation.mutate((settings) => applyChillSettingsPatch(settings, patch));
  }

  const enabledIndexers = useMemo(() => {
    const disabled = new Set(appSettings?.disabledIndexerIds ?? []);
    return (indexersQuery.data ?? []).filter(
      (indexer) => indexer.enabled && !disabled.has(indexer.id),
    );
  }, [indexersQuery.data, appSettings?.disabledIndexerIds]);
  const searchGeneration = useSearchGeneration();
  const searchSourceKey = useMemo(
    () => JSON.stringify([searchGeneration, enabledIndexers.map((indexer) => indexer.id).sort()]),
    [searchGeneration, enabledIndexers],
  );

  const searchState = useSearchQueries(submittedQuery, enabledIndexers, searchGeneration);
  const behavior = appSettings?.searchResultDisplayBehavior;
  const isFastestMode = behavior === SearchResultDisplayBehavior.FASTEST;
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

  useSonnerToastDescriptor(fastestToastDescriptor);

  const renderPhase = (() => {
    if (!submittedQuery) return "idle";
    if (!enabledIndexers.length) return "no-trackers";
    if (isFastestMode ? fastestMode.state.tag === "loading" : searchState.hasPending)
      return "loading";
    if (formattedResults.length) return "results";
    if (displayedResults.length) return "filter-empty";
    if (searchState.hasFailures) return "failed";
    return "empty";
  })();

  function clearFilters() {
    setResolution([]);
    setCodec([]);
    if (appSettings?.rememberQuickFilters) patchConfig({ resolutionFilters: [], codecFilters: [] });
  }

  function setSort(nextSortBy: ChillSettings["sortBy"]) {
    if (filters.sortBy === nextSortBy) {
      const nextDirection =
        filters.sortDirection === SortDirection.ASC ? SortDirection.DESC : SortDirection.ASC;
      setLocalSort({ sortBy: nextSortBy, sortDirection: nextDirection });
      patchConfig({ sortDirection: nextDirection });
      return;
    }
    const nextDirection = defaultSortDirection(nextSortBy);
    setLocalSort({ sortBy: nextSortBy, sortDirection: nextDirection });
    patchConfig({ sortBy: nextSortBy, sortDirection: nextDirection });
  }

  if (!auth.isAuthenticated) {
    return <SignInRedirect />;
  }

  const combined = combineQueries(configQuery, indexersQuery);

  const content = match(combined)
    .with({ status: "pending" }, () => (submittedQuery.length > 0 ? <SearchLoading /> : null))
    .with({ status: "error" }, (q) => (
      <UserErrorAlert className="mx-auto w-full max-w-2xl" error={q.error} />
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
            description={
              indexers.length ? (
                <Button size="sm" onClick={() => setTrackersOpen(true)}>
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
            isBackendUnavailableError(error) || isRateLimitedError(error)
              ? localizeError(error).message.toLowerCase()
              : error
                ? "couldn’t finish the search."
                : "couldn’t reach all trackers.";
          return (
            <EmptyState
              icon="📡"
              title={message}
              description={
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
              <div>
                Maybe try searching for something else?
                <br />
                Like…{" "}
                <Link
                  className="decoration-fg-4 hover-hover:hover:text-fg-1 hover-hover:hover:decoration-fg-1 inline-block underline decoration-1 underline-offset-3 transition-[color,translate,text-decoration-color] duration-fast hover:-translate-y-px"
                  to="/search"
                  search={{ q: "The Matrix" }}
                >
                  The Matrix?
                </Link>
              </div>
            }
          />
        ))
        .with("filter-empty", () => (
          <EmptyState
            icon="🤨"
            title="Those filters… they do nothing!"
            description={
              <>
                <span>Try changing your filters.</span>
                <Button size="sm" onClick={clearFilters}>
                  clear filters
                </Button>
              </>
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
          {(renderPhase === "results" || renderPhase === "filter-empty") &&
          (searchState.hasFailures || fastestMode.state.tag === "preview") ? (
            <p role="status" className="text-fg-3 lg:px-2.5 text-sm -my-1 lg:-my-2">
              <span className={searchState.hasFailures ? undefined : "invisible"}>
                some trackers failed. results may be incomplete.
              </span>
            </p>
          ) : null}
          {renderContent}
          <SettingsModal
            open={trackersOpen}
            onOpenChange={setTrackersOpen}
            description="choose which trackers to search."
          >
            <IndexersSection
              effective={effective}
              indexerOptions={indexers.map(({ id, name }) => ({ id, label: name }))}
              disabled={saveConfigMutation.isPending}
              pending={false}
              persistPatch={(patch) =>
                saveConfigMutation.mutate((settings) => applyChillSettingsPatch(settings, patch), {
                  onSuccess: () => void indexersQuery.refetch(),
                })
              }
            />
          </SettingsModal>
          {saveConfigMutation.error ? (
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
            className="lg:px-2.5"
            filters={filters}
            disabled={combined.status !== "success"}
            onResolutionChange={(next) => {
              setResolution(next);
              if (appSettings?.rememberQuickFilters) patchConfig({ resolutionFilters: next });
            }}
            onCodecChange={(next) => {
              setCodec(next);
              if (appSettings?.rememberQuickFilters) patchConfig({ codecFilters: next });
            }}
            onSortChange={(next) => {
              setLocalSort(next);
              patchConfig({ sortBy: next.sortBy, sortDirection: next.sortDirection });
            }}
            groupReleases={{ enabled: groupReleases, onChange: setGroupReleases }}
          />
        ) : null}
        {content}
      </section>
    </SearchShell>
  );
}
