import * as v from "valibot";
import { createFileRoute } from "@tanstack/react-router";

import { movieCatalogSearchSchema } from "@/routes/-search-params";
import { MovieDetailRoute } from "@/routes/-movie-detail-route";

export const Route = createFileRoute("/movies/$id")({
  validateSearch: v.object({
    ...movieCatalogSearchSchema.entries,
    title: v.fallback(v.optional(v.pipe(v.string(), v.trim(), v.maxLength(240))), undefined),
  }),
  component: MovieDetailRoute,
});
