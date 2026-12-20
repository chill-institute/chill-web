import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import {
  bingesResponse,
  downloadFolderResponse,
  folderResponse,
  indexer,
  indexersResponse,
  movie,
  moviesResponse,
  searchResponse,
  searchResult,
  userFile,
  userSettings,
} from "./support/seeds";

const root = userFile({ id: 0n, name: "your files" });
const movies = userFile({ id: 5n, name: "Movies" });
const methods = {
  GetUserSettings: userSettings(),
  GetUserProfile: { username: "fixture" },
  ListBinges: bingesResponse([]),
  GetIndexers: indexersResponse([indexer({ id: "yts", name: "YTS" })]),
  GetDownloadFolder: downloadFolderResponse(root),
  GetFolder: folderResponse(root, [movies]),
};

function gear(page: Page) {
  return page.getByRole("button", { name: "settings", exact: true });
}

function panel(page: Page) {
  return page.locator('[data-page="settings"]');
}

function close(page: Page) {
  return panel(page).getByRole("button", { name: "Close settings" }).click();
}

for (const [path, heading] of [
  ["/settings", "Settings"],
  ["/settings/search", "Search"],
  ["/settings/trackers", "Trackers"],
  ["/settings/download-folder", "Settings"],
] as const) {
  test(`opens ${path} directly over Home and closes safely`, async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(methods);
    await page.goto("/help");
    await page.goto(path);
    await expect(
      panel(page).getByRole("heading", { name: heading, exact: true, includeHidden: true }),
    ).toBeAttached();
    await expect(page.getByText("Welcome to The Institute", { exact: true })).toBeAttached();
    await expect(page).toHaveURL(path);
    if (path === "/settings/download-folder") {
      await expect(page.getByRole("dialog", { name: "choose download folder" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL("/settings");
    }
    await close(page);
    await expect(page).toHaveURL("/");
    await expect(panel(page)).toHaveCount(0);
    await expect(gear(page)).toBeFocused();
  });

  test(`preserves ${path} in the sign-in callback`, async ({ page }) => {
    await page.goto(path);
    await page.waitForURL("**/sign-in**");
    expect(new URL(page.url()).searchParams.get("callbackUrl")).toBe(path);
  });
}

test("Back and Forward traverse sections and Close restores the same filtered search", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const results = Array.from({ length: 50 }, (_, i) =>
    searchResult({
      id: `r${i}`,
      title: `Movie ${i} ${i === 0 ? "720p" : "1080p"} x264`,
      indexer: "yts",
      seeders: BigInt(100 - i),
    }),
  );
  await mockRpc({ ...methods, Search: searchResponse("movie", results) });
  await page.goto("/search?q=movie");
  const filter = page
    .getByRole("group", { name: /quick filters/i })
    .getByRole("checkbox", { name: "1080p" });
  await filter.click();
  await expect(page.locator("table tbody tr")).toHaveCount(49);
  const input = page.getByRole("textbox", { name: "Search query" });
  await input.fill("unsent draft");
  await page.evaluate(() => window.scrollTo(0, 420));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(420);
  await gear(page).click();
  await expect(page).toHaveURL("/settings");
  const search = panel(page).getByRole("button", { name: "Manage search preferences" });
  await search.click();
  await expect(page).toHaveURL("/settings/search");
  await page.goBack();
  await expect(page).toHaveURL("/settings");
  await expect(search).toBeFocused();
  await page.goForward();
  await expect(page).toHaveURL("/settings/search");
  await expect(panel(page).getByRole("button", { name: "Back to settings" })).toBeFocused();
  await close(page);
  await expect(page).toHaveURL("/search?q=movie");
  await expect(gear(page)).toBeFocused();
  await expect(input).toHaveValue("unsent draft");
  await expect(filter).toBeChecked();
  await expect(page.locator("table tbody tr")).toHaveCount(49);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(420);
});

test("search tracker recovery shares one overlay and returns focus to its opener", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc({ ...methods, GetUserSettings: userSettings({ disabledIndexerIds: ["yts"] }) });
  await page.goto("/search?q=ubuntu");
  const recovery = page.getByRole("button", { name: "tracker settings" });
  await recovery.click();
  await expect(page).toHaveURL("/settings/trackers");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await panel(page).getByRole("button", { name: "Back to settings" }).click();
  await expect(page).toHaveURL("/settings");
  await panel(page)
    .getByRole("button", { name: /^Manage trackers/ })
    .click();
  await expect(page).toHaveURL("/settings/trackers");
  await close(page);
  await expect(page).toHaveURL("/search?q=ubuntu");
  await expect(recovery).toBeFocused();
});

