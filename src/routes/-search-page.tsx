import { Link, getRouteApi, useRouter, useLocation } from "@tanstack/react-router";
import { Code, ConnectError } from "@connectrpc/connect";
import { match } from "ts-pattern";

import { SignInRedirect } from "@/auth/components/sign-in-redirect";
import { UserErrorAlert } from "@/auth/components/user-error-alert";
import { isBackendUnavailableError, isRateLimitedError, localizeError } from "@/auth/errors";
import { SearchError } from "@/components/search-stream-notices";
import { recoveryTriggerId, settingsMask } from "@/components/shell-settings-menu";
import { Button } from "@/ui/components/ui/button";
import { QuickFilters } from "@/components/quick-filters";
import { SearchLoading } from "@/components/search-loading";
import { SearchResults } from "@/components/search-results";
import { SearchShell } from "@/components/search-shell";
import { useAuth } from "@/auth/auth";
import { EmptyState } from "@/ui/components/empty-state";
import { useGroupReleases } from "@/hooks/use-group-releases";
import { SortDirection, type ChillSettings } from "@/lib/types";
import { useSearch } from "@/hooks/use-search";
import { LiveTrackers } from "@/queries/search";
import { defaultSortDirection, normalizeQuery } from "@/lib/search";

const routeApi = getRouteApi("/search");

export function SearchPage() {
  const router = useRouter();
  const settingsOpen = useLocation({ select: (location) => !!location.state.settings });
  const searchParams = routeApi.useSearch();
  const auth = useAuth();
  const submittedQuery = normalizeQuery(searchParams.q ?? "");

  const search = useSearch(submittedQuery);
  const {
    filters,
    save: saveConfigMutation,
    setResolution,
    setCodec,
    setSort: setLocalSort,
    clearFilters,
  } = search.controls;
  const [groupReleases, setGroupReleases] = useGroupReleases();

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

  const combined = search.setup;

  const content = match(combined)
    .with({ status: "pending" }, () => (submittedQuery.length > 0 ? <SearchLoading /> : null))
    .with({ status: "error" }, (q) => (
      <div className="mx-auto w-full max-w-2xl">
        <UserErrorAlert error={q.error} pending={search.refreshing} onRetry={search.retry} />
      </div>
    ))
    .with({ status: "success" }, ({ hasTrackers, titleBehavior }) => {
      const renderContent = match(search.status)
        .with("idle", () => null)
        .with("loading", () => <SearchLoading />)
        .with("no-trackers", () => (
          <EmptyState
            icon="📡"
            title={hasTrackers ? "no trackers enabled." : "no trackers available."}
            description={hasTrackers ? "Pick a tracker so we know where to look." : undefined}
            action={
              hasTrackers ? (
                <Button
                  id={recoveryTriggerId}
                  size="sm"
                  onClick={() => {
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
                <Button size="sm" disabled={search.refreshing} onClick={search.retry}>
                  try again
                </Button>
              )
            }
          />
        ))
        .with("failed", () => {
          const error = search.firstError;
          if (
            error instanceof ConnectError &&
            error.code === Code.InvalidArgument &&
            (error.metadata.get("chill-error-code") === "invalid_query" ||
              error.rawMessage === "invalid query")
          ) {
            return <UserErrorAlert className="mx-auto w-full max-w-2xl" error={error} />;
          }
          const message = search.someAvailable
            ? "No matches found. Some sources were unavailable."
            : isBackendUnavailableError(error) || isRateLimitedError(error)
              ? localizeError(error).message.toLowerCase()
              : "Search is temporarily unavailable.";
          return (
            <EmptyState
              icon="📡"
              title={search.error?.message ?? message}
              action={
                search.error && !search.error.retryable ? undefined : (
                  <Button size="sm" onClick={search.retry}>
                    try again
                  </Button>
                )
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
              search.count === 1 ? "We found one release." : `We found ${search.count} releases.`
            }
            description={
              search.count === 1
                ? "Your filters ruled it out."
                : search.count === 2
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
            results={search.results}
            sortBy={filters.sortBy}
            sortDirection={filters.sortDirection}
            titleBehavior={titleBehavior}
            groupReleases={groupReleases}
            onSort={setSort}
          />
        ))
        .exhaustive();

      return (
        <>
          {search.error && search.count > 0 ? (
            <SearchError
              error={search.error}
              onRetry={search.retry}
              className="mx-auto w-full max-w-7xl"
            />
          ) : null}
          {renderContent}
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
    <LiveTrackers value={search.trackers}>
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
              onResolutionChange={setResolution}
              onCodecChange={setCodec}
              onSortChange={setLocalSort}
              groupReleases={{ enabled: groupReleases, onChange: setGroupReleases }}
            />
          ) : null}
          {content}
        </section>
      </SearchShell>
    </LiveTrackers>
  );
}
