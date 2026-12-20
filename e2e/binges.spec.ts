import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { expect, test } from "./support/fixtures";
import { BingeMediaType } from "@chill-institute/contracts/chill/v4/api_pb";
import { appScenarioMethods } from "./support/app-scenarios";
import {
  binge,
  bingeItem,
  bingeItemsUnresolvedError,
  bingeResponse,
  bingesResponse,
  createBingeResponse,
  deleteBingeResponse,
  searchBingeTitlesResponse,
  setBingeCuratorNameResponse,
  tvShowDetail,
  tvShowDetailResponse,
  updateBingeResponse,
} from "./support/seeds";

const latest = binge();
const older = binge({
  id: "binge-older",
  title: "Comfort rewatches",
  blurb: "",
  items: [bingeItem({ comment: "" })],
});

type Page = import("@playwright/test").Page;

function bingeSection(page: Page) {
  return page.locator('[data-slot="binge-section"]');
}

function connectError(status: number, code: string, message: string) {
  return {
    status,
    contentType: "application/json",
    body: JSON.stringify({ code, message }),
  };
}

async function routeInSequence(page: Page, method: string, responses: unknown[]) {
  let calls = 0;
  await page.route(new RegExp(`UserService/${method}$`), async (route) => {
    const response = responses[Math.min(calls, responses.length - 1)];
    calls += 1;
    await route.fulfill(
      typeof response === "object" && response !== null && "status" in response
        ? (response as ReturnType<typeof connectError>)
        : { status: 200, contentType: "application/json", body: JSON.stringify(response) },
    );
  });
  return () => calls;
}

