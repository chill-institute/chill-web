import { useState } from "react";
import { IndexerStatus } from "@chill-institute/contracts/chill/v4/api_pb";

import { useLastSearchTrackers } from "@/queries/search";
import { CheckboxField } from "@/ui/components/checkbox-field";
import { Checkbox } from "@/ui/components/ui/checkbox";
import type { ChillSettings, UserIndexer } from "@/lib/types";

import type { PersistPatch } from "./types";

const categories = ["Movies", "TV", "Anime", "Music", "Books"] as const;

function coverage({ id, tags }: UserIndexer) {
  if (id === "nyaasi") return "Anime";
  return [
    (tags.includes("movies") || tags.includes("movie-search")) && "Movies",
    (tags.includes("tv") || tags.includes("tv-search")) && "TV",
    (tags.includes("audio") || tags.includes("music-search")) && "Music",
    tags.includes("books") && "Books",
  ]
    .filter(Boolean)
    .join(" · ");
}

function outcome({ count, failed }: { count: number; failed: boolean }) {
  if (!count) return failed ? "Unavailable" : "No matches";
  const matches = `${count} ${count === 1 ? "result" : "results"}`;
  return failed ? `${matches} · incomplete` : matches;
}

function health(indexer: UserIndexer) {
  if (indexer.status === IndexerStatus.DEGRADED) {
    return { label: "Degraded", title: "Degraded: may miss results", className: "bg-warn-text" };
  }
  if (indexer.status === IndexerStatus.DOWN) {
    return { label: "Down", title: "Down", className: "bg-error-text" };
  }
  return null;
}

function TrackerLogo({
  name,
  logoUrl,
  invertInDark,
}: {
  name: string;
  logoUrl: string;
  invertInDark: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      aria-hidden="true"
      className="border-border-soft bg-surface-2 grid size-5 shrink-0 place-items-center rounded border text-xs"
    >
      {logoUrl && !failed ? (
        <img
          src={logoUrl}
          alt=""
          className={`size-3.5 object-contain ${invertInDark ? "dark:invert" : ""}`}
          onError={() => setFailed(true)}
        />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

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
  const off = new Set(effective.disabledIndexerIds);
  const selected = indexers.filter(({ id }) => !off.has(id)).length;
  function change(ids: string[], checked: boolean) {
    const next = new Set(off);
    for (const id of ids) {
      if (checked) next.delete(id);
      else next.add(id);
    }
    persistPatch({ disabledIndexerIds: [...next] });
  }

  if (!indexers.length) {
    return <p className="text-fg-3 px-5 py-4 text-sm sm:px-6">No trackers available.</p>;
  }

  return (
    <div>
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
          {categories.map((category) => (
            <span key={category}>{category}</span>
          ))}
        </span>
        <span className="w-20 shrink-0 text-right">Last search</span>
      </div>
      {indexers.map((indexer) => {
        const { id, name, logoUrl } = indexer;
        const status = lastSearch?.find((item) => item.id === id);
        const healthState = health(indexer);
        const detail = coverage(indexer);
        const descriptionId = `tracker-${id}-status`;
        return (
          <CheckboxField
            key={id}
            id={`tracker-${id}`}
            size="sm"
            disabled={disabled}
            checked={!off.has(id)}
            aria-label={name}
            aria-describedby={status ? descriptionId : undefined}
            onCheckedChange={(checked) => change([id], checked)}
            fieldClassName="border-border-faint min-h-12 gap-3 border-b px-5 py-2 last:border-b-0 sm:px-6"
            labelClassName="min-w-0 flex-1"
          >
            <span className="flex min-w-0 flex-1 items-center justify-between gap-3 font-normal leading-tight">
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <TrackerLogo
                  key={logoUrl}
                  name={name}
                  logoUrl={logoUrl}
                  invertInDark={id === "thepiratebay" || id === "knaben"}
                />
                <span className="min-w-0">
                  <span className="inline-flex items-center gap-2">
                    {name}
                    {healthState ? (
                      <span
                        role="img"
                        aria-label={healthState.label}
                        title={healthState.title}
                        className={`size-1.5 shrink-0 translate-y-px rounded-full ${healthState.className}`}
                      />
                    ) : null}
                  </span>
                  {detail ? (
                    <span className="text-fg-3 block text-xs sm:sr-only">{detail}</span>
                  ) : null}
                </span>
              </span>
              <span className="hidden shrink-0 grid-cols-[repeat(5,2.5rem)] gap-2 sm:grid">
                {categories.map((category) => (
                  <span key={category} className="flex justify-center">
                    <span
                      aria-hidden="true"
                      className={`bg-fg-1 size-1.5 rounded-full ${detail.includes(category) ? "" : "opacity-15"}`}
                    />
                  </span>
                ))}
              </span>
              <span id={descriptionId} className="text-fg-3 w-20 shrink-0 text-right text-xs">
                {!lastSearch || off.has(id) || !status ? "—" : outcome(status)}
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

export { IndexersSection };
