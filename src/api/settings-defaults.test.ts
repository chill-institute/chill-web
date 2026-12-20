import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vite-plus/test";
import {
  CatalogSettingsSchema,
  CatalogSort,
  CodecFilter,
  DownloadSettingsSchema,
  MoviesSource,
  OtherFilter,
  ResolutionFilter,
  SearchResultDisplayBehavior,
  SearchResultTitleBehavior,
  SearchSettingsSchema,
  SortBy,
  SortDirection,
  TVShowsSource,
  UserSettingsSchema,
} from "@chill-institute/contracts/chill/v4/api_pb";

import {
  withSaveUserSettingsResponseDefaults,
  withSearchSettingsDefaults,
  withUserSettingsDefaults,
} from "./settings-defaults";

function unspecifiedSettings() {
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, {
      searchResultDisplayBehavior: SearchResultDisplayBehavior.UNSPECIFIED,
      searchResultTitleBehavior: SearchResultTitleBehavior.UNSPECIFIED,
      sortBy: SortBy.UNSPECIFIED,
      sortDirection: SortDirection.UNSPECIFIED,
    }),
  });
}

describe("withSearchSettingsDefaults", () => {
  it("fills missing and UNSPECIFIED search fields with the fallback set", () => {
    const out = withSearchSettingsDefaults(unspecifiedSettings());

    expect(out.search?.searchResultDisplayBehavior).toBe(SearchResultDisplayBehavior.FASTEST);
    expect(out.search?.searchResultTitleBehavior).toBe(SearchResultTitleBehavior.TEXT);
    expect(out.search?.sortBy).toBe(SortBy.SEEDERS);
    expect(out.search?.sortDirection).toBe(SortDirection.DESC);
    expect(out.search?.searchRedesign).toBe(false);
  });

  it("preserves explicit search enum values", () => {
    const explicit = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        searchResultDisplayBehavior: SearchResultDisplayBehavior.ALL,
        searchResultTitleBehavior: SearchResultTitleBehavior.LINK,
        sortBy: SortBy.SIZE,
        sortDirection: SortDirection.ASC,
      }),
    });

    const out = withSearchSettingsDefaults(explicit);

    expect(out.search?.searchResultDisplayBehavior).toBe(SearchResultDisplayBehavior.ALL);
    expect(out.search?.searchResultTitleBehavior).toBe(SearchResultTitleBehavior.LINK);
    expect(out.search?.sortBy).toBe(SortBy.SIZE);
    expect(out.search?.sortDirection).toBe(SortDirection.ASC);
  });

  it("does not mutate the input proto", () => {
    const input = unspecifiedSettings();
    const before = input.search?.sortBy;

    withSearchSettingsDefaults(input);

    expect(input.search?.sortBy).toBe(before);
    expect(input.search?.sortBy).toBe(SortBy.UNSPECIFIED);
  });
});

describe("withUserSettingsDefaults", () => {
  it("fills missing search, catalog, and download domains", () => {
    const out = withUserSettingsDefaults(create(UserSettingsSchema, {}));

    expect(out.search?.sortBy).toBe(SortBy.SEEDERS);
    expect(out.catalog?.moviesSource).toBe(MoviesSource.ROTTEN_TOMATOES);
    expect(out.catalog?.tvShowsSource).toBe(TVShowsSource.TV_SHOWS_SOURCE_ALL_PROVIDERS);
    expect(out.download).toBeDefined();
  });

  it("normalizes UNSPECIFIED catalog enum values", () => {
    const out = withUserSettingsDefaults(
      create(UserSettingsSchema, {
        catalog: create(CatalogSettingsSchema, {
          moviesSource: MoviesSource.UNSPECIFIED,
          tvShowsSource: TVShowsSource.TV_SHOWS_SOURCE_UNSPECIFIED,
        }),
      }),
    );

    expect(out.catalog?.moviesSource).toBe(MoviesSource.ROTTEN_TOMATOES);
    expect(out.catalog?.tvShowsSource).toBe(TVShowsSource.TV_SHOWS_SOURCE_ALL_PROVIDERS);
  });

  it("preserves explicit catalog values", () => {
    const explicit = create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, {
        moviesSource: MoviesSource.YTS,
        tvShowsSource: TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX,
      }),
    });

    const out = withUserSettingsDefaults(explicit);

    expect(out.catalog?.moviesSource).toBe(MoviesSource.YTS);
    expect(out.catalog?.tvShowsSource).toBe(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX);
  });

  it("preserves explicit download folder values", () => {
    const out = withUserSettingsDefaults(
      create(UserSettingsSchema, {
        download: create(DownloadSettingsSchema, { folderId: 42n }),
      }),
    );

    expect(out.download?.folderId).toBe(42n);
  });
});

