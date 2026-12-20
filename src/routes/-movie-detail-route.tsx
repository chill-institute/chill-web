import { getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";

import { MovieDetailModal } from "@/catalog/components/movie-detail-modal";
import { useMoviesQuery } from "@/catalog/queries/movies";
import { useSettingsQuery } from "@/catalog/queries/settings";
import { toCatalogAppSettings } from "@/catalog/lib/types";
import { NotFoundScreen } from "@/ui/components/not-found-screen";
import { useCatalogClose } from "@/routes/-catalog-history";

const routeApi = getRouteApi("/movies/$id");

function MovieDetailRoute() {
  const { id } = routeApi.useParams();
  const { source, sort } = routeApi.useSearch();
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
    return (
      <div className="fixed inset-0 z-40 overflow-y-auto bg-app">
        <NotFoundScreen
          homeHref={router.buildLocation({ to: "/movies", search: { source, sort } }).href}
          homeLabel="back to movies"
        />
      </div>
    );
  }

  return <MovieDetailModal movie={movie} onClose={close} />;
}

export { MovieDetailRoute };
