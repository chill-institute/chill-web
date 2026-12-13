import type { SearchResult } from "./types";

type Identity = {
  title: string;
  year: number;
  season: number;
  episode: number;
  episodeEnd: number;
  part: number;
};

export type SearchResultGroup = Identity & {
  key: string;
  // Kept in input order, so the first release is the best one under the active sort.
  releases: SearchResult[];
};

// Uploader tags such as "www.example.org - " lead some release names.
const SITE_PREFIX = /^\s*(?:\[[^\]]*\]\s*)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\s*[-–:]\s+/i;
const ARTICLES = new Set(["the", "a", "an"]);

const SEASON_RANGE = /\b(?:s|season[ ._-]*)\d{1,2}\s*[-–+&]\s*(?:s|season[ ._-]*)?\d{1,2}\b/i;
const EPISODE_SET = /(?:s\d{1,2})?e\d{1,3}(?:[ ._+&,-]*(?:s\d{1,2})?e\d{1,3}|[+&,]\s*\d{1,3}\b)/i;
const CHAPTER = /\bcap[ ._-]*\d{2,4}\b/i;

function identity(result: SearchResult): Identity | undefined {
  const info = result.releaseInfo;
  if (!info) return undefined;
  if (SEASON_RANGE.test(result.title) || (!info.episode && CHAPTER.test(result.title)))
    return undefined;
  if (!info.episodeEnd && EPISODE_SET.test(result.title)) return undefined;
  const { year = 0, season = 0 } = info;
  return {
    title: info.title.replace(SITE_PREFIX, "").trim(),
    year,
    season,
    episode: info.episode ?? 0,
    episodeEnd: info.episodeEnd ?? 0,
    part: info.part ?? 0,
  };
}

function normalizeTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !ARTICLES.has(word))
    .join(" ");
}

// A parsed title alone is too weak to merge on; a missing year or episode
// would fold a film into a same-named episode. Unidentified results stay single.
function groupKey(id: Identity | undefined): string | undefined {
  if (!id) return undefined;
  const title = normalizeTitle(id.title);
  if (!title || (id.year === 0 && id.season === 0 && id.episode === 0)) return undefined;
  return [title, id.year, id.season, id.episode, id.episodeEnd, id.part].join("|");
}

export function groupSearchResults(results: readonly SearchResult[]): SearchResultGroup[] {
  const groups: SearchResultGroup[] = [];
  const byKey = new Map<string, SearchResultGroup>();

  const imdbByTitle = new Map<string, string | null>();
  const candidates = results.map((result) => {
    const id = identity(result);
    const base = groupKey(id);
    const imdbId = result.imdbId?.trim().toLowerCase();
    if (base && imdbId) {
      const known = imdbByTitle.get(base);
      imdbByTitle.set(base, known === undefined || known === imdbId ? imdbId : null);
    }
    return { result, id, base, imdbId };
  });

  candidates.forEach(({ result, id, base, imdbId }, index) => {
    const key = base && imdbByTitle.get(base) === null ? `${base}|${imdbId ?? ""}` : base;
    const existing = key ? byKey.get(key) : undefined;
    if (existing) {
      existing.releases.push(result);
      return;
    }
    const group: SearchResultGroup = {
      title: result.title,
      year: 0,
      season: 0,
      episode: 0,
      episodeEnd: 0,
      part: 0,
      ...id,
      key: key ?? `single:${index}`,
      releases: [result],
    };
    if (key) byKey.set(key, group);
    groups.push(group);
  });

  // Groups lead and single releases follow; each part keeps the active sort order.
  return [
    ...groups.filter((group) => group.releases.length > 1),
    ...groups.filter((group) => group.releases.length === 1),
  ];
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function groupIdentityLabel(group: SearchResultGroup): string {
  const parts: string[] = [];
  if (group.season > 0 || group.episode > 0) {
    let label = group.season > 0 ? `S${pad(group.season)}` : "";
    if (group.episode > 0) label += `E${pad(group.episode)}`;
    if (group.episodeEnd > group.episode) label += `-E${pad(group.episodeEnd)}`;
    parts.push(label);
  }
  if (group.year > 0) parts.push(String(group.year));
  return parts.join(" · ");
}