for (const width of [375, 1280]) {
  test(`folder browsing stays local and Back closes one layer at ${width}px`, async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockRpc(methods);
    await page.goto("/");
    await gear(page).click();
    const trigger = panel(page).getByRole("button", { name: /^Change download folder:/ });
    await trigger.click();
    await expect(page).toHaveURL("/settings/download-folder");
    await page.getByRole("button", { name: "Open folder Movies" }).click();
    await expect(page.getByRole("button", { name: "Use Movies as download folder" })).toBeEnabled();
    await expect(page).toHaveURL("/settings/download-folder");
    await page.goBack();
    await expect(page).toHaveURL("/settings");
    await expect(trigger).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL("/");
    await expect(gear(page)).toBeFocused();
  });
}

test("auth success restores a nested Settings callback", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(methods);
  await page.goto("/");
  await page.evaluate(() => {
    sessionStorage.setItem("chill.auth_nonce", "settings-nonce");
    sessionStorage.setItem("chill.auth_callback", "/settings/trackers");
  });
  await page.goto("/auth/success?nonce=settings-nonce#auth_token=fixture");
  await expect(page).toHaveURL("/settings/trackers");
  await expect(panel(page).getByRole("checkbox", { name: "YTS" })).toBeEnabled();
  await close(page);
  await expect(page).toHaveURL("/");
});

test("reload keeps the section and Close returns to the saved search URL", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc({ ...methods, Search: searchResponse("two words", []) });
  await page.goto("/search?q=two+words");
  await gear(page).click();
  await panel(page)
    .getByRole("button", { name: /^Manage trackers/ })
    .click();
  await expect(page).toHaveURL("/settings/trackers");
  await page.reload();
  await expect(panel(page).getByRole("checkbox", { name: "YTS" })).toBeEnabled();
  await close(page);
  await expect(page).toHaveURL("/search?q=two+words");
  await expect(gear(page)).toBeFocused();
});

test("mobile direct folder link opens over the drawer and Escape returns to General", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await mockRpc(methods);
  await page.goto("/settings/download-folder");
  const picker = page.getByRole("dialog", { name: "choose download folder" });
  await expect(picker.getByRole("button", { name: "Open folder Movies" })).toBeVisible();
  await expect(page.locator("input:focus")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/settings");
  await expect(panel(page).getByRole("button", { name: /^Change download folder:/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/");
  await expect(gear(page)).toBeFocused();
});

test("mobile Settings returns to the mounted catalog at the same sort and scroll", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockRpc({
    ...methods,
    GetMovies: moviesResponse(
      Array.from({ length: 24 }, (_, i) => movie({ id: `movie-${i}`, title: `Film ${i}` })),
    ),
  });
  await page.goto("/movies?sort=rating-desc");
  const sort = page.getByRole("combobox", { name: "Sort by" });
  await expect(sort).toHaveValue("rating-desc");
  const posters = page.locator('[data-slot="poster-card"]');
  await expect(posters).toHaveCount(24);
  const original = await posters.first().elementHandle();
  await page.evaluate(() => window.scrollTo(0, 480));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(480);
  await gear(page).click();
  await panel(page).getByRole("button", { name: "Manage search preferences" }).click();
  await expect(page).toHaveURL("/settings/search");
  await close(page);
  await expect(page).toHaveURL("/movies?sort=rating-desc");
  await expect(gear(page)).toBeFocused();
  await expect(sort).toHaveValue("rating-desc");
  expect(await original.evaluate((element) => element.isConnected)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(480);
});

test("a direct folder link waits for settings before accepting a selection", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(methods);
  const gate = Promise.withResolvers<void>();
  await page.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
    await gate.promise;
    await route.fulfill({ json: methods.GetUserSettings });
  });
  await page.goto("/settings/download-folder");
  const trigger = panel(page).getByRole("button", { name: /^Change download folder:/ });
  const picker = page.getByRole("dialog", { name: "choose download folder" });
  await expect(trigger).toBeDisabled();
  await expect(picker).toHaveCount(0);
  gate.resolve();
  await expect(picker.getByRole("button", { name: "Open folder Movies" })).toBeEnabled();
});

test("Close after navigating from a direct Settings link leaves no Settings entry behind", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(methods);
  await page.goto("/help");
  await page.goto("/settings");
  await panel(page).getByRole("button", { name: "Manage search preferences" }).click();
  await expect(page).toHaveURL("/settings/search");
  await close(page);
  await expect(page).toHaveURL("/");
  await page.goBack();
  await expect(page).toHaveURL("/help");
});