test.describe("binges on the home page", () => {
  test("shows the latest binge with its titles and comments", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(appScenarioMethods({ ListBinges: bingesResponse([latest]) }));

    await authenticatedPage.goto("/");

    const section = bingeSection(authenticatedPage);
    await expect(section.getByText("latest binge")).toBeVisible();
    await expect(section.getByText("handpicked by a real person")).toBeVisible();
    await expect(section.getByRole("heading", { name: "Signals in the dark" })).toBeVisible();
    await expect(section.getByText("by the night shift · Oct 20, 2026")).toBeVisible();
    await expect(section.getByText("Three nights of quiet dread")).toBeVisible();
    await expect(section.locator('[data-slot="binge-item"]')).toHaveCount(2);
    await expect(section.getByText("start here, no spoilers")).toBeVisible();
    await expect(section.getByText("season one only")).toBeVisible();
    const index = section.locator('[data-slot="binge-index"]');
    await expect(index.getByRole("button")).toHaveCount(1);
    await expect(index.getByRole("button", { name: /Signals in the dark/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(section.locator('[data-slot="binge-handpicked"]')).toBeVisible();
    await expect(section.getByRole("button", { name: "new binge" })).toHaveCount(0);
    await expect(section.getByRole("button", { name: "Edit this binge" })).toHaveCount(0);
  });

  test("stays out of the way when there are no binges", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(appScenarioMethods({ ListBinges: bingesResponse([]) }));

    await authenticatedPage.goto("/");

    await expect(authenticatedPage.locator("#search-global")).toBeVisible();
    await expect(bingeSection(authenticatedPage)).toHaveCount(0);
  });

  test("shows nothing while binges load or when they fail", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(appScenarioMethods({ ListBinges: bingesResponse([latest]) }));
    let releaseBinges = () => {};
    const bingesHeld = new Promise<void>((resolve) => {
      releaseBinges = resolve;
    });
    await authenticatedPage.route(/UserService\/ListBinges/, async (route) => {
      await bingesHeld;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: "internal", message: "binges are down" }),
      });
    });

    await authenticatedPage.goto("/");

    await expect(authenticatedPage.locator("#search-global")).toBeVisible();
    await expect(bingeSection(authenticatedPage)).toHaveCount(0);
    const failedBinges = authenticatedPage.waitForResponse(/UserService\/ListBinges/);
    releaseBinges();
    await failedBinges;
    await expect(authenticatedPage.getByRole("alert")).toHaveCount(0);
    await expect(bingeSection(authenticatedPage)).toHaveCount(0);
  });

  test("lists every binge, marks the shown one, and deep links to them", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest, older]),
        GetBinge: bingeResponse(older),
      }),
    );

    await authenticatedPage.goto("/");
    const section = bingeSection(authenticatedPage);
    const index = section.locator('[data-slot="binge-index"]');
    await expect(index.getByText("all binges")).toBeVisible();
    await expect(index.getByRole("button")).toHaveCount(2);
    await expect(index.locator('[aria-current="true"]')).toHaveText(/Signals in the dark/);
    await expect(
      index.getByRole("listitem").filter({ hasText: "Comfort rewatches" }),
    ).toContainText("by the night shift · 1 title");
    await index.getByRole("button", { name: /Comfort rewatches/ }).click();

    await authenticatedPage.waitForURL("**/?binge=binge-older");
    await expect(section.getByRole("heading", { name: "Comfort rewatches" })).toBeVisible();
    await expect(section.locator('[data-slot="binge-item"]')).toHaveCount(1);
    await expect(index.locator('[aria-current="true"]')).toHaveText(/Comfort rewatches/);
    await expect(index.getByRole("button", { name: /Signals in the dark/ })).toContainText(
      "latest",
    );

    await authenticatedPage.reload();
    await expect(
      bingeSection(authenticatedPage).getByRole("heading", { name: "Comfort rewatches" }),
    ).toBeVisible();
  });

  test("lists a curator's binges from their name", async ({ authenticatedPage, mockRpc }) => {
    const byOther = binge({
      id: "binge-other-curator",
      title: "Slow cinema",
      items: [bingeItem({ comment: "" })],
      curatorName: "late reels",
    });
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest, older, byOther]),
        GetBinge: bingeResponse(byOther),
      }),
    );

    await authenticatedPage.goto("/");
    const section = bingeSection(authenticatedPage);
    const index = section.locator('[data-slot="binge-index"]');
    await expect(index.getByRole("button", { name: /Comfort rewatches|Slow cinema/ })).toHaveCount(
      2,
    );

    await section.getByRole("link", { name: "the night shift" }).first().click();
    await authenticatedPage.waitForURL(/curator=the(\+|%20)night(\+|%20)shift/);
    await expect(section.getByRole("heading", { name: "Signals in the dark" })).toHaveCount(0);
    await expect(index.getByText("binges by the night shift")).toBeVisible();
    await expect(index.getByRole("button", { name: /Signals in the dark/ })).toBeVisible();
    await expect(index.getByRole("button", { name: /Comfort rewatches/ })).toBeVisible();
    await expect(index.getByRole("button", { name: /Slow cinema/ })).toHaveCount(0);

    await index.getByRole("button", { name: "all binges" }).click();
    await expect(section.getByRole("heading", { name: "Signals in the dark" })).toBeVisible();

    await index.getByRole("link", { name: "late reels" }).click();
    await expect(index.getByText("binges by late reels")).toBeVisible();
    await expect(index.getByRole("button")).toHaveCount(2);

    await index.getByRole("button", { name: /Slow cinema/ }).click();
    await authenticatedPage.waitForURL("**/?binge=binge-other-curator");
    await expect(section.getByRole("heading", { name: "Slow cinema" })).toBeVisible();
  });

  test("a show without seasons stops loading without requesting episodes", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    const methods = appScenarioMethods({
      ListBinges: bingesResponse([latest]),
      GetTVShowDetail: tvShowDetailResponse(
        tvShowDetail({ title: "Synthetic Show Gamma", seasonCount: 0 }),
        [],
      ),
    });
    const {
      GetTVShowSeason: _season,
      GetTVShowSeasonDownloads: _downloads,
      ...available
    } = methods;
    await mockRpc(available);
    await page.goto("/");
    await bingeSection(page).getByRole("button", { name: "Synthetic Show Gamma details" }).click();
    await expect(page.getByText("No seasons available.")).toBeVisible();
  });

  test("opens movie and tv show details from binge items", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(appScenarioMethods({ ListBinges: bingesResponse([latest]) }));

    await authenticatedPage.goto("/");
    const section = bingeSection(authenticatedPage);

    await section.getByRole("button", { name: "Synthetic Feature Alpha details" }).click();
    await expect(
      authenticatedPage.getByText("Synthetic.Feature.Alpha.2010.1080p.BluRay.x264-FIXTURE"),
    ).toBeVisible();
    await authenticatedPage.getByRole("button", { name: "Close movie details" }).click();

    await section.getByRole("button", { name: "Synthetic Show Gamma details" }).click();
    await expect(authenticatedPage.getByText("Pilot")).toBeVisible();
  });

  test("sends binge movies and tv shows to put.io as binge sends", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({ ListBinges: bingesResponse([latest]), AddTransfer: { status: "OK" } }),
    );

    await authenticatedPage.goto("/");
    const section = bingeSection(authenticatedPage);

    await section.getByRole("button", { name: "Synthetic Feature Alpha details" }).click();
    const movieDialog = authenticatedPage.getByRole("dialog", {
      name: "Synthetic Feature Alpha details",
    });
    const movieRequest = authenticatedPage.waitForRequest("**/chill.v4.UserService/AddTransfer");
    await movieDialog
      .getByRole("button", { name: /send to put\.io/i })
      .first()
      .click();
    expect((await movieRequest).postDataJSON().catalogOrigin).toEqual({
      bingeMediaType: "BINGE_MEDIA_TYPE_MOVIE",
    });
    await authenticatedPage.getByRole("button", { name: "Close movie details" }).click();

    await section.getByRole("button", { name: "Synthetic Show Gamma details" }).click();
    const showRequest = authenticatedPage.waitForRequest("**/chill.v4.UserService/AddTransfer");
    await authenticatedPage.getByRole("button", { name: /send season to put\.io/i }).click();
    expect((await showRequest).postDataJSON().catalogOrigin).toEqual({
      bingeMediaType: "BINGE_MEDIA_TYPE_TV_SHOW",
    });
  });
});

