import { useMemo } from "react";

import type { CatalogOriginInput } from "@/api/api";
import { UserErrorAlert } from "@/auth/components/user-error-alert";
import { CatalogReadError } from "@/catalog/components/catalog-read-error";
import { Skeleton } from "@/ui/components/ui/skeleton";
import { useIsDesktop } from "@/ui/hooks/use-is-desktop";
import { type Movie, type SearchResult } from "@/catalog/lib/types";
import { useMovieSearchQuery } from "@/catalog/queries/movies";
import { useSettingsQuery } from "@/queries/settings";
import { QuickFilters } from "@/components/quick-filters";
import { useSearchFilters } from "@/hooks/use-search-filters";
import { formatSearchResults } from "@/lib/search";
import { TorrentResultList, TorrentResultsEmpty } from "@/components/torrent-results";
import {
  DetailModalBody,
  DetailModalShell,
  DetailExternalLinkMeta,
  DetailGenreBadges,
  DetailModalHeader,
  DetailModalHeaderText,
  DetailRatingMeta,
  DetailResponsiveModal,
  DetailYearMeta,
  getDetailGenreTags,
} from "@/catalog/components/detail-modal";

const RESULT_SKELETON_SLOTS = Array.from({ length: 3 }, (_, i) => `result-skel-${i}`);
const EMPTY_RESULTS: SearchResult[] = [];

type Props = {
  movie: Movie;
  catalogOrigin?: CatalogOriginInput;
  onClose: () => void;
};

function MovieHeaderText({ movie, metadataTags }: { movie: Movie; metadataTags: string[] }) {
  const metadata = useMemo(
    () => (
      <>
        <DetailRatingMeta rating={movie.rating} />
        <DetailYearMeta year={movie.year} />
        <DetailExternalLinkMeta url={movie.externalUrl} />
      </>
    ),
    [movie.externalUrl, movie.rating, movie.year],
  );

  return (
    <DetailModalHeaderText titleId="movie-detail-title" title={movie.title} metadata={metadata}>
      <DetailGenreBadges genres={metadataTags} className="mt-2" />
    </DetailModalHeaderText>
  );
}

function MovieDetailContent({
  movie,
  catalogOrigin = { media: "movie", source: movie.source },
  onClose,
  isDesktop,
}: Props & { isDesktop: boolean }) {
  const settingsQuery = useSettingsQuery();
  const { filters, setResolution, setCodec, setSort, save } = useSearchFilters(
    settingsQuery,
    movie.id,
  );
  const searchQuery = useMovieSearchQuery({ movie });

  const results = searchQuery.data?.results ?? EMPTY_RESULTS;
  const metadataTags = useMemo(() => getDetailGenreTags(movie.genres), [movie.genres]);
  const visibleResults = useMemo(
    () =>
      formatSearchResults(
        results,
        filters.resolution,
        filters.codec,
        filters.other,
        filters.sortBy,
        filters.sortDirection,
      ),
    [
      results,
      filters.resolution,
      filters.codec,
      filters.other,
      filters.sortBy,
      filters.sortDirection,
    ],
  );

  return (
    <DetailModalShell isDesktop={isDesktop}>
      <DetailModalHeader
        backdropUrl={movie.backdropUrl}
        posterUrl={movie.posterUrl}
        posterAlt={movie.title}
        closeLabel="Close movie details"
        onClose={onClose}
        overview={movie.overview}
      >
        <MovieHeaderText movie={movie} metadataTags={metadataTags} />
      </DetailModalHeader>

      <DetailModalBody movieScroll>
        <QuickFilters
          filters={filters}
          inlineOnDesktop
          disabled={searchQuery.status === "pending"}
          onResolutionChange={setResolution}
          onCodecChange={setCodec}
          onSortChange={setSort}
        />

        {save.error ? <UserErrorAlert error={save.error} /> : null}
        {searchQuery.status === "pending" ? (
          <ResultsListSkeleton />
        ) : searchQuery.status === "error" ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-fg-2">
              couldn&apos;t load torrent matches for this movie yet.
            </p>
            <CatalogReadError query={searchQuery} />
          </div>
        ) : results.length === 0 ? (
          <TorrentResultsEmpty
            title="no torrent results found"
            body="searched by movie title and year, but nothing usable came back yet."
          />
        ) : (
          <>
            {visibleResults.length === 0 ? (
              <TorrentResultsEmpty
                title="no results match these filters"
                body="try a different resolution or codec to widen the result set."
              />
            ) : (
              <TorrentResultList
                results={visibleResults}
                columns={false}
                catalogOrigin={catalogOrigin}
              />
            )}
          </>
        )}
      </DetailModalBody>
    </DetailModalShell>
  );
}

function ResultsListSkeleton() {
  return (
    <div
      className="border-border-soft bg-surface-2 overflow-hidden rounded border"
      aria-hidden="true"
    >
      {RESULT_SKELETON_SLOTS.map((slot) => (
        <div
          key={slot}
          className="border-border-faint flex min-h-[8.9rem] flex-col gap-3 border-t p-3 first:border-t-0 sm:min-h-0 sm:flex-row sm:items-center"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-11/12" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
          <div className="flex items-center gap-2 sm:shrink-0">
            <Skeleton className="size-4 shrink-0" />
            <Skeleton className="h-8 flex-1 sm:w-28" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MovieDetailModal({ movie, catalogOrigin, onClose }: Props) {
  const isDesktop = useIsDesktop();
  return (
    <DetailResponsiveModal
      title={`${movie.title} details`}
      description={`Torrent results for ${movie.title} (${movie.year})`}
      onClose={onClose}
    >
      <MovieDetailContent
        key={movie.id}
        movie={movie}
        catalogOrigin={catalogOrigin}
        onClose={onClose}
        isDesktop={isDesktop}
      />
    </DetailResponsiveModal>
  );
}
