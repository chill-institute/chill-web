import { NotFoundScreen } from "@/ui/components/not-found-screen";
import { getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";

import { MovieDetailModal } from "@/catalog/components/movie-detail-modal";
import { useMoviesQuery } from "@/catalog/queries/movies";
import { useSettingsQuery } from "@/catalog/queries/settings";
import { toCatalogAppSettings } from "@/catalog/lib/types";
import { ResponsiveModal } from "@/ui/components/responsive-modal";
import { Button, ButtonLink } from "@/ui/components/ui/button";
import { useCatalogClose } from "@/routes/-catalog-history";

const routeApi = getRouteApi("/movies/$id");

function MovieDetailRoute() {
  const { id } = routeApi.useParams();
  const { source, sort, title } = routeApi.useSearch();
  const navigate = useNavigate();
  const router = useRouter();

  const configQuery = useSettingsQuery();
  const appSettings = configQuery.data ? toCatalogAppSettings(configQuery.data) : undefined;
  const activeSource = source ?? appSettings?.moviesSource;
  const sourceReady = source === undefined || appSettings?.moviesSource === source;
  const moviesQuery = useMoviesQuery({
    enabled: configQuery.status === "success" && sourceReady,
    source: activeSource,
  });

  const close = useCatalogClose(
    "/movies",
    id,
    () =>
      void navigate({ to: "/movies", search: { source, sort }, replace: true, resetScroll: false }),
  );

  if (configQuery.status !== "success" || moviesQuery.status !== "success") return null;
  if (moviesQuery.data.source !== activeSource) return null;

  const movie = moviesQuery.data.movies.find((m) => m.id === id);
  if (!movie) {
    const q =
      title ||
      (/^tt\d{7,8}$/.test(id)
        ? id
        : id
            .match(/^(.+)-(\d{4})$/)
            ?.slice(1)
            .join(" "));
    if (!q) {
      return (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-app">
          <NotFoundScreen
            homeHref={router.buildLocation({ to: "/movies", search: { source, sort } }).href}
            homeLabel="back to movies"
          />
        </div>
      );
    }

    return (
      <ResponsiveModal
        open
        visibleTitle
        title="movie no longer listed"
        onOpenChange={(open) => {
          if (!open) close();
        }}
        desktopContentClassName="top-1/2 left-1/2 w-[min(92vw,448px)] -translate-x-1/2 -translate-y-1/2"
        desktopContentVariant="panel"
      >
        <div className="flex flex-col gap-4 p-6">
          <h2 className="font-serif text-2xl">movie no longer listed</h2>
          <p className="wrap-anywhere">“{q}” isn’t in this catalog. You can still search for it.</p>
          <div className="flex flex-wrap justify-end gap-3">
            <Button onClick={close}>back to movies</Button>
            <ButtonLink
              variant="primary"
              href={router.buildLocation({ to: "/search", search: { q } }).href}
            >
              search for this movie
            </ButtonLink>
          </div>
        </div>
      </ResponsiveModal>
    );
  }

  return <MovieDetailModal movie={movie} onClose={close} />;
}

export { MovieDetailRoute };
