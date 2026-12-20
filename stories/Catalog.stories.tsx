import {
  moviesResponse,
  movie as makeMovie,
  searchResponse,
  tvShowDetail,
  tvShowDetailResponse,
  tvShowsResponse,
} from "../e2e/support/seeds";
import { page, clickButtons } from "./page";

export default { title: "Pages/Catalog" };
const movie = "/movies/m1";
const show = "/tv-shows/tt9000003";
export const Movies = page("/movies");
export const MoviesByDate = page("/movies?sort=date-desc");
export const MoviesLoading = page("/movies", { loading: "GetMovies" });
export const MoviesEmpty = page("/movies", { responses: { GetMovies: moviesResponse([]) } });
export const MoviesError = page("/movies", { failOnce: "GetMovies" });
export const MovieDetails = page(movie);
export const MovieSearchLoading = page(movie, { loading: "Search" });
export const MovieSearchError = page(movie, { failure: "Search" });
export const TvShows = { name: "TV Shows", ...page("/tv-shows") };
export const TvShowsByDate = { name: "TV Shows by Date", ...page("/tv-shows?sort=date-desc") };
export const TvShowsLoading = {
  name: "TV Shows Loading",
  ...page("/tv-shows", { loading: "GetTVShows" }),
};
export const TvShowsEmpty = {
  name: "TV Shows Empty",
  ...page("/tv-shows", { responses: { GetTVShows: tvShowsResponse([]) } }),
};
export const TvShowsError = {
  name: "TV Shows Error",
  ...page("/tv-shows", { failure: "GetTVShows" }),
};
export const ShowDetails = { name: "TV Show Details", ...page(show) };
export const SeasonLoading = page(show, { loading: "GetTVShowSeason" });
export const SeasonError = page(show, { failure: "GetTVShowSeason" });
export const NoSeasons = page(show, {
  responses: {
    GetTVShowDetail: tvShowDetailResponse(
      tvShowDetail({ title: "Synthetic Show Gamma", seasonCount: 0 }),
      [],
    ),
  },
});
export const ExpandedSynopsis = {
  ...page(movie, {
    responses: {
      GetMovies: moviesResponse([movieFixture()]),
      Search: searchResponse("Synthetic Feature Alpha 2010", []),
    },
  }),
  play: clickButtons("show more of the synopsis"),
};
function movieFixture() {
  return makeMovie({
    id: "m1",
    title: "Synthetic Feature Alpha",
    titlePretty: "Synthetic Feature Alpha",
    year: 2010,
    overview:
      "A field team follows a strange signal through an abandoned relay station. The lights have been out for years, but the instruments still record the same transmission every night. The team traces it to a room that does not appear on the plans. Inside, an old radio is broadcasting their own conversations from tomorrow. One by one, they hear themselves leave the station. The last voice belongs to a technician who disappeared before the team was even assembled. She asks them to leave the transmitter running until dawn.",
  });
}
export const UnlistedMovie = page("/movies/retired?title=Synthetic%20Feature%20Gamma%202014");
