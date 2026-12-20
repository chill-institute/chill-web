import { expect, test } from "./support/fixtures";
import {
  bingesResponse,
  downloadFolderResponse,
  indexer,
  indexersResponse,
  searchResponse,
  userFile,
  userSettings,
} from "./support/seeds";

for (const succeeds of [true, false]) {
  const feedback = succeeds ? "Copied token" : "Failed to copy token";
  test(`chilly copy control reports ${feedback}`, async ({ authenticatedPage: page, mockRpc }) => {
    await mockRpc({});
    await page.addInitScript((allowed) => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          async writeText(text: string) {
            if (!allowed || text !== "test-token") throw new Error("Copy denied");
          },
        },
      });
      Object.defineProperty(document, "execCommand", {
        value: () => {
          throw new Error("Copy unavailable");
        },
      });
    }, succeeds);
    await page.goto("/auth/chilly-token");
    await expect(page.getByRole("link", { name: "chill.institute home" })).toHaveAttribute(
      "href",
      "/",
    );
    const copy = page.getByRole("button", { name: "Copy token", exact: true });
    await expect(copy).toHaveAttribute("title", "copy token");
    await copy.click();
    await expect(page.getByRole("button", { name: feedback, exact: true })).toHaveAttribute(
      "title",
      feedback.toLowerCase(),
    );
    await expect(page.getByLabel("chill-institute-token")).toHaveAttribute("type", "password");
    await expect(page.locator("body > textarea")).toHaveCount(0);
  });
}

test("expanded Stremio panel keeps its top edge and home link reachable", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await mockRpc({
    GetDownloadFolder: downloadFolderResponse(userFile({ id: 0n, name: "your files" })),
  });
  await page.route("https://api.chill.institute/stremio/**", (route) =>
    route.fulfill({ json: { credential: "fixture-credential" } }),
  );
  await page.goto("/stremio");
  await page.getByRole("button", { name: "get add-on link" }).click();
  await expect(page.getByRole("link", { name: "install chill" })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  const panel = page.locator('[data-slot="auth-page"]');
  expect(await panel.evaluate((node) => node.getBoundingClientRect().top)).toBeGreaterThanOrEqual(
    0,
  );
  const home = panel.getByRole("link", { name: "chill.institute home" });
  await expect(home).toHaveAttribute("href", "/");
  await expect(home).toBeInViewport({ ratio: 1 });
});

test("search tips opens from the padding above the label", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc({ GetUserSettings: userSettings(), ListBinges: bingesResponse([]) });
  await page.goto("/");
  const tips = page.getByRole("button", { name: "search tips" });
  await expect(tips).toBeVisible();
  expect(await tips.evaluate((node) => node.clientHeight)).toBeGreaterThanOrEqual(40);
  await tips.click({ position: { x: 12, y: 4 } });
  await expect(page.getByRole("dialog")).toContainText("+S01E07");
});

for (const width of [375, 1280]) {
  test(`search exposes one loading status and no skeleton results at ${width}px`, async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockRpc({ GetUserSettings: userSettings(), GetIndexers: indexersResponse([indexer()]) });
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/chill.v4.UserService/Search", async (route) => {
      await gate;
      await route.fulfill({ json: searchResponse("movie", []) });
    });
    await page.goto("/search?q=movie");
    const search = page.locator('[data-page="search"]');
    const status = search.getByRole("status");
    try {
      await expect(status).toHaveText("Loading search results…");
      await expect(search.getByRole("table")).toHaveCount(0);
      await expect(search.getByRole("list", { name: "Loading search results" })).toHaveCount(0);
    } finally {
      release();
    }
    await expect(status).toHaveCount(0);
  });
}
