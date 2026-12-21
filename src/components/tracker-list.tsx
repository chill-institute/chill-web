import { useState } from "react";

import { CheckboxField } from "@/ui/components/checkbox-field";
import { Checkbox } from "@/ui/components/ui/checkbox";
import {
  nextDisabledIndexerIds,
  trackerCategories,
  trackerCoverage,
  trackerHealth,
  trackerIdKey,
  trackerLiveStatus,
  trackerMonogram,
  trackerOutcome,
  type TrackerOutcome,
} from "@/lib/trackers";
import type { UserIndexer } from "@/lib/types";

function TrackerLogo({
  id,
  name,
  logoUrl,
  invertInDark,
}: {
  id: string;
  name: string;
  logoUrl: string;
  invertInDark: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const monogram = trackerMonogram({ id, name });
  return (
    <span
      aria-hidden="true"
      className={`border-border-soft bg-surface-2 grid size-5 shrink-0 place-items-center rounded border ${
        monogram.length > 1 ? "text-2xs" : "text-xs"
      }`}
    >
      {logoUrl && !failed ? (
        <img
          src={logoUrl}
          alt=""
          className={`size-3.5 object-contain ${invertInDark ? "dark:invert" : ""}`}
          onError={() => setFailed(true)}
        />
      ) : (
        monogram
      )}
    </span>
  );
}

type TrackerListProps = {
  indexers: readonly UserIndexer[];
  disabledIndexerIds: readonly string[];
  onChange: (disabledIndexerIds: string[]) => void;
  disabled?: boolean;
  lastSearch?: readonly TrackerOutcome[];
  liveTrackers?: readonly TrackerOutcome[];
  showSummary?: boolean;
};

function TrackerList({
  indexers,
  disabledIndexerIds,
  onChange,
  disabled = false,
  lastSearch,
  liveTrackers,
  showSummary = true,
}: TrackerListProps) {
  const off = new Set(disabledIndexerIds.map(trackerIdKey));
  const selected = indexers.filter(({ id }) => !off.has(trackerIdKey(id))).length;
  const live = liveTrackers !== undefined;
  const statusLabel = live ? "live" : "last search";
  const statusColumnClassName = live ? "w-28" : "w-20";

  function change(ids: string[], checked: boolean) {
    onChange(nextDisabledIndexerIds(disabledIndexerIds, ids, checked));
  }

  if (!indexers.length) {
    return <p className="text-fg-3 px-5 py-4 text-sm sm:px-6">No trackers available.</p>;
  }

  return (
    <div data-slot="tracker-list">
      <div className="border-border-soft text-fg-3 flex h-10 items-center gap-3 border-b px-5 text-xs sm:px-6">
        <Checkbox
          size="sm"
          aria-label="All trackers"
          checked={selected === indexers.length}
          indeterminate={selected > 0 && selected < indexers.length}
          disabled={disabled}
          onCheckedChange={() =>
            change(
              indexers.map(({ id }) => id),
              selected !== indexers.length,
            )
          }
        />
        <span className="flex-1">Source</span>
        <span className="hidden shrink-0 grid-cols-[repeat(5,2.5rem)] gap-2 text-center sm:grid">
          {trackerCategories.map((category) => (
            <span key={category}>{category}</span>
          ))}
        </span>
        <span className={`${statusColumnClassName} shrink-0 text-right`}>{statusLabel}</span>
      </div>
      {indexers.map((indexer) => {
        const { id, name, logoUrl } = indexer;
        const idKey = trackerIdKey(id);
        const liveStatus = liveTrackers?.find((item) => trackerIdKey(item.id) === idKey);
        const status = lastSearch?.find((item) => trackerIdKey(item.id) === idKey);
        const healthState = trackerHealth(indexer);
        const detail = trackerCoverage(indexer);
        const statusId = `tracker-${id}-status`;
        const statusText = off.has(idKey)
          ? "—"
          : live
            ? liveStatus
              ? trackerLiveStatus(liveStatus)
              : "—"
            : status
              ? trackerOutcome(status)
              : "—";
        const hasStatus = !off.has(idKey) && statusText !== "—";
        return (
          <CheckboxField
            key={id}
            id={`tracker-${id}`}
            size="sm"
            disabled={disabled}
            checked={!off.has(idKey)}
            aria-label={name}
            aria-describedby={hasStatus ? statusId : undefined}
            onCheckedChange={(checked) => change([id], checked)}
            fieldClassName="border-border-faint min-h-12 gap-3 border-b px-5 py-2 last:border-b-0 sm:px-6"
            labelClassName="min-w-0 flex-1"
          >
            <span className="flex min-w-0 flex-1 items-center justify-between gap-3 font-normal leading-tight">
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <TrackerLogo
                  key={logoUrl}
                  id={id}
                  name={name}
                  logoUrl={logoUrl}
                  invertInDark={id === "thepiratebay"}
                />
                <span className="min-w-0">
                  <span className="inline-flex items-center gap-2">
                    {name}
                    {healthState ? (
                      <>
                        <span
                          aria-hidden="true"
                          title={healthState.title}
                          className={`size-1.5 shrink-0 translate-y-px rounded-full ${healthState.dotClassName}`}
                        />
                        <span className={`text-2xs ${healthState.textClassName}`}>
                          {healthState.label.toLowerCase()}
                        </span>
                      </>
                    ) : null}
                  </span>
                  {detail ? (
                    <span className="text-fg-3 block text-xs sm:sr-only">{detail}</span>
                  ) : null}
                </span>
              </span>
              <span className="hidden shrink-0 grid-cols-[repeat(5,2.5rem)] gap-2 sm:grid">
                {trackerCategories.map((category) => (
                  <span key={category} className="flex justify-center">
                    <span
                      aria-hidden="true"
                      className={`bg-fg-1 size-1.5 rounded-full ${detail.includes(category) ? "" : "opacity-15"}`}
                    />
                  </span>
                ))}
              </span>
              <span
                id={statusId}
                className={`text-fg-3 ${statusColumnClassName} shrink-0 text-right text-xs`}
              >
                {statusText}
              </span>
            </span>
          </CheckboxField>
        );
      })}
      {showSummary ? (
        <p className="text-fg-3 px-5 pt-3 pb-3 text-sm sm:px-6" role="status">
          {selected
            ? `${selected} of ${indexers.length} on`
            : "All trackers are off. Turn one on to search."}
        </p>
      ) : null}
    </div>
  );
}

export { TrackerList };
