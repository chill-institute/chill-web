import type { Page, Route } from "@playwright/test";
import {
  IndexerStatus,
  MoviesSource,
  SearchResultDisplayBehavior,
  SearchResultTitleBehavior,
} from "@chill-institute/contracts/chill/v4/api_pb";
import { expect, readSubmittedSettings, test } from "./support/fixtures";
import { expectNoExcessBottomSpace, stableElementBox } from "./support/layout";
import {
  bingesResponse,
  downloadFolderResponse,
  folderResponse,
  indexer,
  indexersResponse,
  searchResponse,
  searchResult,
  userSettings,
  userFile,
} from "./support/seeds";

const profileResponse = {
  userId: "1",
  username: "putio-user",
  avatarUrl: "",
  email: "putio-user@example.com",
};

const putioProviderUnavailableError = {
  code: "unavailable",
  message: "putio provider unavailable",
};

type RequestSettingsPayload = Record<string, unknown> & {
  catalog?: { moviesSource?: string | number };
  download?: { folderId?: string | number };
  search?: {
    disabledIndexerIds?: string[];
    searchResultDisplayBehavior?: number;
    searchResultTitleBehavior?: number;
    filterNastyResults?: boolean;
    filterResultsWithNoSeeders?: boolean;
    rememberQuickFilters?: boolean;
    smartSearch?: boolean;
  };
};

const baseSettingsMethods = (overrides?: Record<string, unknown>) => ({
  GetUserSettings: userSettings(),
  ListBinges: bingesResponse([]),
  GetIndexers: indexersResponse([
    indexer({ id: "yts", name: "YTS" }),
    indexer({ id: "rarbg", name: "RARBG" }),
  ]),
  GetUserProfile: profileResponse,
  GetDownloadFolder: downloadFolderResponse(userFile({ id: 0n, name: "your files" })),
  ...overrides,
});

function settingsPage(page: Page) {
  return page.locator('[data-page="settings"]');
}

function openSearch(page: Page) {
  return settingsPage(page).getByRole("button", { name: "Manage search preferences" }).click();
}

function openTrackers(page: Page) {
  return settingsPage(page)
    .getByRole("button", { name: /^Manage trackers/ })
    .click();
}

function folderTrigger(page: Page) {
  return settingsPage(page).getByRole("button", { name: /^Change download folder:/ });
}

function folderPicker(page: Page) {
  return page.getByRole("dialog", { name: "choose download folder" });
}

async function fulfillPutioProviderUnavailable(route: Route) {
  await route.fulfill({
    status: 503,
    contentType: "application/json",
    body: JSON.stringify(putioProviderUnavailableError),
  });
}

