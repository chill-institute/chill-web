import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useIsMutating } from "@tanstack/react-query";
import { Link, useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { match } from "ts-pattern";

import { MoviesSource, TVShowsSource } from "@chill-institute/contracts/chill/v4/api_pb";

import { MoviePosterActions } from "@/catalog/components/movie-poster-actions";
import { CatalogSortSelect } from "@/catalog/components/catalog-sort-select";
import {
  catalogSortFromProto,
  catalogSortToProto,
  sortCatalog,
  type CatalogSort,
} from "@/catalog/lib/sort";
import { MoviesSourceSelect } from "@/catalog/components/movies-source-select";
import { TVShowsSourceSelect } from "@/catalog/components/tv-shows-source-select";
import { ShellSettingsMenu } from "@/components/shell-settings-menu";
import { InstituteBrand, InstituteTabs } from "@/components/top-nav";
import { UserErrorAlert } from "@/auth/components/user-error-alert";
import { CatalogReadError } from "@/catalog/components/catalog-read-error";
import { Button } from "@/ui/components/ui/button";
import { EmptyState } from "@/ui/components/empty-state";
import { Skeleton } from "@/ui/components/ui/skeleton";
import { StickyHeader } from "@/ui/components/sticky-header";
import { PosterCard } from "@/ui/components/poster-card";
import { InstituteFooter } from "@/ui/components/institute-footer";
import { SortRow } from "@/ui/components/sort-row";
import { SignInRedirect } from "@/auth/components/sign-in-redirect";
import { useAuth } from "@/auth/auth";
import { USER_SETTINGS_MUTATION_KEY } from "@/queries/settings-mutation";

import { useMoviesQuery } from "@/catalog/queries/movies";
import { useSaveSettings, useSettingsQuery } from "@/catalog/queries/settings";
import { useTVShowsQuery } from "@/catalog/queries/tv-shows";
import {
  moviesSourceLabels,
  getTVShowsSourceLabel,
  moviesSources,
  tvShowsSources,
  applyCatalogAppSettingsPatch,
  toCatalogAppSettings,
  type CatalogAppSettings,
} from "@/catalog/lib/types";

type CatalogTab = "movies" | "tv-shows";

const PRIORITY_POSTER_COUNT = 5;

type CatalogPageProps = {
  tab: CatalogTab;
};

export function CatalogPage({ tab }: CatalogPageProps) {
  const auth = useAuth();
  const navigate = useNavigate();
  const router = useRouter();
  const search = useSearch({ strict: false });
  const moviesURLSource =
    tab === "movies" && typeof search.source === "number"
      ? (search.source as MoviesSource)
      : undefined;
  const tvShowsURLSource =
    tab === "tv-shows" && typeof search.source === "number"
      ? (search.source as TVShowsSource)
      : undefined;

  const configQuery = useSettingsQuery();
  const saveConfigMutation = useSaveSettings();
  const saveSource = useSaveSettings();
  const settingsMutationPending = useIsMutating({ mutationKey: USER_SETTINGS_MUTATION_KEY }) > 0;
  const appSettings = configQuery.data ? toCatalogAppSettings(configQuery.data) : undefined;
  const sort = search.sort ?? catalogSortFromProto(appSettings?.sort);
  const effectiveMoviesSource = moviesURLSource ?? appSettings?.moviesSource;
  const effectiveTVShowsSource = tvShowsURLSource ?? TVShowsSource.TV_SHOWS_SOURCE_ALL_PROVIDERS;
  const settingsSettledForCatalog =
    configQuery.status === "success" && !configQuery.isFetching && !settingsMutationPending;
  const shouldFetchURLMovies =
    tab === "movies" &&
    moviesURLSource !== undefined &&
    !settingsMutationPending &&
    (appSettings === undefined || appSettings.moviesSource === moviesURLSource);
  const shouldFetchCatalog =
    tab === "tv-shows" || shouldFetchURLMovies || settingsSettledForCatalog;
  const moviesQuery = useMoviesQuery({
    enabled: shouldFetchCatalog && tab === "movies",
    source: effectiveMoviesSource,
  });
  const tvShowsQuery = useTVShowsQuery({
    enabled: shouldFetchCatalog && tab === "tv-shows",
    source: effectiveTVShowsSource,
  });

  function selectMovieSource(moviesSource: MoviesSource) {
    saveSource.mutate((settings) => applyCatalogAppSettingsPatch(settings, { moviesSource }), {
      onError: () => {
        const location = router.state.location;
        if (location.pathname !== "/movies" && location.pathname !== "/movies/") return;
        if (!("source" in location.search) || location.search.source !== moviesSource) return;
        void navigate({
          to: "/movies",
          search: (prev) => ({ ...prev, source: undefined }),
          replace: true,
        });
      },
    });
    void navigate({
      to: "/movies",
      search: (prev) => ({ ...prev, source: moviesSource }),
      replace: true,
    });
  }

  function renderCatalog(selectedMoviesSource: MoviesSource, selectedTVShowsSource: TVShowsSource) {
    const sourceSelector =
      tab === "movies" ? (
        <MoviesSourceSelect value={selectedMoviesSource} onChange={selectMovieSource} />
      ) : (
        <TVShowsSourceSelect
          value={selectedTVShowsSource}
          onChange={(tvShowsSource) => {
            void navigate({
              to: "/tv-shows",
              search: (prev) => ({ ...prev, source: tvShowsSource }),
              replace: true,
            });
          }}
        />
      );

    const waitingForMovies =
      !shouldFetchCatalog && moviesQuery.data?.source !== selectedMoviesSource;
    const activeContent = waitingForMovies ? (
      <PosterGridSkeleton tab={tab} />
    ) : tab === "movies" ? (
      <MoviesContent
        query={moviesQuery}
        sort={sort}
        source={selectedMoviesSource}
        onPickAnotherSource={selectMovieSource}
      />
    ) : (
      <TVShowsContent
        query={tvShowsQuery}
        sort={sort}
        source={selectedTVShowsSource}
        onPickAnotherSource={(next) => {
          void navigate({
            to: "/tv-shows",
            search: (prev) => ({ ...prev, source: next }),
            replace: true,
          });
        }}
      />
    );

    return (
      <HomeShell tab={tab}>
        <PageHeading tab={tab}>
          <SortRow className="mb-0 grid grid-cols-2 gap-2 min-[375px]:grid-cols-[3fr_2fr] sm:flex sm:justify-end lg:mb-0">
            {sourceSelector}
            <CatalogSortSelect
              value={sort}
              onChange={(next) => {
                saveConfigMutation.mutate((settings) =>
                  applyCatalogAppSettingsPatch(settings, { sort: catalogSortToProto(next) }),
                );
                void navigate({
                  to: tab === "movies" ? "/movies" : "/tv-shows",
                  search: (prev) => ({ ...prev, sort: next }),
                  replace: true,
                });
              }}
            />
          </SortRow>
        </PageHeading>

        {saveSource.error ? <UserErrorAlert className="mb-4" error={saveSource.error} /> : null}
        {activeContent}

        {configQuery.status === "error" ? (
          <CatalogReadError className="mt-4" query={configQuery} />
        ) : null}
        {saveConfigMutation.error ? (
          <UserErrorAlert className="mt-4" error={saveConfigMutation.error} />
        ) : null}
      </HomeShell>
    );
  }

  if (!auth.isAuthenticated) {
    return <SignInRedirect />;
  }

  if (tab === "tv-shows") {
    return renderCatalog(effectiveMoviesSource ?? moviesSources[0], effectiveTVShowsSource);
  }

  if (moviesURLSource !== undefined) {
    return renderCatalog(moviesURLSource, effectiveTVShowsSource);
  }

  return match(configQuery)
    .with({ status: "pending" }, () => (
      <HomeShell tab={tab}>
        <PageHeading tab={tab}>
          <SortRowSkeleton />
        </PageHeading>
        <PosterGridSkeleton tab={tab} />
      </HomeShell>
    ))
    .with({ status: "error" }, (query) => (
      <HomeShell tab={tab}>
        <PageHeading tab={tab}>
          <div className="h-8" />
        </PageHeading>
        <div className="mt-2">
          <CatalogReadError query={query} />
        </div>
      </HomeShell>
    ))
    .with({ status: "success" }, (query) => {
      const config = toCatalogAppSettings(query.data);
      return renderCatalog(effectiveMoviesSource ?? config.moviesSource, effectiveTVShowsSource);
    })
    .exhaustive();
}

function HomeShell({ tab, children }: { tab: CatalogTab; children: ReactNode }) {
  const brand = useMemo(() => <InstituteBrand />, []);
  const tabs = useMemo(() => <InstituteTabs active={tab} />, [tab]);
  const right = useMemo(() => <ShellSettingsMenu />, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <StickyHeader brand={brand} tabs={tabs} right={right} />
      <main className="mx-auto flex min-h-svh w-full max-w-7xl flex-1 flex-col px-4 sm:px-5">
        {children}
      </main>
      <InstituteFooter />
    </div>
  );
}

function PageHeading({ tab, children }: { tab: CatalogTab; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 pt-5 pb-3.5 sm:flex-row sm:items-end sm:justify-between sm:gap-4 sm:pt-7">
      <h1 className="m-0 text-2xl leading-none sm:text-3xl">
        {tab === "movies" ? "movies" : "tv shows"}
      </h1>
      {children ? <div className="w-full sm:ml-auto sm:w-auto">{children}</div> : null}
    </div>
  );
}

type MoviesContentProps = {
  query: ReturnType<typeof useMoviesQuery>;
  source: CatalogAppSettings["moviesSource"];
  sort: CatalogSort;
  onPickAnotherSource: (source: MoviesSource) => void;
};

function MoviesContent({ query, source, sort, onPickAnotherSource }: MoviesContentProps) {
  return match(query)
    .with({ status: "pending" }, () => <PosterGridSkeleton tab="movies" />)
    .with({ status: "error" }, (movies) =>
      movies.isFetching ? (
        <PosterGridSkeleton tab="movies" />
      ) : (
        <CatalogReadError className="mt-2" query={movies} />
      ),
    )
    .with({ status: "success" }, (movies) => {
      if (movies.data.source !== source) return <PosterGridSkeleton tab="movies" />;
      if (movies.data.movies.length === 0) {
        if (movies.isFetching) return <PosterGridSkeleton tab="movies" />;
        const next = cycleSource(moviesSources, source);
        return (
          <EmptyState
            icon="🍿"
            title={`${moviesSourceLabels[source]} came up empty.`}
            action={
              <Button onClick={() => onPickAnotherSource(next)}>
                try {moviesSourceLabels[next]}
              </Button>
            }
          />
        );
      }
      return (
        <PosterGrid>
          {sortCatalog(movies.data.movies, sort, (movie) => movie.releaseDate).map(
            (movie, index) => (
              <PosterCard
                key={movie.id}
                className="animate-reveal"
                style={{ "--reveal-delay": `${staggerDelayMs(index)}ms` } as CSSProperties}
                title={movie.title}
                image={movie.posterUrl ?? null}
                imageFetchPriority={index < PRIORITY_POSTER_COUNT ? "high" : "auto"}
                imageLoading={index < PRIORITY_POSTER_COUNT ? "eager" : "lazy"}
                rating={movie.rating ? movie.rating.toFixed(1) : "N/A"}
                ratingHref={movie.externalUrl || undefined}
                year={movie.year != null ? String(movie.year) : null}
                render={
                  <Link
                    to="/movies/$id"
                    id={`poster-${movie.id}`}
                    state={{ catalogFrom: "/movies" }}
                    params={{ id: movie.id }}
                    search={({ source, sort }) => ({
                      source,
                      sort,
                      title: [movie.title, movie.year || null].filter(Boolean).join(" "),
                    })}
                    resetScroll={false}
                  />
                }
                footer={<MoviePosterActions movie={movie} />}
              />
            ),
          )}
        </PosterGrid>
      );
    })
    .exhaustive();
}

type TVShowsContentProps = {
  query: ReturnType<typeof useTVShowsQuery>;
  source: CatalogAppSettings["tvShowsSource"];
  sort: CatalogSort;
  onPickAnotherSource: (source: TVShowsSource) => void;
};

function TVShowsContent({ query, source, sort, onPickAnotherSource }: TVShowsContentProps) {
  return match(query)
    .with({ status: "pending" }, () => <PosterGridSkeleton tab="tv-shows" />)
    .with({ status: "error" }, (shows) =>
      shows.isFetching ? (
        <PosterGridSkeleton tab="tv-shows" />
      ) : (
        <CatalogReadError className="mt-2" query={shows} />
      ),
    )
    .with({ status: "success" }, (shows) => {
      if (shows.data.source !== source) return <PosterGridSkeleton tab="tv-shows" />;
      if (shows.data.shows.length === 0) {
        if (shows.isFetching) return <PosterGridSkeleton tab="tv-shows" />;
        const next = cycleSource(tvShowsSources, source);
        const all = source === TVShowsSource.TV_SHOWS_SOURCE_ALL_PROVIDERS;
        return (
          <EmptyState
            icon="📺"
            title={
              all
                ? "No shows in the combined list."
                : `${getTVShowsSourceLabel(source)} came up empty.`
            }
            description={all ? "Let’s check one provider at a time." : undefined}
            action={
              <Button onClick={() => onPickAnotherSource(next)}>
                try {getTVShowsSourceLabel(next)}
              </Button>
            }
          />
        );
      }
      return (
        <PosterGrid>
          {sortCatalog(shows.data.shows, sort, (show) => show.firstAirDate).map((show, index) => (
            <PosterCard
              key={show.imdbId}
              className="animate-reveal"
              style={{ "--reveal-delay": `${staggerDelayMs(index)}ms` } as CSSProperties}
              title={show.title}
              image={show.posterUrl ?? null}
              imageFetchPriority={index < PRIORITY_POSTER_COUNT ? "high" : "auto"}
              imageLoading={index < PRIORITY_POSTER_COUNT ? "eager" : "lazy"}
              rating={show.rating ? show.rating.toFixed(1) : "N/A"}
              ratingHref={show.externalUrl || undefined}
              year={show.year != null ? String(show.year) : null}
              render={
                <Link
                  to="/tv-shows/$id"
                  id={`poster-${show.imdbId}`}
                  state={{ catalogFrom: "/tv-shows" }}
                  params={{ id: show.imdbId }}
                  search={(prev) => ({ ...prev, season: 1 })}
                  resetScroll={false}
                />
              }
            />
          ))}
        </PosterGrid>
      );
    })
    .exhaustive();
}

function PosterGrid({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-3 pb-8 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
      {children}
    </div>
  );
}

function staggerDelayMs(index: number) {
  return Math.min(index * 25, 350);
}

const POSTER_SKELETON_SLOTS = Array.from({ length: 10 }, (_, i) => `poster-skel-${i}`);

function PosterGridSkeleton({ tab }: { tab: CatalogTab }) {
  return (
    <div className="grid grid-cols-2 gap-3 pb-8 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
      {POSTER_SKELETON_SLOTS.map((slot) => (
        <article
          key={slot}
          className="border-border-strong bg-surface flex flex-col overflow-hidden rounded border max-sm:nth-[n+7]:hidden sm:max-md:nth-[n+7]:hidden md:max-lg:nth-[n+9]:hidden"
        >
          <div className="border-border-strong relative aspect-[2/3] w-full border-b">
            <Skeleton shape="none" className="absolute inset-0" />
          </div>
          <div className="flex flex-col gap-2 px-3 pt-2.5 pb-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Skeleton className="h-5 w-3/4 sm:h-[22.5px]" />
              <Skeleton className="h-6 w-full sm:h-5" />
            </div>
            {tab === "movies" ? <Skeleton className="h-6 w-full sm:size-7 sm:shrink-0" /> : null}
          </div>
        </article>
      ))}
    </div>
  );
}

function SortRowSkeleton() {
  return (
    <SortRow className="mb-0 grid grid-cols-2 gap-2 min-[375px]:grid-cols-[3fr_2fr] sm:flex sm:justify-end lg:mb-0">
      <Skeleton className="h-8 w-full sm:w-52" />
      <Skeleton className="h-8 w-full sm:w-40" />
    </SortRow>
  );
}

function cycleSource<T extends number>(list: readonly [T, ...T[]], current: T): T {
  return list[list.indexOf(current) + 1] ?? list[0];
}
