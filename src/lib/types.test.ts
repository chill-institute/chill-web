import { create, isFieldSet } from "@bufbuild/protobuf";
import { describe, expect, it } from "vite-plus/test";
import {
  CatalogSettingsSchema,
  DownloadSettingsSchema,
  MoviesSource,
  SearchSettingsSchema,
  SortBy,
  UserSettingsSchema,
} from "@chill-institute/contracts/chill/v4/api_pb";

import { applyChillSettingsPatch, resetChillSettings } from "./types";

describe("applyChillSettingsPatch", () => {
  it("updates search fields without touching catalog or download fields", () => {
    const settings = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        sortBy: SortBy.SEEDERS,
      }),
      catalog: create(CatalogSettingsSchema, {
        moviesSource: MoviesSource.YTS,
      }),
      download: create(DownloadSettingsSchema, { folderId: 42n }),
    });

    const out = applyChillSettingsPatch(settings, {
      sortBy: SortBy.SIZE,
    });

    expect(out.search?.sortBy).toBe(SortBy.SIZE);
    expect(out.catalog?.moviesSource).toBe(MoviesSource.YTS);
    expect(out.download?.folderId).toBe(42n);
  });

  it("does not synthesize missing catalog or download domains", () => {
    const settings = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        sortBy: SortBy.SEEDERS,
      }),
    });

    const out = applyChillSettingsPatch(settings, {
      sortBy: SortBy.SIZE,
    });

    expect(out.catalog).toBeUndefined();
    expect(out.download).toBeUndefined();
    expect(out.search?.sortBy).toBe(SortBy.SIZE);
  });
});

describe("resetChillSettings", () => {
  it.each([true, false])("preserves search redesign %s across reset", (searchRedesign) => {
    const settings = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        sortBy: SortBy.SIZE,
        searchRedesign,
      }),
    });

    const out = resetChillSettings(settings);

    expect(out.search?.sortBy).toBe(SortBy.SEEDERS);
    expect(out.search?.searchRedesign).toBe(searchRedesign);
  });

  it("leaves absent search redesign absent across reset", () => {
    const settings = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        sortBy: SortBy.SIZE,
      }),
    });

    const out = resetChillSettings(settings);

    expect(out.search?.searchRedesign).toBeUndefined();
    expect(
      out.search !== undefined && isFieldSet(out.search, SearchSettingsSchema.field.searchRedesign),
    ).toBe(false);
  });

  it("resets search settings and preserves unrelated domains", () => {
    const settings = create(UserSettingsSchema, {
      search: create(SearchSettingsSchema, {
        sortBy: SortBy.SIZE,
        disabledIndexerIds: ["off"],
      }),
      catalog: create(CatalogSettingsSchema, {
        moviesSource: MoviesSource.YTS,
      }),
      download: create(DownloadSettingsSchema, { folderId: 42n }),
    });

    const out = resetChillSettings(settings);

    expect(out.search?.sortBy).toBe(SortBy.SEEDERS);
    expect(out.search?.disabledIndexerIds).toEqual(["off"]);
    expect(out.catalog?.moviesSource).toBe(MoviesSource.YTS);
    expect(out.download?.folderId).toBe(42n);
  });
});
