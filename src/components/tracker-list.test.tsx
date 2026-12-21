import { create } from "@bufbuild/protobuf";
import { describe, expect, it, vi } from "vite-plus/test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  IndexerStatus,
  SearchSettingsSchema,
  UserIndexerSchema,
  UserSettingsSchema,
  type UserIndexer,
  type UserSettings,
} from "@chill-institute/contracts/chill/v4/api_pb";

import { SearchTrackerModal } from "@/components/search-tracker-modal";
import { IndexersSection } from "@/components/settings-panel/indexers-section";
import { TrackerList } from "@/components/tracker-list";
import { isSearchRedesignEnabled } from "@/lib/search-mode";
import { nextDisabledIndexerIds, type TrackerOutcome } from "@/lib/trackers";
import { toChillSettings } from "@/lib/types";

const lastSearchState = vi.hoisted(() => ({
  value: undefined as readonly TrackerOutcome[] | undefined,
}));

vi.mock("@/queries/search", () => ({
  useLastSearchTrackers: () => lastSearchState.value,
}));

vi.mock("@/ui/components/responsive-modal", () => ({
  ResponsiveModal: ({ open, children }: { open: boolean; children?: unknown }) =>
    open ? children : null,
}));

function makeIndexers(): UserIndexer[] {
  return [
    create(UserIndexerSchema, {
      id: "yts",
      name: "YTS",
      enabled: true,
      tags: ["movies", "tv"],
    }),
    create(UserIndexerSchema, {
      id: "torrents-csv",
      name: "Torrents CSV",
      enabled: true,
      tags: ["movies", "tv", "audio", "books"],
    }),
    create(UserIndexerSchema, {
      id: "nyaasi",
      name: "NyaaSi",
      enabled: true,
      tags: ["anime"],
    }),
  ];
}

function userSettings(searchRedesign?: boolean): UserSettings {
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, searchRedesign === undefined ? {} : { searchRedesign }),
  });
}

function renderList(overrides: Partial<Parameters<typeof TrackerList>[0]> = {}) {
  return renderToStaticMarkup(
    <TrackerList
      indexers={makeIndexers()}
      disabledIndexerIds={[]}
      onChange={() => {}}
      {...overrides}
    />,
  );
}

function checkboxTag(html: string, name: string) {
  const match = html.match(new RegExp(`<span[^>]*aria-label="${name}"[^>]*>`));
  if (!match) throw new Error(`Missing checkbox ${name}`);
  return match[0];
}

function statusText(html: string, id: string) {
  const match = html.match(new RegExp(`<span id="tracker-${id}-status"[^>]*>([^<]*)</span>`));
  return match?.[1];
}

describe("shared tracker list", () => {
  it("renders the shared tracker list in settings and the search tracker modal", () => {
    lastSearchState.value = [{ id: "yts", count: 3, failed: false }];
    const settingsHtml = renderToStaticMarkup(
      <IndexersSection
        indexers={makeIndexers()}
        effective={toChillSettings(userSettings())}
        persistPatch={() => {}}
        disabled={false}
      />,
    );
    const searchHtml = renderToStaticMarkup(
      <SearchTrackerModal
        settings={userSettings(true)}
        open
        onOpenChange={() => {}}
        indexers={makeIndexers()}
        disabledIndexerIds={[]}
        onChange={() => {}}
      />,
    );

    for (const html of [settingsHtml, searchHtml]) {
      expect(html).toContain('data-slot="tracker-list"');
      expect(html).toContain('aria-label="All trackers"');
      expect(html).toContain('aria-label="YTS"');
      expect(html).toContain(">CSV<");
    }
    expect(statusText(settingsHtml, "yts")).toBe("3 results");
  });

  it("sets the header checkbox for all, none, and a subset", () => {
    const all = renderList();
    expect(checkboxTag(all, "All trackers")).toContain('aria-checked="true"');

    const none = renderList({
      disabledIndexerIds: ["yts", "torrents-csv", "nyaasi"],
    });
    expect(checkboxTag(none, "All trackers")).toContain('aria-checked="false"');

    const subset = renderList({ disabledIndexerIds: ["yts"] });
    expect(checkboxTag(subset, "All trackers")).toContain('aria-checked="mixed"');
    expect(checkboxTag(subset, "All trackers")).toContain("data-indeterminate");
    expect(checkboxTag(subset, "YTS")).toContain('aria-checked="false"');
    expect(checkboxTag(subset, "NyaaSi")).toContain('aria-checked="true"');

    expect(nextDisabledIndexerIds([], ["yts", "torrents-csv"], false)).toEqual([
      "yts",
      "torrents-csv",
    ]);
    expect(nextDisabledIndexerIds(["yts", "nyaasi"], ["yts", "torrents-csv"], true)).toEqual([
      "nyaasi",
    ]);
  });

  it("matches tracker ids case-insensitively", () => {
    const subset = renderList({ disabledIndexerIds: ["YTS"] });
    expect(checkboxTag(subset, "All trackers")).toContain('aria-checked="mixed"');
    expect(checkboxTag(subset, "YTS")).toContain('aria-checked="false"');
    expect(checkboxTag(subset, "NyaaSi")).toContain('aria-checked="true"');

    expect(nextDisabledIndexerIds(["YTS", "nyaasi"], ["yts"], true)).toEqual(["nyaasi"]);
    expect(nextDisabledIndexerIds(["YTS"], ["yts"], false)).toEqual(["YTS"]);
    expect(nextDisabledIndexerIds([], ["YTS"], false)).toEqual(["YTS"]);
  });

  it("shows an explicit all-disabled state", () => {
    const html = renderList({
      disabledIndexerIds: ["yts", "torrents-csv", "nyaasi"],
    });

    expect(checkboxTag(html, "All trackers")).toContain('aria-checked="false"');
    expect(html).toContain("All trackers are off. Turn one on to search.");
    expect(html).not.toContain('aria-checked="mixed"');
  });

  it("shows health inline with the source name", () => {
    const html = renderList({
      indexers: [
        create(UserIndexerSchema, {
          id: "yts",
          name: "YTS",
          enabled: true,
          status: IndexerStatus.DEGRADED,
        }),
      ],
    });

    expect(html).toContain('aria-hidden="true" title="Degraded: may miss results"');
    expect(html).toContain(">degraded<");
  });
});

