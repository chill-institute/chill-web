import { MoviesSource } from "@chill-institute/contracts/chill/v4/api_pb";
import { appScenarioMethods } from "./support/app-scenarios";
import { expect, fulfillSubmittedSettings, test } from "./support/fixtures";
import { movie, moviesResponse, moviesResponseForSource } from "./support/seeds";

const unavailable = { status: 503, json: { code: "unavailable", message: "service unavailable" } };

test("failed try YTS restores the saved catalog and keeps the sort", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(appScenarioMethods({ GetMovies: moviesResponse([]) }));
  let writes = 0;
  await page.route("**/chill.v4.UserService/SaveUserSettings", (route) => {
    writes++;
    return route.fulfill(unavailable);
  });
  await page.goto("/movies?sort=rating-desc");
  const tryYts = page.getByRole("button", { name: "try YTS" });
  await tryYts.click();
  await expect(page.getByRole("alert")).toContainText("Service temporarily unavailable");
  await expect(page).toHaveURL(/\/movies\?sort=rating-desc$/);
  await expect(page.getByRole("combobox", { name: "Movie source" })).toHaveValue(
    String(MoviesSource.IMDB_MOVIEMETER),
  );
  await expect(tryYts).toBeEnabled();
  expect(writes).toBe(1);
});

test("a late failed picker save preserves the newer source", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(appScenarioMethods());
  const first = page.waitForRequest("**/chill.v4.UserService/SaveUserSettings");
  const release = Promise.withResolvers<void>();
  let writes = 0;
  let saved = false;
  await page.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
    writes++;
    if (writes === 1) {
      await release.promise;
      return route.fulfill(unavailable);
    }
    saved = true;
    return fulfillSubmittedSettings(route);
  });
  await page.route("**/chill.v4.UserService/GetMovies", (route) =>
    saved
      ? route.fulfill({
          json: moviesResponseForSource(MoviesSource.TRAKT, [
            movie({ source: MoviesSource.TRAKT, title: "New selection" }),
          ]),
        })
      : route.fallback(),
  );
  await page.goto("/movies");
  await expect(page.getByText("Synthetic Feature Alpha")).toBeVisible();
  const picker = page.getByRole("combobox", { name: "Movie source" });
  try {
    await picker.selectOption(String(MoviesSource.YTS));
    await first;
    await picker.selectOption(String(MoviesSource.TRAKT));
    await expect(page).toHaveURL(new RegExp(`source=${MoviesSource.TRAKT}`));
  } finally {
    release.resolve();
  }
  await expect(page.getByText("New selection")).toBeVisible();
  expect(writes).toBe(2);
  await expect(picker).toHaveValue(String(MoviesSource.TRAKT));
  await expect(page).toHaveURL(new RegExp(`source=${MoviesSource.TRAKT}`));
});

const tvDetail = "/tv-shows/tt9000003?season=1";
for (const [method, path, result] of [
  ["GetUserSettings", "/movies", "Synthetic Feature Alpha"],
  ["GetMovies", "/movies?sort=rating-desc", "Synthetic Feature Alpha"],
  ["GetTVShows", "/tv-shows", "Synthetic Show Gamma"],
  ["Search", "/movies/m1", "Synthetic.Feature.Alpha.2010.1080p.BluRay.x264-FIXTURE"],
  ["GetTVShowDetail", tvDetail, "Pilot"],
  ["GetTVShowSeason", tvDetail, "Pilot"],
  ["GetTVShowSeasonDownloads", tvDetail, "send season to put.io"],
] as const) {
  test(`retry ${method} in place after a failed read`, async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(appScenarioMethods());
    let failing = true;
    const bodies: (string | null)[] = [];
    await page.route(`**/chill.v4.UserService/${method}`, (route) => {
      bodies.push(route.request().postData());
      if (failing)
        return route.fulfill({
          status: 400,
          json: { code: "internal", message: "catalog read failed" },
        });
      return route.fallback();
    });
    await page.goto(path);
    const alert = page.getByRole("alert").filter({ hasText: "catalog read failed" });
    await expect(alert).toBeVisible();
    const url = page.url();
    const originalDocument = await page.evaluateHandle(() => window.document);
    const before = bodies.length;
    failing = false;
    await alert.getByRole("button", { name: "retry" }).click();
    const content =
      method === "GetTVShowSeasonDownloads"
        ? page.getByRole("button", { name: result })
        : page.getByText(result, { exact: true }).first();
    await expect(content).toBeVisible();
    await expect(alert).toHaveCount(0);
    await expect(page).toHaveURL(url);
    expect(await originalDocument.evaluate((original) => original === window.document)).toBe(true);
    expect(bodies.slice(before)).toEqual([bodies[0]]);
  });
}
