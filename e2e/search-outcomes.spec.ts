import {
  SearchResultDisplayBehavior,
  ResolutionFilter,
  CodecFilter,
} from "@chill-institute/contracts/chill/v4/api_pb";
import { test, expect, fulfillSubmittedSettings } from "./support/fixtures";
import {
  downloadFolderResponse,
  userFile,
  userSettings,
  indexer,
  indexersResponse,
  searchResult,
  searchResponse,
} from "./support/seeds";

const search = "**/chill.v4.UserService/Search";
const title = "Ubuntu 24.04 LTS 1080p x264";
const match = searchResponse("ubuntu", [searchResult({ title })]);
const failed = { indexerStats: [{ error: "private diagnostic" }] };
const warning = "some trackers failed. results may be incomplete.";
const matrix = "The Matrix?";

for (const mode of [SearchResultDisplayBehavior.ALL, SearchResultDisplayBehavior.FASTEST]) {
  test.describe(SearchResultDisplayBehavior[mode], () => {
    const methods = {
      GetUserProfile: { userId: "1", username: "test" },
      GetDownloadFolder: downloadFolderResponse(userFile({ id: 0n, name: "your files" })),
      GetUserSettings: userSettings({ searchResultDisplayBehavior: mode }),
      GetIndexers: indexersResponse([indexer(), indexer({ id: "slow", name: "Slow" })]),
    };

    for (const failure of ["rpc", "stats"]) {
      test(`retry after ${failure} failures`, async ({ authenticatedPage: page, mockRpc }) => {
        await mockRpc(methods);
        let retry = false;
        await page.route(search, async (route) => {
          if (retry) return route.fulfill({ json: match });
          if (failure === "rpc")
            return route.fulfill({
              status: 500,
              json: { code: "internal", message: "private diagnostic" },
            });
          return route.fulfill({ json: failed });
        });
        await page.goto("/search?q=ubuntu");
        const action = page.getByRole("button", { name: "try again" });
        await expect(action).toBeVisible();
        await expect(page.getByText("Search is temporarily unavailable.")).toBeVisible();
        await expect(page.getByText(matrix)).toBeHidden();
        await expect(page.getByText(/private diagnostic/)).toBeHidden();
        retry = true;
        await action.click();
        await expect(page.getByText(title)).toBeVisible();
        await expect(action).toBeHidden();
        await expect(page).toHaveURL(/q=ubuntu$/);
        await page.getByRole("button", { name: "settings" }).click();
        await page.getByRole("button", { name: /^Manage trackers/ }).click();
        await expect(page.getByRole("checkbox", { name: "Slow" })).toHaveAccessibleDescription(
          "1 result",
        );
      });
    }

    test("late failure keeps usable rows", async ({ authenticatedPage: page, mockRpc }) => {
      await mockRpc(methods);
      const slow = Promise.withResolvers<void>();
      const ready = Promise.withResolvers<void>();
      await page.route(search, async (route) => {
        if (route.request().postDataJSON().indexerId === "slow") {
          await slow.promise;
          return route.fulfill({
            status: 500,
            json: { code: "internal", message: "private diagnostic" },
          });
        }
        await route.fulfill({ json: match });
        ready.resolve();
      });
      await page.goto("/search?q=ubuntu");
      await ready.promise;
      const row = page.getByText(title);
      if (mode === SearchResultDisplayBehavior.FASTEST) await expect(row).toBeVisible();
      else await expect(row).toBeHidden();
      const preview = mode === SearchResultDisplayBehavior.FASTEST ? await row.boundingBox() : null;
      const finished = page.waitForResponse(
        (response) => response.url().endsWith("/Search") && response.status() === 500,
      );
      slow.resolve();
      await (await finished).finished();
      await expect(row).toBeVisible();
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
      await expect(page.getByText(warning)).toBeHidden();
      await page.getByRole("button", { name: "settings" }).click();
      await page.getByRole("button", { name: /^Manage trackers/ }).click();
      await expect(page.getByRole("checkbox", { name: "YTS" })).toHaveAccessibleDescription(
        "1 result",
      );
      await expect(page.getByRole("checkbox", { name: "Slow" })).toHaveAccessibleDescription(
        "Unavailable",
      );
      await page.getByRole("button", { name: "Close settings" }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
      if (preview) expect((await row.boundingBox())?.y).toBe(preview.y);
      await expect(page.getByText(/private diagnostic/)).toBeHidden();
    });

    test("old tracker failure cannot replace a newer search", async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      await mockRpc(methods);
      const slow = Promise.withResolvers<void>();
      const started = Promise.withResolvers<void>();
      await page.route(search, async (route) => {
        if (route.request().postDataJSON().query === "old") {
          started.resolve();
          await slow.promise;
          return route.fulfill({ json: failed });
        }
        return route.fulfill({ json: match });
      });
      await page.goto("/search?q=old");
      await started.promise;
      await page.getByRole("textbox", { name: "Search query" }).fill("ubuntu");
      await page.getByRole("button", { name: "and chill" }).click();
      await expect(page.getByText(title)).toBeVisible();
      slow.resolve();
      await page.unrouteAll({ behavior: "wait" });
      await expect(page.getByText(title)).toBeVisible();
      await expect(page.getByText(/trackers failed|private diagnostic|try again/)).toBeHidden();
    });

    test("tracker errors alongside results", async ({ authenticatedPage: page, mockRpc }) => {
      await mockRpc({ ...methods, Search: Object.assign({}, match, failed) });
      await page.goto("/search?q=ubuntu");
      await expect(page.getByText(title)).toBeVisible();
      await expect(page.getByText(warning)).toBeHidden();
      await page.getByRole("button", { name: "settings" }).click();
      await page.getByRole("button", { name: /^Manage trackers/ }).click();
      await expect(page.getByRole("checkbox", { name: "YTS" })).toHaveAccessibleDescription(
        "1 result · incomplete",
      );
      await expect(page.getByText(/private diagnostic/)).toBeHidden();
    });

    test("genuine miss links to The Matrix", async ({ authenticatedPage: page, mockRpc }) => {
      await mockRpc({ ...methods, Search: { indexerStats: [{ error: "  " }] } });
      await page.goto("/search?q=unknown");
      await page.getByRole("link", { name: matrix }).click();
      await expect(page).toHaveURL(/q=The\+Matrix$/);
    });

    for (const rememberQuickFilters of [false, true])
      test(`clear filters restores rows (remember: ${rememberQuickFilters})`, async ({
        authenticatedPage: page,
        mockRpc,
      }) => {
        await mockRpc({
          ...methods,
          GetUserSettings: userSettings({
            searchResultDisplayBehavior: mode,
            rememberQuickFilters,
            resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
            codecFilters: [CodecFilter.X265],
          }),
          Search: match,
        });
        let saves = 0;
        await page.route("**/chill.v4.UserService/SaveUserSettings", (route) => {
          saves++;
          return fulfillSubmittedSettings(route);
        });
        await page.goto("/search?q=ubuntu");
        await expect(page.getByText("Your filters ruled")).toBeVisible();
        await expect(page.getByText(matrix)).toBeHidden();
        await page.getByRole("button", { name: "clear filters" }).click();
        await expect(page.getByText(title)).toBeVisible();
        await expect(page).toHaveURL(/q=ubuntu$/);
        await page.getByRole("textbox", { name: "Search query" }).fill("another");
        await page.getByRole("button", { name: "and chill" }).click();
        await expect(page).toHaveURL(/q=another$/);
        const clear = page.getByRole("button", { name: "clear filters" });
        if (!rememberQuickFilters) {
          await expect(clear).toBeVisible();
          await clear.click();
        }
        await expect(page.getByText(title)).toBeVisible();
        await expect(clear).toBeHidden();
        expect(saves).toBe(rememberQuickFilters ? 1 : 0);
      });

    test("retry when no trackers are available", async ({ authenticatedPage: page, mockRpc }) => {
      await mockRpc({ ...methods, Search: match });
      let available = false;
      await page.route("**/chill.v4.UserService/GetIndexers", (route) =>
        route.fulfill({ json: indexersResponse(available ? [indexer()] : []) }),
      );
      await page.goto("/search?q=ubuntu");
      await expect(page.getByText("no trackers available.")).toBeVisible();
      await expect(page.getByText(matrix)).toBeHidden();
      available = true;
      await page.getByRole("button", { name: "try again" }).click();
      await expect(page.getByText(title)).toBeVisible();
    });

    test("one failed tracker and one miss offer retry", async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      await mockRpc(methods);
      await page.route(search, (route) =>
        route.fulfill({ json: route.request().postDataJSON().indexerId === "slow" ? failed : {} }),
      );
      await page.goto("/search?q=ubuntu");
      await expect(
        page.getByText("No matches found. Some sources were unavailable."),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "try again" })).toBeVisible();
      await expect(page.getByText(matrix)).toBeHidden();
      await page.getByRole("button", { name: "settings" }).click();
      await page.getByRole("button", { name: /^Manage trackers/ }).click();
      await expect(page.getByRole("checkbox", { name: "YTS" })).toHaveAccessibleDescription(
        "No matches",
      );
      await expect(page.getByRole("checkbox", { name: "Slow" })).toHaveAccessibleDescription(
        "Unavailable",
      );
    });
    test("enable a tracker without resubmitting", async ({ authenticatedPage: page, mockRpc }) => {
      await mockRpc({
        GetUserSettings: userSettings({
          searchResultDisplayBehavior: mode,
          disabledIndexerIds: ["yts"],
        }),
        Search: match,
      });
      let enabled = false;
      await page.route("**/chill.v4.UserService/GetIndexers", (route) =>
        route.fulfill({ json: indexersResponse([indexer({ enabled })]) }),
      );
      await page.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
        enabled = !route
          .request()
          .postDataJSON()
          .settings.search?.disabledIndexerIds?.includes("yts");
        await fulfillSubmittedSettings(route);
      });
      await page.goto("/search?q=ubuntu");
      const settings = page.getByRole("button", { name: "tracker settings" });
      await expect(settings).toBeVisible();
      await expect(page.getByText(matrix)).toBeHidden();
      await settings.click();
      await page.getByRole("checkbox", { name: "YTS" }).click();
      await page.getByRole("button", { name: "Close settings" }).click();
      await expect(page.getByText(title)).toBeVisible();
      await expect(page).toHaveURL(/q=ubuntu$/);
    });
  });
}
