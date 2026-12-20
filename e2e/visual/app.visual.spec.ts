import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  MoviesSource,
  SearchResultDisplayBehavior,
} from "@chill-institute/contracts/chill/v4/api_pb";
import type { Page } from "@playwright/test";

import { expect, test } from "../support/fixtures";
import { stableElementBox } from "../support/layout";
import {
  binge,
  bingesResponse,
  downloadFolderResponse,
  indexer,
  indexersResponse,
  movie,
  moviesResponse,
  searchResponse,
  searchResult,
  tvShow,
  tvShowDetail,
  tvShowDetailResponse,
  tvShowDownload,
  tvShowEpisode,
  tvShowSeason,
  tvShowSeasonDownloadsResponse,
  tvShowSeasonResponse,
  tvShowsResponse,
  userFile,
  userSettings,
} from "../support/seeds";

const visualStylePath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "visual-stability.css",
);

const visualOptions = {
  animations: "disabled" as const,
  caret: "hide" as const,
  fullPage: true,
  maxDiffPixelRatio: 0.035,
  stylePath: visualStylePath,
};

const pagePanelOptions = {
  animations: "disabled",
  caret: "hide",
  stylePath: visualStylePath,
  maxDiffPixels: 60,
} as const;

const panelVisualOptions = { ...visualOptions, fullPage: false, maxDiffPixelRatio: 0.005 };

const movies = [
  movie({
    id: "m1",
    title: "Synthetic Feature Alpha",
    titlePretty: "Synthetic Feature Alpha",
    year: 2010,
    rating: 8.8,
    genres: ["Science Fiction", "Action"],
    overview:
      "A night-shift archivist finds a signal buried in decades of station logs. " +
      "Every answer she decodes points to a broadcast that has not happened yet, " +
      "and the people who sent it are running out of time to be believed. " +
      "She has until the next transmission window to convince anyone that the " +
      "future is calling, and that it sounds exactly like her own voice.",
    posterUrl: "/test/poster.svg",
    source: MoviesSource.IMDB_MOVIEMETER,
  }),
  movie({
    id: "m2",
    title: "Synthetic Feature Beta",
    titlePretty: "Synthetic Feature Beta",
    year: 2014,
    rating: 8.7,
    genres: ["Drama"],
    posterUrl: "/test/poster.svg",
    source: MoviesSource.IMDB_MOVIEMETER,
  }),
];

const tvShows = [
  tvShow({
    imdbId: "tt9000003",
    title: "Synthetic Show Gamma",
    year: 2025,
    rating: 8.5,
    posterUrl: "/test/poster.svg",
  }),
];

function errorResponse(message = "Service temporarily unavailable. Please try again shortly.") {
  return {
    code: "unavailable",
    message,
  };
}

function defaultMethods(overrides?: Record<string, unknown>) {
  return {
    GetUserSettings: userSettings({
      searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
    }),
    GetMovies: moviesResponse(movies),
    GetTVShows: tvShowsResponse([]),
    ListBinges: bingesResponse([]),
    GetIndexers: indexersResponse([
      indexer({ id: "tracker-one", name: "Tracker One" }),
      indexer({ id: "tracker-two", name: "Tracker Two" }),
    ]),
    GetUserProfile: {
      userId: "visual-user",
      username: "visual",
      avatarUrl: "",
      email: "visual@example.test",
    },
    GetDownloadFolder: downloadFolderResponse(userFile({ id: 0n, name: "your files" })),
    ...overrides,
  };
}

async function freezeVisualClock(page: Page) {
  await page.clock.setFixedTime(new Date("2026-05-20T12:00:00Z"));
}

test("sign-in page", async ({ page }) => {
  await freezeVisualClock(page);
  await page.goto("/sign-in");
  await expect(
    page.getByRole("main").getByRole("button", { name: "sign in with put.io" }),
  ).toBeVisible();
  await expect(page).toHaveScreenshot("sign-in-page.png", pagePanelOptions);
});