test.describe("binge curation", () => {
  test("viewers never see curator controls", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(appScenarioMethods({ ListBinges: bingesResponse([latest]) }));

    await authenticatedPage.goto("/");

    const section = bingeSection(authenticatedPage);
    await expect(section.getByRole("heading", { name: "Signals in the dark" })).toBeVisible();
    await expect(section.getByRole("button", { name: "new binge" })).toHaveCount(0);
    await expect(section.getByRole("button", { name: "Edit this binge" })).toHaveCount(0);
  });

  test("double-clicking delete keeps the binge and sends no delete request", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
      }),
    );
    const deletes = await routeInSequence(authenticatedPage, "DeleteBinge", [
      deleteBingeResponse(),
    ]);
    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "Edit this binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    const remove = editor.getByRole("button", { name: "delete", exact: true });
    await remove.dblclick();
    await expect(remove).toBeVisible();
    await remove.click();
    await expect(editor.getByRole("button", { name: "keep editing" })).toBeFocused();
    await authenticatedPage.keyboard.press("Escape");
    await expect(remove).toBeVisible();
    expect(deletes()).toBe(0);
  });

  test("dirty dismissal keeps the edited note until explicit discard", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
      }),
    );
    await authenticatedPage.goto("/");
    const edit = bingeSection(authenticatedPage).getByRole("button", { name: "Edit this binge" });
    await edit.click();
    const editor = authenticatedPage.getByRole("dialog");
    const note = editor.getByLabel("note for Synthetic Feature Alpha");
    await note.fill("keep this note");
    const keep = editor.getByRole("button", { name: "keep editing" });
    for (const dismiss of [
      () => note.press("Escape"),
      () => authenticatedPage.mouse.click(5, 5),
      () => editor.getByRole("button", { name: "Close binge editor" }).click(),
      () => editor.getByRole("button", { name: "cancel", exact: true }).click(),
    ]) {
      await dismiss();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(note).toHaveValue("keep this note");
    }
    await note.press("Escape");
    await editor.getByRole("button", { name: "discard changes" }).click();
    await expect(editor).toHaveCount(0);
    await edit.click();
    await expect(note).toHaveValue("start here, no spoilers");
    await note.press("Escape");
    await expect(editor).toHaveCount(0);
  });

  test("retry after a rate limit saves the current note without repeating a successful rename", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
      }),
    );
    const names = await routeInSequence(authenticatedPage, "SetBingeCuratorName", [
      setBingeCuratorNameResponse("Day Shift"),
    ]);
    const updates = await routeInSequence(authenticatedPage, "UpdateBinge", [
      {
        ...connectError(429, "resource_exhausted", "rate limited"),
        headers: {
          "Access-Control-Expose-Headers": "Chill-Error-Code",
          "Chill-Error-Code": "account_rate_limited",
        },
      },
      updateBingeResponse(
        binge({ curatorName: "Day Shift", items: [bingeItem({ comment: "revised note" })] }),
      ),
    ]);
    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "Edit this binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    await editor.getByRole("button", { name: "change" }).click();
    await editor.getByLabel("your curator name").fill("Day Shift");
    const note = editor.getByLabel("note for Synthetic Feature Alpha");
    await note.fill("first draft");
    const save = editor.getByRole("button", { name: "save binge" });
    await save.click();
    await expect(editor.getByRole("alert")).toContainText("Too many requests");
    await expect(editor.getByRole("button", { name: "retry" })).toHaveCount(0);
    await expect(note).toHaveValue("first draft");
    await note.fill("revised note");
    expect(updates()).toBe(1);
    const retry = authenticatedPage.waitForRequest(/UserService\/UpdateBinge/);
    await save.click();
    expect((await retry).postDataJSON().items[0]).toEqual({
      imdbId: "tt9000001",
      comment: "revised note",
    });
    await expect(editor).toHaveCount(0);
    expect(names()).toBe(1);
    expect(updates()).toBe(2);
  });

  test("Enter retries the same failed title search before adding a choice", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([], { canCurate: true, curatorName: "the night shift" }),
      }),
    );
    const searches = await routeInSequence(authenticatedPage, "SearchBingeTitles", [
      connectError(500, "internal", "search failed"),
      searchBingeTitlesResponse([{ imdbId: "tt9100001", title: "Signal Fires", year: 2001 }]),
    ]);
    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "new binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    const field = editor.getByRole("combobox");
    await field.fill("signal");
    await expect(editor.getByRole("alert")).toContainText("press Enter to retry");
    const retry = authenticatedPage.waitForRequest(/UserService\/SearchBingeTitles/);
    await field.press("Enter");
    expect((await retry).postDataJSON()).toMatchObject({ query: "signal" });
    await expect(editor.getByRole("option")).toContainText("Signal Fires");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("signal");
    const rows = editor.locator('[data-slot="binge-editor-item"]');
    await expect(rows).toHaveCount(0);
    await field.press("Enter");
    await expect(rows).toHaveCount(1);
    expect(searches()).toBe(2);
  });

  test("publish focuses and describes the first invalid field in editor order", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(appScenarioMethods({ ListBinges: bingesResponse([], { canCurate: true }) }));
    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "new binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    const publish = editor.getByRole("button", { name: "publish binge" });
    const title = editor.getByLabel("title", { exact: true });
    const blurb = editor.getByLabel("blurb", { exact: true });
    const name = editor.getByLabel("your curator name");
    const field = editor.getByRole("combobox");
    await blurb.fill("x".repeat(1001));
    await publish.click();
    await expect(title).toBeFocused();
    await expect(title).toHaveAccessibleDescription("give the binge a title");
    await title.fill("Mine");
    await publish.click();
    await expect(blurb).toBeFocused();
    await expect(blurb).toHaveAccessibleDescription("keep the blurb under 1000 characters");
    await blurb.fill("");
    await publish.click();
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription("pick a name of at least 2 characters");
    await name.fill("Night Shift");
    await publish.click();
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription("add at least one title");
    await field.fill("tt9000001");
    await field.press("Enter");
    const note = editor.getByLabel("note for tt9000001");
    await note.fill("x".repeat(501));
    await publish.click();
    await expect(note).toBeFocused();
    await expect(note).toHaveAccessibleDescription("keep the comment under 500 characters");
  });

  test("a curator publishes a new binge", async ({ authenticatedPage, mockRpc }) => {
    const published = binge({ id: "binge-new", title: "Fresh binge", blurb: "Just added." });
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([], { canCurate: true }),
        SetBingeCuratorName: setBingeCuratorNameResponse("Night Shift"),
        CreateBinge: createBingeResponse(published),
        GetBinge: bingeResponse(published),
        SearchBingeTitles: searchBingeTitlesResponse([
          {
            imdbId: "tt9000003",
            mediaType: BingeMediaType.TV_SHOW,
            title: "Synthetic Show Gamma",
            year: 2025,
          },
        ]),
      }),
    );

    await authenticatedPage.goto("/");
    const section = bingeSection(authenticatedPage);
    await expect(section.getByText("no binges yet")).toBeVisible();
    await section.getByRole("button", { name: "new binge" }).click();

    const editor = authenticatedPage.getByRole("dialog");
    await editor.getByRole("button", { name: "publish binge" }).click();
    await expect(editor.getByText("pick a name of at least 2 characters")).toBeVisible();
    await expect(editor.getByText("give the binge a title")).toBeVisible();
    await expect(editor.getByText("add at least one title")).toBeVisible();

    await editor.getByLabel("your curator name").fill("  Night   Shift ");
    await editor.getByLabel("title", { exact: true }).fill("Fresh binge");
    await editor.getByLabel("blurb", { exact: true }).fill("Just added.");
    const addTitle = editor.getByLabel("add a title");
    const rows = editor.locator('[data-slot="binge-editor-item"]');
    await addTitle.fill("https://www.imdb.com/title/tt9000001/");
    await editor.getByRole("option", { name: "add tt9000001" }).click();
    await expect(addTitle).toHaveValue("");
    await expect(rows).toHaveCount(1);
    await editor.getByLabel("note for tt9000001").fill("start here");
    await addTitle.fill("gamma");
    await editor.getByRole("option", { name: /Synthetic Show Gamma \(2025\)/ }).click();
    await expect(rows.nth(1)).toContainText("Synthetic Show Gamma");
    await addTitle.fill("tt9000001");
    await addTitle.press("Enter");
    await expect(editor.getByText("tt9000001 is already in this binge")).toBeVisible();
    await expect(rows).toHaveCount(2);
    await editor.getByRole("button", { name: /^move Synthetic Show Gamma/ }).press("ArrowUp");
    await expect(rows.first()).toContainText("Synthetic Show Gamma");

    const named = authenticatedPage.waitForRequest(/UserService\/SetBingeCuratorName/);
    const request = authenticatedPage.waitForRequest(/UserService\/CreateBinge/);
    await editor.getByRole("button", { name: "publish binge" }).click();
    expect((await named).postDataJSON()).toEqual({ displayName: "Night Shift" });
    expect((await request).postDataJSON()).toEqual({
      title: "Fresh binge",
      blurb: "Just added.",
      items: [{ imdbId: "tt9000003" }, { imdbId: "tt9000001", comment: "start here" }],
    });

    await authenticatedPage.waitForURL("**/?binge=binge-new");
    await expect(editor).toHaveCount(0);
    await expect(section.getByRole("heading", { name: "Fresh binge" })).toBeVisible();
  });

  test("a curator edits and deletes the shown binge", async ({ authenticatedPage, mockRpc }) => {
    const renamed = binge({ title: "Signals in the dark, revisited" });
    await mockRpc(
      appScenarioMethods({
        GetBinge: bingeResponse(renamed),
        UpdateBinge: updateBingeResponse(renamed),
        DeleteBinge: deleteBingeResponse(),
      }),
    );
    await routeInSequence(authenticatedPage, "ListBinges", [
      bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
      connectError(500, "internal", "binges are down"),
    ]);

    await authenticatedPage.goto("/");
    const section = bingeSection(authenticatedPage);
    await section.getByRole("button", { name: "Edit this binge" }).click();

    const editor = authenticatedPage.getByRole("dialog");
    await expect(editor.getByText("publishing as the night shift")).toBeVisible();
    await expect(editor.getByLabel("your curator name")).toHaveCount(0);
    await expect(editor.getByLabel("title", { exact: true })).toHaveValue("Signals in the dark");
    const rows = editor.locator('[data-slot="binge-editor-item"]');
    await expect(rows.nth(1)).toContainText("Synthetic Show Gamma");
    await expect(editor.getByLabel("note for Synthetic Show Gamma")).toHaveValue("season one only");

    await editor.getByRole("button", { name: "remove Synthetic Show Gamma" }).click();
    await expect(rows).toHaveCount(1);
    await editor.getByLabel("title", { exact: true }).fill("Signals in the dark, revisited");
    const update = authenticatedPage.waitForRequest(/UserService\/UpdateBinge/);
    await editor.getByRole("button", { name: "save binge" }).click();
    expect((await update).postDataJSON()).toEqual({
      id: "binge-latest",
      title: "Signals in the dark, revisited",
      blurb: "Three nights of quiet dread, in the order we would watch them.",
      items: [{ imdbId: "tt9000001", comment: "start here, no spoilers" }],
      expectedUpdatedAt: "2026-10-20T09:00:00Z",
    });
    await expect(editor).toHaveCount(0);
    await expect(
      section.getByRole("heading", { name: "Signals in the dark, revisited" }),
    ).toBeVisible();
    await expect(
      section
        .locator('[data-slot="binge-index"]')
        .getByRole("button", { name: /Signals in the dark, revisited/ }),
    ).toBeVisible();

    await section.getByRole("button", { name: "Edit this binge" }).click();
    await editor.getByRole("button", { name: "delete" }).click();
    const remove = authenticatedPage.waitForRequest(/UserService\/DeleteBinge/);
    await editor.getByRole("button", { name: "really delete" }).click();
    expect((await remove).postDataJSON()).toEqual({ id: "binge-latest" });
    await expect(editor).toHaveCount(0);
    expect(new URL(authenticatedPage.url()).search).toBe("");
    await expect(section.getByRole("heading", { name: /Signals in the dark/ })).toHaveCount(0);
    await expect(section.getByRole("button", { name: "Edit this binge" })).toHaveCount(0);
  });

  test("renaming the curator while saving keeps the saved binge on screen", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const revised = binge({
      ...older,
      title: "Comfort rewatches, again",
      curatorName: "Day Shift",
    });
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest, older], {
          canCurate: true,
          curatorName: "the night shift",
        }),
        SetBingeCuratorName: setBingeCuratorNameResponse("Day Shift"),
        UpdateBinge: updateBingeResponse(revised),
      }),
    );
    let bingeReads = 0;
    const heldBingeReads: Array<() => Promise<void>> = [];
    await authenticatedPage.route(/UserService\/GetBinge$/, (route) => {
      bingeReads += 1;
      const fulfill = () =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(bingeResponse(older)),
        });
      if (bingeReads === 1) return fulfill();
      return new Promise<void>((resolve) => heldBingeReads.push(() => fulfill().then(resolve)));
    });

    await authenticatedPage.goto("/?binge=binge-older");
    const section = bingeSection(authenticatedPage);
    await expect(section.getByRole("heading", { name: "Comfort rewatches" })).toBeVisible();
    await section.getByRole("button", { name: "Edit this binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    await editor.getByRole("button", { name: "change" }).click();
    await editor.getByLabel("your curator name").fill("Day Shift");
    await editor.getByLabel("title", { exact: true }).fill("Comfort rewatches, again");
    const updated = authenticatedPage.waitForResponse(/UserService\/UpdateBinge/);
    await editor.getByRole("button", { name: "save binge" }).click();
    await updated;
    await expect(editor).toHaveCount(0);

    await Promise.all(heldBingeReads.map((release) => release()));
    await authenticatedPage.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await expect(section.getByRole("heading", { name: "Comfort rewatches, again" })).toBeVisible();
    await expect(section.getByText(/^by Day Shift/)).toBeVisible();
  });

  test("enter adds the match for the text just typed, not the previous search", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([], { canCurate: true, curatorName: "the night shift" }),
      }),
    );
    let releaseSecondSearch = () => {};
    const secondSearchHeld = new Promise<void>((resolve) => {
      releaseSecondSearch = resolve;
    });
    const matchesByQuery: Record<string, Parameters<typeof searchBingeTitlesResponse>[0]> = {
      signal: [
        { imdbId: "tt9100001", mediaType: BingeMediaType.MOVIE, title: "Signal Fires", year: 2001 },
      ],
      signals: [
        {
          imdbId: "tt9100002",
          mediaType: BingeMediaType.MOVIE,
          title: "Signals Return",
          year: 2004,
        },
      ],
    };
    await authenticatedPage.route(/UserService\/SearchBingeTitles/, async (route) => {
      const { query } = route.request().postDataJSON() as { query: string };
      if (query === "signals") await secondSearchHeld;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(searchBingeTitlesResponse(matchesByQuery[query] ?? [])),
      });
    });

    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "new binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    const addTitle = editor.getByLabel("add a title");
    await addTitle.fill("signal");
    await expect(editor.getByRole("option", { name: /Signal Fires \(2001\)/ })).toBeVisible();

    await addTitle.fill("signals");
    await expect(editor.getByText("searching…")).toBeVisible();
    await expect(editor.getByRole("option")).toHaveCount(0);
    await addTitle.press("Enter");
    const rows = editor.locator('[data-slot="binge-editor-item"]');
    await expect(rows).toHaveCount(0);
    releaseSecondSearch();

    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Signals Return");
    await expect(addTitle).toHaveValue("");
  });

  test("search skips existing titles and Escape keeps the editor open", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
        SearchBingeTitles: searchBingeTitlesResponse([
          { imdbId: "tt9000001", title: "Synthetic Feature Alpha", year: 2010 },
          { imdbId: "tt9000012", title: "Synthetic Feature Beta", year: 2014 },
          { imdbId: "tt9000013", title: "Synthetic Feature Delta", year: 2026 },
        ]),
      }),
    );
    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "Edit this binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    const field = editor.getByRole("combobox");
    await field.fill("synthetic");
    await expect(editor.getByRole("option", { name: /Alpha.*already added/ })).toBeDisabled();
    await expect(editor.getByRole("option", { selected: true })).toContainText("Beta");
    await field.press("Escape");
    await expect(field).toBeFocused();
    await expect(editor.getByRole("listbox")).toHaveCount(0);
    await field.press("ArrowDown");
    await field.press("ArrowDown");
    await expect(editor.getByRole("option", { selected: true })).toContainText("Delta");
    await field.press("Enter");
    const rows = editor.locator('[data-slot="binge-editor-item"]');
    await expect(rows).toHaveCount(3);
    await expect(rows.last()).toContainText("Delta");
    await rows
      .last()
      .getByRole("button", { name: /^move / })
      .dragTo(rows.first(), { targetPosition: { x: 10, y: 8 } });
    await expect(rows.first()).toContainText("Delta");
    await expect(rows.nth(1).getByLabel("note for Synthetic Feature Alpha")).toHaveValue(
      "start here, no spoilers",
    );
  });

  test("a note stays open and focused while its text is cleared", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
      }),
    );

    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "Edit this binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    const note = editor.getByLabel("note for Synthetic Feature Alpha");
    await expect(note).toHaveValue("start here, no spoilers");

    await note.press("ControlOrMeta+a");
    await note.press("Backspace");
    await expect(note).toHaveValue("");
    await expect(note).toBeFocused();
    await authenticatedPage.keyboard.type("watch with the lights off");
    await expect(note).toHaveValue("watch with the lights off");
  });

  test("deleting a linked binge returns home without asking for it again", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let deleted = false;
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest, older], {
          canCurate: true,
          curatorName: "the night shift",
        }),
        DeleteBinge: deleteBingeResponse(),
      }),
    );
    await authenticatedPage.route(/UserService\/ListBinges/, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          bingesResponse(deleted ? [latest] : [latest, older], {
            canCurate: true,
            curatorName: "the night shift",
          }),
        ),
      }),
    );
    const bingeRequestsAfterDelete: string[] = [];
    await authenticatedPage.route(/UserService\/GetBinge/, (route) => {
      if (!deleted) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(bingeResponse(older)),
        });
      }
      bingeRequestsAfterDelete.push(route.request().postData() ?? "");
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ code: "not_found", message: "binge not found" }),
      });
    });

    await authenticatedPage.goto("/?binge=binge-older");
    const section = bingeSection(authenticatedPage);
    await expect(section.getByRole("heading", { name: "Comfort rewatches" })).toBeVisible();
    await section.getByRole("button", { name: "Edit this binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    await editor.getByRole("button", { name: "delete" }).click();
    const remove = authenticatedPage.waitForRequest(/UserService\/DeleteBinge/);
    deleted = true;
    await editor.getByRole("button", { name: "really delete" }).click();
    await remove;

    await expect(editor).toHaveCount(0);
    expect(new URL(authenticatedPage.url()).search).toBe("");
    await expect(section.getByRole("heading", { name: "Signals in the dark" })).toBeVisible();
    await expect(section.getByRole("button", { name: /Comfort rewatches/ })).toHaveCount(0);
    await expect(authenticatedPage.getByRole("alert")).toHaveCount(0);
    expect(bingeRequestsAfterDelete).toEqual([]);
  });

  test("shows the engine's reason when a binge is rejected", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([], { canCurate: true, curatorName: "the night shift" }),
      }),
    );
    await authenticatedPage.route(/UserService\/CreateBinge/, (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          code: "invalid_argument",
          message: "binge items could not be resolved: tt9999999",
        }),
      }),
    );

    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "new binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    await editor.getByLabel("title", { exact: true }).fill("Broken");
    await editor.getByLabel("add a title").fill("tt9999999");
    await editor.getByLabel("add a title").press("Enter");
    await editor.getByRole("button", { name: "publish binge" }).click();

    await expect(editor.getByRole("alert")).toHaveText(
      "binge items could not be resolved: tt9999999",
    );
    await expect(editor.getByLabel("title", { exact: true })).toHaveValue("Broken");
  });

  test("a failed background refresh keeps the open editor and its draft", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({ SetBingeCuratorName: setBingeCuratorNameResponse("Night Shift") }),
    );
    const listCalls = await routeInSequence(authenticatedPage, "ListBinges", [
      bingesResponse([latest], { canCurate: true }),
      connectError(500, "internal", "binges are down"),
    ]);
    await authenticatedPage.route(/UserService\/CreateBinge/, (route) =>
      route.fulfill(connectError(400, "invalid_argument", "binge items could not be resolved")),
    );

    await authenticatedPage.goto("/");
    const section = bingeSection(authenticatedPage);
    await section.getByRole("button", { name: "new binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    await editor.getByLabel("your curator name").fill("Night Shift");
    await editor.getByLabel("title", { exact: true }).fill("Keep me");
    await editor.getByLabel("add a title").fill("tt9000001");
    await editor.getByLabel("add a title").press("Enter");

    const refreshFailed = authenticatedPage.waitForResponse(
      (response) => /UserService\/ListBinges/.test(response.url()) && response.status() === 500,
    );
    await editor.getByRole("button", { name: "publish binge" }).click();
    await refreshFailed;

    await expect(editor.getByRole("alert")).toHaveText("binge items could not be resolved");
    expect(listCalls()).toBe(2);
    await expect(editor.getByLabel("title", { exact: true })).toHaveValue("Keep me");
    await expect(editor.locator('[data-slot="binge-editor-item"]')).toHaveCount(1);
    await editor.getByRole("button", { name: "cancel", exact: true }).click();
    await editor.getByRole("button", { name: "discard changes" }).click();
    await expect(editor).toHaveCount(0);
    await expect(section.getByRole("heading", { name: "Signals in the dark" })).toBeVisible();
  });

  test("each save expects the version the editor last loaded or saved", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const firstSave = binge({
      title: "Signals, take two",
      updatedAt: timestampFromDate(new Date("2026-11-01T12:00:00Z")),
    });
    const secondSave = binge({
      title: "Signals, take three",
      updatedAt: timestampFromDate(new Date("2026-11-01T12:30:00Z")),
    });
    await mockRpc(appScenarioMethods({}));
    await routeInSequence(authenticatedPage, "ListBinges", [
      bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
      connectError(500, "internal", "binges are down"),
    ]);
    await routeInSequence(authenticatedPage, "UpdateBinge", [
      updateBingeResponse(firstSave),
      updateBingeResponse(secondSave),
    ]);

    await authenticatedPage.goto("/");
    const section = bingeSection(authenticatedPage);
    const editor = authenticatedPage.getByRole("dialog");

    await section.getByRole("button", { name: "Edit this binge" }).click();
    await editor.getByLabel("title", { exact: true }).fill("Signals, take two");
    const first = authenticatedPage.waitForRequest(/UserService\/UpdateBinge/);
    await editor.getByRole("button", { name: "save binge" }).click();
    expect((await first).postDataJSON()).toMatchObject({
      title: "Signals, take two",
      expectedUpdatedAt: "2026-10-20T09:00:00Z",
    });
    await expect(editor).toHaveCount(0);
    await expect(section.getByRole("heading", { name: "Signals, take two" })).toBeVisible();

    await section.getByRole("button", { name: "Edit this binge" }).click();
    await editor.getByLabel("title", { exact: true }).fill("Signals, take three");
    const second = authenticatedPage.waitForRequest(/UserService\/UpdateBinge/);
    await editor.getByRole("button", { name: "save binge" }).click();
    expect((await second).postDataJSON()).toMatchObject({
      title: "Signals, take three",
      expectedUpdatedAt: "2026-11-01T12:00:00Z",
    });
    await expect(section.getByRole("heading", { name: "Signals, take three" })).toBeVisible();
  });

  test("a binge changed elsewhere keeps the draft until the curator loads the latest", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const changedElsewhere = binge({
      title: "Signals in the dark, director's cut",
      items: [
        bingeItem({
          imdbId: "tt9000005",
          title: "Synthetic Feature Epsilon",
          comment: "new opener",
        }),
      ],
      updatedAt: timestampFromDate(new Date("2026-11-02T08:15:00Z")),
    });
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
        GetBinge: bingeResponse(changedElsewhere),
      }),
    );
    const updates = await routeInSequence(authenticatedPage, "UpdateBinge", [
      connectError(400, "failed_precondition", "binge was updated since it was read"),
      updateBingeResponse(changedElsewhere),
    ]);

    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "Edit this binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    const title = editor.getByLabel("title", { exact: true });
    const rows = editor.locator('[data-slot="binge-editor-item"]');
    await title.fill("My local edit");
    await editor.getByRole("button", { name: "remove Synthetic Show Gamma" }).click();
    await editor.getByRole("button", { name: "save binge" }).click();

    await expect(editor.getByRole("alert")).toContainText("this binge changed since you opened it");
    await expect(title).toHaveValue("My local edit");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Synthetic Feature Alpha");
    expect(updates()).toBe(1);

    await editor.getByRole("button", { name: "load latest version" }).click();
    await expect(title).toHaveValue("Signals in the dark, director's cut");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Synthetic Feature Epsilon");
    await expect(editor.getByLabel("note for Synthetic Feature Epsilon")).toHaveValue("new opener");
    await expect(editor.getByRole("alert")).toHaveCount(0);
    expect(updates()).toBe(1);

    const retry = authenticatedPage.waitForRequest(/UserService\/UpdateBinge/);
    await editor.getByRole("button", { name: "save binge" }).click();
    expect((await retry).postDataJSON()).toEqual({
      id: "binge-latest",
      title: "Signals in the dark, director's cut",
      blurb: "Three nights of quiet dread, in the order we would watch them.",
      items: [{ imdbId: "tt9000005", comment: "new opener" }],
      expectedUpdatedAt: "2026-11-02T08:15:00Z",
    });
    await expect(editor).toHaveCount(0);
  });

  test("marks the titles the engine could not resolve and keeps the draft", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      appScenarioMethods({
        ListBinges: bingesResponse([latest], { canCurate: true, curatorName: "the night shift" }),
      }),
    );
    await authenticatedPage.route(/UserService\/UpdateBinge/, (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify(
          bingeItemsUnresolvedError("binge items could not be resolved", [
            "tt9000003",
            "tt9999999",
          ]),
        ),
      }),
    );

    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "Edit this binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    await editor.getByLabel("title", { exact: true }).fill("Keep this title");
    await editor.getByLabel("add a title").fill("https://www.imdb.com/title/TT9999999/");
    await editor.getByRole("option", { name: "add tt9999999" }).click();
    const rows = editor.locator('[data-slot="binge-editor-item"]');
    await expect(rows).toHaveCount(3);
    await editor.getByRole("button", { name: "save binge" }).click();

    await expect(editor.getByRole("alert")).toHaveText(
      "2 titles could not be found. remove or replace the marked titles.",
    );
    await expect(rows.nth(0)).not.toContainText("not found");
    await expect(rows.nth(1)).toContainText("Synthetic Show Gamma");
    await expect(rows.nth(1)).toContainText("not found: this title could not be resolved");
    const remove = editor.getByRole("button", { name: "remove Synthetic Show Gamma" });
    await expect(remove).toBeFocused();
    await expect(remove).toHaveAccessibleDescription("not found: this title could not be resolved");
    await expect(rows.nth(2)).toContainText("tt9999999");
    await expect(rows.nth(2)).toContainText("not found: this title could not be resolved");
    await expect(editor.getByLabel("title", { exact: true })).toHaveValue("Keep this title");

    await editor.getByRole("button", { name: "remove tt9999999" }).click();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("not found: this title could not be resolved");
    await expect(editor.getByRole("alert")).toHaveText(
      "1 title could not be found. remove or replace the marked title.",
    );

    await editor.getByRole("button", { name: "remove Synthetic Show Gamma" }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0)).not.toContainText("not found");
    await expect(editor.getByRole("alert")).toHaveCount(0);
  });

  test("tells a curator when their name is already taken", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(appScenarioMethods({ ListBinges: bingesResponse([], { canCurate: true }) }));
    await authenticatedPage.route(/UserService\/SetBingeCuratorName/, (route) =>
      route.fulfill(connectError(409, "already_exists", "curator name is taken")),
    );

    await authenticatedPage.goto("/");
    await bingeSection(authenticatedPage).getByRole("button", { name: "new binge" }).click();
    const editor = authenticatedPage.getByRole("dialog");
    const name = editor.getByLabel("your curator name");
    await name.fill("the night shift");
    await editor.getByLabel("title", { exact: true }).fill("Mine");
    await editor.getByLabel("add a title").fill("tt9000001");
    await editor.getByLabel("add a title").press("Enter");
    await editor.getByRole("button", { name: "publish binge" }).click();

    await expect(editor.getByText("that name is already taken")).toBeVisible();
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription("that name is already taken");
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(editor.getByRole("alert")).toHaveCount(0);

    await name.fill("the day shift");
    await expect(editor.getByText("that name is already taken")).toHaveCount(0);
  });
});