describe("live tracker status", () => {
  const liveCases: [TrackerOutcome, string][] = [
    [{ id: "yts", count: 0, failed: false, pending: true, late: false }, "searching"],
    [{ id: "yts", count: 0, failed: false, pending: true, late: true }, "late"],
    [
      { id: "yts", count: 2, failed: false, pending: false, elapsedMs: 420 },
      "done · 2 results · 420ms",
    ],
    [{ id: "yts", count: 0, failed: true, pending: false }, "error"],
  ];

  it.each(liveCases)(
    "replaces the idle last search status with live status %s",
    (live, expected) => {
      const html = renderList({
        lastSearch: [{ id: "yts", count: 7, failed: false }],
        liveTrackers: [live],
      });

      expect(statusText(html, "yts")).toBe(expected);
      expect(html).not.toContain("7 results");
      expect(html).toContain(">live</span>");
    },
  );

  it("shows streamed tracker statuses in live mode", () => {
    const cases: [TrackerOutcome, string][] = [
      [{ id: "yts", count: 0, failed: false, pending: true, status: "pending" }, "queued"],
      [{ id: "yts", count: 0, failed: false, pending: true, status: "searching" }, "searching"],
      [
        {
          id: "yts",
          count: 2,
          failed: false,
          pending: false,
          status: "succeeded",
          elapsedMs: 420,
        },
        "done · 2 results · 420ms",
      ],
      [
        { id: "yts", count: 0, failed: false, pending: false, status: "empty" },
        "done · no matches",
      ],
      [{ id: "yts", count: 0, failed: false, pending: false, late: true, status: "late" }, "late"],
      [{ id: "yts", count: 0, failed: true, pending: false, status: "error" }, "error"],
      [{ id: "yts", count: 0, failed: false, pending: false, status: "canceled" }, "canceled"],
      [{ id: "yts", count: 0, failed: false, pending: false, status: "skipped" }, "skipped"],
    ];

    for (const [live, expected] of cases) {
      const html = renderList({ liveTrackers: [live] });
      expect(statusText(html, "yts")).toBe(expected);
    }
  });

  it("shows idle last search status when no search is active", () => {
    const html = renderList({
      lastSearch: [{ id: "yts", count: 7, failed: false }],
    });

    expect(statusText(html, "yts")).toBe("7 results");
    expect(html).toContain(">last search</span>");
  });
});

describe("search tracker modal gating", () => {
  const props = {
    open: true,
    onOpenChange: () => {},
    indexers: makeIndexers(),
    disabledIndexerIds: [],
    onChange: () => {},
  };

  it("gates the redesigned tracker modal with searchRedesign", () => {
    const classic = userSettings(false);
    const absent = userSettings();
    expect(isSearchRedesignEnabled(classic)).toBe(false);
    expect(isSearchRedesignEnabled(absent)).toBe(false);
    expect(renderToStaticMarkup(<SearchTrackerModal settings={classic} {...props} />)).toBe("");
    expect(renderToStaticMarkup(<SearchTrackerModal settings={absent} {...props} />)).toBe("");
    expect(renderToStaticMarkup(<SearchTrackerModal settings={undefined} {...props} />)).toBe("");

    const redesign = userSettings(true);
    expect(isSearchRedesignEnabled(redesign)).toBe(true);
    const html = renderToStaticMarkup(<SearchTrackerModal settings={redesign} {...props} />);
    expect(html).toContain('data-slot="tracker-list"');
  });
});