test("sign-in session expired", async ({ page }) => {
  await freezeVisualClock(page);
  await page.goto("/sign-in?error=SessionExpired&callbackUrl=/movies");
  await expect(page.getByText("your session expired. sign in again to keep going.")).toBeVisible();
  await expect(page).toHaveScreenshot("sign-in-session-expired.png", pagePanelOptions);
});

test("chilly token page", async ({ authenticatedPage }) => {
  await freezeVisualClock(authenticatedPage);
  await authenticatedPage.goto("/auth/chilly-token");
  await expect(
    authenticatedPage.getByRole("heading", { name: "Get your chilly token!" }),
  ).toBeVisible();
  await expect(authenticatedPage.getByLabel("chill-institute-token")).toBeVisible();
  await expect(authenticatedPage).toHaveScreenshot("chilly-token-page.png", pagePanelOptions);
});

test("backend unavailable screen", async ({ page }) => {
  await freezeVisualClock(page);
  await page.unroute("**/healthz");
  await page.route("**/healthz", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ status: "unavailable" }),
    });
  });

  await page.goto("/movies");

  await expect(
    page.getByRole("heading", { name: "The Institute is having a moment…" }),
  ).toBeVisible();
  await expect(page).toHaveScreenshot("backend-unavailable-screen.png", pagePanelOptions);
});

test("app error fallback", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc({ GetUserSettings: userSettings() });

  await authenticatedPage.goto("/debug/crash");

  await expect(
    authenticatedPage.getByRole("heading", { name: "Something went wrong." }),
  ).toBeVisible();
  await expect(authenticatedPage).toHaveScreenshot("app-error-fallback.png", pagePanelOptions);
});

test("not found screen", async ({ page }) => {
  await freezeVisualClock(page);
  await page.goto("/definitely-not-here");
  await expect(page.getByRole("heading", { name: "page not found" })).toBeVisible();
  const back = page.getByRole("button", { name: "go back" });
  await expect(page.getByRole("link", { name: "go home" })).toHaveCSS(
    "border-color",
    await back.evaluate((button) => getComputedStyle(button).borderColor),
  );
  await expect(page).toHaveScreenshot("not-found-screen.png", pagePanelOptions);
});

test("home latest binge", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(
    defaultMethods({
      ListBinges: bingesResponse(
        [
          binge(),
          binge({ id: "binge-older", title: "Comfort rewatches", items: [binge().items[0]] }),
        ],
        { canCurate: true, curatorName: "the night shift" },
      ),
    }),
  );
  await authenticatedPage.goto("/");
  await expect(
    authenticatedPage.getByRole("heading", { name: "Signals in the dark" }),
  ).toBeVisible();
  await expect(authenticatedPage.getByText("season one only")).toBeVisible();
  await expect(authenticatedPage).toHaveScreenshot("home-latest-binge.png", visualOptions);
});

test("binge editor", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(
    defaultMethods({
      ListBinges: bingesResponse([binge()], { canCurate: true, curatorName: "the night shift" }),
    }),
  );
  await authenticatedPage.goto("/");
  await authenticatedPage.getByRole("button", { name: "Edit this binge" }).click();
  const editor = authenticatedPage.getByRole("dialog");
  await expect(editor.locator('[data-slot="binge-editor-item"]')).toHaveCount(2);
  await expect(editor.getByLabel("note for Synthetic Show Gamma")).toHaveValue("season one only");
  await expect(authenticatedPage).toHaveScreenshot("binge-editor.png", panelVisualOptions);
});

test("PWA update prompt", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(defaultMethods());
  await authenticatedPage.goto("/");
  await expect(authenticatedPage.locator("#search-global")).toBeVisible();

  await authenticatedPage.evaluate(() => {
    window.dispatchEvent(new Event("chill:visual-pwa-update"));
  });

  const updateToast = authenticatedPage.locator("[data-sonner-toast]").filter({
    hasText: "new version available",
  });
  await expect(updateToast).toBeVisible();
  const reloadButton = updateToast.getByRole("button", { name: "reload" });
  const laterButton = updateToast.getByRole("button", { name: "later" });
  const [reloadBox, laterBox] = await Promise.all([
    stableElementBox(reloadButton),
    stableElementBox(laterButton),
  ]);
  expect(Math.round(reloadBox.x - (laterBox.x + laterBox.width))).toBe(6);
  expect(Math.abs(reloadBox.y - laterBox.y)).toBeLessThanOrEqual(1);
  await expect(authenticatedPage).toHaveScreenshot("pwa-update-toast.png", visualOptions);
});

