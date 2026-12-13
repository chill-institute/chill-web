import { useState } from "react";

import type { ChillSettings } from "@/lib/types";
import { SortBy, SortDirection } from "@/lib/types";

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

export function useSearchFilters(settingsData: ChillSettings | undefined, searchKey = "") {
  const [local, setLocal] = useState<(DirtyQuickFilters & { saved?: ChillSettings }) | null>(null);
  if (local && (local.searchKey !== searchKey || (local.saved && local.saved !== settingsData)))
    setLocal(null);
  const filters = filterStateForSearch(settingsData, searchKey, local);
  function change(patch: Omit<DirtyQuickFilters, "searchKey">) {
    setLocal((previous) => ({
      ...previous,
      searchKey,
      saved: settingsData?.rememberQuickFilters ? settingsData : undefined,
      ...patch,
    }));
  }
  return {
    filters,
    setResolution: (resolution: FilterState["resolution"]) => change({ resolution }),
    setCodec: (codec: FilterState["codec"]) => change({ codec }),
    setSort: (sort: LocalSortPatch) => change({ sort }),
  };
}
