import { expect, fulfillSubmittedSettings, test } from "./support/fixtures";
import { create } from "@bufbuild/protobuf";
import type { Page } from "@playwright/test";
import {
  CodecFilter,
  MoviesSource,
  ReleaseInfoSchema,
  ResolutionFilter,
} from "@chill-institute/contracts/chill/v4/api_pb";
import {
  movie,
  moviesResponse,
  moviesResponseForSource,
  searchResponse,
  searchResult,
  tvShowsResponse,
  userSettings,
} from "./support/seeds";
import { expectStableBox, stableElementBox } from "./support/layout";

const movies = [
  movie({
    id: "m1",
    title: "Aurora Protocol",
    titlePretty: "Aurora Protocol",
    year: 2010,
    rating: 8.8,
    genres: ["Science Fiction", "Action"],
    link: "magnet:?xt=urn:btih:aurora",
    posterUrl: "/test/poster.svg",
  }),
  movie({
    id: "m2",
    title: "Signal Orchard",
    titlePretty: "Signal Orchard",
    year: 2014,
    rating: 8.7,
    link: "magnet:?xt=urn:btih:signalOrchard",
    posterUrl: "/test/poster.svg",
  }),
];

const ytsMovies = [
  movie({
    id: "y1",
    title: "Night Courier",
    titlePretty: "Night Courier",
    year: 2011,
    rating: 7.6,
    link: "magnet:?xt=urn:btih:night-courier",
    posterUrl: "/test/poster.svg",
    source: MoviesSource.YTS,
  }),
];

const auroraSearchResults = [
  searchResult({
    id: "sr1",
    title: "Aurora Protocol.2010.1080p.BluRay.x264",
    indexer: "YTS",
    link: "magnet:?xt=urn:btih:aurora1080",
    seeders: 200n,
    peers: 240n,
    size: 2147483648n,
    source: "yts",
    uploadedAt: "2026-04-01T00:00:00Z",
    releaseInfo: create(ReleaseInfoSchema, {
      resolution: "1080p",
      codec: "H264",
    }),
  }),
  searchResult({
    id: "sr2",
    title: "Aurora Protocol.2010.2160p.WEB-DL.x265",
    indexer: "RARBG",
    link: "magnet:?xt=urn:btih:aurora2160",
    seeders: 80n,
    peers: 120n,
    size: 8589934592n,
    source: "rarbg",
    uploadedAt: "2026-03-20T00:00:00Z",
  }),
  searchResult({
    id: "sr3",
    title: "Aurora Protocol.2010.720p.BluRay.x265",
    indexer: "EZTV",
    link: "magnet:?xt=urn:btih:aurora720",
    seeders: 120n,
    peers: 170n,
    size: 1610612736n,
    source: "eztv",
    uploadedAt: "2026-04-09T00:00:00Z",
  }),
];

const longOverview =
  "A night-shift archivist finds a signal buried in decades of station logs. " +
  "Every answer she decodes points to a broadcast that has not happened yet, " +
  "and the people who sent it are running out of time to be believed. " +
  "She has until the next transmission window to convince anyone that the " +
  "future is calling, and that it sounds exactly like her own voice.";

const homeMethods = (overrides?: Record<string, unknown>) => ({
  GetUserSettings: userSettings(),
  GetMovies: moviesResponse(movies),
  GetTVShows: tvShowsResponse([]),
  ...overrides,
});

async function openFirstMovieModal(page: Page) {
  const firstCard = page.locator('[data-slot="poster-card"]').first();
  await expect(firstCard).toBeVisible();
  await firstCard.click();
}