test("movies catalog", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(defaultMethods());

  await authenticatedPage.goto("/movies");

  await expect(authenticatedPage.getByText("Synthetic Feature Alpha")).toBeVisible();
  await expect(authenticatedPage.getByText("Synthetic Feature Beta")).toBeVisible();
  await expect(authenticatedPage).toHaveScreenshot("movies-catalog.png", visualOptions);
});

for (const route of ["movies", "tv-shows"]) {
  test(`${route} catalog sorting`, async ({ authenticatedPage, mockRpc }) => {
    await freezeVisualClock(authenticatedPage);
    await mockRpc(
      defaultMethods({
        GetMovies: moviesResponse([
          movie({ ...movies[0], year: 2024, releaseDate: "2024-02-01" }),
          movie({ ...movies[1], year: 2024, releaseDate: "2024-10-01" }),
        ]),
        GetTVShows: tvShowsResponse([
          tvShow({
            imdbId: "tt9000001",
            title: "Synthetic Series Alpha",
            year: 2024,
            firstAirDate: "2024-02-01",
          }),
          tvShow({
            imdbId: "tt9000002",
            title: "Synthetic Series Beta",
            year: 2024,
            firstAirDate: "2024-10-01",
          }),
        ]),
      }),
    );
    await authenticatedPage.goto(`/${route}?sort=date-desc`);
    await expect(authenticatedPage.getByRole("combobox", { name: "Sort by" })).toHaveValue(
      "date-desc",
    );
    await expect(authenticatedPage.locator('[data-slot="poster-card"]')).toHaveCount(2);
    await expect(authenticatedPage.locator('[data-slot="poster-card"] h2')).toHaveText(
      route === "movies"
        ? ["Synthetic Feature Beta", "Synthetic Feature Alpha"]
        : ["Synthetic Series Beta", "Synthetic Series Alpha"],
    );
    await expect(authenticatedPage).toHaveScreenshot(`${route}-catalog-sorting.png`, {
      ...visualOptions,
      maxDiffPixelRatio: 0.003,
    });
  });
}

test("movies catalog error", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(defaultMethods());
  await authenticatedPage.route("**/chill.v4.UserService/GetMovies", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify(errorResponse()),
    });
  });

  await authenticatedPage.goto("/movies");

  await expect(
    authenticatedPage.getByText("Service temporarily unavailable. Please try again shortly."),
  ).toBeVisible({ timeout: 5000 });
  await expect(authenticatedPage).toHaveScreenshot("movies-catalog-error.png", {
    ...pagePanelOptions,
    fullPage: true,
  });
});

test("movie detail modal", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(
    defaultMethods({
      Search: searchResponse("Synthetic Feature Alpha 2010", [
        searchResult({
          id: "sr1",
          title: "Synthetic.Feature.Alpha.2010.1080p.BluRay.x264-FIXTURE",
          seeders: 200n,
          size: 2147483648n,
          indexer: "Tracker One",
          source: "Tracker One",
        }),
        searchResult({
          id: "sr2",
          title: "Synthetic.Feature.Alpha.2010.2160p.WEB-DL.x265.HDR-FIXTURE",
          seeders: 80n,
          size: 8589934592n,
          indexer: "Tracker Two",
          source: "Tracker Two",
        }),
      ]),
    }),
  );

  await authenticatedPage.goto("/movies");
  await authenticatedPage.locator('[data-slot="poster-card"]').first().click();

  const dialog = authenticatedPage.getByRole("dialog", { name: "Synthetic Feature Alpha details" });
  await expect(
    dialog.getByText("Synthetic.Feature.Alpha.2010.1080p.BluRay.x264-FIXTURE"),
  ).toBeVisible();
  await expect(dialog).toHaveScreenshot("movie-detail-modal.png", panelVisualOptions);
});

