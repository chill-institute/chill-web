import { create, toJsonString } from "@bufbuild/protobuf";
import { expect, fulfillSubmittedSettings, test } from "./support/fixtures";
import {
  cachedUserSettings,
  indexer,
  indexersResponse,
  searchResponse,
  searchResult,
  userSettings,
} from "./support/seeds";
import {
  CodecFilter,
  IndexerStatSchema,
  OtherFilter,
  ResolutionFilter,
  SearchCompletion,
  SearchStreamDoneSchema,
  SearchStreamErrorSchema,
  SearchStreamEventSchema,
  SearchStreamFailureSchema,
  SearchStreamPreviewReadySchema,
  SearchStreamStartedSchema,
  SearchStreamTrackerSchema,
  SearchTrackerEventStatus,
  SearchResultDisplayBehavior,
  SearchResultTitleBehavior,
  type SearchResult,
  type SearchStreamEvent,
  SortBy,
  SortDirection,
} from "@chill-institute/contracts/chill/v4/api_pb";
import type { Page } from "@playwright/test";

const defaultMethods = (overrides?: Record<string, unknown>) => ({
  GetUserSettings: userSettings(),
  GetIndexers: indexersResponse([
    indexer({ id: "yts", name: "YTS" }),
    indexer({ id: "rarbg", name: "RARBG" }),
  ]),
  ...overrides,
});

const allModeMethods = (overrides?: Record<string, unknown>) => ({
  GetUserSettings: userSettings({
    searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
  }),
  GetIndexers: indexersResponse([indexer({ id: "yts", name: "YTS" })]),
  ...overrides,
});

type MockRpc = (methods: Record<string, unknown>) => Promise<void>;

type FastestSearchRequest = {
  indexerId: string | undefined;
  query: string;
};

type FastestSearchOptions = {
  getResults: (request: FastestSearchRequest) => SearchResult[] | Promise<SearchResult[]>;
  onSlowResolved?: () => void;
};

const fastestModeIndexers = () => [
  indexer({ id: "yts", name: "YTS" }),
  indexer({ id: "rarbg", name: "RARBG" }),
  indexer({ id: "slow", name: "SlowTracker" }),
];

function fastestIndexerResult({
  id,
  indexerId,
  title,
}: {
  id?: string;
  indexerId: string | undefined;
  title?: string;
}) {
  const safeIndexerId = indexerId ?? "unknown";
  return searchResult({
    id: id ?? `r-${safeIndexerId}`,
    title: title ?? `Ubuntu from ${safeIndexerId}`,
    indexer: safeIndexerId,
    source: indexerId?.toUpperCase() ?? "UNKNOWN",
  });
}

async function setupFastestModeSearch(
  authenticatedPage: Page,
  mockRpc: MockRpc,
  { getResults, onSlowResolved }: FastestSearchOptions,
) {
  await mockRpc(
    defaultMethods({
      GetIndexers: indexersResponse(fastestModeIndexers()),
    }),
  );

  const heldSlowSearches: Array<() => void> = [];
  await authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
    const body = route.request().postDataJSON();
    const indexerId = typeof body?.indexerId === "string" ? body.indexerId : undefined;
    const query = typeof body?.query === "string" ? body.query : "unknown";

    if (indexerId === "slow") {
      await new Promise<void>((resolve) => heldSlowSearches.push(resolve));
      onSlowResolved?.();
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(searchResponse(query, await getResults({ indexerId, query }))),
    });
  });

  return async function releaseSlowSearch() {
    await expect.poll(() => heldSlowSearches.length).toBeGreaterThan(0);
    heldSlowSearches.shift()?.();
  };
}

function connectStreamBody(events: SearchStreamEvent[]) {
  const encoder = new TextEncoder();
  const frame = (flags: number, payload: Uint8Array) => {
    const bytes = new Uint8Array(payload.length + 5);
    const view = new DataView(bytes.buffer);
    view.setUint8(0, flags);
    view.setUint32(1, payload.length);
    bytes.set(payload, 5);
    return bytes;
  };
  const chunks = events.map((event) =>
    frame(0, encoder.encode(toJsonString(SearchStreamEventSchema, event))),
  );
  chunks.push(frame(2, encoder.encode("{}")));
  const total = chunks.reduce((length, chunk) => length + chunk.length, 0);
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return Buffer.from(body);
}

function startedEvent(sequence: number, trackerIds: string[]) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "started",
      value: create(SearchStreamStartedSchema, { query: "ubuntu", trackerIds }),
    },
  });
}

function trackerEvent(
  sequence: number,
  trackerId: string,
  status: SearchTrackerEventStatus,
  results: SearchResult[] = [],
) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "tracker",
      value: create(SearchStreamTrackerSchema, { trackerId, status, results }),
    },
  });
}

function previewReadyEvent(sequence: number, selectedTrackers = 3, quorum = 2) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "previewReady",
      value: create(SearchStreamPreviewReadySchema, {
        selectedTrackers,
        nonemptyTrackers: quorum,
        quorum,
      }),
    },
  });
}

function streamErrorEvent(sequence: number, message: string) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "error",
      value: create(SearchStreamErrorSchema, {
        failure: create(SearchStreamFailureSchema, {
          code: "internal",
          message,
          retryable: true,
        }),
        completion: SearchCompletion.PARTIAL,
        totalResults: 3n,
      }),
    },
  });
}

function doneEvent(
  sequence: number,
  totalResults = 0n,
  indexerStats: ReturnType<typeof indexerStat>[] = [],
) {
  return create(SearchStreamEventSchema, {
    sequence: BigInt(sequence),
    event: {
      case: "done",
      value: create(SearchStreamDoneSchema, {
        completion: SearchCompletion.FINAL,
        totalResults,
        indexerStats,
      }),
    },
  });
}

function indexerStat(id: string, resultCount: number, elapsedMs = 0, error = "") {
  return create(IndexerStatSchema, { id, name: id, resultCount, elapsedMs, error });
}

async function openSearchSettings(page: Page) {
  await page.getByRole("button", { name: "settings", exact: true }).click();
  const panel = page.locator('[data-page="settings"]');
  await panel.getByRole("button", { name: "Manage search preferences" }).click();
  return panel;
}