describe("withSaveUserSettingsResponseDefaults", () => {
  it("uses the saved request as fallback when the save response is empty", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        codecFilters: [CodecFilter.X265],
        disabledIndexerIds: ["yts"],
        filterNastyResults: true,
        otherFilters: [OtherFilter.HDR],
        rememberQuickFilters: true,
        resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
        sortBy: SortBy.SIZE,
        sortDirection: SortDirection.DESC,
      }),
      catalog: create(CatalogSettingsSchema, { moviesSource: MoviesSource.YTS }),
      download: create(DownloadSettingsSchema, { folderId: 42n }),
    });

    const out = withSaveUserSettingsResponseDefaults({
      fallback,
      response: create(UserSettingsSchema, {}),
    });

    expect(out.search?.codecFilters).toEqual([CodecFilter.X265]);
    expect(out.search?.disabledIndexerIds).toEqual(["yts"]);
    expect(out.search?.otherFilters).toEqual([OtherFilter.HDR]);
    expect(out.search?.resolutionFilters).toEqual([ResolutionFilter.RESOLUTION_FILTER_2160P]);
    expect(out.search?.sortBy).toBe(SortBy.SIZE);
    expect(out.catalog?.moviesSource).toBe(MoviesSource.YTS);
    expect(out.download?.folderId).toBe(42n);
  });

  it("prefers returned domains while preserving missing domains from the saved request", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        filterNastyResults: true,
        rememberQuickFilters: true,
        sortBy: SortBy.SIZE,
        sortDirection: SortDirection.DESC,
      }),
      catalog: create(CatalogSettingsSchema, { moviesSource: MoviesSource.YTS }),
      download: create(DownloadSettingsSchema, { folderId: 42n }),
    });
    const response = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { sortBy: SortBy.TITLE }),
    });

    const out = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(out.search?.sortBy).toBe(SortBy.TITLE);
    expect(out.search?.filterNastyResults).toBe(true);
    expect(out.search?.rememberQuickFilters).toBe(true);
    expect(out.search?.sortDirection).toBe(SortDirection.DESC);
    expect(out.catalog?.moviesSource).toBe(MoviesSource.YTS);
    expect(out.download?.folderId).toBe(42n);
  });

  it("preserves saved false booleans when the response omits implicit bool fields", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        filterNastyResults: false,
        filterResultsWithNoSeeders: false,
        rememberQuickFilters: false,
      }),
    });
    const response = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { sortBy: SortBy.TITLE }),
    });

    const out = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(out.search?.filterNastyResults).toBe(false);
    expect(out.search?.filterResultsWithNoSeeders).toBe(false);
    expect(out.search?.rememberQuickFilters).toBe(false);
  });

  it("replaces non-empty saved search lists with returned empty lists", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        codecFilters: [CodecFilter.X265],
        disabledIndexerIds: ["yts"],
        otherFilters: [OtherFilter.HDR],
        resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
        sortBy: SortBy.SIZE,
        sortDirection: SortDirection.DESC,
      }),
    });
    const response = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        sortBy: SortBy.SIZE,
        sortDirection: SortDirection.DESC,
      }),
    });

    const saved = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(saved.search?.codecFilters).toEqual([]);
    expect(saved.search?.disabledIndexerIds).toEqual([]);
    expect(saved.search?.otherFilters).toEqual([]);
    expect(saved.search?.resolutionFilters).toEqual([]);

    const reloaded = withUserSettingsDefaults(saved);

    expect(reloaded.search?.codecFilters).toEqual([]);
    expect(reloaded.search?.disabledIndexerIds).toEqual([]);
    expect(reloaded.search?.otherFilters).toEqual([]);
    expect(reloaded.search?.resolutionFilters).toEqual([]);
  });

  it("keeps non-empty returned search lists", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        codecFilters: [CodecFilter.X264],
        disabledIndexerIds: ["yts"],
        otherFilters: [],
        resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_1080P],
      }),
    });
    const response = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        codecFilters: [CodecFilter.X265],
        disabledIndexerIds: ["rarbg"],
        otherFilters: [OtherFilter.HDR],
        resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
      }),
    });

    const saved = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(saved.search?.codecFilters).toEqual([CodecFilter.X265]);
    expect(saved.search?.disabledIndexerIds).toEqual(["rarbg"]);
    expect(saved.search?.otherFilters).toEqual([OtherFilter.HDR]);
    expect(saved.search?.resolutionFilters).toEqual([ResolutionFilter.RESOLUTION_FILTER_2160P]);

    const reloaded = withUserSettingsDefaults(saved);

    expect(reloaded.search?.codecFilters).toEqual([CodecFilter.X265]);
    expect(reloaded.search?.disabledIndexerIds).toEqual(["rarbg"]);
    expect(reloaded.search?.otherFilters).toEqual([OtherFilter.HDR]);
    expect(reloaded.search?.resolutionFilters).toEqual([ResolutionFilter.RESOLUTION_FILTER_2160P]);
  });

  it("keeps saved search lists when the response omits the search domain", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        codecFilters: [CodecFilter.X265],
        disabledIndexerIds: ["yts"],
        otherFilters: [OtherFilter.HDR],
        resolutionFilters: [ResolutionFilter.RESOLUTION_FILTER_2160P],
      }),
    });
    const response = create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, { moviesSource: MoviesSource.YTS }),
    });

    const saved = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(saved.search?.codecFilters).toEqual([CodecFilter.X265]);
    expect(saved.search?.disabledIndexerIds).toEqual(["yts"]);
    expect(saved.search?.otherFilters).toEqual([OtherFilter.HDR]);
    expect(saved.search?.resolutionFilters).toEqual([ResolutionFilter.RESOLUTION_FILTER_2160P]);
  });

  it("round-trips an explicit search redesign opt-in through save and reload", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { searchRedesign: false }),
    });
    const response = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { searchRedesign: true }),
    });

    const saved = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(saved.search?.searchRedesign).toBe(true);
    expect(withUserSettingsDefaults(saved).search?.searchRedesign).toBe(true);
  });

  it("round-trips an explicit search redesign opt-out through save and reload", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { searchRedesign: true }),
    });
    const response = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { searchRedesign: false }),
    });

    const saved = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(saved.search?.searchRedesign).toBe(false);
    expect(withUserSettingsDefaults(saved).search?.searchRedesign).toBe(false);
  });

  it("preserves stored search redesign true when the save response omits it", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { searchRedesign: true }),
    });
    const response = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { sortBy: SortBy.TITLE }),
    });

    const saved = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(saved.search?.searchRedesign).toBe(true);
    expect(withUserSettingsDefaults(saved).search?.searchRedesign).toBe(true);
  });

  it("preserves stored search redesign false when the save response omits it", () => {
    const fallback = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { searchRedesign: false }),
    });
    const response = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, { sortBy: SortBy.TITLE }),
    });

    const saved = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(saved.search?.searchRedesign).toBe(false);
    expect(withUserSettingsDefaults(saved).search?.searchRedesign).toBe(false);
  });

  it("preserves missing fields inside a returned catalog domain", () => {
    const fallback = create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, {
        moviesSource: MoviesSource.IMDB_MOVIEMETER,
        tvShowsSource: TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX,
      }),
    });
    const response = create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, { moviesSource: MoviesSource.YTS }),
    });

    const out = withSaveUserSettingsResponseDefaults({ fallback, response });

    expect(out.catalog?.moviesSource).toBe(MoviesSource.YTS);
    expect(out.catalog?.tvShowsSource).toBe(TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX);
  });
});

