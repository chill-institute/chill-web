import { useLastSearchTrackers } from "@/queries/search";
import { TrackerList } from "@/components/tracker-list";
import type { ChillSettings, UserIndexer } from "@/lib/types";

import type { PersistPatch } from "./types";

function IndexersSection({
  effective,
  indexers,
  persistPatch,
  disabled,
  showSummary = true,
}: {
  disabled: boolean;
  effective: ChillSettings;
  indexers: UserIndexer[];
  persistPatch: PersistPatch;
  showSummary?: boolean;
}) {
  const lastSearch = useLastSearchTrackers();
  return (
    <TrackerList
      indexers={indexers}
      disabledIndexerIds={effective.disabledIndexerIds}
      onChange={(disabledIndexerIds) => persistPatch({ disabledIndexerIds })}
      disabled={disabled}
      lastSearch={lastSearch}
      showSummary={showSummary}
    />
  );
}

export { IndexersSection };
