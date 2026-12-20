import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vite-plus/test";
import {
  SearchSettingsSchema,
  UserSettingsSchema,
  type UserSettings,
} from "@chill-institute/contracts/chill/v4/api_pb";

import { isSearchRedesignEnabled, selectSearchMode } from "./search-mode";

function settingsWithSearch(search: { searchRedesign?: boolean }): UserSettings {
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, search),
  });
}

describe("search mode selection", () => {
  it.each([
    undefined,
    create(UserSettingsSchema, {}),
    create(UserSettingsSchema, { search: create(SearchSettingsSchema, {}) }),
  ])("selects classic when search redesign is absent", (settings) => {
    expect(isSearchRedesignEnabled(settings)).toBe(false);
    expect(selectSearchMode(settings)).toBe("classic");
  });

  it("selects classic when search redesign is explicitly false", () => {
    const settings = settingsWithSearch({ searchRedesign: false });

    expect(isSearchRedesignEnabled(settings)).toBe(false);
    expect(selectSearchMode(settings)).toBe("classic");
  });

  it("selects redesign only when search redesign is explicitly true", () => {
    const settings = settingsWithSearch({ searchRedesign: true });

    expect(isSearchRedesignEnabled(settings)).toBe(true);
    expect(selectSearchMode(settings)).toBe("redesign");
  });
});
