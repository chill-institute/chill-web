import { test, expect } from "./support/fixtures";
import {
  bingesResponse,
  indexer,
  indexersResponse,
  searchResponse,
  userSettings,
} from "./support/seeds";

test("footer opens public documents in the same tab", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc({ GetUserSettings: userSettings(), ListBinges: bingesResponse([]) });
  await page.goto("/");
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.getByRole("banner")).toHaveCount(1);
  for (const name of ["about", "privacy", "help"]) {
    await page.getByRole("contentinfo").getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(`/${name}`);
  }
});

for (const [path, heading] of [
  ["about", "About The Institute"],
  ["privacy", "Crash reports"],
  ["help", "Sign in"],
]) {
  test(`${path} works signed out during an API outage`, async ({ page }) => {
    await page.route("**/healthz", (route) => route.fulfill({ status: 503 }));
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/${path}`);
    await expect(page).toHaveTitle(new RegExp(`^${path} · chill[.]institute$`, "i"));
    await expect(
      page.getByRole("main").getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  });
}

test.describe("primary navigation", () => {
  test.use({ contextOptions: { hasTouch: true, isMobile: true } });

  for (const width of [320, 390, 414, 480]) {
    for (const scale of [100, 125]) {
      test(`keeps labels and touch targets separate at ${width}px and ${scale}% text`, async ({
        authenticatedPage: page,
        mockRpc,
      }) => {
        await mockRpc({ GetUserSettings: userSettings(), ListBinges: bingesResponse([]) });
        await page.setViewportSize({ width, height: 844 });
        await page.goto("/");
        const banner = page.getByRole("banner");
        const nav = banner.getByRole("navigation", { name: "Primary" });
        await expect(nav.getByRole("link")).toHaveText(["search", "movies", "tv shows"]);
        await page.evaluate(async (percent) => {
          document.documentElement.style.fontSize = `${percent}%`;
          await document.fonts.ready;
        }, scale);
        const home = banner.getByRole("link", { name: "chill.institute home" });
        const settings = banner.getByRole("button", { name: "settings", exact: true });
        const rect = (element: Element) => {
          const { left, right, width } = element.getBoundingClientRect();
          return { left, right, width };
        };
        const logo = await home.evaluate(rect);
        const target = await settings.locator(".touch-target").evaluate(rect);
        const tabs = await nav.evaluate(rect);
        expect(tabs.right).toBeLessThanOrEqual(target.left);
        expect(logo.right).toBeLessThanOrEqual(tabs.left);
        expect(logo.width).toBe((32 * scale) / 100);
        expect(target.width).toBe((48 * scale) / 100);
        const showIcons = scale === 100 ? width >= 390 : width >= 480;
        await expect(nav.locator("svg:visible")).toHaveCount(showIcons ? 3 : 0);
        for (const link of [home, ...(await nav.getByRole("link").all()), settings]) {
          await link.tap({ trial: true });
        }
      });
    }
  }
});

test.describe("shell search form", () => {
  test("home search input autofocuses and / keyboard shortcut refocuses it", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc({
      GetUserSettings: userSettings(),
      ListBinges: bingesResponse([]),
    });

    await authenticatedPage.goto("/");

    const searchInput = authenticatedPage.locator("#search-global");
    await expect(searchInput).toBeVisible();
    await expect(searchInput).toHaveAttribute("maxlength", "256");
    await expect(searchInput).toBeFocused();

    await authenticatedPage.keyboard.press("Escape");
    await expect(searchInput).not.toBeFocused();

    await authenticatedPage.getByRole("button", { name: "Focus search input" }).click();
    await expect(searchInput).toBeFocused();

    await authenticatedPage.keyboard.press("Escape");
    await expect(searchInput).not.toBeFocused();

    await authenticatedPage.keyboard.press("/");
    await expect(searchInput).toBeFocused();

    await authenticatedPage.keyboard.press("Escape");
    await expect(searchInput).not.toBeFocused();
  });

  test("home page explains search query syntax", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc({
      GetUserSettings: userSettings(),
      ListBinges: bingesResponse([]),
    });

    await authenticatedPage.goto("/");

    await authenticatedPage.getByRole("button", { name: "search tips" }).hover();
    const tips = authenticatedPage.getByRole("dialog");
    await expect(tips).toContainText(
      '"the matrix"results must include "the matrix" or "the.matrix" or "the-matrix" or "the_matrix"',
    );
    await expect(tips).toContainText("+S01E07results must include S01E07");
    await expect(tips).toContainText('-camresults never include the word "cam"');
    await expect(tips).toContainText("tt0133093some trackers accept imdb tt codes");
    await expect(tips).toContainText(
      "imdb.com/title/tt0133093chill converts imdb share links to tt codes",
    );
  });

  test("search form normalizes IMDb title URLs before navigation", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc({
      GetUserSettings: userSettings(),
      ListBinges: bingesResponse([]),
      GetIndexers: indexersResponse([indexer()]),
      Search: searchResponse("tt9000001", []),
    });

    await authenticatedPage.goto("/");

    const searchInput = authenticatedPage.locator("#search-global");
    await searchInput.fill("  https://www.imdb.com/title/tt9000001/?ref_=share  ");
    await authenticatedPage.getByRole("button", { name: "and chill" }).click();

    await authenticatedPage.waitForURL("**/search**");
    expect(new URL(authenticatedPage.url()).searchParams.get("q")).toBe("tt9000001");
  });

  test("search submit does not animate the route shell or content", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc({
      GetUserSettings: userSettings(),
      ListBinges: bingesResponse([]),
      GetIndexers: indexersResponse([indexer()]),
      Search: searchResponse("test query", []),
    });

    await authenticatedPage.goto("/");

    await authenticatedPage.locator("#search-global").fill("test query");
    await authenticatedPage.getByRole("button", { name: "and chill" }).click();
    await authenticatedPage.waitForURL("**/search**");

    const animationName = await authenticatedPage
      .locator('[data-page="search"]')
      .evaluate((element) => getComputedStyle(element).animationName);

    expect(animationName).toBe("none");
  });

  test("empty search is not submitted", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc({
      GetUserSettings: userSettings(),
      ListBinges: bingesResponse([]),
      GetIndexers: indexersResponse([indexer()]),
      Search: searchResponse("test query", []),
    });

    await authenticatedPage.goto("/");

    const searchInput = authenticatedPage.locator("#search-global");
    await expect(searchInput).toBeVisible();

    await searchInput.focus();
    await authenticatedPage.keyboard.press("Enter");
    await searchInput.fill("   ");
    await authenticatedPage.keyboard.press("Enter");
    await searchInput.fill("test query");
    await authenticatedPage.keyboard.press("Enter");
    await authenticatedPage.waitForURL("**/search**");

    await authenticatedPage.goBack();
    await expect.poll(() => new URL(authenticatedPage.url()).pathname).toBe("/");
  });
});

test("outage actions fit the panel at double text size", async ({ page }) => {
  await page.route("**/healthz", (route) => route.fulfill({ status: 503 }));
  await page.setViewportSize({ width: 640, height: 1100 });
  await page.goto("/movies");
  await page.getByRole("button", { name: "reload" }).waitFor();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  for (const action of [
    page.getByRole("button", { name: "reload" }),
    page.getByRole("link", { name: "view status page" }),
    page.getByRole("link", { name: "updates on x" }),
  ]) {
    await expect(action).toBeInViewport({ ratio: 1 });
  }
});
