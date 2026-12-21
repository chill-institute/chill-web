import { useContext } from "react";
import { LiveTrackers, useLastSearchTrackers } from "@/queries/search";
import { TrackerList } from "@/components/tracker-list";
import type { ChillSettings, UserIndexer } from "@/lib/types";

import type { PersistPatch } from "./types";

function IndexersSection({
  effective,
  indexers,
  persistPatch,
  disabled,
}: {
  disabled: boolean;
  effective: ChillSettings;
  indexers: UserIndexer[];
  persistPatch: PersistPatch;
}) {
  const lastSearch = useLastSearchTrackers();
  const liveTrackers = useContext(LiveTrackers);
  return (
    <TrackerList
      indexers={indexers}
      disabledIndexerIds={effective.disabledIndexerIds}
      onChange={(disabledIndexerIds) => persistPatch({ disabledIndexerIds })}
      disabled={disabled}
      lastSearch={lastSearch}
      liveTrackers={liveTrackers}
    />
  );
}

export { IndexersSection };
