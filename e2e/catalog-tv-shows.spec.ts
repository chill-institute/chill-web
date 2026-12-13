import { TVShowsSource } from "@chill-institute/contracts/chill/v4/api_pb";

import { expect, test } from "./support/fixtures";
import { expectStableBox, stableElementBox } from "./support/layout";
import {
  movie,
  moviesResponse,
  tvShow,
  tvShowDetail,
  tvShowDetailResponse,
  tvShowDownload,
  tvShowEpisode,
  tvShowSeason,
  tvShowSeasonDownloadsResponse,
  tvShowSeasonResponse,
  tvShowsResponse,
  tvShowsResponseForSource,
  userSettings,
} from "./support/seeds";

const movies = [
  movie({
    id: "movie-1",
    title: "Aurora Protocol",
    titlePretty: "Aurora Protocol",
    year: 2010,
    posterUrl: "/test/poster.svg",
    link: "magnet:?xt=urn:btih:movie-1",
  }),
];

const netflixShows = [
  tvShow({
    imdbId: "tt9000002",
    title: "Velvet Terminal",
    year: 2024,
    source: TVShowsSource.TV_SHOWS_SOURCE_NETFLIX,
    networks: ["Netflix"],
  }),
];

const hboShows = [
  tvShow({
    imdbId: "tt9000003",
    title: "Harbor Ward",
    year: 2025,
    source: TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX,
    networks: ["HBO Max"],
  }),
];

const defaultShow = hboShows[0];
const defaultSeasons = [
  tvShowSeason({ seasonNumber: 1, name: "Season 1", episodeCount: 15 }),
  tvShowSeason({ seasonNumber: 2, name: "Season 2", episodeCount: 10, airDate: "2026-01-12" }),
];
const defaultEpisodes = [
  tvShowEpisode({ seasonNumber: 1, episodeNumber: 1, name: "7:00 A.M." }),
  tvShowEpisode({ seasonNumber: 1, episodeNumber: 2, name: "8:00 A.M.", airDate: "2025-01-16" }),
];

const listOverview =
  "A trauma surgeon returns to the hospital where she trained, only to find the night shift " +
  "running on borrowed equipment, unpaid favors, and a chief who has not slept in a week. " +
  "Every patient who comes through the doors brings a story the city would rather forget, " +
  "and the ward has one season left to prove it still deserves to stay open.";

const detailOverview =
  "Across one relentless shift, a returning trauma surgeon fights a failing ward, a hostile " +
  "board, and her own memories of the night that drove her away. Every patient who comes " +
  "through the doors brings a story the city would rather forget, and some of them follow her " +
  "home long after the lights in the ward go dark and the next shift begins.";

const homeMethods = (overrides?: Record<string, unknown>) => ({
  GetUserSettings: userSettings({
    tvShowsSource: TVShowsSource.TV_SHOWS_SOURCE_NETFLIX,
  }),
  GetMovies: moviesResponse(movies),
  GetTVShows: tvShowsResponse(netflixShows),
  ...overrides,
});

