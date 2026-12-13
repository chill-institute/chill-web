import { useMemo, useState } from "react";

import {
  applyChillSettingsPatch,
  SortBy,
  SortDirection,
  toChillSettings,
  type ChillSettings,
} from "@/lib/types";
import { useSaveSettings, type useSettingsQuery, whenRememberingFilters } from "@/queries/settings";

export type FilterState = {
  resolution: ChillSettings["resolutionFilters"];
  codec: ChillSettings["codecFilters"];
  other: ChillSettings["otherFilters"];
  sortBy: ChillSettings["sortBy"];
  sortDirection: ChillSettings["sortDirection"];
};

type LocalSortPatch = Pick<FilterState, "sortBy" | "sortDirection">;
type DirtyQuickFilters = {
  searchKey: string;
  resolution?: FilterState["resolution"];
  codec?: FilterState["codec"];
  sort?: LocalSortPatch;
};

const initialState: FilterState = {
  resolution: [],
  codec: [],
  other: [],
  sortBy: SortBy.SEEDERS,
  sortDirection: SortDirection.DESC,
};

// Results sort only by these fields, in either direction. A saved title or source
// sort falls back to the default.
const quickSortFields = new Set<ChillSettings["sortBy"]>([
  SortBy.SEEDERS,
  SortBy.SIZE,
  SortBy.UPLOADED_AT,
]);

function normalizeSort(sortBy: FilterState["sortBy"], sortDirection: FilterState["sortDirection"]) {
  if (!quickSortFields.has(sortBy)) {
    return { sortBy: initialState.sortBy, sortDirection: initialState.sortDirection };
  }
  return { sortBy, sortDirection };
}

export function filterStateForSearch(
  settingsData: ChillSettings | undefined,
  searchKey: string,
  local: DirtyQuickFilters | null,
): FilterState {
  const current = local?.searchKey === searchKey ? local : null;
  const sort = current?.sort ?? settingsData ?? initialState;
  return {
    resolution: current?.resolution ?? settingsData?.resolutionFilters ?? initialState.resolution,
    codec: current?.codec ?? settingsData?.codecFilters ?? initialState.codec,
    other: initialState.other,
    ...normalizeSort(sort.sortBy, sort.sortDirection),
  };
}

export function useSearchFilters(query: ReturnType<typeof useSettingsQuery>, searchKey: string) {
  const settings = useMemo(
    () => (query.data ? toChillSettings(query.data) : undefined),
    [query.data],
  );
  const save = useSaveSettings();
  const loading = query.isPending || query.isPlaceholderData;
  const [local, setLocal] = useState<
    (DirtyQuickFilters & { saved?: ChillSettings; pending: boolean }) | null
  >(null);
  if (
    local &&
    (local.searchKey !== searchKey ||
      (local.saved && local.saved !== settings) ||
      (local.pending && !loading && settings?.rememberQuickFilters))
  )
    setLocal(null);
  const filters = filterStateForSearch(settings, searchKey, local);
  function change(
    patch: Omit<DirtyQuickFilters, "searchKey">,
    update: (current: ChillSettings) => Partial<ChillSettings>,
  ) {
    setLocal((previous) => ({
      ...previous,
      searchKey,
      pending: loading,
      saved: !loading && settings?.rememberQuickFilters ? settings : undefined,
      ...patch,
    }));
    whenRememberingFilters(query, () =>
      save.mutate((current) => applyChillSettingsPatch(current, update(toChillSettings(current)))),
    );
  }
  return {
    filters,
    settings,
    save,
    setResolution: (update: (values: FilterState["resolution"]) => FilterState["resolution"]) =>
      change({ resolution: update(filters.resolution) }, (current) => ({
        resolutionFilters: update(current.resolutionFilters),
      })),
    setCodec: (update: (values: FilterState["codec"]) => FilterState["codec"]) =>
      change({ codec: update(filters.codec) }, (current) => ({
        codecFilters: update(current.codecFilters),
      })),
    setSort: (sort: LocalSortPatch) => change({ sort }, () => sort),
    clearFilters: () =>
      change({ resolution: [], codec: [] }, () => ({ resolutionFilters: [], codecFilters: [] })),
  };
}
