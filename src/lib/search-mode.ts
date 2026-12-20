type SearchRedesignSource = {
  search?: { searchRedesign?: boolean | undefined } | undefined;
};

export type SearchMode = "classic" | "redesign";

export function isSearchRedesignEnabled(settings: SearchRedesignSource | undefined): boolean {
  return settings?.search?.searchRedesign === true;
}

export function selectSearchMode(settings: SearchRedesignSource | undefined): SearchMode {
  return isSearchRedesignEnabled(settings) ? "redesign" : "classic";
}