test("movie detail modal expanded synopsis", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(defaultMethods({ Search: searchResponse("Synthetic Feature Alpha 2010", []) }));

  await authenticatedPage.goto("/movies");
  await authenticatedPage.locator('[data-slot="poster-card"]').first().click();

  const dialog = authenticatedPage.getByRole("dialog", { name: "Synthetic Feature Alpha details" });
  await expect(dialog.getByText("no torrent results found")).toBeVisible();
  await dialog.getByRole("button", { name: "show more of the synopsis" }).click();
  await expect(dialog.getByRole("button", { name: "show less of the synopsis" })).toBeVisible();
  await expect(dialog).toHaveScreenshot(
    "movie-detail-modal-expanded-synopsis.png",
    panelVisualOptions,
  );
});

test("movie detail modal loading", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(defaultMethods());

  let releaseSearch: () => void = () => {};
  const delayedSearch = new Promise<void>((resolve) => {
    releaseSearch = resolve;
  });
  const searchRequested = new Promise<void>((resolve) => {
    void authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
      resolve();
      await delayedSearch;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(searchResponse("Synthetic Feature Alpha 2010", [])),
      });
    });
  });

  await authenticatedPage.goto("/movies");
  await authenticatedPage.locator('[data-slot="poster-card"]').first().click();
  await searchRequested;

  const dialog = authenticatedPage.getByRole("dialog", { name: "Synthetic Feature Alpha details" });
  await expect(dialog.locator("[data-detail-modal-body]")).toBeVisible();
  await expect(dialog).toHaveScreenshot("movie-detail-modal-loading.png", panelVisualOptions);

  releaseSearch();
});

test("movie detail modal search error", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(defaultMethods());
  await authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify(errorResponse()),
    });
  });

  await authenticatedPage.goto("/movies");
  await authenticatedPage.locator('[data-slot="poster-card"]').first().click();

  const dialog = authenticatedPage.getByRole("dialog", { name: "Synthetic Feature Alpha details" });
  await expect(
    dialog.getByText("Service temporarily unavailable. Please try again shortly."),
  ).toBeVisible({ timeout: 5000 });
  await expect(dialog).toHaveScreenshot("movie-detail-modal-search-error.png", pagePanelOptions);
});

test("tv show detail modal loading", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(
    defaultMethods({
      GetTVShows: tvShowsResponse(tvShows),
    }),
  );

  let releaseDetail: () => void = () => {};
  const delayedDetail = new Promise<void>((resolve) => {
    releaseDetail = resolve;
  });
  const detailRequested = new Promise<void>((resolve) => {
    void authenticatedPage.route("**/chill.v4.UserService/GetTVShowDetail", async (route) => {
      resolve();
      await delayedDetail;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          tvShowDetailResponse(
            tvShowDetail({
              imdbId: tvShows[0].imdbId,
              title: tvShows[0].title,
              year: tvShows[0].year,
              posterUrl: tvShows[0].posterUrl,
              rating: tvShows[0].rating,
              genres: ["Drama", "Mystery"],
            }),
            [
              tvShowSeason({ seasonNumber: 1, name: "Season 1", episodeCount: 2 }),
              tvShowSeason({ seasonNumber: 8, name: "Season 8", episodeCount: 2 }),
            ],
          ),
        ),
      });
    });
  });

  await authenticatedPage.route("**/chill.v4.UserService/GetTVShowSeason", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        tvShowSeasonResponse(
          tvShows[0].imdbId,
          8,
          tvShowSeason({ seasonNumber: 8, name: "Season 8", episodeCount: 2 }),
          [
            tvShowEpisode({ seasonNumber: 8, episodeNumber: 1, name: "Eighth Signal" }),
            tvShowEpisode({ seasonNumber: 8, episodeNumber: 2, name: "Late Return" }),
          ],
        ),
      ),
    });
  });

  await authenticatedPage.route(
    "**/chill.v4.UserService/GetTVShowSeasonDownloads",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          tvShowSeasonDownloadsResponse(
            tvShowDownload({
              title: "Synthetic.Show.Gamma.S08.2160p.WEB-DL.x265-FIXTURE",
              seasonNumber: 8,
              episodeNumber: undefined,
            }),
            [],
          ),
        ),
      });
    },
  );

  await authenticatedPage.goto(`/tv-shows/${tvShows[0].imdbId}?season=8`);
  await detailRequested;

  const dialog = authenticatedPage.getByRole("dialog", { name: "Synthetic Show Gamma" });
  await expect(dialog.locator("[data-detail-modal-body]")).toBeVisible();
  await expect(dialog).toHaveScreenshot("tv-show-detail-modal-loading.png", visualOptions);

  releaseDetail();
});