test.describe("tv shows home", () => {
  test("signed-out TV browsing redirects without a catalog request", async ({ page }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("chill.v4.UserService/")) requests.push(request.url());
    });
    await page.goto("/tv-shows");
    await expect(page).toHaveURL(/\/sign-in/);
    expect(requests).toEqual([]);
  });

  for (const width of [1280, 390]) {
    test(`TV browsing continues while settings are held at ${width}px`, async ({
      authenticatedPage,
      mockRpc,
    }, testInfo) => {
      await authenticatedPage.setViewportSize({ width, height: 844 });
      await mockRpc(homeMethods());
      const settings = Promise.withResolvers<void>();
      await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
        await settings.promise;
        await route.fulfill({ json: userSettings() });
      });
      const tvRequested = authenticatedPage.waitForRequest("**/chill.v4.UserService/GetTVShows");
      try {
        await authenticatedPage.goto("/tv-shows");
        await tvRequested;
        await expect(authenticatedPage.getByText("Velvet Terminal")).toBeVisible();
        const selector = authenticatedPage.getByRole("combobox", { name: "TV source" });
        await selector.focus();
        await expect(selector).toBeFocused();
        await authenticatedPage.route("**/chill.v4.UserService/GetTVShows", async (route) => {
          await route.fulfill({
            json: tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX, hboShows),
          });
        });
        await selector.selectOption(String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX));
        await expect(authenticatedPage.getByText("Harbor Ward")).toBeVisible();
        await expect(authenticatedPage.getByText("Velvet Terminal")).toBeHidden();
        await expect(authenticatedPage).toHaveURL(
          new RegExp(`source=${TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX}`),
        );
        const screenshotPath = testInfo.outputPath("tv-settings.png");
        await authenticatedPage.screenshot({ path: screenshotPath });
        await testInfo.attach("tv-with-settings-held", {
          path: screenshotPath,
          contentType: "image/png",
        });
      } finally {
        settings.resolve();
      }
    });
  }

  test("TV posters remain available after settings fail", async ({
    authenticatedPage,
    mockRpc,
  }, testInfo) => {
    await mockRpc(homeMethods());
    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 400,
        json: { code: "invalid_argument", message: "Settings unavailable" },
      });
    });
    await authenticatedPage.goto("/tv-shows");
    await expect(authenticatedPage.getByText("Velvet Terminal")).toBeVisible();
    await expect(authenticatedPage.getByRole("alert")).toBeVisible();
    const screenshotPath = testInfo.outputPath("tv-settings.png");
    await authenticatedPage.screenshot({ path: screenshotPath });
    await testInfo.attach("tv-with-settings-error", {
      path: screenshotPath,
      contentType: "image/png",
    });
  });

  test("switching tabs swaps content", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(
      homeMethods({
        GetTVShows: tvShowsResponse(hboShows),
      }),
    );

    await authenticatedPage.goto("/movies");

    await expect(authenticatedPage.getByText("Aurora Protocol")).toBeVisible();

    await authenticatedPage.getByRole("link", { name: "tv shows" }).click();

    await expect(authenticatedPage.getByText("Harbor Ward")).toBeVisible();
    await expect(authenticatedPage.getByText("Aurora Protocol")).toBeHidden();
  });

  test("tv source select updates the URL and refreshes the list", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let saveCalls = 0;

    await mockRpc(homeMethods());

    await authenticatedPage.route("**/chill.v4.UserService/GetTVShows", async (route) => {
      const body = route.request().postDataJSON() as { source?: string | number };
      const requestedSource = String(body.source ?? "");
      const isHBO =
        requestedSource.includes("HBO") ||
        requestedSource === String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX);
      const response = isHBO
        ? tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX, hboShows)
        : tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_ALL_PROVIDERS, netflixShows);

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(response),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      saveCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(userSettings()),
      });
    });

    await authenticatedPage.goto("/movies");
    await authenticatedPage.getByRole("link", { name: "tv shows" }).click();

    await expect(authenticatedPage.getByText("Velvet Terminal")).toBeVisible();

    await authenticatedPage.getByRole("combobox", { name: "Sort by" }).selectOption("rating-desc");
    await expect.poll(() => saveCalls).toBe(1);
    await authenticatedPage
      .getByRole("combobox", { name: "TV source" })
      .selectOption(String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX));

    await expect(authenticatedPage).toHaveURL(
      new RegExp(`source=${TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX}`),
      { timeout: 2000 },
    );
    await expect(authenticatedPage.getByText("Velvet Terminal")).toBeHidden({ timeout: 500 });
    await expect(authenticatedPage.getByText("Harbor Ward")).toBeVisible({ timeout: 2000 });
    await expect(authenticatedPage.getByRole("combobox", { name: "Sort by" })).toHaveValue(
      "rating-desc",
    );
    expect(new URL(authenticatedPage.url()).searchParams.get("sort")).toBe("rating-desc");
    expect(saveCalls).toBe(1);
  });

  test("tv source select does not render a mismatched source response", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(homeMethods());

    await authenticatedPage.route("**/chill.v4.UserService/GetTVShows", async (route) => {
      const body = route.request().postDataJSON() as { source?: string | number };
      const requestedSource = String(body.source ?? "");
      const isHBO =
        requestedSource.includes("HBO") ||
        requestedSource === String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          isHBO
            ? tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_NETFLIX, netflixShows)
            : tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_ALL_PROVIDERS, netflixShows),
        ),
      });
    });

    await authenticatedPage.goto("/tv-shows");
    await expect(authenticatedPage.getByText("Velvet Terminal")).toBeVisible();

    await authenticatedPage
      .getByRole("combobox", { name: "TV source" })
      .selectOption(String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX));

    await expect(authenticatedPage.getByText("Velvet Terminal")).toBeHidden({ timeout: 500 });
    await expect(authenticatedPage.getByText("Harbor Ward")).toBeHidden();
  });

  test("opening a selected-provider show keeps the provider selected while the modal loads", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        GetTVShowSeason: tvShowSeasonResponse(
          defaultShow.imdbId,
          1,
          defaultSeasons[0],
          defaultEpisodes,
        ),
        GetTVShowSeasonDownloads: tvShowSeasonDownloadsResponse(undefined, []),
      }),
    );

    await authenticatedPage.route("**/chill.v4.UserService/GetTVShows", async (route) => {
      const body = route.request().postDataJSON() as { source?: string | number };
      const requestedSource = String(body.source ?? "");
      const isHBO =
        requestedSource.includes("HBO") ||
        requestedSource === String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          isHBO
            ? tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX, hboShows)
            : tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_ALL_PROVIDERS, hboShows),
        ),
      });
    });

    let releaseDetail: (() => void) | undefined;
    await authenticatedPage.route("**/chill.v4.UserService/GetTVShowDetail", async (route) => {
      await new Promise<void>((release) => {
        releaseDetail = release;
      });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          tvShowDetailResponse(
            tvShowDetail({
              imdbId: defaultShow.imdbId,
              title: defaultShow.title,
              networks: defaultShow.networks,
            }),
            defaultSeasons,
          ),
        ),
      });
    });

    await authenticatedPage.goto("/tv-shows");
    await authenticatedPage
      .getByRole("combobox", { name: "TV source" })
      .selectOption(String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX));
    await authenticatedPage
      .locator('[data-slot="poster-card"]')
      .filter({ hasText: "Harbor Ward" })
      .first()
      .click();

    await authenticatedPage.waitForURL(/\/tv-shows\/tt9000003/);
    await expect(
      authenticatedPage.getByRole("combobox", { name: "TV source", includeHidden: true }),
    ).toHaveValue(String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX));
    expect(new URL(authenticatedPage.url()).searchParams.get("source")).toBe(
      String(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX),
    );

    releaseDetail?.();
  });

  test("tv detail does not use fallback show data from a mismatched source response", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        GetTVShowSeason: tvShowSeasonResponse(
          defaultShow.imdbId,
          1,
          defaultSeasons[0],
          defaultEpisodes,
        ),
        GetTVShowSeasonDownloads: tvShowSeasonDownloadsResponse(undefined, []),
      }),
    );

    await authenticatedPage.route("**/chill.v4.UserService/GetTVShows", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_NETFLIX, [defaultShow]),
        ),
      });
    });

    let releaseDetail: (() => void) | undefined;
    const detailRequested = new Promise<void>((resolve) => {
      void authenticatedPage.route("**/chill.v4.UserService/GetTVShowDetail", async (route) => {
        resolve();
        await new Promise<void>((release) => {
          releaseDetail = release;
        });
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            tvShowDetailResponse(
              tvShowDetail({
                imdbId: defaultShow.imdbId,
                title: defaultShow.title,
                networks: defaultShow.networks,
              }),
              defaultSeasons,
            ),
          ),
        });
      });
    });

    await authenticatedPage.goto(
      `/tv-shows/${defaultShow.imdbId}?source=${TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX}&season=1`,
    );
    await detailRequested;

    await expect(authenticatedPage.getByRole("dialog", { name: "Harbor Ward" })).toHaveCount(0);

    releaseDetail?.();

    await expect(authenticatedPage.getByRole("dialog", { name: "Harbor Ward" })).toBeVisible({
      timeout: 3000,
    });
  });

  test("opening a tv card shows live detail data", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(
      homeMethods({
        GetTVShows: tvShowsResponse(hboShows),
        AddTransfer: { status: "OK" },
      }),
    );

    await authenticatedPage.route("**/chill.v4.UserService/GetTVShowDetail", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          tvShowDetailResponse(
            tvShowDetail({
              imdbId: defaultShow.imdbId,
              title: defaultShow.title,
              networks: defaultShow.networks,
            }),
            defaultSeasons,
          ),
        ),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/GetTVShowSeason", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          tvShowSeasonResponse(defaultShow.imdbId, 1, defaultSeasons[0], defaultEpisodes),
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
                title: "Harbor.Ward.S01.2160p.WEB-DL.x265-GROUP",
                seasonNumber: 1,
                episodeNumber: undefined,
              }),
              defaultEpisodes.map((episode) => ({
                episodeNumber: episode.episodeNumber,
                searchQuery: `Harbor Ward S01E${String(episode.episodeNumber).padStart(2, "0")}`,
                download: tvShowDownload({
                  title: `Harbor.Ward.S01E${String(episode.episodeNumber).padStart(2, "0")}.1080p.WEBRip.x265-GROUP`,
                  seasonNumber: 1,
                  episodeNumber: episode.episodeNumber,
                }),
              })),
            ),
          ),
        });
      },
    );

    await authenticatedPage.goto("/movies");
    await authenticatedPage.getByRole("link", { name: "tv shows" }).click();

    await authenticatedPage
      .locator('[data-slot="poster-card"]')
      .filter({ hasText: "Harbor Ward" })
      .first()
      .click();

    const modal = authenticatedPage.getByRole("dialog", { name: "Harbor Ward" });

    await expect(
      modal.getByRole("heading", { level: 2, name: "Harbor Ward" }).last(),
    ).toBeVisible();
    await expect(modal.getByText("A single-shift medical drama.")).toBeVisible();
    await expect(modal.getByRole("button", { name: "more" })).toHaveCount(0);
    await expect(modal.getByRole("tab", { name: "Season 1", exact: true })).toBeVisible();
    await expect(modal.getByText("7:00 A.M.")).toBeVisible();
    const sendSeasonButton = modal.getByRole("button", { name: /send season to put.io/i });
    await expect(sendSeasonButton).toBeVisible();
    const requestPromise = authenticatedPage.waitForRequest("**/chill.v4.UserService/AddTransfer");
    await sendSeasonButton.click();
    const request = await requestPromise;
    expect(request.postDataJSON()).toMatchObject({
      catalogOrigin: { tvShowsSource: "TV_SHOWS_SOURCE_ALL_PROVIDERS" },
    });

    const episodeRequestPromise = authenticatedPage.waitForRequest(
      "**/chill.v4.UserService/AddTransfer",
    );
    await modal
      .getByRole("button", { name: /Send Harbor Ward season 1 episode 1 to put.io/i })
      .click();
    const episodeRequest = await episodeRequestPromise;
    expect(episodeRequest.postDataJSON()).toMatchObject({
      catalogOrigin: { tvShowsSource: "TV_SHOWS_SOURCE_ALL_PROVIDERS" },
    });
  });

  for (const { name, viewport } of [
    { name: "desktop", viewport: { width: 1280, height: 720 } },
    { name: "mobile", viewport: { width: 390, height: 844 } },
  ]) {
    test(`tv detail keeps modal frame stable while details load on ${name}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await authenticatedPage.setViewportSize(viewport);
      await mockRpc(
        homeMethods({
          GetTVShows: tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX, hboShows),
          GetTVShowSeason: tvShowSeasonResponse(
            defaultShow.imdbId,
            1,
            defaultSeasons[0],
            defaultEpisodes,
          ),
          GetTVShowSeasonDownloads: tvShowSeasonDownloadsResponse(
            tvShowDownload({
              title: "Harbor.Ward.S01.2160p.WEB-DL.x265-GROUP",
              seasonNumber: 1,
              episodeNumber: undefined,
            }),
            [],
          ),
        }),
      );

      let releaseDetail: () => void = () => {};
      const delayedDetail = new Promise<void>((resolve) => {
        releaseDetail = resolve;
      });
      await authenticatedPage.route("**/chill.v4.UserService/GetTVShowDetail", async (route) => {
        await delayedDetail;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            tvShowDetailResponse(
              tvShowDetail({
                imdbId: defaultShow.imdbId,
                title: defaultShow.title,
                networks: defaultShow.networks,
              }),
              defaultSeasons,
            ),
          ),
        });
      });

      await authenticatedPage.goto(`/tv-shows?source=${TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX}`);
      await authenticatedPage
        .locator('[data-slot="poster-card"]')
        .filter({ hasText: "Harbor Ward" })
        .first()
        .click();

      const modal = authenticatedPage.getByRole("dialog", { name: "Harbor Ward" });
      const modalShell = modal.locator("[data-detail-modal-shell]");
      const modalBody = modal.locator("[data-detail-modal-body]");
      const beforeShell = await stableElementBox(modalShell);
      const beforeBody = await stableElementBox(modalBody);

      releaseDetail();
      await expect(modal.getByRole("tab", { name: "Season 1", exact: true })).toBeVisible();
      const afterShell = await stableElementBox(modalShell);
      const afterBody = await stableElementBox(modalBody);

      expectStableBox(beforeShell, afterShell);
      expectStableBox(beforeBody, afterBody);
    });

    test(`tv detail keeps short season frame stable while details load on ${name}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await authenticatedPage.setViewportSize(viewport);
      await mockRpc(
        homeMethods({
          GetTVShows: tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX, hboShows),
          GetTVShowSeason: tvShowSeasonResponse(
            defaultShow.imdbId,
            8,
            tvShowSeason({ seasonNumber: 8, name: "Season 8", episodeCount: 2 }),
            defaultEpisodes.map((episode) => tvShowEpisode({ ...episode, seasonNumber: 8 })),
          ),
          GetTVShowSeasonDownloads: tvShowSeasonDownloadsResponse(undefined, []),
        }),
      );

      let releaseDetail: () => void = () => {};
      const delayedDetail = new Promise<void>((resolve) => {
        releaseDetail = resolve;
      });
      await authenticatedPage.route("**/chill.v4.UserService/GetTVShowDetail", async (route) => {
        await delayedDetail;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            tvShowDetailResponse(
              tvShowDetail({
                imdbId: defaultShow.imdbId,
                title: defaultShow.title,
                networks: defaultShow.networks,
              }),
              [...defaultSeasons, tvShowSeason({ seasonNumber: 8, name: "Season 8" })],
            ),
          ),
        });
      });

      await authenticatedPage.goto(
        `/tv-shows?source=${TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX}&season=8`,
      );
      await authenticatedPage
        .locator('[data-slot="poster-card"]')
        .filter({ hasText: "Harbor Ward" })
        .first()
        .click();

      const modal = authenticatedPage.getByRole("dialog", { name: "Harbor Ward" });
      const modalBody = modal.locator("[data-detail-modal-body]");
      const beforeBody = await stableElementBox(modalBody);

      releaseDetail();
      await expect(modal.getByRole("tab", { name: "Season 8", exact: true })).toBeVisible();
      expectStableBox(beforeBody, await stableElementBox(modalBody));
    });

    test(`tv deep link reserves the synopsis while details load on ${name}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await authenticatedPage.setViewportSize(viewport);
      await mockRpc(
        homeMethods({
          GetTVShowSeason: tvShowSeasonResponse(
            defaultShow.imdbId,
            1,
            defaultSeasons[0],
            defaultEpisodes,
          ),
          GetTVShowSeasonDownloads: tvShowSeasonDownloadsResponse(undefined, []),
        }),
      );

      let releaseDetail: () => void = () => {};
      const delayedDetail = new Promise<void>((resolve) => {
        releaseDetail = resolve;
      });
      await authenticatedPage.route("**/chill.v4.UserService/GetTVShowDetail", async (route) => {
        await delayedDetail;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            tvShowDetailResponse(
              tvShowDetail({
                imdbId: defaultShow.imdbId,
                title: defaultShow.title,
                networks: defaultShow.networks,
                overview: detailOverview,
              }),
              defaultSeasons,
            ),
          ),
        });
      });

      await authenticatedPage.goto(`/tv-shows/${defaultShow.imdbId}`);
      const modal = authenticatedPage.getByRole("dialog");
      const modalBody = modal.locator("[data-detail-modal-body]");
      const beforeBody = await stableElementBox(modalBody);

      releaseDetail();
      await expect(modal.getByText(detailOverview)).toBeVisible();
      expectStableBox(beforeBody, await stableElementBox(modalBody));
    });

    test(`tv detail keeps the synopsis expanded when live details replace it on ${name}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await authenticatedPage.setViewportSize(viewport);
      await mockRpc(
        homeMethods({
          GetTVShows: tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX, [
            { ...defaultShow, overview: listOverview },
          ]),
          GetTVShowSeason: tvShowSeasonResponse(
            defaultShow.imdbId,
            1,
            defaultSeasons[0],
            defaultEpisodes,
          ),
          GetTVShowSeasonDownloads: tvShowSeasonDownloadsResponse(undefined, []),
        }),
      );

      let releaseDetail: () => void = () => {};
      const delayedDetail = new Promise<void>((resolve) => {
        releaseDetail = resolve;
      });
      await authenticatedPage.route("**/chill.v4.UserService/GetTVShowDetail", async (route) => {
        await delayedDetail;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            tvShowDetailResponse(
              tvShowDetail({
                imdbId: defaultShow.imdbId,
                title: defaultShow.title,
                networks: defaultShow.networks,
                overview: detailOverview,
              }),
              defaultSeasons,
            ),
          ),
        });
      });

      await authenticatedPage.goto(`/tv-shows?source=${TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX}`);
      await authenticatedPage
        .locator('[data-slot="poster-card"]')
        .filter({ hasText: "Harbor Ward" })
        .first()
        .click();

      const modal = authenticatedPage.getByRole("dialog", { name: "Harbor Ward" });
      await expect(modal.getByText(listOverview)).toBeVisible();
      await modal.getByRole("button", { name: "show more of the synopsis" }).click();

      releaseDetail();
      await expect(modal.getByText(detailOverview)).toBeVisible();
      await expect(modal.getByRole("button", { name: /synopsis/ })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
    });

    test(`tv detail keeps IMDb link stable while downloads load on ${name}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await authenticatedPage.setViewportSize(viewport);
      await mockRpc(
        homeMethods({
          GetTVShows: tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX, hboShows),
          GetTVShowDetail: tvShowDetailResponse(
            tvShowDetail({
              imdbId: defaultShow.imdbId,
              title: defaultShow.title,
              networks: defaultShow.networks,
            }),
            defaultSeasons,
          ),
          GetTVShowSeason: tvShowSeasonResponse(
            defaultShow.imdbId,
            1,
            defaultSeasons[0],
            defaultEpisodes,
          ),
        }),
      );

      let releaseDownloads: () => void = () => {};
      const delayedDownloads = new Promise<void>((resolve) => {
        releaseDownloads = resolve;
      });
      await authenticatedPage.route(
        "**/chill.v4.UserService/GetTVShowSeasonDownloads",
        async (route) => {
          await delayedDownloads;
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(
              tvShowSeasonDownloadsResponse(
                tvShowDownload({
                  title: "Harbor.Ward.S01.2160p.WEB-DL.x265-GROUP",
                  seasonNumber: 1,
                  episodeNumber: undefined,
                }),
                defaultEpisodes.map((episode) => ({
                  episodeNumber: episode.episodeNumber,
                  searchQuery: `Harbor Ward S01E${String(episode.episodeNumber).padStart(2, "0")}`,
                  download: tvShowDownload({
                    title: `Harbor.Ward.S01E${String(episode.episodeNumber).padStart(2, "0")}.1080p.WEBRip.x265-GROUP`,
                    seasonNumber: 1,
                    episodeNumber: episode.episodeNumber,
                  }),
                })),
              ),
            ),
          });
        },
      );

      await authenticatedPage.goto(`/tv-shows?source=${TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX}`);
      await authenticatedPage
        .locator('[data-slot="poster-card"]')
        .filter({ hasText: "Harbor Ward" })
        .first()
        .click();

      const modal = authenticatedPage.getByRole("dialog", { name: "Harbor Ward" });
      await expect(modal.getByText("7:00 A.M.")).toBeVisible();
      const modalShell = modal.locator("[data-detail-modal-shell]");
      const modalBody = modal.locator("[data-detail-modal-body]");
      const imdbLink = modal.getByRole("link", { name: /IMDb/i });
      const beforeShell = await stableElementBox(modalShell);
      const beforeBody = await stableElementBox(modalBody);
      const beforeLink = await stableElementBox(imdbLink);

      releaseDownloads();
      await expect(modal.getByRole("button", { name: /send season to put.io/i })).toBeVisible();
      const afterShell = await stableElementBox(modalShell);
      const afterBody = await stableElementBox(modalBody);
      const afterLink = await stableElementBox(imdbLink);

      expectStableBox(beforeShell, afterShell);
      expectStableBox(beforeBody, afterBody);
      expectStableBox(beforeLink, afterLink);
    });
  }
});

for (const timing of ["before", "after"]) {
  test(`cached season switch ${timing} settlement sends each pack once`, async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        GetTVShowDetail: tvShowDetailResponse(
          tvShowDetail({ imdbId: defaultShow.imdbId, title: defaultShow.title }),
          defaultSeasons,
        ),
      }),
    );
    await page.route("**/chill.v4.UserService/GetTVShowSeason*", async (route) => {
      const season = Number(route.request().postDataJSON().seasonNumber);
      await route.fulfill({
        json: route.request().url().endsWith("Downloads")
          ? tvShowSeasonDownloadsResponse(
              tvShowDownload({ seasonNumber: season, link: `magnet:?pack=${season}` }),
              [],
            )
          : tvShowSeasonResponse(defaultShow.imdbId, season, defaultSeasons[season - 1], []),
      });
    });
    const held = Promise.withResolvers<void>();
    const urls: string[] = [];
    await page.route("**/chill.v4.UserService/AddTransfer", async (route) => {
      urls.push(route.request().postDataJSON().url);
      if (urls.length === 1) await held.promise;
      await route.fulfill({ json: { status: "OK" } });
    });
    await page.goto(`/tv-shows/${defaultShow.imdbId}?season=2`);
    const send = page.getByRole("button", { name: /send season to put.io/i });
    await expect(send).toBeEnabled();
    await page.getByRole("tab", { name: "Season 1" }).click();
    await expect(page).toHaveURL(/season=1/);
    await send.click();
    await expect.poll(() => urls).toEqual(["magnet:?pack=1"]);
    const view = page.getByRole("button", { name: "see in put.io" });
    if (timing === "after") {
      held.resolve();
      await expect(view).toBeVisible();
    }
    await page.getByRole("tab", { name: "Season 2" }).click();
    await expect(page).toHaveURL(/season=2/);
    await expect(send).toBeEnabled();
    await send.click();
    await expect(view).toBeVisible();
    if (timing === "before") {
      held.resolve();
      await expect(page.getByText("sent transfer to put.io")).toBeVisible();
      await expect(view).toBeVisible();
    }
    expect(urls).toEqual(["magnet:?pack=1", "magnet:?pack=2"]);
  });
}