describe("catalog sort defaults", () => {
  it.each([
    create(UserSettingsSchema),
    create(UserSettingsSchema, { catalog: create(CatalogSettingsSchema) }),
    create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, { sort: CatalogSort.UNSPECIFIED }),
    }),
  ])("defaults absent or unspecified catalog sort", (input) => {
    expect(withUserSettingsDefaults(input).catalog?.sort).toBe(CatalogSort.POPULARITY);
  });

  it("preserves an explicit shared sort", () => {
    const settings = withUserSettingsDefaults(
      create(UserSettingsSchema, {
        catalog: create(CatalogSettingsSchema, { sort: CatalogSort.RELEASE_DATE_ASC }),
      }),
    );
    expect(settings.catalog?.sort).toBe(CatalogSort.RELEASE_DATE_ASC);
  });

  it.each([
    create(UserSettingsSchema),
    create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, { moviesSource: MoviesSource.YTS }),
    }),
    create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, { sort: CatalogSort.UNSPECIFIED }),
    }),
  ])("preserves the saved sort when an old or partial response omits it", (response) => {
    const fallback = create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, { sort: CatalogSort.RATING_DESC }),
    });
    const result = withSaveUserSettingsResponseDefaults({ fallback, response });
    expect(result.catalog?.sort).toBe(CatalogSort.RATING_DESC);
  });

  it("honors an explicit popularity reset", () => {
    const fallback = create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, { sort: CatalogSort.RATING_DESC }),
    });
    const response = create(UserSettingsSchema, {
      catalog: create(CatalogSettingsSchema, { sort: CatalogSort.POPULARITY }),
    });
    const result = withSaveUserSettingsResponseDefaults({ fallback, response });
    expect(result.catalog?.sort).toBe(CatalogSort.POPULARITY);
  });
});