test("tv show detail modal error", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(
    defaultMethods({
      GetTVShows: tvShowsResponse(tvShows),
      GetTVShowDetail: tvShowDetailResponse(
        tvShowDetail({
          imdbId: tvShows[0].imdbId,
          title: tvShows[0].title,
          year: tvShows[0].year,
          posterUrl: tvShows[0].posterUrl,
          rating: tvShows[0].rating,
          genres: ["Drama", "Mystery"],
        }),
        [tvShowSeason({ seasonNumber: 1, name: "Season 1" })],
      ),
      GetTVShowSeasonDownloads: tvShowSeasonDownloadsResponse(undefined, []),
    }),
  );
  await authenticatedPage.route("**/chill.v4.UserService/GetTVShowSeason", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify(errorResponse()),
    });
  });

  await authenticatedPage.goto("/tv-shows");
  await authenticatedPage.locator('[data-slot="poster-card"]').first().click();

  const dialog = authenticatedPage.getByRole("dialog", { name: "Synthetic Show Gamma" });
  await expect(
    dialog.getByText("Service temporarily unavailable. Please try again shortly."),
  ).toBeVisible({ timeout: 5000 });
  await expect(dialog).toHaveScreenshot("tv-show-detail-modal-error.png", pagePanelOptions);
});

test("search loading", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(defaultMethods({ Search: searchResponse("synthetic", []) }));
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
    await gate;
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(userSettings()) });
  });
  await authenticatedPage.goto("/search?q=synthetic");
  await expect(authenticatedPage.getByRole("combobox", { name: "Sort results" })).toBeDisabled();
  await expect(authenticatedPage).toHaveScreenshot("search-loading.png", visualOptions);
  release();
});

test("search results", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(
    defaultMethods({
      Search: searchResponse("synthetic", [
        searchResult({
          id: "r1",
          title: "Synthetic.Feature.Alpha.2010.1080p.BluRay.x264-FIXTURE",
          seeders: 150n,
          size: 2147483648n,
          indexer: "Tracker One",
          source: "Tracker One",
        }),
        searchResult({
          id: "r2",
          title: "Synthetic.Feature.Alpha.2010.2160p.WEB-DL.x265.HDR-FIXTURE",
          seeders: 80n,
          size: 8589934592n,
          indexer: "Tracker Two",
          source: "Tracker Two",
        }),
      ]),
    }),
  );

  await authenticatedPage.goto("/search?q=synthetic");

  await expect(
    authenticatedPage.getByText("Synthetic.Feature.Alpha.2010.1080p.BluRay.x264-FIXTURE").first(),
  ).toBeVisible();
  await expect(
    authenticatedPage
      .getByText("Synthetic.Feature.Alpha.2010.2160p.WEB-DL.x265.HDR-FIXTURE")
      .first(),
  ).toBeVisible();
  await expect(authenticatedPage).toHaveScreenshot("search-results.png", visualOptions);
});