test.describe("search page", () => {
  test("shows a failed tracker save only inside the open search modal", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({ disabledIndexerIds: ["yts", "rarbg"] }),
        GetDownloadFolder: {},
        GetUserProfile: {},
        Search: searchResponse("ubuntu", []),
      }),
    );
    await page.route("**/chill.v4.UserService/SaveUserSettings", (route) =>
      route.fulfill({
        status: 503,
        json: { code: "unavailable", message: "putio provider unavailable" },
      }),
    );
    await page.goto("/search?q=ubuntu");
    await page.getByRole("button", { name: "tracker settings" }).click();
    const modal = page.getByRole("dialog", { name: "Settings", exact: true });
    const tracker = modal.getByRole("checkbox", { name: "YTS", exact: true });
    await tracker.click();
    await expect(modal.getByRole("alert")).toContainText("Could not connect to put.io");
    await expect(page.locator('[data-page="search"] [role="alert"]')).toHaveCount(0);
    await expect(tracker).not.toBeChecked();
    await expect(tracker).toBeEnabled();
    await page.route("**/chill.v4.UserService/SaveUserSettings", fulfillSubmittedSettings);
    await tracker.click();
    await expect(tracker).toBeChecked();
    await expect(tracker).toBeEnabled();
    await expect(modal.getByRole("alert")).toHaveCount(0);
    await modal.getByRole("button", { name: "Close settings" }).click();
    await expect(page).toHaveURL("/search?q=ubuntu");
    await expect(page.getByRole("button", { name: "settings", exact: true })).toBeFocused();
  });

  test("shows search results", async ({ authenticatedPage, mockRpc }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Ubuntu 24.04 LTS 1080p x264",
        seeders: 150n,
        size: 2147483648n,
        source: "YTS",
        indexer: "yts",
      }),
      searchResult({
        id: "r2",
        title: "Ubuntu 22.04 LTS 720p",
        seeders: 80n,
        size: 1073741824n,
        source: "RARBG",
        indexer: "rarbg",
      }),
    ];

    await mockRpc(
      defaultMethods({
        Search: searchResponse("ubuntu", results),
      }),
    );

    await authenticatedPage.goto("/search?q=ubuntu");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Ubuntu 24.04 LTS 1080p x264");
    await expect(rows.nth(0)).toContainText("YTS");
    await expect(rows.nth(0)).toContainText("150");
    await expect(rows.nth(1)).toContainText("Ubuntu 22.04 LTS 720p");
  });

  test("keeps filters and transfer feedback stable when indexers share release ids", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({
          searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
        }),
        AddTransfer: { status: "OK" },
      }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
      const body = route.request().postDataJSON();
      const indexerId = typeof body?.indexerId === "string" ? body.indexerId : "yts";
      const results = [1, 2, 3, 4].map((n) =>
        searchResult({
          id: `rel-${n}`,
          title: `Ubuntu ${n} ${n % 2 ? "1080p x264" : "2160p x265"}`,
          indexer: indexerId,
          source: indexerId.toUpperCase(),
          link: `https://${indexerId}.example/dl/${n}`,
          seeders: BigInt(100 - n),
        }),
      );
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(searchResponse("ubuntu", results)),
      });
    });

    await authenticatedPage.goto("/search?q=ubuntu");
    const rows = authenticatedPage.locator("table tbody tr");
    const rowsFrom = (source: string) =>
      rows.filter({ has: authenticatedPage.getByRole("cell", { name: source, exact: true }) });
    await expect(rowsFrom("YTS")).toHaveCount(4);
    await expect(rowsFrom("RARBG")).toHaveCount(4);
    await expect(rows).toHaveCount(8);

    const quickFilters = authenticatedPage.getByRole("group", { name: "Quick filters" });
    await quickFilters.getByRole("checkbox", { name: "1080p" }).click();
    await expect(rowsFrom("YTS")).toHaveCount(2);
    await expect(rowsFrom("RARBG")).toHaveCount(2);
    await expect(rows).toHaveCount(4);
    await quickFilters.getByRole("checkbox", { name: "1080p" }).click();
    await expect(rows).toHaveCount(8);

    const button = rows.nth(2).getByRole("button", { name: "send to put.io" });
    await button.click();
    await expect(rows.nth(2).getByRole("button").last()).toHaveAccessibleName("sent!");
    await expect(authenticatedPage.getByRole("button", { name: "sent!" })).toHaveCount(1);
  });

  test("fastest mode freezes early results until update", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const releaseSlowSearch = await setupFastestModeSearch(authenticatedPage, mockRpc, {
      getResults: ({ indexerId }) =>
        indexerId === "slow"
          ? [
              searchResult({
                id: "r3",
                title: "Ubuntu Slow Result",
                indexer: "slow",
                source: "SlowTracker",
              }),
            ]
          : [fastestIndexerResult({ indexerId })],
    });

    await authenticatedPage.goto("/search?q=ubuntu");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(2);

    await expect(authenticatedPage.getByText("Fetching more from 1 indexer")).toBeHidden();
    await expect(authenticatedPage.getByText("Ubuntu Slow Result")).toBeHidden();
    await releaseSlowSearch();
    const readyToastText = authenticatedPage.getByText("Found 1 more result");
    await expect(readyToastText).toBeVisible({
      timeout: 5000,
    });
    const readyToast = authenticatedPage.locator("[data-sonner-toast]").filter({
      has: readyToastText,
    });
    await expect(readyToast).not.toHaveAttribute("data-type", "loading");
    await expect(readyToast.locator(".sonner-loader")).toHaveCount(0);
    await expect(authenticatedPage.getByText("Ubuntu Slow Result")).toBeHidden();
    await authenticatedPage.getByRole("button", { name: "Update" }).click();
    await expect(authenticatedPage.getByText("Found 1 more result")).toBeHidden();
    await expect(rows).toHaveCount(3);
    await expect(authenticatedPage.getByText("Ubuntu Slow Result")).toBeVisible();
  });

  test("fastest mode suppresses the toast when late indexers add no results", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let slowResolved = false;

    const releaseSlowSearch = await setupFastestModeSearch(authenticatedPage, mockRpc, {
      getResults: ({ indexerId }) =>
        indexerId === "slow" ? [] : [fastestIndexerResult({ indexerId })],
      onSlowResolved: () => {
        slowResolved = true;
      },
    });

    await authenticatedPage.goto("/search?q=ubuntu");

    await expect(authenticatedPage.locator("table tbody tr")).toHaveCount(2);
    await expect(authenticatedPage.getByText("Fetching more from 1 indexer")).toBeHidden();
    await releaseSlowSearch();
    await expect.poll(() => slowResolved).toBe(true);
    await expect(authenticatedPage.getByText("Found 1 more result")).toBeHidden();
    await expect(authenticatedPage.locator("[data-sonner-toast]")).toHaveCount(0);
  });

  test("fastest mode toast reappears for a subsequent search", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const releaseSlowSearch = await setupFastestModeSearch(authenticatedPage, mockRpc, {
      getResults: ({ indexerId, query }) => [
        fastestIndexerResult({
          id: `${query}-${indexerId ?? "unknown"}`,
          indexerId,
          title: `${query} from ${indexerId ?? "unknown"}`,
        }),
      ],
    });

    const rows = authenticatedPage.locator("table tbody tr");
    await authenticatedPage.goto("/search?q=ubuntu");
    await expect(rows).toHaveCount(2);
    await releaseSlowSearch();
    const toastLocator = authenticatedPage.getByText("Found 1 more result");
    await expect(toastLocator).toBeVisible({ timeout: 5000 });
    await authenticatedPage.getByRole("button", { name: "Update" }).click();
    await expect(toastLocator).toBeHidden();

    await authenticatedPage.goto("/search?q=fedora");
    await expect(rows).toHaveCount(2);
    await releaseSlowSearch();
    await expect(toastLocator).toBeVisible({ timeout: 5000 });
  });

  test("empty state", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(
      defaultMethods({
        Search: searchResponse("nonexistent", []),
      }),
    );

    await authenticatedPage.goto("/search?q=nonexistent");

    await expect(authenticatedPage.getByText("Well, we found absolutely nothing.")).toBeVisible({
      timeout: 5000,
    });
    await authenticatedPage.getByRole("button", { name: "edit search" }).click();
    const input = authenticatedPage.getByRole("textbox", { name: "Search query" });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("nonexistent");
    await authenticatedPage.keyboard.type("shorter");
    await expect(input).toHaveValue("shorter");
  });

  test("html search responses stay in the search error surface", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(defaultMethods());
    await authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><title>chill.institute</title>",
      });
    });

    await authenticatedPage.goto("/search?q=ubuntu");

    await expect(
      authenticatedPage.getByRole("heading", { name: "Something went wrong." }),
    ).toBeHidden();
    await expect(
      authenticatedPage.getByText("Service temporarily unavailable. Please try again shortly."),
    ).toBeVisible({ timeout: 5000 });
  });

  test("explains a query the API rejects", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(defaultMethods());
    await authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        headers: { "Chill-Error-Code": "invalid_query" },
        body: JSON.stringify({ code: "invalid_argument", message: "invalid query" }),
      });
    });

    await authenticatedPage.goto("/search?q=-cam");

    await expect(
      authenticatedPage.getByText(
        "Add at least one word to search for, and keep it to 256 characters or fewer.",
      ),
    ).toBeVisible({ timeout: 5000 });
    await expect(authenticatedPage.getByText("invalid query", { exact: true })).toBeHidden();
  });

  test("redirects to sign-in when unauthenticated", async ({ page }) => {
    await page.goto("/search");
    await page.waitForURL("**/sign-in**");
    const url = new URL(page.url());
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("callbackUrl")).toBe("/search");
  });

  test("redirects stale tokens to sign-in with the current search callback", async ({
    authenticatedPage,
  }) => {
    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ code: "unauthenticated", message: "expired" }),
      });
    });

    await authenticatedPage.goto("/search?q=aurora");
    await authenticatedPage.waitForURL("**/sign-in**");

    const url = new URL(authenticatedPage.url());
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("error")).toBe("SessionExpired");
    expect(url.searchParams.get("callbackUrl")).toBe("/search?q=aurora");
  });

  test("quick filter narrows results to matching resolution", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Movie 1080p x264 BluRay",
        seeders: 100n,
        indexer: "yts",
        source: "YTS",
      }),
      searchResult({
        id: "r2",
        title: "Movie 720p x264",
        seeders: 50n,
        indexer: "yts",
        source: "YTS",
      }),
      searchResult({
        id: "r3",
        title: "Movie 2160p HDR",
        seeders: 200n,
        indexer: "yts",
        source: "YTS",
      }),
    ];

    await mockRpc(
      allModeMethods({
        Search: searchResponse("movie", results),
      }),
    );

    await authenticatedPage.goto("/search?q=movie");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(3);

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    await quickFilters.getByRole("checkbox", { name: "1080p" }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Movie 1080p x264 BluRay");

    await quickFilters.getByRole("checkbox", { name: "1080p" }).click();
    await quickFilters.getByRole("checkbox", { name: "720p" }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Movie 720p x264");
  });

  test("filter-empty state when filters eliminate all results", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Movie BluRay Rip",
        seeders: 100n,
        indexer: "yts",
        source: "YTS",
      }),
    ];

    await mockRpc(
      defaultMethods({
        Search: searchResponse("movie", results),
      }),
    );

    await authenticatedPage.goto("/search?q=movie");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(1);

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    await quickFilters.getByRole("checkbox", { name: "1080p" }).click();
    await expect(authenticatedPage.getByText("Your filters ruled")).toBeVisible({
      timeout: 5000,
    });
  });

  test("add transfer from search results", async ({ authenticatedPage, mockRpc }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Ubuntu 24.04 LTS",
        link: "magnet:?xt=urn:btih:abc",
        indexer: "yts",
        source: "YTS",
      }),
    ];

    await mockRpc(
      allModeMethods({
        Search: searchResponse("ubuntu", results),
        AddTransfer: { status: "OK" },
      }),
    );

    await authenticatedPage.goto("/search?q=ubuntu");

    const firstRow = authenticatedPage.locator("table tbody tr").first();
    await expect(firstRow).toBeVisible();

    const sendButton = firstRow.getByRole("button", {
      name: "send to put.io",
    });
    const requestPromise = authenticatedPage.waitForRequest("**/chill.v4.UserService/AddTransfer");
    await sendButton.click();
    const request = await requestPromise;
    expect(request.postDataJSON()).toEqual({ url: "magnet:?xt=urn:btih:abc" });

    await expect(firstRow.getByText("sent!")).toBeVisible();
  });

  test("saved title link preference renders release titles as links", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Ubuntu 24.04 LTS",
        link: "magnet:?xt=urn:btih:abc",
        indexer: "yts",
        source: "YTS",
      }),
    ];

    await mockRpc(
      allModeMethods({
        GetUserSettings: userSettings({
          searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
          searchResultTitleBehavior: SearchResultTitleBehavior.LINK,
        }),
        Search: searchResponse("ubuntu", results),
      }),
    );

    await authenticatedPage.goto("/search?q=ubuntu");

    const firstRow = authenticatedPage.locator("table tbody tr").first();
    const titleLink = firstRow.getByRole("link", { name: "Ubuntu 24.04 LTS" });
    await expect(titleLink).toHaveAttribute("href", "magnet:?xt=urn:btih:abc");
    await expect(titleLink).toHaveAttribute("target", "_blank");
    await expect(titleLink).toHaveAttribute("rel", "noreferrer noopener");
  });

  test("no query shows idle state", async ({ authenticatedPage, mockRpc }) => {
    await mockRpc(allModeMethods());

    await authenticatedPage.goto("/search");

    await expect(authenticatedPage.locator("table")).toBeHidden();
    await expect(authenticatedPage.getByText("Well, we found absolutely nothing.")).toBeHidden();
    await expect(authenticatedPage.getByRole("group", { name: /quick filters/i })).toBeHidden();
  });

  test("column header sort changes result order", async ({ authenticatedPage, mockRpc }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Alpha Movie 1080p",
        seeders: 10n,
        size: 3221225472n,
        indexer: "yts",
        source: "YTS",
      }),
      searchResult({
        id: "r2",
        title: "Beta Movie 1080p",
        seeders: 500n,
        size: 1073741824n,
        indexer: "yts",
        source: "YTS",
      }),
    ];

    await mockRpc(
      allModeMethods({
        Search: searchResponse("movie", results),
      }),
    );

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "{}",
      });
    });

    await authenticatedPage.goto("/search?q=movie");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(2);

    await expect(rows.nth(0)).toContainText("Beta Movie");
    await expect(rows.nth(1)).toContainText("Alpha Movie");

    await authenticatedPage.locator("table thead button").filter({ hasText: "size" }).click();

    await expect(rows.nth(0)).toContainText("Alpha Movie");
    await expect(rows.nth(1)).toContainText("Beta Movie");
  });

  test("mobile sort select offers both directions", async ({ authenticatedPage, mockRpc }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Zulu Movie 1080p",
        peers: 0n,
        seeders: 500n,
        indexer: "yts",
      }),
      searchResult({
        id: "r2",
        title: "Alpha Movie 1080p",
        peers: 999n,
        seeders: 10n,
        indexer: "yts",
      }),
      searchResult({ id: "r3", title: "Beta Movie 1080p", seeders: 50n, indexer: "yts" }),
    ];

    await authenticatedPage.setViewportSize({ width: 393, height: 852 });
    await mockRpc(
      allModeMethods({
        Search: searchResponse("movie", results),
      }),
    );
    await authenticatedPage.route(
      "**/chill.v4.UserService/SaveUserSettings",
      fulfillSubmittedSettings,
    );

    await authenticatedPage.goto("/search?q=movie");

    const rows = authenticatedPage.getByRole("list", { name: "Search results" }).locator("li");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Zulu Movie 1080p");
    await expect(rows.nth(2)).toContainText("Alpha Movie 1080p");

    const sortSelect = authenticatedPage.getByRole("combobox", { name: "Sort results" });
    await sortSelect.selectOption({ label: "↑ seeders" });

    await expect(rows.nth(0)).toContainText("Alpha Movie 1080p");
    await expect(rows.nth(1)).toContainText("Beta Movie 1080p");
    await expect(rows.nth(2)).toContainText("Zulu Movie 1080p");

    await sortSelect.selectOption({ label: "↓ seeders" });
    await expect(rows.nth(0)).toContainText("Zulu Movie 1080p");
  });

  test("sort select reflects the active direction for a saved sort", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      allModeMethods({
        GetUserSettings: userSettings({
          sortBy: SortBy.SIZE,
          sortDirection: SortDirection.ASC,
        }),
        Search: searchResponse("movie", [
          searchResult({
            id: "r1",
            title: "Big 1080p",
            seeders: 10n,
            size: 8_000_000_000n,
            indexer: "yts",
          }),
          searchResult({
            id: "r2",
            title: "Small 1080p",
            seeders: 20n,
            size: 1_000_000_000n,
            indexer: "yts",
          }),
        ]),
      }),
    );

    await authenticatedPage.goto("/search?q=movie");

    const sortSelect = authenticatedPage.getByRole("combobox", { name: "Sort results" });
    await expect(sortSelect.locator("option:checked")).toHaveText("↑ size");
    await expect(authenticatedPage.locator("table tbody tr").nth(0)).toContainText("Small 1080p");
  });

  test("changing sort keeps active quick filters applied", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Alpha Movie 2160p",
        seeders: 10n,
        size: 3221225472n,
        indexer: "yts",
        source: "YTS",
      }),
      searchResult({
        id: "r2",
        title: "Beta Movie 1080p",
        seeders: 500n,
        size: 1073741824n,
        indexer: "yts",
        source: "YTS",
      }),
      searchResult({
        id: "r3",
        title: "Gamma Movie 2160p",
        seeders: 100n,
        size: 2147483648n,
        indexer: "yts",
        source: "YTS",
      }),
    ];

    await mockRpc(
      allModeMethods({
        Search: searchResponse("movie", results),
      }),
    );

    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          userSettings({
            searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
            sortBy: SortBy.SIZE,
            sortDirection: SortDirection.DESC,
          }),
        ),
      });
    });

    await authenticatedPage.goto("/search?q=movie");

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(3);

    await quickFilters.getByRole("checkbox", { name: "2160p" }).click();
    await expect(quickFilters.getByRole("checkbox", { name: "2160p" })).toBeChecked();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Gamma Movie 2160p");
    await expect(rows.nth(1)).toContainText("Alpha Movie 2160p");

    await authenticatedPage.locator("table thead button").filter({ hasText: "size" }).click();

    await expect(quickFilters.getByRole("checkbox", { name: "2160p" })).toBeChecked();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Alpha Movie 2160p");
    await expect(rows.nth(1)).toContainText("Gamma Movie 2160p");
    await expect(authenticatedPage.getByRole("row", { name: /Beta Movie 1080p/ })).toHaveCount(0);
  });

  test("new search clears temporary quick filters when remembering is off", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(allModeMethods());

    await authenticatedPage.route("**/chill.v4.UserService/Search", async (route) => {
      const body = route.request().postDataJSON();
      const query = body?.query === "show" ? "show" : "movie";
      const results =
        query === "show"
          ? [
              searchResult({
                id: "show-1",
                title: "Show Alpha 1080p",
                seeders: 100n,
                indexer: "yts",
                source: "YTS",
              }),
              searchResult({
                id: "show-2",
                title: "Show Beta 720p",
                seeders: 50n,
                indexer: "yts",
                source: "YTS",
              }),
            ]
          : [
              searchResult({
                id: "movie-1",
                title: "Movie Alpha 2160p",
                seeders: 100n,
                indexer: "yts",
                source: "YTS",
              }),
              searchResult({
                id: "movie-2",
                title: "Movie Beta 1080p",
                seeders: 50n,
                indexer: "yts",
                source: "YTS",
              }),
            ];

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(searchResponse(query, results)),
      });
    });

    await authenticatedPage.goto("/search?q=movie");

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(2);

    await quickFilters.getByRole("checkbox", { name: "2160p" }).click();
    await expect(quickFilters.getByRole("checkbox", { name: "2160p" })).toBeChecked();
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0)).toContainText("Movie Alpha 2160p");

    await authenticatedPage.getByRole("textbox", { name: "Search query" }).fill("show");
    await authenticatedPage.getByRole("button", { name: "and chill" }).click();

    await expect(authenticatedPage).toHaveURL(/\/search\?q=show$/);
    await expect(quickFilters.getByRole("checkbox", { name: "2160p" })).not.toBeChecked();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Show Alpha 1080p");
    await expect(rows.nth(1)).toContainText("Show Beta 720p");
  });

  test("remembered quick filters persist across searches", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Alpha Movie 2160p",
        seeders: 100n,
        indexer: "yts",
        source: "YTS",
      }),
      searchResult({
        id: "r2",
        title: "Beta Movie 1080p",
        seeders: 50n,
        indexer: "yts",
        source: "YTS",
      }),
    ];

    await mockRpc(
      allModeMethods({
        GetUserSettings: userSettings({
          rememberQuickFilters: true,
          resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
        }),
        Search: searchResponse("movie", results),
      }),
    );

    await authenticatedPage.goto("/search?q=movie");

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    const rows = authenticatedPage.locator("table tbody tr");
    await expect(quickFilters.getByRole("checkbox", { name: "2160p" })).toBeChecked();
    await expect(rows).toHaveCount(1);

    await authenticatedPage.getByRole("textbox", { name: "Search query" }).fill("another movie");
    await authenticatedPage.getByRole("button", { name: "and chill" }).click();

    await expect(authenticatedPage).toHaveURL(/\/search\?q=another\+movie$/);
    await expect(quickFilters.getByRole("checkbox", { name: "2160p" })).toBeChecked();
    await expect(rows).toHaveCount(1);
  });

  test("group releases folds one episode's formats behind an expander and is remembered", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const episode = (id: string, resolution: string, seeders: bigint) =>
      searchResult({
        id,
        title: `Sample.Show.S03E01.${resolution}.WEB-GRP`,
        link: `magnet:?xt=urn:btih:${id}`,
        seeders,
        releaseInfo: { title: "Sample Show", season: 3, episode: 1, resolution },
      });
    const results = [
      episode("ep-1080", "1080p", 90n),
      episode("ep-720", "720p", 60n),
      searchResult({
        id: "film",
        title: "Sample.Show.1941.DVDRip-GRP",
        link: "magnet:?xt=urn:btih:film",
        seeders: 200n,
        releaseInfo: { title: "Sample Show", year: 1941 },
      }),
    ];

    await mockRpc(allModeMethods({ Search: searchResponse("sample show", results) }));
    await authenticatedPage.goto("/search?q=sample%20show");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText("Sample.Show.1941.DVDRip-GRP");

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    await quickFilters.getByRole("checkbox", { name: "group releases", exact: true }).check();

    const group = authenticatedPage.getByRole("button", { name: /Sample Show S03E01 2 releases/ });
    await expect(rows).toHaveCount(2);
    await expect(group).toHaveAttribute("aria-expanded", "false");
    await expect(rows.first().getByRole("button", { name: "send to put.io" })).toHaveCount(0);
    await expect(rows.nth(1)).toContainText("Sample.Show.1941.DVDRip-GRP");

    await group.click();
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(1)).toContainText("Sample.Show.S03E01.1080p.WEB-GRP");
    await expect(rows.nth(2)).toContainText("Sample.Show.S03E01.720p.WEB-GRP");

    await authenticatedPage.reload();
    await expect(
      quickFilters.getByRole("checkbox", { name: "group releases", exact: true }),
    ).toBeChecked();
    await expect(rows).toHaveCount(2);
  });

  test("mobile quick filters and metadata stay compact", async ({ authenticatedPage, mockRpc }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Marvel Films (2008 to 2021) Iron Man Thor Avengers - Mp4 1080p",
        seeders: 43n,
        size: 68182605824n,
        source: "Torrents.csv",
        indexer: "torrents-csv",
      }),
    ];

    await authenticatedPage.setViewportSize({ width: 393, height: 852 });
    await mockRpc(
      allModeMethods({
        Search: searchResponse("thor", results),
      }),
    );

    await authenticatedPage.goto("/search?q=thor");

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    const firstFilter = quickFilters.getByText("720p", { exact: true });
    const lastFilter = quickFilters.getByText("2160p", { exact: true });
    await expect(firstFilter).toBeVisible();
    await expect(lastFilter).toBeVisible();

    const [firstBox, lastBox] = await Promise.all([
      firstFilter.boundingBox(),
      lastFilter.boundingBox(),
    ]);
    expect(firstBox).not.toBeNull();
    expect(lastBox).not.toBeNull();
    expect(Math.abs((firstBox?.y ?? 0) - (lastBox?.y ?? 0))).toBeLessThanOrEqual(2);

    const metadata = authenticatedPage.locator("ul[aria-label='Search results'] li").first();
    await expect(metadata).toContainText("Torrents.csv");
    await expect(metadata).toContainText("43 seeders");
    await expect(metadata).not.toContainText("·");
  });

  test("applies remembered quick filters and saved sort on first load", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({
        id: "r1",
        title: "Gamma Movie 2160p x265 HDR",
        seeders: 100n,
        size: 2147483648n,
        indexer: "yts",
        source: "YTS",
      }),
      searchResult({
        id: "r2",
        title: "Alpha Movie 1080p x265 HDR",
        seeders: 300n,
        size: 1073741824n,
        indexer: "yts",
        source: "YTS",
      }),
      searchResult({
        id: "r3",
        title: "Beta Movie 1080p x264",
        seeders: 500n,
        size: 3221225472n,
        indexer: "yts",
        source: "YTS",
      }),
    ];

    await mockRpc(
      allModeMethods({
        GetUserSettings: userSettings({
          rememberQuickFilters: true,
          codecFilters: [CodecFilter.X265],
          sortBy: SortBy.SIZE,
          sortDirection: SortDirection.ASC,
        }),
        Search: searchResponse("movie", results),
      }),
    );

    await authenticatedPage.goto("/search?q=movie");

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    await expect(quickFilters.getByRole("checkbox", { name: "x265" })).toBeChecked();
    await expect(quickFilters.getByRole("checkbox", { name: "2160p" })).not.toBeChecked();
    await expect(
      quickFilters.getByRole("combobox", { name: "Sort results" }).locator("option:checked"),
    ).toHaveText("↑ size");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Alpha Movie 1080p x265 HDR");
    await expect(rows.nth(1)).toContainText("Gamma Movie 2160p x265 HDR");
  });

  test("does not apply a saved HDR filter that has no quick-filter control", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({ id: "r1", title: "Movie 1080p x264", indexer: "yts", source: "YTS" }),
      searchResult({ id: "r2", title: "Movie 2160p x265 HDR", indexer: "yts", source: "YTS" }),
    ];

    await mockRpc(
      allModeMethods({
        GetUserSettings: userSettings({
          rememberQuickFilters: true,
          otherFilters: [OtherFilter.HDR],
        }),
        Search: searchResponse("movie", results),
      }),
    );

    await authenticatedPage.goto("/search?q=movie");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(2);

    const quickFilters = authenticatedPage.getByRole("group", { name: /quick filters/i });
    await expect(quickFilters.getByRole("checkbox", { name: /hdr/i })).toHaveCount(0);
  });
  test("redesigned search freezes the preview until update", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({ id: "a", title: "Ubuntu Preview A", indexer: "yts", source: "YTS" }),
      searchResult({ id: "b", title: "Ubuntu Preview B", indexer: "rarbg", source: "RARBG" }),
      searchResult({ id: "c", title: "Ubuntu Late C", indexer: "slow", source: "SlowTracker" }),
    ];
    const tracked = (
      sequence: number,
      trackerId: string,
      status: SearchTrackerEventStatus,
      items: SearchResult[],
    ) =>
      create(SearchStreamEventSchema, {
        sequence: BigInt(sequence),
        event: {
          case: "tracker",
          value: create(SearchStreamTrackerSchema, { trackerId, status, results: items }),
        },
      });
    const events: SearchStreamEvent[] = [
      create(SearchStreamEventSchema, {
        sequence: 1n,
        event: {
          case: "started",
          value: create(SearchStreamStartedSchema, {
            query: "ubuntu",
            trackerIds: ["yts", "rarbg", "slow"],
          }),
        },
      }),
      tracked(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [results[0]]),
      tracked(3, "rarbg", SearchTrackerEventStatus.SUCCEEDED, [results[1]]),
      create(SearchStreamEventSchema, {
        sequence: 4n,
        event: {
          case: "previewReady",
          value: create(SearchStreamPreviewReadySchema, {
            selectedTrackers: 3,
            nonemptyTrackers: 2,
            quorum: 2,
          }),
        },
      }),
      tracked(5, "slow", SearchTrackerEventStatus.SUCCEEDED, [results[2]]),
      create(SearchStreamEventSchema, {
        sequence: 6n,
        event: {
          case: "done",
          value: create(SearchStreamDoneSchema, {
            completion: SearchCompletion.FINAL,
            totalResults: 3n,
          }),
        },
      }),
    ];

    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({ searchRedesign: true }),
        GetIndexers: indexersResponse(fastestModeIndexers()),
      }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody(events),
      }),
    );

    await authenticatedPage.goto("/search?q=ubuntu");

    const rows = authenticatedPage.locator("table tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(authenticatedPage.getByText("Ubuntu Preview A")).toBeVisible();
    await expect(authenticatedPage.getByText("Ubuntu Preview B")).toBeVisible();
    await expect(authenticatedPage.getByText("Ubuntu Late C")).toBeHidden();
    const prompt = authenticatedPage.locator(
      '[data-sonner-toaster][data-y-position="bottom"][data-x-position="center"]',
    );
    await expect(prompt.getByText("Found 1 more result")).toBeVisible();
    await expect(
      authenticatedPage
        .getByRole("group", { name: "Quick filters" })
        .getByRole("button", { name: "trackers" }),
    ).toBeVisible();
    await expect(authenticatedPage.locator('[data-page="search"] [role="alert"]')).toHaveCount(0);

    await authenticatedPage.getByRole("button", { name: "Update" }).click();
    await expect(rows).toHaveCount(3);
    await expect(authenticatedPage.getByText("Ubuntu Late C")).toBeVisible();
    await expect(authenticatedPage.getByText("Found 1 more result")).toBeHidden();
  });
  test("late tracker timeout keeps the empty state after done", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({
          searchRedesign: true,
          searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
        }),
        GetIndexers: indexersResponse([indexer({ id: "slow", name: "SlowTracker" })]),
      }),
    );
    const events = [
      startedEvent(1, ["slow"]),
      trackerEvent(2, "slow", SearchTrackerEventStatus.LATE),
      doneEvent(3, 0n, [indexerStat("slow", 0, 5000, "request timed out")]),
    ];
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody(events),
      }),
    );

    await authenticatedPage.goto("/search?q=ubuntu");
    await expect(authenticatedPage.getByText("Well, we found absolutely nothing.")).toBeVisible();
    await expect(authenticatedPage.getByText("Search is temporarily unavailable.")).toHaveCount(0);
  });

  test("matches disabled tracker ids case-insensitively", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let streamRequests = 0;
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({
          searchRedesign: true,
          disabledIndexerIds: ["yts"],
        }),
        GetIndexers: indexersResponse([indexer({ id: "YTS", name: "YTS" })]),
      }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) => {
      streamRequests += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody([startedEvent(1, ["YTS"]), doneEvent(2)]),
      });
    });

    await authenticatedPage.goto("/search?q=ubuntu");
    await expect(authenticatedPage.getByText("no trackers enabled.")).toBeVisible();
    await authenticatedPage.waitForTimeout(150);
    expect(streamRequests).toBe(0);
  });

  test("stale cached searchRedesign does not start SearchStream before fresh settings", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let streamRequests = 0;
    const heldSettings: Array<() => void> = [];
    await mockRpc(
      defaultMethods({
        GetIndexers: indexersResponse([indexer({ id: "yts", name: "YTS" })]),
      }),
    );
    await authenticatedPage.addInitScript(
      (cached) => {
        window.localStorage.setItem("chill.user-settings.v1", cached);
      },
      cachedUserSettings({ searchRedesign: true }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await new Promise<void>((resolve) => heldSettings.push(resolve));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(userSettings()),
      });
    });
    await authenticatedPage.route("**/chill.v4.UserService/Search", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          searchResponse("ubuntu", [
            searchResult({
              id: "classic",
              title: "Classic Result",
              indexer: "yts",
              source: "YTS",
            }),
          ]),
        ),
      }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) => {
      streamRequests += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody([startedEvent(1, ["yts"]), doneEvent(2)]),
      });
    });

    await authenticatedPage.goto("/search?q=ubuntu");
    await expect.poll(() => heldSettings.length).toBeGreaterThan(0);
    await authenticatedPage.waitForTimeout(150);
    expect(streamRequests).toBe(0);
    await expect(authenticatedPage.getByRole("button", { name: "trackers" })).toHaveCount(0);
    await expect(authenticatedPage.getByRole("dialog", { name: "Trackers" })).toHaveCount(0);

    heldSettings.shift()?.();
    await expect(authenticatedPage.getByText("Classic Result")).toBeVisible();
    expect(streamRequests).toBe(0);
  });

  test("search redesign opt-in saves the preference and enables streamed search with the tracker modal", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    let storedRedesign = false;
    let settingsState: unknown = userSettings({
      searchRedesign: storedRedesign,
      searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
    });
    const savedSearches: Array<Record<string, unknown>> = [];
    const heldSaves: Array<() => void> = [];
    let classicCalls = 0;
    let streamCalls = 0;

    await mockRpc(
      defaultMethods({
        GetUserSettings: settingsState,
        GetDownloadFolder: {},
        GetUserProfile: {},
      }),
    );
    await page.route("**/chill.v4.UserService/GetUserSettings", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      }),
    );
    await page.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const body = route.request().postDataJSON() as {
        settings?: Record<string, unknown> & { search?: Record<string, unknown> };
      };
      const search = body.settings?.search;
      if (search) savedSearches.push(search);
      if (typeof search?.searchRedesign === "boolean") storedRedesign = search.searchRedesign;
      if (body.settings) {
        settingsState = {
          ...body.settings,
          search: { ...search, searchRedesign: storedRedesign },
        };
      }
      if (typeof search?.searchRedesign === "boolean") {
        await new Promise<void>((resolve) => heldSaves.push(resolve));
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });
    await page.route("**/chill.v4.UserService/Search", (route) => {
      classicCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          searchResponse("ubuntu", [
            searchResult({ id: "classic", title: "Classic Result", indexer: "yts", source: "YTS" }),
          ]),
        ),
      });
    });
    await page.route("**/chill.v4.UserService/SearchStream", (route) => {
      streamCalls += 1;
      const events = [
        startedEvent(1, ["yts", "rarbg"]),
        trackerEvent(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [
          searchResult({
            id: "stream-a",
            title: "Streamed Result A",
            indexer: "yts",
            source: "YTS",
          }),
        ]),
        trackerEvent(3, "rarbg", SearchTrackerEventStatus.SUCCEEDED, [
          searchResult({
            id: "stream-b",
            title: "Streamed Result B",
            indexer: "rarbg",
            source: "RARBG",
          }),
        ]),
        doneEvent(4, 2n),
      ];
      return route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody(events),
      });
    });

    await page.goto("/search?q=ubuntu");
    await expect(page.getByText("Classic Result")).toBeVisible();
    await expect(page.getByRole("button", { name: "trackers" })).toHaveCount(0);
    expect(classicCalls).toBeGreaterThan(0);
    expect(streamCalls).toBe(0);

    const panel = await openSearchSettings(page);
    const toggle = panel.getByRole("switch", { name: "Search redesign (beta)", exact: true });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await toggle.click();
    await expect.poll(() => savedSearches.map((search) => search.searchRedesign)).toEqual([true]);
    expect(savedSearches[0]).toHaveProperty("searchRedesign", true);
    await expect.poll(() => heldSaves.length).toBe(1);
    await page.waitForTimeout(150);
    expect(streamCalls).toBe(0);

    heldSaves.shift()?.();
    await expect.poll(() => streamCalls).toBe(1);
    await panel.getByRole("button", { name: "Close settings" }).click();
    await expect(page.getByText("Streamed Result A")).toBeVisible();
    await expect(page.getByText("Streamed Result B")).toBeVisible();
    await expect(page.getByText("Classic Result")).toBeHidden();
    expect(streamCalls).toBe(1);

    await page.getByRole("button", { name: "trackers" }).click();
    const trackerDialog = page.getByRole("dialog", { name: "Trackers" });
    await expect(trackerDialog).toBeVisible();
    await expect(trackerDialog.getByText("live", { exact: true })).toBeVisible();
    await expect(trackerDialog.getByText("done · 1 result").first()).toBeVisible();
    await trackerDialog.getByRole("button", { name: "Close trackers" }).click();

    const panelAgain = await openSearchSettings(page);
    await panelAgain.getByRole("switch", { name: "Try to filter out nasty stuff" }).click();
    await expect.poll(() => savedSearches.length).toBe(2);
    expect(savedSearches[1]).not.toHaveProperty("searchRedesign");
    expect(storedRedesign).toBe(true);
  });

  test("search redesign opt-out saves the preference and restores classic search and tracker settings", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    let storedRedesign = true;
    let settingsState: unknown = userSettings({
      searchRedesign: storedRedesign,
      searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
    });
    const savedSearches: Array<Record<string, unknown>> = [];
    let classicCalls = 0;
    let streamCalls = 0;

    await mockRpc(
      defaultMethods({
        GetUserSettings: settingsState,
        GetDownloadFolder: {},
        GetUserProfile: {},
      }),
    );
    await page.route("**/chill.v4.UserService/GetUserSettings", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      }),
    );
    await page.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      const body = route.request().postDataJSON() as {
        settings?: Record<string, unknown> & { search?: Record<string, unknown> };
      };
      const search = body.settings?.search;
      if (search) savedSearches.push(search);
      if (typeof search?.searchRedesign === "boolean") storedRedesign = search.searchRedesign;
      if (body.settings) {
        settingsState = {
          ...body.settings,
          search: { ...search, searchRedesign: storedRedesign },
        };
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(settingsState),
      });
    });
    await page.route("**/chill.v4.UserService/Search", (route) => {
      classicCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          searchResponse("ubuntu", [
            searchResult({
              id: "classic-restored",
              title: "Classic Restored",
              indexer: "yts",
              source: "YTS",
            }),
          ]),
        ),
      });
    });
    await page.route("**/chill.v4.UserService/SearchStream", (route) => {
      streamCalls += 1;
      const events = [
        startedEvent(1, ["yts", "rarbg"]),
        trackerEvent(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [
          searchResult({
            id: "streamed",
            title: "Streamed Result",
            indexer: "yts",
            source: "YTS",
          }),
        ]),
        doneEvent(3, 1n),
      ];
      return route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody(events),
      });
    });

    await page.goto("/search?q=ubuntu");
    await expect(page.getByText("Streamed Result")).toBeVisible();
    await expect(page.getByRole("button", { name: "trackers" })).toBeVisible();
    expect(classicCalls).toBe(0);
    expect(streamCalls).toBe(1);

    const panel = await openSearchSettings(page);
    const toggle = panel.getByRole("switch", { name: "Search redesign (beta)", exact: true });
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await toggle.click();
    await expect.poll(() => savedSearches.map((search) => search.searchRedesign)).toEqual([false]);
    expect(savedSearches[0]).toHaveProperty("searchRedesign", false);
    expect(storedRedesign).toBe(false);

    await panel.getByRole("button", { name: "Close settings" }).click();
    await expect(page.getByText("Classic Restored")).toBeVisible();
    await expect(page.getByText("Streamed Result")).toBeHidden();
    await expect(page.getByRole("button", { name: "trackers" })).toHaveCount(0);
    expect(classicCalls).toBeGreaterThan(0);
    expect(streamCalls).toBe(1);

    await page.getByRole("button", { name: "settings", exact: true }).click();
    const settingsPanel = page.locator('[data-page="settings"]');
    await settingsPanel.getByRole("button", { name: /^Manage trackers/ }).click();
    await expect(settingsPanel.getByRole("checkbox", { name: "YTS", exact: true })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Trackers" })).toHaveCount(0);
  });

  for (const failure of [
    { name: "Unimplemented", status: 501, code: "unimplemented" },
    { name: "FailedPrecondition", status: 400, code: "failed_precondition" },
  ] as const) {
    test(`falls back to classic search when SearchStream fails before events (${failure.name})`, async ({
      authenticatedPage: page,
      mockRpc,
    }) => {
      let classicCalls = 0;
      let streamCalls = 0;
      await mockRpc(
        defaultMethods({
          GetUserSettings: userSettings({
            searchRedesign: true,
            searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
          }),
        }),
      );
      await page.route("**/chill.v4.UserService/Search", (route) => {
        classicCalls += 1;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            searchResponse("ubuntu", [
              searchResult({
                id: "classic-fallback",
                title: "Classic Fallback Result",
                indexer: "yts",
                source: "YTS",
              }),
            ]),
          ),
        });
      });
      await page.route("**/chill.v4.UserService/SearchStream", (route) => {
        streamCalls += 1;
        return route.fulfill({
          status: failure.status,
          contentType: "application/json",
          body: JSON.stringify({
            code: failure.code,
            message: `SearchStream ${failure.name}.`,
          }),
        });
      });

      await page.goto("/search?q=ubuntu");
      await expect(page.getByText("Classic Fallback Result")).toBeVisible();
      await expect(page.locator('[data-page="search"] [role="alert"]')).toHaveCount(0);
      expect(classicCalls).toBeGreaterThan(0);
      expect(streamCalls).toBe(1);
    });
  }

  test("keeps partial stream results and does not fall back after tracker events", async ({
    authenticatedPage: page,
    mockRpc,
  }) => {
    let classicCalls = 0;
    let streamCalls = 0;
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({
          searchRedesign: true,
          searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
        }),
      }),
    );
    await page.route("**/chill.v4.UserService/Search", (route) => {
      classicCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          searchResponse("ubuntu", [
            searchResult({
              id: "classic-no-fallback",
              title: "Classic Should Not Appear",
              indexer: "yts",
              source: "YTS",
            }),
          ]),
        ),
      });
    });
    await page.route("**/chill.v4.UserService/SearchStream", (route) => {
      streamCalls += 1;
      const events = [
        startedEvent(1, ["yts", "rarbg"]),
        trackerEvent(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [
          searchResult({
            id: "partial",
            title: "Partial Stream Result",
            indexer: "yts",
            source: "YTS",
          }),
        ]),
        streamErrorEvent(3, "Search failed after partial results."),
      ];
      return route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody(events),
      });
    });

    await page.goto("/search?q=ubuntu");
    await expect(page.getByText("Partial Stream Result")).toBeVisible();
    await expect(page.getByText("Search failed after partial results.")).toBeVisible();
    await page.waitForTimeout(150);
    await expect(page.getByText("Classic Should Not Appear")).toHaveCount(0);
    expect(classicCalls).toBe(0);
    expect(streamCalls).toBe(1);
  });

  test("does not leak stream notices on idle search", async ({ authenticatedPage, mockRpc }) => {
    const results = [
      searchResult({ id: "a", title: "Ubuntu Stream A", indexer: "yts", source: "YTS" }),
      searchResult({ id: "b", title: "Ubuntu Stream B", indexer: "rarbg", source: "RARBG" }),
      searchResult({ id: "c", title: "Ubuntu Stream C", indexer: "slow", source: "SlowTracker" }),
    ];
    const events = [
      startedEvent(1, ["yts", "rarbg", "slow"]),
      trackerEvent(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [results[0]]),
      trackerEvent(3, "rarbg", SearchTrackerEventStatus.SUCCEEDED, [results[1]]),
      previewReadyEvent(4),
      trackerEvent(5, "slow", SearchTrackerEventStatus.SUCCEEDED, [results[2]]),
      streamErrorEvent(6, "Search failed halfway."),
    ];
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({ searchRedesign: true }),
        GetIndexers: indexersResponse(fastestModeIndexers()),
      }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody(events),
      }),
    );

    await authenticatedPage.goto("/search");
    const input = authenticatedPage.getByRole("textbox", { name: "Search query" });
    await input.fill("ubuntu");
    await input.press("Enter");
    await expect(authenticatedPage).toHaveURL(/\/search\?q=ubuntu/);
    await expect(authenticatedPage.getByText("Ubuntu Stream A")).toBeVisible();
    await expect(authenticatedPage.getByText("Search failed halfway.")).toBeVisible();
    await expect(authenticatedPage.getByText("Found 1 more result")).toBeVisible();

    await authenticatedPage.goBack();
    await expect(authenticatedPage).toHaveURL(/\/search$/);
    await expect(authenticatedPage.locator('[data-page="search"] [role="alert"]')).toHaveCount(0);
    await expect(authenticatedPage.getByText("Found 1 more result")).toBeHidden();
    await expect(authenticatedPage.getByRole("button", { name: "Update" })).toHaveCount(0);
  });

  test("does not leak stream notices when all trackers turn off", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const results = [
      searchResult({ id: "a", title: "Ubuntu Stream A", indexer: "yts", source: "YTS" }),
      searchResult({ id: "b", title: "Ubuntu Stream B", indexer: "slow", source: "SlowTracker" }),
    ];
    const events = [
      startedEvent(1, ["yts", "slow"]),
      trackerEvent(2, "yts", SearchTrackerEventStatus.SUCCEEDED, [results[0]]),
      previewReadyEvent(3, 2, 1),
      trackerEvent(4, "slow", SearchTrackerEventStatus.SUCCEEDED, [results[1]]),
      streamErrorEvent(5, "Search failed halfway."),
    ];
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({ searchRedesign: true }),
        GetIndexers: indexersResponse([indexer({ id: "yts", name: "YTS" })]),
      }),
    );
    await authenticatedPage.route(
      "**/chill.v4.UserService/SaveUserSettings",
      fulfillSubmittedSettings,
    );
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody(events),
      }),
    );

    await authenticatedPage.goto("/search?q=ubuntu");
    await expect(authenticatedPage.getByText("Search failed halfway.")).toBeVisible();
    await expect(authenticatedPage.getByText("Found 1 more result")).toBeVisible();

    await authenticatedPage.getByRole("button", { name: "trackers" }).click();
    await authenticatedPage.getByRole("checkbox", { name: "YTS", exact: true }).click();
    await authenticatedPage.getByRole("button", { name: "Done" }).click();

    await expect(authenticatedPage.getByText("no trackers enabled.")).toBeVisible();
    await expect(authenticatedPage.locator('[data-page="search"] [role="alert"]')).toHaveCount(0);
    await expect(authenticatedPage.getByText("Found 1 more result")).toBeHidden();
    await expect(authenticatedPage.getByRole("button", { name: "Update" })).toHaveCount(0);
  });

  test("waits for SaveUserSettings before restarting SearchStream after tracker toggle", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let streamRequests = 0;
    const heldSaves: Array<() => void> = [];
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({ searchRedesign: true }),
      }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) => {
      streamRequests += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody([startedEvent(1, ["yts", "rarbg"]), doneEvent(2)]),
      });
    });
    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      await new Promise<void>((resolve) => heldSaves.push(resolve));
      await fulfillSubmittedSettings(route);
    });

    await authenticatedPage.goto("/search?q=ubuntu");
    await expect.poll(() => streamRequests).toBe(1);
    await authenticatedPage.getByRole("button", { name: "trackers" }).click();
    await authenticatedPage.getByRole("checkbox", { name: "RARBG", exact: true }).click();
    await expect.poll(() => heldSaves.length).toBeGreaterThan(0);
    await authenticatedPage.waitForTimeout(150);
    expect(streamRequests).toBe(1);

    heldSaves.shift()?.();
    await expect.poll(() => streamRequests).toBe(2);
  });
  test("shows loading while cached classic settings refresh", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    const heldSettings: Array<() => void> = [];
    await mockRpc(
      defaultMethods({
        GetIndexers: indexersResponse([indexer({ id: "yts", name: "YTS" })]),
      }),
    );
    await authenticatedPage.addInitScript(
      (cached) => {
        window.localStorage.setItem("chill.user-settings.v1", cached);
      },
      cachedUserSettings({ searchRedesign: false }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/GetUserSettings", async (route) => {
      await new Promise<void>((resolve) => heldSettings.push(resolve));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(userSettings({ searchRedesign: false })),
      });
    });
    await authenticatedPage.route("**/chill.v4.UserService/Search", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          searchResponse("ubuntu", [
            searchResult({
              id: "classic",
              title: "Classic Loaded",
              indexer: "yts",
              source: "YTS",
            }),
          ]),
        ),
      }),
    );

    await authenticatedPage.goto("/search?q=ubuntu");
    await expect.poll(() => heldSettings.length).toBeGreaterThan(0);
    const search = authenticatedPage.locator('[data-page="search"]');
    await expect(search.getByRole("status")).toHaveText("Loading search results…");
    await expect(authenticatedPage.getByText("Well, we found absolutely nothing.")).toBeHidden();

    heldSettings.shift()?.();
    await expect(authenticatedPage.getByText("Classic Loaded")).toBeVisible();
    await expect(search.getByRole("status")).toHaveCount(0);
  });

  test("waits for SaveUserSettings before restarting SearchStream after a tracker toggle in settings", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let streamRequests = 0;
    const heldSaves: Array<() => void> = [];
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({ searchRedesign: true }),
        GetDownloadFolder: {},
        GetUserProfile: {},
      }),
    );
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) => {
      streamRequests += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody([startedEvent(1, ["yts", "rarbg"]), doneEvent(2)]),
      });
    });
    await authenticatedPage.route("**/chill.v4.UserService/SaveUserSettings", async (route) => {
      await new Promise<void>((resolve) => heldSaves.push(resolve));
      await fulfillSubmittedSettings(route);
    });

    await authenticatedPage.goto("/search?q=ubuntu");
    await expect.poll(() => streamRequests).toBe(1);
    await authenticatedPage.getByRole("button", { name: "settings", exact: true }).click();
    const settings = authenticatedPage.locator('[data-page="settings"]');
    await settings.getByRole("button", { name: /^Manage trackers/ }).click();
    await settings.getByRole("checkbox", { name: "RARBG", exact: true }).click();
    await expect.poll(() => heldSaves.length).toBeGreaterThan(0);
    await authenticatedPage.waitForTimeout(150);
    expect(streamRequests).toBe(1);

    heldSaves.shift()?.();
    await expect.poll(() => streamRequests).toBe(2);
  });

  test("uses tracker edits from settings after a tracker modal toggle", async ({
    authenticatedPage,
    mockRpc,
  }) => {
    let streamRequests = 0;
    await mockRpc(
      defaultMethods({
        GetUserSettings: userSettings({ searchRedesign: true }),
        GetDownloadFolder: {},
        GetUserProfile: {},
      }),
    );
    await authenticatedPage.route(
      "**/chill.v4.UserService/SaveUserSettings",
      fulfillSubmittedSettings,
    );
    await authenticatedPage.route("**/chill.v4.UserService/SearchStream", (route) => {
      streamRequests += 1;
      return route.fulfill({
        status: 200,
        contentType: "application/connect+json",
        body: connectStreamBody([startedEvent(1, ["yts", "rarbg"]), doneEvent(2)]),
      });
    });

    await authenticatedPage.goto("/search?q=ubuntu");
    await expect.poll(() => streamRequests).toBe(1);
    await authenticatedPage.getByRole("button", { name: "trackers" }).click();
    await authenticatedPage.getByRole("checkbox", { name: "RARBG", exact: true }).click();
    await authenticatedPage.getByRole("button", { name: "Done" }).click();
    await expect.poll(() => streamRequests).toBe(2);

    await authenticatedPage.getByRole("button", { name: "settings", exact: true }).click();
    const settings = authenticatedPage.locator('[data-page="settings"]');
    await settings.getByRole("button", { name: /^Manage trackers/ }).click();
    await settings.getByRole("checkbox", { name: "RARBG", exact: true }).click();
    await expect.poll(() => streamRequests).toBe(3);
  });
});