for (const recovery of ["same account", "changed account", "expired", "storage full"])
  test(`session expiry protects edits: ${recovery}`, async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    const methods = appScenarioMethods({
      ListBinges: bingesResponse([latest], { canCurate: true, curatorName: "Night Shift" }),
    });
    await mockRpc(methods);
    await page.route("**/chill.v4.UserService/SearchBingeTitles", (route) =>
      route.fulfill(connectError(401, "unauthenticated", "expired")),
    );
    await page.goto("/");
    const loaded = page.waitForResponse((r) => r.url().endsWith("/GetUserProfile"));
    await bingeSection(page).getByRole("button", { name: "Edit this binge", exact: true }).click();
    await loaded;
    const dialog = page.getByRole("dialog");
    const title = dialog.getByLabel("title", { exact: true });
    if (recovery === "storage full")
      await page.evaluate(() => {
        const setLocal = localStorage.setItem.bind(localStorage);
        const setSession = sessionStorage.setItem.bind(sessionStorage);
        Storage.prototype.setItem = function (key, value) {
          if (this === sessionStorage && key === "chill.interrupted-binge")
            throw new DOMException("full", "QuotaExceededError");
          if (this === sessionStorage) setSession(key, value);
          else setLocal(key, value);
        };
      });
    await title.fill("Keep this draft");
    await dialog.getByLabel("add a title").fill("gamma");
    if (recovery === "storage full") {
      await expect(dialog.getByText(/Copy your edits/)).toBeVisible();
      await expect(title).toHaveValue("Keep this draft");
      return;
    }
    await page.waitForURL("**/sign-in**");
    if (recovery === "expired") await page.clock.setFixedTime(new Date(Date.now() + 31 * 60_000));
    await routeInSequence(page, "ListBinges", [
      bingesResponse([binge({ updatedAt: timestampFromDate(new Date("2026-11-01T12:00:00Z")) })], {
        canCurate: true,
        curatorName: "Night Shift",
      }),
    ]);
    await page.evaluate(() => localStorage.setItem("chill.auth_token", "replacement-token"));
    if (recovery === "changed account")
      await page.route("**/chill.v4.UserService/GetUserProfile", (route) =>
        route.fulfill({ json: { userId: "other" } }),
      );
    await page.goto("/");
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem("chill.interrupted-binge")))
      .toBeNull();
    if (recovery === "same account") {
      await expect(title).toHaveValue("Keep this draft");
      await routeInSequence(page, "UpdateBinge", [updateBingeResponse(latest)]);
      const request = page.waitForRequest(/UserService\/UpdateBinge/);
      await dialog.getByRole("button", { name: "save binge" }).click();
      expect((await request).postDataJSON()).toMatchObject({
        title: "Keep this draft",
        expectedUpdatedAt: "2026-10-20T09:00:00Z",
      });
    } else await expect(dialog).toHaveCount(0);
  });

test("blur cancels a pending lookup and refocusing resumes it", async ({
  authenticatedPage: page,
  mockRpc,
}) => {
  await mockRpc(
    appScenarioMethods({
      ListBinges: bingesResponse([latest], { canCurate: true }),
      SearchBingeTitles: searchBingeTitlesResponse([]),
    }),
  );
  let lookups = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/SearchBingeTitles")) lookups++;
  });
  await page.goto("/");
  await bingeSection(page).getByRole("button", { name: "Edit this binge" }).click();
  const field = page.getByRole("dialog").getByRole("combobox");
  await page.clock.install();
  await field.fill("gamma");
  await field.press("Tab");
  await page.clock.runFor(1000);
  expect(lookups).toBe(0);
  await field.focus();
  await expect(page.getByText("no titles found")).toBeVisible();
  expect(lookups).toBe(1);
});