test("search results grouped", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await authenticatedPage.addInitScript(() => {
    window.localStorage.setItem("chill.search.groupReleases", "1");
  });
  await mockRpc(
    defaultMethods({
      Search: searchResponse("synthetic", [
        searchResult({
          id: "r1",
          title: "Synthetic.Feature.Alpha.2010.1080p.BluRay.x264-FIXTURE",
          seeders: 150n,
          size: 2147483648n,
          indexer: "Tracker One",
          source: "Tracker One",
        }),
        searchResult({
          id: "r2",
          title: "Synthetic.Feature.Alpha.2010.2160p.WEB-DL.x265.HDR-FIXTURE",
          seeders: 80n,
          size: 8589934592n,
          indexer: "Tracker Two",
          source: "Tracker Two",
        }),
        searchResult({
          id: "r3",
          title: "Synthetic.Feature.Alpha.1941.DVDRip.x264-FIXTURE",
          seeders: 3n,
          size: 734003200n,
          indexer: "Tracker One",
          source: "Tracker One",
        }),
      ]),
    }),
  );

  await authenticatedPage.goto("/search?q=synthetic");
  await authenticatedPage
    .getByRole("button", { name: /Synthetic Feature Alpha 2010 2 releases/ })
    .click();
  await expect(
    authenticatedPage
      .getByText("Synthetic.Feature.Alpha.2010.2160p.WEB-DL.x265.HDR-FIXTURE")
      .first(),
  ).toBeVisible();
  await expect(authenticatedPage).toHaveScreenshot("search-results-grouped.png", visualOptions);
});

test("settings modal", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(
    defaultMethods({
      GetIndexers: indexersResponse([
        indexer({ id: "one", name: "Tracker One", tags: ["movie-search", "tv-search"] }),
        indexer({ id: "two", name: "Tracker Two", tags: ["movies", "audio"] }),
        indexer({ id: "three", name: "Tracker Three", tags: ["tv"] }),
      ]),
    }),
  );

  await authenticatedPage.goto("/movies");
  await authenticatedPage.getByRole("button", { name: "settings" }).click();

  const panel = authenticatedPage.locator('[data-page="settings"]');
  await expect(panel).toBeVisible();
  await expect(panel.getByText("visual", { exact: true })).toBeVisible();
  await expect(panel.getByText("User-interface theme", { exact: true })).toBeVisible();
  await expect(panel).toHaveScreenshot("settings-modal.png", panelVisualOptions);
  await panel.getByRole("button", { name: "Manage search preferences" }).click();
  await expect(panel.getByRole("switch", { name: "Smart search (beta)" })).toBeVisible();
  await expect(panel).toHaveScreenshot("settings-search.png", panelVisualOptions);
  await panel.getByRole("button", { name: "Back to settings" }).click();
  await panel.getByRole("button", { name: /^Manage trackers/ }).click();
  await expect(panel.getByRole("checkbox", { name: "All trackers" })).toBeVisible();
  await expect(panel.getByText("Movies · TV")).toBeVisible();
  await expect(panel).toHaveScreenshot("settings-trackers.png", panelVisualOptions);
});

test("settings provider error", async ({ authenticatedPage, mockRpc }) => {
  await freezeVisualClock(authenticatedPage);
  await mockRpc(defaultMethods());
  await authenticatedPage.route("**/chill.v4.UserService/GetDownloadFolder", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify(errorResponse()),
    });
  });

  await authenticatedPage.goto("/movies");
  await authenticatedPage.getByRole("button", { name: "settings" }).click();

  await expect(authenticatedPage.locator('[data-page="settings"]')).toBeVisible();
  await expect(
    authenticatedPage.getByText("Service temporarily unavailable. Please try again shortly."),
  ).toBeVisible({ timeout: 5000 });
  await expect(authenticatedPage.locator('[data-page="settings"]')).toHaveScreenshot(
    "settings-provider-error.png",
    pagePanelOptions,
  );
});

test("empty movie catalog", async ({ authenticatedPage: page, mockRpc }) => {
  await mockRpc(defaultMethods({ GetMovies: moviesResponse([]) }));
  await page.goto("/movies");
  await expect(page.getByRole("button", { name: "try YTS" })).toBeVisible();
  await expect(page.locator('[data-slot="empty"]')).toHaveScreenshot(
    "movies-empty.png",
    pagePanelOptions,
  );
});
test("empty search results", async ({ authenticatedPage: page, mockRpc }) => {
  await mockRpc(defaultMethods({ Search: searchResponse("synthetic", []) }));
  await page.goto("/search?q=synthetic");
  await expect(page.getByRole("button", { name: "edit search" })).toBeVisible();
  await expect(page.locator('[data-slot="empty"]')).toHaveScreenshot(
    "search-empty.png",
    pagePanelOptions,
  );
});