test.describe("settings", () => {
  test("keeps focus in the mobile drawer and returns it to settings", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await mockRpc(baseSettingsMethods());
    await page.goto("/");
    const opener = page.getByRole("button", { name: "settings", exact: true });
    await opener.click();
    const drawer = page.getByRole("dialog", { name: "Settings", exact: true });
    await expect(drawer).toBeFocused();
    const close = drawer.getByRole("button", { name: "Close settings" });
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(drawer.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  });

  test("keeps the active settings section across 640px in both directions", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await page.setViewportSize({ width: 639, height: 900 });
    await mockRpc(baseSettingsMethods());
    await page.goto("/");
    const opener = page.getByRole("button", { name: "settings", exact: true });
    await opener.click();
    const panel = settingsPage(page);
    await openSearch(page);
    await page.setViewportSize({ width: 640, height: 900 });
    await expect(
      page
        .locator('[data-slot="dialog-content"]')
        .getByRole("heading", { name: "Search", exact: true }),
    ).toBeVisible();
    await panel.getByRole("button", { name: "Back to settings" }).click();
    await openTrackers(page);
    await page.setViewportSize({ width: 639, height: 900 });
    await expect(
      page.locator('[data-slot="drawer-content"]').getByRole("checkbox", { name: "All trackers" }),
    ).toBeVisible();
    await panel.getByRole("button", { name: "Close settings" }).click();
    await expect(opener).toBeFocused();
    await opener.click();
    await expect(folderTrigger(page)).toBeVisible();
  });

  test("retries failed settings reads without closing the modal", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(baseSettingsMethods());
    const url = "**/chill.v4.UserService/GetUserSettings";
    await page.route(url, fulfillPutioProviderUnavailable);
    await page.goto("/");
    await page.getByRole("button", { name: "settings", exact: true }).click();
    const retry = settingsPage(page).getByRole("alert").getByRole("button", { name: "retry" });
    await expect(retry).toBeVisible();
    await page.unroute(url, fulfillPutioProviderUnavailable);
    await retry.click();
    await expect(folderTrigger(page)).toBeEnabled();
  });

  test("tracker errors leave search preferences usable", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(baseSettingsMethods());
    await page.route("**/chill.v4.UserService/GetIndexers", fulfillPutioProviderUnavailable);
    await page.goto("/settings");
    await expect(page.getByRole("alert")).toBeVisible();
    await openSearch(page);
    await expect(page.getByRole("heading", { name: "Search", exact: true })).toBeVisible();
  });

  for (const outcome of ["success", "cached", "error"] as const) {
    test(`keeps tracker controls disabled until settings resolve (${outcome})`, async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      await page.setViewportSize({ width: 375, height: 900 });
      await mockRpc(baseSettingsMethods());
      const tracker = page.getByRole("button", { name: /^Manage trackers/ });
      if (outcome === "cached") {
        await page.goto("/settings");
        await expect(tracker).toBeEnabled();
      }
      const gate = Promise.withResolvers<void>();
      await page.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
        await gate.promise;
        if (outcome === "error") return fulfillPutioProviderUnavailable(route);
        await route.fulfill({ json: userSettings() });
      });
      await page.goto("/settings");
      await expect(tracker).toBeVisible();
      await expect(tracker).toBeDisabled();
      gate.resolve();
      if (outcome !== "error") {
        await expect(tracker).toBeEnabled();
        await tracker.click();
        await expect(page.getByRole("checkbox", { name: "YTS", exact: true })).toBeEnabled();
      } else {
        await expect(page.getByRole("alert")).toBeVisible();
        await expect(tracker).toHaveCount(0);
      }
    });
  }

  for (const width of [375, 1280]) {
    test(`Escape closes only the nested folder picker at ${width}px`, async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockRpc(
        baseSettingsMethods({
          GetFolder: folderResponse(userFile({ id: 0n, name: "your files" }), []),
        }),
      );
      await page.goto("/");
      const opener = page.getByRole("button", { name: "settings", exact: true });
      await opener.click();
      const trigger = folderTrigger(page);
      await trigger.click();
      const save = folderPicker(page).getByRole("button", { name: /^Use .* as download folder/ });
      await expect(save).toBeEnabled();
      if (width >= 640) {
        await save.focus();
        await page.keyboard.press("Tab");
        await expect(
          settingsPage(page).getByRole("combobox", { name: "User-interface theme" }),
        ).toBeFocused();
        await expect(folderPicker(page)).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(folderPicker(page)).toBeHidden();
      await expect(trigger).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(opener).toBeFocused();
    });

    test(`insets tracker errors and retries in settings at ${width}px`, async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockRpc(baseSettingsMethods());
      const url = "**/chill.v4.UserService/GetIndexers";
      await page.route(url, fulfillPutioProviderUnavailable);
      await page.goto("/");
      await page.getByRole("button", { name: "settings", exact: true }).click();
      const panel = settingsPage(page);
      const alert = panel.getByRole("alert");
      const box = await stableElementBox(alert);
      const frame = await stableElementBox(panel);
      expect(box.x - frame.x).toBeGreaterThanOrEqual(20);
      expect(frame.x + frame.width - box.x - box.width).toBeGreaterThanOrEqual(20);
      await page.unroute(url, fulfillPutioProviderUnavailable);
      await alert.getByRole("button", { name: "retry" }).click();
      await openTrackers(page);
      await expect(panel.getByRole("checkbox", { name: "All trackers" })).toBeEnabled();
    });

    test(`aligns the settings folder picker at ${width}px`, async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await mockRpc(
        baseSettingsMethods({
          GetFolder: folderResponse(userFile({ id: 0n, name: "your files" }), []),
        }),
      );
      await page.goto("/");
      await page.getByRole("button", { name: "settings" }).click();
      const trigger = folderTrigger(page);
      await trigger.click();
      const picker = await stableElementBox(folderPicker(page));
      const button = await stableElementBox(trigger);
      if (width === 375) {
        expect(
          Math.abs(picker.x + picker.width / 2 - (button.x + button.width / 2)),
        ).toBeLessThanOrEqual(0.5);
      } else {
        expect(picker.x + picker.width).toBeCloseTo(button.x + button.width, 0);
      }
    });

    for (const outcome of ["success", "error"] as const) {
      for (const surface of ["direct", "gear"] as const) {
        test(`keeps settings sections in place after delayed ${outcome} at ${width}px in ${surface}`, async ({
          authenticatedPage,
          mockRpc,
        }) => {
          await authenticatedPage.setViewportSize({ width, height: 900 });
          await mockRpc(baseSettingsMethods());
          let release = () => {};
          const responseReady = new Promise<void>((resolve) => {
            release = resolve;
          });
          for (const method of ["GetUserSettings", "GetIndexers", "GetDownloadFolder"] as const) {
            await authenticatedPage.route(`**/chill.v4.*Service/${method}`, async (route) => {
              await responseReady;
              if (outcome === "error") {
                await fulfillPutioProviderUnavailable(route);
              } else {
                const responses = baseSettingsMethods();
                await route.fulfill({
                  status: 200,
                  contentType: "application/json",
                  body: JSON.stringify(responses[method]),
                });
              }
            });
          }
          await authenticatedPage.emulateMedia({ reducedMotion: "reduce" });
          await authenticatedPage.goto(surface === "direct" ? "/settings" : "/");
          if (surface === "gear") {
            await authenticatedPage.getByRole("button", { name: "settings" }).click();
          }
          const panel = settingsPage(authenticatedPage);
          const titles = ["Signed in as", "Download folder", "User-interface theme"];
          await expect(
            panel.getByRole("button", { name: "Manage search preferences" }),
          ).toBeVisible();
          await authenticatedPage.evaluate(() => document.fonts.ready);
          await panel.evaluate(async (element) => {
            const drawer = element.closest('[data-slot="drawer-content"]');
            await Promise.all(
              (drawer?.getAnimations() ?? []).map((animation) => animation.finished),
            );
          });
          const frame = await stableElementBox(panel);
          const positions = await Promise.all(
            titles.map(async (title) => {
              const box = await stableElementBox(panel.getByText(title, { exact: true }));
              return box.y - frame.y;
            }),
          );
          await expect(
            panel.getByRole("button", { name: "Manage search preferences" }),
          ).toBeDisabled();
          release();
          if (outcome === "success") {
            await expect(
              panel.getByRole("button", { name: "Manage search preferences" }),
            ).toBeEnabled();
            await expect(panel.getByRole("button", { name: /^Manage trackers/ })).toBeEnabled();
            await expect(panel.getByText("your files", { exact: true })).toBeVisible();
            const afterFrame = await stableElementBox(panel);
            for (const [index, title] of titles.entries()) {
              const after = await stableElementBox(panel.getByText(title, { exact: true }));
              expect(after.y - afterFrame.y, title).toBeCloseTo(positions[index], 0);
            }
          } else {
            const alert = panel.getByRole("alert");
            await expect(alert).toHaveCount(1);
            await expect(alert.getByRole("button", { name: "retry" })).toBeVisible();
            await expect(alert.getByRole("button", { name: "sign in again" })).toBeVisible();
            await expect(
              panel.getByRole("button", { name: "Manage search preferences" }),
            ).toHaveCount(0);
            await expect(panel.getByRole("navigation", { name: "contact" })).toHaveCount(0);
          }
          if (width >= 1280) {
            const content = panel.locator("> div").last().locator("> :last-child");
            await expectNoExcessBottomSpace(panel, content, 25);
          }
          await panel.getByRole("button", { name: "Close settings" }).click();
          await expect(panel).toHaveCount(0);
        });
      }
    }
  }

  for (const outcome of ["success", "empty", "error"] as const) {
    test(`keeps the mobile folder picker frame after delayed ${outcome}`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await authenticatedPage.setViewportSize({ width: 375, height: 900 });
      await authenticatedPage.emulateMedia({ reducedMotion: "reduce" });
      await mockRpc(baseSettingsMethods());
      let release = () => {};
      const responseReady = new Promise<void>((resolve) => {
        release = resolve;
      });
      await authenticatedPage.route("**/chill.v4.UserService/GetFolder", async (route) => {
        await responseReady;
        if (outcome === "error") {
          await fulfillPutioProviderUnavailable(route);
        } else {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(
              folderResponse(
                userFile({ id: 0n, name: "your files" }),
                outcome === "empty" ? [] : [userFile({ id: 10n, name: "Movies" })],
              ),
            ),
          });
        }
      });
      await authenticatedPage.goto("/settings");
      await folderTrigger(authenticatedPage).click();
      const picker = folderPicker(authenticatedPage);
      const confirm = picker.getByRole("button", { name: "Use your files as download folder" });
      await expect(confirm).toBeDisabled();
      await authenticatedPage.evaluate(() => document.fonts.ready);
      const frame = await picker.boundingBox();
      const confirmPosition = await confirm.boundingBox();
      release();
      if (outcome === "error") {
        await expect(picker.getByText("couldn't load folder", { exact: true })).toBeVisible();
        await expect(picker.getByRole("button", { name: "retry" })).toBeVisible();
      } else {
        await expect(confirm).toBeEnabled();
        await expect(
          picker.getByText(outcome === "empty" ? "nothing inside this folder" : "Movies", {
            exact: true,
          }),
        ).toBeVisible();
      }
      expect(await picker.boundingBox()).toEqual(frame);
      expect(await confirm.boundingBox()).toEqual(confirmPosition);
    });
  }

  test("folder picker loads via GetFolder and saves selected folder id", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let settingsState = userSettings({ download: { folderId: 0n } });
    let selectedFolderID = "0";
    let savedDownloadFolderID = "";
    const folderRequests: string[] = [];

    const root = userFile({ id: 0n, name: "your files" });
    const movies = userFile({ id: 10n, name: "Movies" });
    const anime = userFile({ id: 11n, name: "Anime" });
    const folderByID = new Map<string, ReturnType<typeof userFile>>([
      ["0", root],
      ["10", movies],
      ["11", anime],
    ]);
    const folderResponseByID = new Map<string, unknown>([
      ["0", folderResponse(root, [movies])],
      ["10", folderResponse(movies, [anime])],
      ["11", folderResponse(anime, [])],
    ]);

    await mockRpc(baseSettingsMethods({ GetUserSettings: settingsState }));

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/GetDownloadFolder", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(downloadFolderResponse(folderByID.get(selectedFolderID) ?? root)),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/GetFolder", async (route) => {
      const body = route.request().postDataJSON() as { id?: string | number };
      const folderID = body.id !== undefined ? String(body.id) : "0";
      folderRequests.push(folderID);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(folderResponseByID.get(folderID) ?? folderResponse(root, [])),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const body = route.request().postDataJSON() as {
        settings?: RequestSettingsPayload;
      };
      if (body.settings?.download?.folderId !== undefined) {
        savedDownloadFolderID = String(body.settings.download.folderId);
        selectedFolderID = savedDownloadFolderID;
      }
      if (body.settings) {
        settingsState = body.settings as typeof settingsState;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.goto("/settings");
    await folderTrigger(authenticatedPage).click();
    const picker = folderPicker(authenticatedPage);
    await expect(picker.getByLabel("At Your Files root")).toBeVisible();
    await expect(picker.getByRole("button", { name: "Go back to parent folder" })).toHaveCount(0);
    await authenticatedPage.getByRole("button", { name: "Open folder Movies" }).click();
    await expect(picker.getByRole("button", { name: "Go back to parent folder" })).toBeVisible();
    await authenticatedPage.getByRole("button", { name: "Use Movies as download folder" }).click();

    expect(folderRequests).toContain("0");
    expect(folderRequests).toContain("10");
    await expect.poll(() => savedDownloadFolderID).toBe("10");
    await expect(authenticatedPage).toHaveURL("/settings");
    await expect(picker).toBeHidden();
  });

  test("folder picker can go back from a saved root-id folder alias", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const root = userFile({ id: 0n, name: "your files" });
    const chill = userFile({ id: 0n, name: "chill.institute" });
    const rss = userFile({ id: 12n, name: "rss" });

    await mockRpc(baseSettingsMethods({ GetDownloadFolder: downloadFolderResponse(chill) }));

    await authenticatedPage.route("**/chill.v4.UserService/GetFolder", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(folderResponse(root, [chill, rss])),
      });
    });

    await authenticatedPage.goto("/settings");
    await folderTrigger(authenticatedPage).click();

    const picker = folderPicker(authenticatedPage);
    await expect(
      picker.getByRole("button", { name: "chill.institute", exact: true }),
    ).toBeVisible();

    await picker.getByRole("button", { name: "Go back to parent folder" }).click();

    await expect(picker.getByLabel("At Your Files root")).toBeVisible();
    await expect(picker.getByRole("button", { name: "Go back to parent folder" })).toHaveCount(0);
    await expect(picker.getByTitle("Your Files")).toBeVisible();
    await expect(picker.getByRole("button", { name: "Open folder rss" })).toBeVisible();
  });

  test("folder picker keeps long release names inside the fixed popover", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const root = userFile({ id: 0n, name: "your files" });
    const releaseFolder = userFile({
      id: 20n,
      name: "Long Release Folder Example (2025) [1080p] [WEBRip] [x265] [10bit] [YTS.MX]",
    });
    const subs = userFile({ id: 21n, name: "Subs" });

    await mockRpc(baseSettingsMethods());

    await authenticatedPage.route("**/chill.v4.UserService/GetFolder", async (route) => {
      const body = route.request().postDataJSON() as { id?: string | number };
      const folderID = body.id !== undefined ? String(body.id) : "0";
      const response =
        folderID === "20"
          ? folderResponse(releaseFolder, [subs])
          : folderID === "21"
            ? folderResponse(subs, [])
            : folderResponse(root, [releaseFolder]);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(response),
      });
    });

    await authenticatedPage.goto("/settings");
    const trigger = folderTrigger(authenticatedPage);
    await trigger.click();

    const picker = folderPicker(authenticatedPage);
    const row = picker.getByRole("button", {
      name: "Open folder Long Release Folder Example (2025) [1080p] [WEBRip] [x265] [10bit] [YTS.MX]",
    });

    await expect(row).toBeVisible();
    await expect
      .poll(async () => Math.round((await picker.boundingBox())?.width ?? 0))
      .toBeLessThanOrEqual(300);
    await expect
      .poll(async () => Math.round((await row.boundingBox())?.width ?? 0))
      .toBeLessThanOrEqual(292);

    await row.click();
    await picker.getByRole("button", { name: "Open folder Subs" }).click();
    await expect(picker.getByRole("button", { name: "show parent folders" })).toBeVisible();
    await expect(picker.getByRole("button", { name: "Subs", exact: true })).toBeVisible();

    const triggerBox = await stableElementBox(trigger);
    const pickerBox = await stableElementBox(picker);
    expect(pickerBox.x + pickerBox.width).toBeCloseTo(triggerBox.x + triggerBox.width, 0);
  });

  test("changing download folder does not keep showing the stale saved folder name", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let settingsState = userSettings({ download: { folderId: 0n } });
    let selectedFolderID = "0";

    const root = userFile({ id: 0n, name: "your files" });
    const movies = userFile({ id: 10n, name: "Movies" });
    const folderByID = new Map<string, ReturnType<typeof userFile>>([
      ["0", root],
      ["10", movies],
    ]);
    const folderResponseByID = new Map<string, unknown>([
      ["0", folderResponse(root, [movies])],
      ["10", folderResponse(movies, [])],
    ]);

    await mockRpc(baseSettingsMethods({ GetUserSettings: settingsState }));

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/GetDownloadFolder", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(downloadFolderResponse(folderByID.get(selectedFolderID) ?? root)),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/GetFolder", async (route) => {
      const body = route.request().postDataJSON() as { id?: string | number };
      const folderID = body.id !== undefined ? String(body.id) : "0";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(folderResponseByID.get(folderID) ?? folderResponse(root, [])),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const body = route.request().postDataJSON() as {
        settings?: RequestSettingsPayload;
      };
      if (body.settings?.download?.folderId !== undefined) {
        settingsState = body.settings as typeof settingsState;
        selectedFolderID = String(body.settings.download.folderId);
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.goto("/settings");
    const visibleFolderName = settingsPage(authenticatedPage).getByText("your files");
    await expect(visibleFolderName).toBeVisible();

    await folderTrigger(authenticatedPage).click();
    await authenticatedPage.getByRole("button", { name: "Open folder Movies" }).click();
    await authenticatedPage.getByRole("button", { name: "Use Movies as download folder" }).click();

    await expect(visibleFolderName).toBeHidden({ timeout: 400 });
    await expect(settingsPage(authenticatedPage).getByText("Movies")).toBeVisible({
      timeout: 2000,
    });
  });

  test("download folder picker reopens at the saved folder after closing without saving", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const root = userFile({ id: 0n, name: "your files" });
    const movies = userFile({ id: 10n, name: "Movies" });
    const anime = userFile({ id: 11n, name: "Anime" });
    const folderResponseByID = new Map<string, unknown>([
      ["0", folderResponse(root, [movies])],
      ["10", folderResponse(movies, [anime])],
      ["11", folderResponse(anime, [])],
    ]);

    await mockRpc(baseSettingsMethods());

    await authenticatedPage.route("**/chill.v4.UserService/GetFolder", async (route) => {
      const body = route.request().postDataJSON() as { id?: string | number };
      const folderID = body.id !== undefined ? String(body.id) : "0";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(folderResponseByID.get(folderID) ?? folderResponse(root, [])),
      });
    });

    await authenticatedPage.goto("/settings");

    await folderTrigger(authenticatedPage).click();
    let picker = folderPicker(authenticatedPage);
    await expect(picker.getByTitle("Your Files")).toBeVisible();
    await picker.getByRole("button", { name: "Open folder Movies" }).click();
    await expect(picker.getByText("Anime")).toBeVisible();

    await picker.getByLabel("Close").click();
    await folderTrigger(authenticatedPage).click();

    picker = folderPicker(authenticatedPage);
    await expect(picker.getByTitle("Your Files")).toBeVisible();
    await expect(picker.getByRole("button", { name: "Open folder Movies" })).toBeVisible();
  });

  test("download folder errors show a real error message", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(baseSettingsMethods());

    await authenticatedPage.route("**/chill.v4.UserService/GetDownloadFolder", async (route) => {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({}),
      });
    });

    await authenticatedPage.goto("/settings");

    await expect(
      settingsPage(authenticatedPage)
        .locator("section")
        .filter({ has: authenticatedPage.getByText("Download folder", { exact: true }) })
        .getByRole("alert")
        .filter({ hasText: "Service temporarily unavailable. Please try again shortly." }),
    ).toBeVisible({ timeout: 5000 });
  });

  test("put.io provider errors show retry and sign-in actions", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(baseSettingsMethods());

    await authenticatedPage.route("**/chill.v4.UserService/GetDownloadFolder", async (route) => {
      await fulfillPutioProviderUnavailable(route);
    });

    await authenticatedPage.goto("/settings");

    const alert = settingsPage(authenticatedPage)
      .getByRole("alert")
      .filter({ hasText: "Could not connect to put.io. Please try again." });

    await expect(alert).toBeVisible({ timeout: 5000 });
    await expect(alert.getByRole("button", { name: "retry" })).toBeVisible();
    await expect(alert.getByRole("button", { name: "sign in again" })).toBeVisible();
  });

  test("sign-in recovery completes auth success and returns to settings", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let providerRecovered = false;

    await mockRpc(baseSettingsMethods());

    await authenticatedPage.route("**/chill.v4.UserService/GetDownloadFolder", async (route) => {
      if (!providerRecovered) {
        await fulfillPutioProviderUnavailable(route);
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(downloadFolderResponse(userFile({ id: 0n, name: "your files" }))),
      });
    });

    await authenticatedPage.route(/\/auth\/putio\/start/, (route) =>
      route.fulfill({ status: 200, body: "" }),
    );

    await authenticatedPage.goto("/settings");

    const alert = settingsPage(authenticatedPage)
      .getByRole("alert")
      .filter({ hasText: "Could not connect to put.io. Please try again." });
    await expect(alert).toBeVisible({ timeout: 5000 });

    const startRequest = authenticatedPage.waitForRequest(/\/auth\/putio\/start/);
    await alert.getByRole("button", { name: "sign in again" }).click();
    const startURL = (await startRequest).url();

    const successURL = new URL(startURL).searchParams.get("success_url");
    expect(successURL).not.toBeNull();
    const authSuccessURL = new URL(successURL!);
    const nonce = authSuccessURL.searchParams.get("nonce");
    expect(nonce).toMatch(/^[0-9a-f]{32}$/);

    providerRecovered = true;
    authSuccessURL.hash = new URLSearchParams({ auth_token: "recovered-token" }).toString();
    await authenticatedPage.goto(authSuccessURL.toString());

    await authenticatedPage.waitForURL("**/settings");
    expect(new URL(authenticatedPage.url()).pathname).toBe("/settings");
    expect(
      await authenticatedPage.evaluate(() => window.localStorage.getItem("chill.auth_token")),
    ).toBe("recovered-token");
    await expect(alert).toBeHidden({ timeout: 5000 });
  });

  test("reset search preferences and undo preserve trackers, download folder and catalog", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let settingsState = userSettings({
      catalog: { moviesSource: MoviesSource.YTS },
      download: { folderId: 42n },
      disabledIndexerIds: ["rarbg"],
      filterNastyResults: false,
      rememberQuickFilters: true,
    });
    let savedSettings: RequestSettingsPayload | undefined;

    await mockRpc(baseSettingsMethods({ GetUserSettings: settingsState }));

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const body = route.request().postDataJSON() as {
        settings?: RequestSettingsPayload;
      };
      if (body.settings) {
        savedSettings = body.settings;
        settingsState = body.settings as typeof settingsState;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.goto("/settings");
    await openSearch(authenticatedPage);
    await settingsPage(authenticatedPage)
      .getByRole("button", { name: "Reset search preferences" })
      .click();

    await expect.poll(() => savedSettings?.search?.filterNastyResults).toBe(true);
    expect(savedSettings?.search?.rememberQuickFilters ?? false).toBe(false);
    expect(String(savedSettings?.download?.folderId)).toBe("42");
    expect(savedSettings?.catalog?.moviesSource).toBe("MOVIES_SOURCE_YTS");
    expect(savedSettings?.search?.smartSearch).toBe(false);
    expect(savedSettings?.search?.disabledIndexerIds).toEqual(["rarbg"]);
    await settingsPage(authenticatedPage).getByRole("button", { name: "Undo reset" }).click();
    await expect.poll(() => savedSettings?.search?.rememberQuickFilters).toBe(true);
    expect(savedSettings?.search?.filterNastyResults ?? false).toBe(false);
    expect(savedSettings?.search?.disabledIndexerIds).toEqual(["rarbg"]);
    expect(String(savedSettings?.download?.folderId)).toBe("42");
    expect(savedSettings?.catalog?.moviesSource).toBe("MOVIES_SOURCE_YTS");
  });

  test("sign-out link navigates to sign-out page", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(baseSettingsMethods());
    await authenticatedPage.goto("/settings");

    await expect(settingsPage(authenticatedPage).getByText("Signed in as")).toBeVisible();

    const signOutLink = settingsPage(authenticatedPage).getByRole("link", { name: "sign out" });
    await expect(signOutLink).toBeVisible();
    await signOutLink.click();

    await authenticatedPage.waitForURL("**/sign-in**");
    expect(authenticatedPage.url()).toContain("/sign-in");
  });

  test("settings links open Stremio and CLI setup", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(baseSettingsMethods());
    await authenticatedPage.goto("/");
    await authenticatedPage.getByRole("button", { name: "settings" }).click();

    const panel = settingsPage(authenticatedPage);
    const contact = panel.getByRole("navigation", { name: "contact" });
    for (const name of ["about", "privacy", "help"]) {
      await expect(contact.getByRole("link", { name, exact: true })).toHaveAttribute(
        "href",
        `/${name}`,
      );
    }
    await expect(panel.getByRole("link", { name: "Connect to chilly CLI & MCP" })).toHaveAttribute(
      "href",
      "/auth/chilly-token",
    );
    await panel.getByRole("link", { name: "Connect to Stremio" }).click();

    await expect(authenticatedPage).toHaveURL(/\/stremio$/);
    await expect(authenticatedPage.getByRole("dialog", { name: "Settings" })).toBeHidden();
    await expect(authenticatedPage.getByRole("button", { name: "get add-on link" })).toBeVisible();
  });

  test("header settings can restart a search with no trackers", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(
      baseSettingsMethods({
        GetUserSettings: userSettings({ disabledIndexerIds: ["yts"] }),
        Search: searchResponse("ubuntu", [searchResult({ title: "Ubuntu 1080p" })]),
      }),
    );
    let enabled = false;
    await page.route("**/chill.v4.UserService/GetIndexers", (route) =>
      route.fulfill({ json: indexersResponse([indexer({ enabled })]) }),
    );
    await page.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const settings = readSubmittedSettings(route) as RequestSettingsPayload;
      enabled = !settings.search?.disabledIndexerIds?.includes("yts");
      await route.fulfill({ json: settings });
    });
    await page.goto("/search?q=ubuntu");
    await expect(page.getByText("no trackers enabled.")).toBeVisible();
    await page.getByRole("button", { name: "settings", exact: true }).click();
    await openTrackers(page);
    await page.getByRole("checkbox", { name: "YTS" }).click();
    await page.getByRole("button", { name: "Close settings" }).click();
    await expect(page.getByText("Ubuntu 1080p")).toBeVisible();
  });

  test("toggling indexer checkbox saves disabled indexer ids", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let settingsState = userSettings();
    let savedDisabledIds: string[] = [];
    let saveCalls = 0;

    await mockRpc(baseSettingsMethods({ GetUserSettings: settingsState }));

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      saveCalls += 1;
      const body = route.request().postDataJSON() as {
        settings?: RequestSettingsPayload;
      };
      if (body.settings) {
        settingsState = body.settings as typeof settingsState;
        savedDisabledIds = body.settings.search?.disabledIndexerIds ?? [];
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.goto("/settings");
    await openTrackers(authenticatedPage);

    const ytsLabel = settingsPage(authenticatedPage).locator("label").filter({ hasText: "YTS" });
    await expect(ytsLabel).toBeVisible({ timeout: 5000 });
    await ytsLabel.click();

    await expect.poll(() => saveCalls).toBeGreaterThan(0);
    await expect.poll(() => savedDisabledIds).toContain("yts");

    const all = authenticatedPage.getByRole("checkbox", { name: "All trackers" });
    await expect(all).toHaveAttribute("aria-checked", "mixed");
    await all.click();
    await expect.poll(() => savedDisabledIds).toEqual([]);
    await all.click();
    await expect(authenticatedPage.getByText("Turn on a tracker to search.")).toBeVisible();
    await expect.poll(() => savedDisabledIds).toEqual(["yts", "rarbg"]);
    await settingsPage(authenticatedPage).getByRole("button", { name: "Back to settings" }).click();
    await expect(authenticatedPage.getByRole("button", { name: /^Manage trackers/ })).toBeFocused();
  });

  test("tracker rows use backend logo URLs and show health dots", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      baseSettingsMethods({
        GetIndexers: indexersResponse([
          indexer({
            id: "yts",
            name: "YTS",
            logoUrl: "https://api.example.test/assets/trackers/yts.png",
            tags: ["movies", "tv"],
            status: IndexerStatus.DEGRADED,
          }),
          indexer({
            id: "rarbg",
            name: "RARBG",
            tags: ["movies"],
            status: IndexerStatus.DOWN,
          }),
        ]),
      }),
    );
    await authenticatedPage.route("**/assets/trackers/yts.png", (route) =>
      route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      }),
    );

    await authenticatedPage.goto("/settings");
    await openTrackers(authenticatedPage);
    const panel = settingsPage(authenticatedPage);
    await expect(
      panel.locator('img[src="https://api.example.test/assets/trackers/yts.png"]'),
    ).toBeVisible();
    await expect(panel.getByText("degraded", { exact: true })).toBeVisible();
    await expect(panel.getByText("down", { exact: true })).toBeVisible();
    await expect(panel.getByText("Movies · TV")).toBeVisible();
  });

  test("tracker coverage columns align with their headers", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await authenticatedPage.setViewportSize({ width: 1280, height: 900 });
    await mockRpc(
      baseSettingsMethods({
        GetIndexers: indexersResponse([
          indexer({ id: "yts", name: "YTS", tags: ["movies", "tv"] }),
        ]),
      }),
    );
    await authenticatedPage.goto("/");
    await authenticatedPage.getByRole("button", { name: "settings" }).click();
    await expect(settingsPage(authenticatedPage)).toBeVisible();
    await openTrackers(authenticatedPage);
    const layout = await settingsPage(authenticatedPage).evaluate((root) => {
      const header = root.querySelector("fieldset > div > div");
      const label = root.querySelector("fieldset label");
      if (!header || !label) throw new Error("missing tracker layout");
      const headerChildren = [...header.children];
      const headerCategories = headerChildren.find(
        (child) => child.textContent === "MoviesTVAnimeMusicBooks",
      );
      const rowContent = label.querySelector(":scope > span");
      const rowCategories = rowContent?.children[1];
      if (!headerCategories || !rowCategories) throw new Error("missing categories");
      const centers = (element: Element) =>
        [...element.children].map((child) => {
          const rect = child.getBoundingClientRect();
          return rect.left + rect.width / 2;
        });
      const source = headerChildren
        .find((child) => child.textContent === "Source")
        ?.getBoundingClientRect();
      const logo = label.querySelector('span[aria-hidden="true"]')?.getBoundingClientRect();
      return {
        headers: centers(headerCategories),
        rows: centers(rowCategories),
        sourceX: source?.left,
        logoX: logo?.left,
      };
    });
    expect(layout.headers).toHaveLength(5);
    expect(layout.rows).toHaveLength(5);
    for (const [index, center] of layout.rows.entries()) {
      expect(center).toBeCloseTo(layout.headers[index], 1);
    }
    expect(layout.logoX).toBeCloseTo(layout.sourceX ?? Number.NaN, 1);
  });

  test("search settings toggles persist", async ({ authenticatedPage, mockRpc }) => {
    let settingsState = userSettings({
      filterNastyResults: true,
      filterResultsWithNoSeeders: false,
    });
    let savedFilterNasty: boolean | undefined;
    let savedFilterNoSeeders: boolean | undefined;
    let saveCalls = 0;
    let releaseFirstSave: (() => void) | undefined;
    const savedSearches: NonNullable<RequestSettingsPayload["search"]>[] = [];

    await mockRpc(baseSettingsMethods({ GetUserSettings: settingsState }));

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      saveCalls += 1;
      const body = route.request().postDataJSON() as {
        settings?: RequestSettingsPayload;
      };
      if (body.settings?.search) {
        savedSearches.push(body.settings.search);
      }
      if (saveCalls === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstSave = resolve;
        });
      }
      if (body.settings) {
        settingsState = body.settings as typeof settingsState;
        savedFilterNasty = body.settings.search?.filterNastyResults;
        savedFilterNoSeeders = body.settings.search?.filterResultsWithNoSeeders;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.goto("/settings");
    await openSearch(authenticatedPage);

    const nastyCheckbox = settingsPage(authenticatedPage).getByRole("switch", {
      name: "Try to filter out nasty stuff",
    });
    await expect(nastyCheckbox).toHaveAttribute("aria-checked", "true", { timeout: 5000 });

    await nastyCheckbox.click();
    await expect.poll(() => saveCalls).toBe(1);

    const noSeedersCheckbox = settingsPage(authenticatedPage).getByRole("switch", {
      name: "Hide results with no seeders",
    });
    await expect(noSeedersCheckbox).toHaveAttribute("aria-checked", "false");

    await noSeedersCheckbox.click();
    releaseFirstSave?.();
    await expect.poll(() => saveCalls).toBe(2);
    await expect.poll(() => savedFilterNoSeeders).toBe(true);
    await expect.poll(() => savedFilterNasty).not.toBe(true);
    expect(savedSearches.at(-1)?.filterNastyResults).not.toBe(true);
    expect(savedSearches.at(-1)?.filterResultsWithNoSeeders).toBe(true);
  });

  async function routeSmartSearchServer(
    page: Page,
    initial: { smartSearch?: boolean; saveResponseOmitsSmartSearch?: boolean },
  ) {
    const server = {
      settings: userSettings() as Record<string, unknown>,
      smartSearch: initial.smartSearch,
      savedSearches: [] as NonNullable<RequestSettingsPayload["search"]>[],
      readsFail: false,
    };
    const stored = () => ({
      ...server.settings,
      search: {
        ...(server.settings.search as Record<string, unknown>),
        smartSearch: server.smartSearch,
      },
    });
    await page.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      if (server.readsFail) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ code: "unavailable", message: "settings unavailable" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(stored()),
      });
    });
    await page.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const body = route.request().postDataJSON() as { settings?: RequestSettingsPayload };
      const search = body.settings?.search ?? {};
      server.savedSearches.push(search);
      if (search.smartSearch !== undefined) {
        server.smartSearch = search.smartSearch;
      }
      if (body.settings) {
        server.settings = body.settings;
      }
      const { smartSearch: _omitted, ...sparseSearch } = (server.settings.search ?? {}) as Record<
        string,
        unknown
      >;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          initial.saveResponseOmitsSmartSearch
            ? { ...server.settings, search: sparseSearch }
            : stored(),
        ),
      });
    });
    return server;
  }

  async function cachedSearchSettings(page: Page) {
    return page.evaluate(() => {
      const raw = localStorage.getItem("chill.user-settings.v1");
      return raw ? (JSON.parse(raw) as { search?: Record<string, unknown> }).search : undefined;
    });
  }

  test("smart search starts off and the toggle saves the user's choice", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(baseSettingsMethods());
    const server = await routeSmartSearchServer(authenticatedPage, {});
    await authenticatedPage.addInitScript(() => localStorage.removeItem("chill.user-settings.v1"));

    await authenticatedPage.goto("/settings");
    await openSearch(authenticatedPage);
    const smartSearch = settingsPage(authenticatedPage).getByRole("switch", {
      name: "Smart search (beta)",
    });
    await expect(smartSearch).toHaveAttribute("aria-checked", "false", { timeout: 5000 });

    await smartSearch.click();
    await expect
      .poll(() => server.savedSearches.map((search) => search.smartSearch))
      .toEqual([true]);
    await expect
      .poll(async () => (await cachedSearchSettings(authenticatedPage))?.smartSearch)
      .toBe(true);

    await authenticatedPage.reload();
    await expect(authenticatedPage).toHaveURL("/settings/search");
    await expect(smartSearch).toHaveAttribute("aria-checked", "true", { timeout: 5000 });

    await smartSearch.click();
    await expect
      .poll(() => server.savedSearches.map((search) => search.smartSearch))
      .toEqual([true, false]);
  });

  test("an unrelated settings change keeps smart search enabled from another tab", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(baseSettingsMethods());
    const server = await routeSmartSearchServer(authenticatedPage, { smartSearch: false });

    await authenticatedPage.goto("/settings");
    await openSearch(authenticatedPage);
    const smartSearch = settingsPage(authenticatedPage).getByRole("switch", {
      name: "Smart search (beta)",
    });
    await expect(smartSearch).toHaveAttribute("aria-checked", "false", { timeout: 5000 });
    server.smartSearch = true;

    await settingsPage(authenticatedPage)
      .getByRole("switch", { name: "Try to filter out nasty stuff" })
      .click();

    await expect.poll(() => server.savedSearches.length).toBe(1);
    expect(server.savedSearches[0]).not.toHaveProperty("smartSearch");
    expect(server.smartSearch).toBe(true);
    await expect(smartSearch).toHaveAttribute("aria-checked", "true");
  });

  test("smart search stays on when a save response leaves it out and settings reads fail", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(baseSettingsMethods());
    const server = await routeSmartSearchServer(authenticatedPage, {
      smartSearch: true,
      saveResponseOmitsSmartSearch: true,
    });

    await authenticatedPage.goto("/settings");
    await openSearch(authenticatedPage);
    const smartSearch = settingsPage(authenticatedPage).getByRole("switch", {
      name: "Smart search (beta)",
    });
    await expect(smartSearch).toHaveAttribute("aria-checked", "true", { timeout: 5000 });
    server.readsFail = true;

    await settingsPage(authenticatedPage)
      .getByRole("switch", { name: "Hide results with no seeders" })
      .click();

    await expect.poll(() => server.savedSearches.length).toBe(1);
    expect(server.savedSearches[0]).not.toHaveProperty("smartSearch");
    await expect
      .poll(() => cachedSearchSettings(authenticatedPage))
      .toMatchObject({ filterResultsWithNoSeeders: true, smartSearch: true });
    await expect(
      settingsPage(authenticatedPage).getByRole("switch", {
        name: "Hide results with no seeders",
      }),
    ).toHaveAttribute("aria-checked", "true");
    await expect(smartSearch).toHaveAttribute("aria-checked", "true");
  });

  const smartSearchResultCases = [
    { displayBehavior: "FASTEST", indexerIds: ["yts"] },
    { displayBehavior: "FASTEST", indexerIds: ["yts", "rarbg", "slow"] },
    { displayBehavior: "ALL", indexerIds: ["yts"] },
  ] as const;

  for (const { displayBehavior, indexerIds } of smartSearchResultCases) {
    test(`results follow the smart search setting once it saves (${displayBehavior}, ${indexerIds.join("+")})`, async ({
      authenticatedPage,
      mockRpc,
    }) => {
      await mockRpc(
        baseSettingsMethods({
          GetIndexers: indexersResponse(indexerIds.map((id) => indexer({ id, name: id }))),
        }),
      );
      const server = await routeSmartSearchServer(authenticatedPage, { smartSearch: false });
      server.settings = userSettings({
        searchResultDisplayBehavior: SearchResultDisplayBehavior[displayBehavior],
      }) as Record<string, unknown>;
      await authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
        const body = route.request().postDataJSON() as { indexerId?: string; query?: string };
        if (body.indexerId === "slow") return;
        const mode = server.smartSearch ? "S01 1080p" : "Season 1 Pack";
        const title = `Breaking Bad ${mode} from ${body.indexerId}`;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            searchResponse(body.query ?? "", [
              searchResult({ id: title, title, indexer: body.indexerId, source: body.indexerId }),
            ]),
          ),
        });
      });

      await authenticatedPage.goto("/search?q=breaking%20bad%20season%201");
      await expect(
        authenticatedPage.getByText("Breaking Bad Season 1 Pack from yts"),
      ).toBeVisible();

      await authenticatedPage.getByRole("button", { name: "settings" }).click();
      const panel = settingsPage(authenticatedPage);
      await openSearch(authenticatedPage);
      await panel.getByRole("switch", { name: "Smart search (beta)" }).click();
      await expect.poll(() => server.smartSearch).toBe(true);
      await panel.getByRole("button", { name: "Close settings" }).click();

      await expect(authenticatedPage.getByText("Breaking Bad S01 1080p from yts")).toBeVisible();
      await expect(authenticatedPage.getByText(/Season 1 Pack/)).toHaveCount(0);
    });
  }

  test("failed settings saves refetch the server value", async ({ authenticatedPage, mockRpc }) => {
    const settingsState = userSettings({ filterNastyResults: true });
    let settingsReads = 0;

    await mockRpc(baseSettingsMethods({ GetUserSettings: settingsState }));

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      settingsReads += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      await fulfillPutioProviderUnavailable(route);
    });

    await authenticatedPage.goto("/settings");
    await openSearch(authenticatedPage);

    const nastyCheckbox = settingsPage(authenticatedPage).getByRole("switch", {
      name: "Try to filter out nasty stuff",
    });
    await expect(nastyCheckbox).toHaveAttribute("aria-checked", "true", { timeout: 5000 });
    const readsBeforeSave = settingsReads;

    await nastyCheckbox.click();

    await expect(
      settingsPage(authenticatedPage).getByText("Could not connect to put.io. Please try again."),
    ).toBeVisible();
    await expect.poll(() => settingsReads).toBeGreaterThan(readsBeforeSave);
    await expect(nastyCheckbox).toHaveAttribute("aria-checked", "true");
  });

  test("an older failed save does not refetch over a newer settings change", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let settingsState: unknown = userSettings({
      filterNastyResults: true,
      filterResultsWithNoSeeders: false,
    });
    let settingsReads = 0;
    let saveCalls = 0;
    let releaseFirstSave: (() => void) | undefined;
    let lastSavedFilterNasty: unknown;
    let lastSavedFilterNoSeeders: unknown;

    await mockRpc(baseSettingsMethods({ GetUserSettings: settingsState }));

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      settingsReads += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      saveCalls += 1;
      const submittedSettings = readSubmittedSettings(route);
      if (saveCalls === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstSave = resolve;
        });
        await fulfillPutioProviderUnavailable(route);
        return;
      }
      const submittedSearch =
        typeof submittedSettings === "object" && submittedSettings !== null
          ? Reflect.get(submittedSettings, "search")
          : undefined;
      settingsState = {
        ...(submittedSettings as Record<string, unknown>),
        search: { ...(submittedSearch as Record<string, unknown>), smartSearch: false },
      };
      lastSavedFilterNasty =
        typeof submittedSearch === "object" && submittedSearch !== null
          ? Reflect.get(submittedSearch, "filterNastyResults")
          : undefined;
      lastSavedFilterNoSeeders =
        typeof submittedSearch === "object" && submittedSearch !== null
          ? Reflect.get(submittedSearch, "filterResultsWithNoSeeders")
          : undefined;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.goto("/settings");
    await openSearch(authenticatedPage);

    const nastyCheckbox = settingsPage(authenticatedPage).getByRole("switch", {
      name: "Try to filter out nasty stuff",
    });
    const noSeedersCheckbox = settingsPage(authenticatedPage).getByRole("switch", {
      name: "Hide results with no seeders",
    });
    await expect(nastyCheckbox).toHaveAttribute("aria-checked", "true", { timeout: 5000 });
    const readsBeforeSaves = settingsReads;

    await nastyCheckbox.click();
    await expect.poll(() => saveCalls).toBe(1);
    await noSeedersCheckbox.click();
    releaseFirstSave?.();

    await expect.poll(() => saveCalls).toBe(2);
    await expect.poll(() => lastSavedFilterNasty).not.toBe(true);
    await expect.poll(() => lastSavedFilterNoSeeders).toBe(true);
    expect(settingsReads).toBe(readsBeforeSaves);
  });

  test("saved defaults survive temporary filters, repeat queries and explicit remembering", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    let state: unknown = userSettings({ disabledIndexerIds: ["rarbg"] });
    const writes: unknown[] = [];
    await mockRpc(
      baseSettingsMethods({
        Search: searchResponse("movie", [
          searchResult({ id: "one", title: "Alpha 1080p x264", seeders: 4n }),
          searchResult({ id: "two", title: "Beta 720p x265", seeders: 2n }),
        ]),
      }),
    );
    await page.route("**/chill.v4.UserService/GetUserSettings", (route) =>
      route.fulfill({ json: state }),
    );
    await page.route("**/chill.v4.UserService/SaveUserSettings", (route) => {
      state = readSubmittedSettings(route);
      writes.push(state);
      return route.fulfill({ json: state });
    });
    const box = (name: string) => page.getByRole("checkbox", { name, exact: true });
    const sort = page.getByRole("combobox", { name: "Sort results" });
    const query = async (value: string) => {
      await page.getByRole("textbox", { name: "Search query" }).fill(value);
      await page.getByRole("button", { name: "and chill" }).click();
      await expect(page).toHaveURL(new RegExp(`q=${value}$`));
      await expect(sort).toBeEnabled();
    };
    await page.goto("/settings");
    await openSearch(page);
    await page.getByRole("button", { name: "1080p", exact: true }).click();
    await page.getByRole("button", { name: "x264", exact: true }).click();
    await page.getByRole("button", { name: "x264", exact: true }).click();
    await sort.selectOption({ label: "↑ size" });
    await expect.poll(() => writes.length).toBe(4);
    for (const write of writes)
      expect(write).not.toMatchObject({ search: { rememberQuickFilters: true } });
    const remember = page.getByRole("switch", { name: "Remember filters" });
    await expect(remember).toHaveAttribute("aria-checked", "false");
    await page.goto("/search?q=movie");
    await expect(box("1080p")).toBeChecked();
    await expect(page.locator("table tbody tr")).toHaveCount(1);
    await box("1080p").click();
    await expect(page.locator("table tbody tr")).toHaveCount(2);
    await sort.selectOption({ label: "↓ age" });
    await expect(sort.locator("option:checked")).toHaveText("↓ age");
    await query("show");
    await expect(sort.locator("option:checked")).toHaveText("↑ size");
    await expect(box("1080p")).toBeChecked();
    await query("movie");
    await expect(box("1080p")).toBeChecked();
    await expect(sort.locator("option:checked")).toHaveText("↑ size");
    expect(writes).toHaveLength(4);
    await page.getByRole("button", { name: "settings", exact: true }).click();
    const panel = settingsPage(page);
    await openSearch(page);
    const resolution = panel.getByRole("button", { name: "1080p", exact: true });
    await expect(resolution).toHaveAttribute("aria-pressed", "true");
    await resolution.click();
    await expect(resolution).toHaveAttribute("aria-pressed", "false");
    await resolution.click();
    await expect.poll(() => writes.length).toBe(6);
    await expect(remember).toHaveAttribute("aria-checked", "false");
    await remember.click();
    await expect.poll(() => state).toMatchObject({ search: { rememberQuickFilters: true } });
    await page.goto("/search?q=movie");
    await expect(box("1080p")).toBeChecked();
    await box("1080p").click();
    await box("x265").click();
    await page.locator("table thead button").filter({ hasText: "seeders" }).click();
    await expect.poll(() => writes.length).toBe(10);
    await page.goto("/settings");
    await openSearch(page);
    await expect(resolution).toHaveAttribute("aria-pressed", "false");
    await expect(panel.getByRole("button", { name: "x265", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(remember).toHaveAttribute("aria-checked", "true");
    await expect(sort.locator("option:checked")).toHaveText("↓ seeders");
    await remember.click();
    await expect.poll(() => writes.length).toBe(11);
    await page.reload();
    await expect(page).toHaveURL("/settings/search");
    await expect(remember).toHaveAttribute("aria-checked", "false");
    await expect(panel.getByRole("button", { name: "x265", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
  test("theme select changes document theme", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(baseSettingsMethods());
    await authenticatedPage.goto("/settings");

    await expect(settingsPage(authenticatedPage).getByText("putio-user")).toBeVisible({
      timeout: 5000,
    });

    const themeSelect = settingsPage(authenticatedPage).getByRole("combobox", {
      name: "User-interface theme",
    });
    await themeSelect.selectOption("dark");
    await expect(authenticatedPage.locator("html")).toHaveClass(/dark/);

    await themeSelect.selectOption("light");
    await expect(authenticatedPage.locator("html")).not.toHaveClass(/dark/);
  });

  test("mobile settings drawer select values stay openable and persist", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let settingsState = userSettings({
      searchResultDisplayBehavior: SearchResultDisplayBehavior.FASTEST,
      searchResultTitleBehavior: SearchResultTitleBehavior.TEXT,
    });
    let savedDisplayBehavior: number | string | undefined;
    let savedTitleBehavior: number | string | undefined;
    let saveCalls = 0;

    await authenticatedPage.setViewportSize({ width: 390, height: 844 });
    await mockRpc(baseSettingsMethods({ GetUserSettings: settingsState }));

    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      saveCalls += 1;
      const body = route.request().postDataJSON() as {
        settings?: RequestSettingsPayload;
      };
      if (body.settings) {
        settingsState = body.settings as typeof settingsState;
        savedDisplayBehavior = body.settings.search?.searchResultDisplayBehavior;
        savedTitleBehavior = body.settings.search?.searchResultTitleBehavior;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });

    await authenticatedPage.goto("/");
    await authenticatedPage.getByRole("button", { name: "settings" }).click();

    const panel = settingsPage(authenticatedPage);
    await expect(panel.getByRole("heading", { name: "Settings" })).toBeVisible({
      timeout: 5000,
    });
    await openSearch(authenticatedPage);

    const displaySelect = panel.getByRole("combobox", {
      name: "Search result display behavior",
    });
    await displaySelect.scrollIntoViewIfNeeded();
    await expect(displaySelect).toHaveValue(String(SearchResultDisplayBehavior.FASTEST));
    await displaySelect.selectOption(String(SearchResultDisplayBehavior.ALL));
    await expect(displaySelect).toHaveValue(String(SearchResultDisplayBehavior.ALL));

    const nameSelect = panel.getByRole("combobox", { name: "Search result name behavior" });
    await nameSelect.scrollIntoViewIfNeeded();
    await expect(nameSelect).toHaveValue(String(SearchResultTitleBehavior.TEXT));
    await nameSelect.selectOption(String(SearchResultTitleBehavior.LINK));
    await expect(nameSelect).toHaveValue(String(SearchResultTitleBehavior.LINK));

    await expect.poll(() => saveCalls).toBeGreaterThanOrEqual(1);
    expect(String(savedDisplayBehavior)).toMatch(/ALL|1/);
    expect(String(savedTitleBehavior)).toMatch(/LINK|1/);
  });

  test("redirects to sign-in when unauthenticated", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForURL("**/sign-in**");
    const url = new URL(page.url());
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("callbackUrl")).toBe("/settings");
  });
});
