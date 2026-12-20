import { MoviesSource, TVShowsSource } from "@chill-institute/contracts/chill/v4/api_pb";
import { expect, test } from "./support/fixtures";
import {
  movie,
  bingesResponse,
  moviesResponse,
  searchResponse,
  tvShow,
  tvShowDetail,
  tvShowDetailResponse,
  tvShowSeason,
  tvShowSeasonDownloadsResponse,
  tvShowSeasonResponse,
  tvShowsResponseForSource,
  userSettings,
} from "./support/seeds";

const movies = Array.from({ length: 30 }, (_, i) =>
  movie({ id: `movie-${i}`, title: `Movie ${i}`, rating: 5 + i / 10 }),
);
const movieList = `/movies?source=${MoviesSource.IMDB_MOVIEMETER}&sort=rating-asc`;
const source = TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX;
const show = tvShow({ seasonCount: 2 });
const tvList = `/tv-shows?source=${source}&sort=rating-desc`;
const seasons = [1, 2].map((seasonNumber) =>
  tvShowSeason({ seasonNumber, name: `Season ${seasonNumber}` }),
);

test.beforeEach(async ({ authenticatedPage: page, mockRpc }) => {
  await mockRpc({
    ListBinges: bingesResponse([]),
    GetUserSettings: userSettings({ tvShowsSource: source }),
    GetMovies: moviesResponse(movies),
    Search: searchResponse("Movie 29 2010", []),
    GetTVShows: tvShowsResponseForSource(source, [show]),
    GetTVShowDetail: tvShowDetailResponse(tvShowDetail({ seasonCount: 2 }), seasons),
    GetTVShowSeasonDownloads: tvShowSeasonDownloadsResponse(undefined, []),
  });
  await page.route("**/chill.v4.UserService/GetTVShowSeason", async (route) => {
    const season = Number(route.request().postDataJSON().seasonNumber);
    await route.fulfill({
      json: tvShowSeasonResponse(show.imdbId, season, seasons[season - 1], []),
    });
  });
  await page.goto("/");
  await expect(page.getByText("Welcome to The Institute")).toBeVisible();
});

test("movie Close restores the scrolled poster and Back leaves the catalog", async ({
  authenticatedPage: page,
}) => {
  await page.goto(movieList);
  const poster = page.locator('[data-slot="poster-card"]').filter({ hasText: "Movie 29" });
  await poster.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(300);
  await poster.click();
  await page.getByRole("button", { name: "Close movie details" }).click();
  await expect(page).toHaveURL(movieList);
  await expect(poster.locator("a[id^=poster-]")).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(scroll, 0);
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("TV Escape returns to the list after season change and reload, then Back leaves", async ({
  authenticatedPage: page,
}) => {
  await page.goto(tvList);
  const poster = page.locator('[data-slot="poster-card"]');
  await poster.click();
  await page.getByRole("tab", { name: "Season 2" }).click();
  await expect(page).toHaveURL(/season=2/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Season 2" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(tvList);
  await expect(poster.locator("a[id^=poster-]")).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL("/");
});

for (const [detail, list, label] of [
  [movieList.replace("?", "/movie-29?"), movieList, "Close movie details"],
  [tvList.replace("?", `/${show.imdbId}?`) + "&season=2", tvList, "Close TV show details"],
] as const) {
  test(`${label} replaces a cold detail link before Back`, async ({ authenticatedPage: page }) => {
    await page.goto(detail);
    await page.getByRole("button", { name: label }).click();
    await expect(page).toHaveURL(list);
    await page.goBack();
    await expect(page).toHaveURL("/");
  });
}

test("stale seasons select a real season before either read", async ({
  authenticatedPage: page,
}) => {
  const requests: number[] = [];
  page.on("request", (request) => {
    if (request.url().includes("UserService/GetTVShowSeason"))
      requests.push(request.postDataJSON().seasonNumber);
  });
  await page.goto(`/tv-shows/${show.imdbId}?season=999`);
  await expect(page.getByRole("tab", { name: "Season 1" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page).toHaveURL(/season=1(&|$)/);
  await expect.poll(() => requests.length).toBeGreaterThanOrEqual(2);
  expect([...new Set(requests)]).toEqual([1]);
});
