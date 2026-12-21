import { IndexerStatus } from "@chill-institute/contracts/chill/v4/api_pb";

import type { UserIndexer } from "@/lib/types";

export const trackerCategories = ["Movies", "TV", "Anime", "Music", "Books"] as const;

export type TrackerLiveStatus =
  | "pending"
  | "searching"
  | "succeeded"
  | "empty"
  | "late"
  | "error"
  | "canceled"
  | "skipped";

export type TrackerOutcome = {
  id: string;
  failed: boolean;
  count: number;
  elapsedMs?: number;
  pending?: boolean;
  late?: boolean;
  status?: TrackerLiveStatus;
};

export type TrackerHealth = {
  label: string;
  title: string;
  dotClassName: string;
  textClassName: string;
};

export function trackerCoverage({ id, tags }: UserIndexer): string {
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

export function trackerHealth(indexer: UserIndexer): TrackerHealth | null {
  if (indexer.status === IndexerStatus.DEGRADED) {
    return {
      label: "Degraded",
      title: "Degraded: may miss results",
      dotClassName: "bg-warn-text",
      textClassName: "text-warn-text",
    };
  }
  if (indexer.status === IndexerStatus.DOWN) {
    return {
      label: "Down",
      title: "Down",
      dotClassName: "bg-error-text",
      textClassName: "text-error-text",
    };
  }
  return null;
}

function resultLabel(count: number) {
  return `${count} ${count === 1 ? "result" : "results"}`;
}

export function trackerOutcome({ count, failed }: TrackerOutcome): string {
  if (!count) return failed ? "Unavailable" : "No matches";
  const matches = resultLabel(count);
  return failed ? `${matches} · incomplete` : matches;
}

function formatElapsed(elapsedMs: number) {
  if (elapsedMs < 1000) return `${elapsedMs}ms`;
  return `${(elapsedMs / 1000).toFixed(1)}s`;
}

function withElapsed(label: string, elapsedMs: number | undefined) {
  return elapsedMs ? `${label} · ${formatElapsed(elapsedMs)}` : label;
}

export function trackerLiveStatus(outcome: TrackerOutcome): string {
  switch (outcome.status) {
    case "pending":
      return "queued";
    case "searching":
      return "searching";
    case "late":
      return "late";
    case "canceled":
      return "canceled";
    case "skipped":
      return "skipped";
    case "empty":
      return withElapsed("done · no matches", outcome.elapsedMs);
    case "succeeded":
      return outcome.count
        ? withElapsed(`done · ${resultLabel(outcome.count)}`, outcome.elapsedMs)
        : withElapsed("done · no matches", outcome.elapsedMs);
    case "error":
      return outcome.count ? `error · ${resultLabel(outcome.count)}` : "error";
    case undefined:
      break;
  }
  if (outcome.pending) return outcome.late ? "late" : "searching";
  if (outcome.failed) {
    return outcome.count ? `error · ${resultLabel(outcome.count)}` : "error";
  }
  const base = outcome.count ? `done · ${resultLabel(outcome.count)}` : "done · no matches";
  return withElapsed(base, outcome.elapsedMs);
}

export function trackerIdKey(id: string) {
  return id.toLowerCase();
}

export function nextDisabledIndexerIds(
  disabledIndexerIds: readonly string[],
  ids: readonly string[],
  checked: boolean,
): string[] {
  const next = new Map(disabledIndexerIds.map((id) => [trackerIdKey(id), id]));
  for (const id of ids) {
    if (checked) next.delete(trackerIdKey(id));
    else if (!next.has(trackerIdKey(id))) next.set(trackerIdKey(id), id);
  }
  return [...next.values()];
}

export function trackerMonogram({ id, name }: Pick<UserIndexer, "id" | "name">) {
  if (id === "torrents-csv") return "CSV";
  return name.slice(0, 1).toUpperCase();
}