test.describe("movies", () => {
  for (const failureCount of [1, 2]) {
    test(`handles ${failureCount} browser settings fetch failures`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await mockRpc(homeMethods());
      await authenticatedPage.addInitScript((failures) => {
        const fetch = window.fetch.bind(window);
        let remaining = failures;
        window.fetch = async (input, init) => {
          if (new Request(input, init).url.endsWith("/GetUserSettings") && remaining > 0) {
            remaining -= 1;
            throw new TypeError("Load failed");
          }
          return fetch(input, init);
        };
      }, failureCount);

      await authenticatedPage.goto("/movies");

      if (failureCount === 1) {
        await expect(authenticatedPage.getByText("Aurora Protocol")).toBeVisible();
      } else {
        await expect(authenticatedPage.getByRole("alert")).toContainText(
          "Service temporarily unavailable. Please try again shortly.",
        );
        await expect(authenticatedPage.getByText("Load failed", { exact: true })).toHaveCount(0);
      }
    });
  }

  for (const path of ["/movies", "/movies/m1"]) {
    test(`asks the user to wait when settings are rate limited on ${path}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await mockRpc(homeMethods());
      await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", (route) =>
        route.fulfill({
          status: 429,
          contentType: "application/json",
          headers: {
            "Access-Control-Expose-Headers": "Chill-Error-Code",
            "Chill-Error-Code": "putio_rate_limited",
          },
          body: JSON.stringify({ code: "resource_exhausted", message: "rate limited" }),
        }),
      );

      await authenticatedPage.goto(path);

      const alert = authenticatedPage
        .getByRole("alert")
        .filter({ hasText: "Too many requests right now. Wait a minute, then try again." })
        .first();
      await expect(alert).toBeVisible();
      await expect(alert.getByRole("button", { name: "retry" })).toBeVisible();
    });
  }

  test("renders movie cards", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(
      homeMethods({
        GetUserSettings: userSettings({}),
      }),
    );

    await authenticatedPage.goto("/movies");

    const articles = authenticatedPage.locator('[data-slot="poster-card"]');
    await expect(articles).toHaveCount(2);
    await expect(authenticatedPage.locator('[data-slot="poster-card"] img')).toHaveCount(2);
    await expect(articles.nth(0)).toContainText("Aurora Protocol");
    await expect(articles.nth(1)).toContainText("Signal Orchard");
  });

  test("movie cards without an IMDb rating show N/A", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(homeMethods({ GetMovies: moviesResponse([{ ...movies[0], rating: 0 }]) }));

    await authenticatedPage.goto("/movies");

    const card = authenticatedPage.locator('[data-slot="poster-card"]');
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("N/A");
    await expect(card).not.toContainText("0.0");
  });

  test("empty state", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(
      homeMethods({
        GetMovies: moviesResponse([]),
      }),
    );

    await authenticatedPage.goto("/movies");

    await expect(authenticatedPage.getByText("IMDb Moviemeter came up empty.")).toBeVisible({
      timeout: 5000,
    });
  });

  test("redirects stale tokens to sign-in with the current movies callback", async ({
    authenticatedPage,
  }) => {
    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ code: "unauthenticated", message: "expired" }),
      });
    });

    await authenticatedPage.goto("/movies?source=1");
    await authenticatedPage.waitForURL("**/sign-in**");

    const url = new URL(authenticatedPage.url());
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("error")).toBe("SessionExpired");
    expect(url.searchParams.get("callbackUrl")).toBe("/movies?source=1");
  });

  test("clicking a movie card opens the detail modal and shows torrent results", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
        AddTransfer: { status: "OK" },
      }),
    );

    await authenticatedPage.goto("/movies");
    await openFirstMovieModal(authenticatedPage);
    await expect(authenticatedPage).toHaveURL(/\/movies\/m1(\?|$)/);
    const movieDialog = authenticatedPage.getByRole("dialog", {
      name: "Aurora Protocol details",
    });

    await expect(movieDialog.getByText("Aurora Protocol.2010.1080p.BluRay.x264")).toBeVisible();
    await expect(movieDialog.getByText("Science Fiction")).toBeVisible();
    await expect(movieDialog.getByText("Action")).toBeVisible();
    const quickFilters = movieDialog.getByRole("group", { name: /quick filters/i });
    await expect(quickFilters).toBeVisible();
    await expect(quickFilters.getByRole("checkbox", { name: "2160p" })).toBeVisible();
    await expect(quickFilters.getByRole("checkbox", { name: "x265" })).toBeVisible();
    await expect(quickFilters.getByRole("combobox", { name: "Sort results" })).toBeVisible();
    const sendButton = movieDialog.getByRole("button", { name: /send to put\.io/i }).last();
    await expect(sendButton).toBeVisible();
    const requestPromise = authenticatedPage.waitForRequest("**/chill.v4.UserService/AddTransfer");
    await sendButton.click();
    const request = await requestPromise;
    expect(request.postDataJSON()).toMatchObject({
      catalogOrigin: { moviesSource: "MOVIES_SOURCE_IMDB_MOVIEMETER" },
    });
  });

  test("movie modal collapses a long overview and hides a missing one", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        GetMovies: moviesResponse([{ ...movies[0], overview: longOverview }, movies[1]]),
        Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
      }),
    );

    await authenticatedPage.setViewportSize({ width: 390, height: 844 });
    await authenticatedPage.goto("/movies");
    await openFirstMovieModal(authenticatedPage);
    const auroraDialog = authenticatedPage.getByRole("dialog", { name: "Aurora Protocol details" });
    const overviewText = auroraDialog.getByText(longOverview);
    await expect(overviewText).toBeVisible();

    const collapsedHeight = (await overviewText.boundingBox())?.height ?? 0;
    const toggle = auroraDialog.getByRole("button", { name: /synopsis/ });
    await expect(toggle).toHaveAccessibleName("show more of the synopsis");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");

    await expect(toggle).toHaveText("show more");
    const expectBelow = async () => {
      const paragraph = await stableElementBox(overviewText);
      const control = await stableElementBox(toggle.getByText(/show more|show less/));
      expect(control.y).toBeGreaterThanOrEqual(paragraph.y + paragraph.height);
      expect(Math.abs(control.x - paragraph.x)).toBeLessThan(2);
    };
    await expectBelow();
    await toggle.focus();
    await authenticatedPage.keyboard.press("Enter");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveAccessibleName("show less of the synopsis");
    await expect(toggle).toHaveText("show less");
    await expectBelow();
    const expandedHeight = (await overviewText.boundingBox())?.height ?? 0;
    expect(expandedHeight).toBeGreaterThan(collapsedHeight);

    await authenticatedPage.keyboard.press("Space");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect
      .poll(async () => (await overviewText.boundingBox())?.height ?? 0)
      .toBeCloseTo(collapsedHeight, 2);

    await authenticatedPage.keyboard.press("Escape");
    await expect(auroraDialog).toBeHidden();
    await authenticatedPage
      .locator('[data-slot="poster-card"]')
      .filter({ hasText: "Signal Orchard" })
      .click();
    const orchardDialog = authenticatedPage.getByRole("dialog", { name: "Signal Orchard details" });
    await expect(orchardDialog.locator("[data-detail-modal-body]")).toBeVisible();
    await expect(orchardDialog.locator("[data-detail-overview]")).toHaveCount(0);
  });

  for (const { name, viewport } of [
    { name: "a landscape phone", viewport: { width: 700, height: 330 } },
    { name: "a small phone", viewport: { width: 320, height: 480 } },
  ]) {
    test(`movie modal keeps the title and torrent results reachable with an expanded synopsis on ${name}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await mockRpc(
        homeMethods({
          GetMovies: moviesResponse([
            { ...movies[0], overview: `${longOverview} ${longOverview}` },
          ]),
          Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
        }),
      );

      await authenticatedPage.setViewportSize(viewport);
      await authenticatedPage.goto("/movies");
      await openFirstMovieModal(authenticatedPage);
      const dialog = authenticatedPage.getByRole("dialog", { name: "Aurora Protocol details" });
      const firstResult = dialog.getByText("Aurora Protocol.2010.1080p.BluRay.x264");
      await expect(firstResult).toBeAttached();
      await dialog.getByRole("button", { name: "show more of the synopsis" }).click();
      await expect(
        dialog.getByRole("button", { name: "show less of the synopsis" }),
      ).toHaveAttribute("aria-expanded", "true");

      const body = dialog.locator("[data-detail-modal-body]");
      expect((await body.boundingBox())?.height ?? 0).toBeGreaterThan(100);
      await firstResult.scrollIntoViewIfNeeded();
      await expect(firstResult).toBeInViewport();

      const title = dialog.getByRole("heading", {
        level: 2,
        name: "Aurora Protocol",
        exact: true,
      });
      await title.scrollIntoViewIfNeeded();
      await expect(title).toBeInViewport({ ratio: 1 });
    });
  }

  test("movie quick-send uses saved defaults without remembering result changes", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        GetUserSettings: userSettings({
          rememberQuickFilters: false,
          codecFilters: [CodecFilter.X265],
          resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
        }),
        Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
        AddTransfer: { status: "OK" },
      }),
    );
    await page.goto("/movies");
    const button = page.getByRole("button", { name: "Download top result for Aurora Protocol" });
    await expect(button).toHaveAttribute("title", "Download top 2160p x265 result");
    const sent = page.waitForRequest("**/chill.v4.UserService/AddTransfer");
    await button.click();
    expect((await sent).postDataJSON()).toMatchObject({ url: auroraSearchResults[1].link });
  });

  test("movie quick-send ignores another click during feedback", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
        AddTransfer: { status: "OK" },
      }),
    );
    let sends = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/AddTransfer")) sends++;
    });
    await page.goto("/movies");
    const button = page.getByRole("button", { name: "Download top result for Aurora Protocol" });
    await button.click();
    await expect(page.getByText(/sent “Aurora/)).toBeVisible();
    await expect(button).toBeDisabled({ timeout: 1000 });
    await button.evaluate((element) => {
      if (element instanceof HTMLButtonElement) element.click();
    });
    await expect(button).toBeEnabled();
    expect(sends).toBe(1);
  });

  test("movie quick-send searches by phrase and sends the best usable link with its source", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const query = '"Aurora Protocol" 2010';
    await mockRpc(
      homeMethods({
        Search: searchResponse(query, [
          searchResult({ link: "  ", seeders: 10000n }),
          ...auroraSearchResults,
        ]),
        AddTransfer: { status: "OK" },
      }),
    );

    await authenticatedPage.goto("/movies");
    const search = authenticatedPage.waitForRequest("**/chill.v4.UserService/Search");
    const requestPromise = authenticatedPage.waitForRequest("**/chill.v4.UserService/AddTransfer");
    await authenticatedPage
      .getByRole("button", { name: "Download top result for Aurora Protocol" })
      .click();
    const request = await requestPromise;
    expect((await search).postDataJSON()).toMatchObject({ query });
    expect(request.postDataJSON()).toMatchObject({
      url: auroraSearchResults[0].link,
      catalogOrigin: { moviesSource: "MOVIES_SOURCE_IMDB_MOVIEMETER" },
    });
  });

  test("movie modal persists a quick-filter change when remembering is on", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        GetUserSettings: userSettings({ rememberQuickFilters: true }),
        Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
      }),
    );

    const savedBodies: string[] = [];
    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      savedBodies.push(route.request().postData() ?? "");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          userSettings({
            rememberQuickFilters: true,
            resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
          }),
        ),
      });
    });

    await authenticatedPage.goto("/movies");
    await openFirstMovieModal(authenticatedPage);

    const movieDialog = authenticatedPage.getByRole("dialog", { name: "Aurora Protocol details" });
    await movieDialog.getByRole("checkbox", { name: "2160p" }).check();

    await expect
      .poll(() => savedBodies.some((body) => body.includes("RESOLUTION_FILTER_2160P")))
      .toBe(true);
  });

  test("movie modal does not persist a quick-filter change when remembering is off", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        GetUserSettings: userSettings({ rememberQuickFilters: false }),
        Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
      }),
    );

    let saveCount = 0;
    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      saveCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(userSettings({ rememberQuickFilters: false })),
      });
    });

    await authenticatedPage.goto("/movies");
    await openFirstMovieModal(authenticatedPage);

    const movieDialog = authenticatedPage.getByRole("dialog", { name: "Aurora Protocol details" });
    const resultItems = movieDialog
      .getByRole("list", { name: "Torrent results list" })
      .getByRole("listitem");

    await movieDialog.getByRole("checkbox", { name: "2160p" }).check();
    await expect(resultItems).toHaveCount(1);

    expect(saveCount).toBe(0);
  });

  test("early movie filters preserve unseen preferences", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({ Search: searchResponse("Aurora Protocol 2010", auroraSearchResults) }),
    );
    await page.addInitScript((source) => {
      localStorage.setItem(
        "chill.catalog.settings.v1",
        JSON.stringify({
          catalog: { moviesSource: source, tvShowsSource: 1 },
          download: {},
        }),
      );
    }, MoviesSource.IMDB_MOVIEMETER);
    const gate = Promise.withResolvers<void>();
    await page.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await gate.promise;
      await route.fulfill({
        json: userSettings({
          rememberQuickFilters: true,
          resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
          codecFilters: [CodecFilter.X265],
        }),
      });
    });
    await page.route("**/chill.v4.UserService/SaveUserSettings", fulfillSubmittedSettings);
    await page.goto("/movies/m1");
    const box = (name: string) =>
      page.getByRole("dialog").getByRole("checkbox", { name, exact: true });
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/SaveUserSettings")) writes.push(request.postData() ?? "");
    });
    try {
      await box("1080p").check();
      await box("x264").check();
    } finally {
      gate.resolve();
    }
    await expect.poll(() => writes.at(-1)).toContain("RESOLUTION_FILTER_1080P");
    await expect.poll(() => writes.at(-1)).toContain("X264");
    expect(writes.at(-1)).toContain("RESOLUTION_FILTER_2160P");
    expect(writes.at(-1)).toContain("X265");
    for (const name of ["1080p", "2160p", "x264", "x265"]) await expect(box(name)).toBeChecked();
  });

  test("movie modal remembers a sort change made before settings finish loading", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
      }),
    );

    await authenticatedPage.addInitScript(
      (cachedSettings) => {
        window.localStorage.setItem("chill.catalog.settings.v1", cachedSettings);
      },
      JSON.stringify({
        catalog: { moviesSource: MoviesSource.IMDB_MOVIEMETER, tvShowsSource: 1 },
        download: {},
      }),
    );

    const savedBodies: string[] = [];
    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      savedBodies.push(route.request().postData() ?? "");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(userSettings({ rememberQuickFilters: true })),
      });
    });

    let releaseSettings = () => {};
    const settingsHeld = new Promise<void>((release) => {
      releaseSettings = release;
    });
    let markRequested = () => {};
    const settingsRequested = new Promise<void>((resolve) => {
      markRequested = resolve;
    });
    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      markRequested();
      await settingsHeld;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(userSettings({ rememberQuickFilters: true })),
      });
    });

    await authenticatedPage.goto("/movies/m1");
    await settingsRequested;

    const movieDialog = authenticatedPage.getByRole("dialog", { name: "Aurora Protocol details" });
    await expect(movieDialog).toBeVisible({ timeout: 3000 });

    await movieDialog
      .getByRole("combobox", { name: "Sort results" })
      .selectOption({ label: "↓ age" });

    releaseSettings();

    await expect.poll(() => savedBodies.length).toBeGreaterThan(0);
  });

  for (const { name, viewport } of [
    { name: "desktop", viewport: { width: 1280, height: 720 } },
    { name: "mobile", viewport: { width: 390, height: 844 } },
  ]) {
    test(`movie detail keeps IMDb link stable while torrents load on ${name}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await authenticatedPage.setViewportSize(viewport);
      await mockRpc(homeMethods());

      let releaseSearch: () => void = () => {};
      const delayedSearch = new Promise<void>((resolve) => {
        releaseSearch = resolve;
      });
      await authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
        await delayedSearch;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(searchResponse("Aurora Protocol 2010", auroraSearchResults)),
        });
      });

      await authenticatedPage.goto("/movies");
      await openFirstMovieModal(authenticatedPage);

      const movieDialog = authenticatedPage.getByRole("dialog", {
        name: "Aurora Protocol details",
      });
      const modalShell = movieDialog.locator("[data-detail-modal-shell]");
      const modalBody = movieDialog.locator("[data-detail-modal-body]");
      const imdbLink = movieDialog.getByRole("link", { name: /IMDb/i });
      const beforeShell = await stableElementBox(modalShell);
      const beforeBody = await stableElementBox(modalBody);
      const beforeLink = await stableElementBox(imdbLink);

      releaseSearch();
      await expect(movieDialog.getByText("Aurora Protocol.2010.1080p.BluRay.x264")).toBeVisible();
      const afterShell = await stableElementBox(modalShell);
      const afterBody = await stableElementBox(modalBody);
      const afterLink = await stableElementBox(imdbLink);

      expectStableBox(beforeShell, afterShell);
      expectStableBox(beforeBody, afterBody);
      expectStableBox(beforeLink, afterLink);
    });
  }

  test("movie modal filters results and updates result order when sort changes", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      homeMethods({
        Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
      }),
    );
    await authenticatedPage.route(
      "**/chill.v4.UserService/SaveUserSettings",
      fulfillSubmittedSettings,
    );

    await authenticatedPage.goto("/movies");
    await openFirstMovieModal(authenticatedPage);

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    const setResolution = (label: string, checked: boolean) => {
      const box = quickFilters.getByRole("checkbox", { name: label });
      return checked ? box.check() : box.uncheck();
    };
    const setCodec = (label: string, checked: boolean) => {
      const box = quickFilters.getByRole("checkbox", { name: label });
      return checked ? box.check() : box.uncheck();
    };
    const setSort = (optionLabel: string) =>
      quickFilters.getByRole("combobox", { name: "Sort results" }).selectOption({
        label: optionLabel,
      });

    const resultsList = authenticatedPage.getByRole("list", { name: "Torrent results list" });
    const resultItems = resultsList.getByRole("listitem");

    await expect(resultItems).toHaveCount(3);
    await expect(resultItems.first()).toContainText("Aurora Protocol.2010.1080p.BluRay.x264");

    await setResolution("2160p", true);
    await expect(resultItems).toHaveCount(1);
    await expect(resultItems.first()).toContainText("Aurora Protocol.2010.2160p.WEB-DL.x265");

    await setResolution("2160p", false);
    await setCodec("x265", true);
    await expect(resultItems).toHaveCount(2);
    await expect(resultsList).not.toContainText("Aurora Protocol.2010.1080p.BluRay.x264");

    await setCodec("x265", false);
    await setCodec("x264", true);
    await expect(resultItems).toHaveCount(1);
    await expect(resultItems.first()).toContainText("Aurora Protocol.2010.1080p.BluRay.x264");

    await setCodec("x264", false);
    await setSort("↓ age");
    await expect(resultItems).toHaveCount(3);
    await expect(resultItems.first()).toContainText("Aurora Protocol.2010.720p.BluRay.x265");

    await setSort("↓ size");
    await expect(resultItems.first()).toContainText("Aurora Protocol.2010.2160p.WEB-DL.x265");
  });

  for (const rememberQuickFilters of [false, true])
    test(`movie modal applies saved filters when full settings replace cached catalog settings (remember: ${rememberQuickFilters})`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await mockRpc(
        homeMethods({
          Search: searchResponse("Aurora Protocol 2010", auroraSearchResults),
        }),
      );

      await authenticatedPage.addInitScript(
        (cachedSettings) => {
          window.localStorage.setItem("chill.catalog.settings.v1", cachedSettings);
        },
        JSON.stringify({
          catalog: {
            moviesSource: MoviesSource.IMDB_MOVIEMETER,
            tvShowsSource: 1,
          },
          download: {},
        }),
      );

      let releaseSettings: (() => void) | undefined;
      const settingsRequested = new Promise<void>((resolve) => {
        void authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
          resolve();
          await new Promise<void>((release) => {
            releaseSettings = release;
          });
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(
              userSettings({
                codecFilters: [CodecFilter.X265],
                rememberQuickFilters,
                resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
              }),
            ),
          });
        });
      });

      await authenticatedPage.goto("/movies/m1");
      await settingsRequested;

      const movieDialog = authenticatedPage.getByRole("dialog", {
        name: "Aurora Protocol details",
      });
      await expect(movieDialog).toBeVisible({ timeout: 3000 });
      await expect(movieDialog.getByRole("checkbox", { name: "2160p" })).not.toBeChecked();

      releaseSettings?.();

      await expect(movieDialog.getByRole("checkbox", { name: "2160p" })).toBeChecked();
      await expect(movieDialog.getByRole("checkbox", { name: "x265" })).toBeChecked();
      const resultItems = movieDialog
        .getByRole("list", { name: "Torrent results list" })
        .getByRole("listitem");
      await expect(resultItems).toHaveCount(1);
      await expect(resultItems.first()).toContainText("Aurora Protocol.2010.2160p.WEB-DL.x265");
    });

  test("changing source does not re-show stale movies while waiting for the new source", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let currentSource = MoviesSource.IMDB_MOVIEMETER;

    await mockRpc(
      homeMethods({
        GetUserSettings: userSettings({
          moviesSource: MoviesSource.IMDB_MOVIEMETER,
        }),
      }),
    );

    await authenticatedPage.route("**/chill.v4.UserService/GetMovies", async (route) => {
      const response =
        currentSource === MoviesSource.YTS
          ? moviesResponseForSource(MoviesSource.YTS, ytsMovies)
          : moviesResponseForSource(MoviesSource.IMDB_MOVIEMETER, movies);

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(response),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const body = route.request().postDataJSON() as {
        settings?: { catalog?: { moviesSource?: string | number } };
      };

      const nextSource = String(body.settings?.catalog?.moviesSource ?? "");
      if (nextSource.includes("YTS") || nextSource === String(MoviesSource.YTS)) {
        currentSource = MoviesSource.YTS;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          userSettings({
            moviesSource: currentSource,
          }),
        ),
      });
    });

    await authenticatedPage.goto("/movies");

    await expect(authenticatedPage.getByText("Aurora Protocol")).toBeVisible();

    await authenticatedPage
      .getByRole("combobox", { name: "Movie source" })
      .selectOption(String(MoviesSource.YTS));

    await expect(authenticatedPage.getByText("Aurora Protocol")).toBeHidden({ timeout: 400 });
    await expect(authenticatedPage).toHaveURL(new RegExp(`source=${MoviesSource.YTS}`));
    await expect(authenticatedPage.getByText("Night Courier")).toBeVisible({ timeout: 2000 });
  });

  test("changing source only refetches movies once after save", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let currentSource = MoviesSource.IMDB_MOVIEMETER;
    let moviesRequests = 0;

    await mockRpc(
      homeMethods({
        GetUserSettings: userSettings({
          moviesSource: MoviesSource.IMDB_MOVIEMETER,
        }),
      }),
    );

    await authenticatedPage.route("**/chill.v4.UserService/GetMovies", async (route) => {
      moviesRequests += 1;

      const response =
        currentSource === MoviesSource.YTS
          ? moviesResponseForSource(MoviesSource.YTS, ytsMovies)
          : moviesResponseForSource(MoviesSource.IMDB_MOVIEMETER, movies);

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(response),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const body = route.request().postDataJSON() as {
        settings?: { catalog?: { moviesSource?: string | number } };
      };

      const nextSource = String(body.settings?.catalog?.moviesSource ?? "");
      if (nextSource.includes("YTS") || nextSource === String(MoviesSource.YTS)) {
        currentSource = MoviesSource.YTS;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          userSettings({
            moviesSource: currentSource,
          }),
        ),
      });
    });

    await authenticatedPage.goto("/movies");
    await expect(authenticatedPage.getByText("Aurora Protocol")).toBeVisible();
    await expect.poll(() => moviesRequests).toBeGreaterThan(0);
    const initialMoviesRequests = moviesRequests;

    await authenticatedPage
      .getByRole("combobox", { name: "Movie source" })
      .selectOption(String(MoviesSource.YTS));

    await expect(authenticatedPage.getByText("Night Courier")).toBeVisible({ timeout: 2000 });
    await expect.poll(() => moviesRequests).toBe(initialMoviesRequests + 1);
  });

  test("waits for real settings before fetching movies from cached settings", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(homeMethods());

    await authenticatedPage.addInitScript(
      (cachedSettings) => {
        window.localStorage.setItem("chill.catalog.settings.v1", cachedSettings);
      },
      JSON.stringify({
        catalog: {
          moviesSource: MoviesSource.IMDB_MOVIEMETER,
          tvShowsSource: 1,
        },
        download: {},
      }),
    );

    let allowSettingsResponses = false;
    const releaseSettingsResponses: Array<() => void> = [];
    let moviesRequests = 0;

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      if (!allowSettingsResponses) {
        await new Promise<void>((resolve) => {
          releaseSettingsResponses.push(resolve);
        });
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          userSettings({
            moviesSource: MoviesSource.IMDB_MOVIEMETER,
          }),
        ),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/GetMovies", async (route) => {
      moviesRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(moviesResponse(movies)),
      });
    });

    await authenticatedPage.goto("/movies");

    await expect.poll(() => moviesRequests, { timeout: 300 }).toBe(0);

    allowSettingsResponses = true;
    for (const releaseSettingsResponse of releaseSettingsResponses) {
      releaseSettingsResponse();
    }

    await expect(authenticatedPage.getByText("Aurora Protocol")).toBeVisible({ timeout: 2000 });
    await expect.poll(() => moviesRequests).toBeGreaterThan(0);
  });

  test("error state shows error message", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(
      homeMethods({
        GetUserSettings: userSettings(),
      }),
    );

    await authenticatedPage.route("**/chill.v4.UserService/GetMovies", async (route) => {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          code: "internal",
          message: "indexer is down",
        }),
      });
    });

    await authenticatedPage.goto("/movies");

    await expect(authenticatedPage.getByText("indexer is down")).toBeVisible({ timeout: 5000 });
  });
});
