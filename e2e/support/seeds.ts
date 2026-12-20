import { create, toBinary, toJson, toJsonString, type MessageInitShape } from "@bufbuild/protobuf";
import { base64Encode } from "@bufbuild/protobuf/wire";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import {
  BingeItemSchema,
  BingeItemsUnresolvedSchema,
  BingeMediaType,
  BingeSchema,
  BingeSummarySchema,
  CreateBingeResponseSchema,
  DeleteBingeResponseSchema,
  GetBingeResponseSchema,
  ListBingesResponseSchema,
  SearchBingeTitlesResponseSchema,
  SetBingeCuratorNameResponseSchema,
  UpdateBingeResponseSchema,
  type Binge,
  type BingeSummary,
  type UserIndexer,
  type SearchResult,
  type Movie,
  type TVShow,
  type TVShowDetail,
  type TVShowDownload,
  type TVShowEpisode,
  type TVShowSeason,
  type UserFile,
  GetDownloadFolderResponseSchema,
  GetFolderResponseSchema,
  GetMoviesResponseSchema,
  GetTVShowDetailResponseSchema,
  GetTVShowSeasonDownloadsResponseSchema,
  GetTVShowSeasonResponseSchema,
  GetTVShowsResponseSchema,
  MovieSchema,
  ReleaseInfoSchema,
  SearchResponseSchema,
  SearchResultSchema,
  SearchResultDisplayBehavior,
  SearchResultTitleBehavior,
  SearchSettingsSchema,
  SortBy,
  SortDirection,
  DownloadSettingsSchema,
  MoviesSource,
  CatalogSettingsSchema,
  TVShowsSource,
  TVShowStatus,
  TVShowDetailSchema,
  TVShowDownloadSchema,
  TVShowEpisodeSchema,
  TVShowSchema,
  TVShowSeasonSchema,
  UserFileSchema,
  UserGetIndexersResponseSchema,
  UserIndexerSchema,
  UserSettingsSchema,
} from "@chill-institute/contracts/chill/v4/api_pb";

type ConfigInit = MessageInitShape<typeof UserSettingsSchema> & {
  codecFilters?: MessageInitShape<typeof SearchSettingsSchema>["codecFilters"];
  disabledIndexerIds?: string[];
  filterNastyResults?: boolean;
  filterResultsWithNoSeeders?: boolean;
  moviesSource?: MoviesSource;
  otherFilters?: MessageInitShape<typeof SearchSettingsSchema>["otherFilters"];
  rememberQuickFilters?: boolean;
  resolutionFilters?: MessageInitShape<typeof SearchSettingsSchema>["resolutionFilters"];
  searchRedesign?: boolean;
  searchResultDisplayBehavior?: SearchResultDisplayBehavior;
  searchResultTitleBehavior?: SearchResultTitleBehavior;
  sortBy?: SortBy;
  sortDirection?: SortDirection;
  tvShowsSource?: TVShowsSource;
};
type IndexerInit = MessageInitShape<typeof UserIndexerSchema>;
type ResultInit = MessageInitShape<typeof SearchResultSchema>;
type MovieInit = MessageInitShape<typeof MovieSchema>;
type TVShowInit = MessageInitShape<typeof TVShowSchema>;
type TVShowDetailInit = MessageInitShape<typeof TVShowDetailSchema>;
type TVShowSeasonInit = MessageInitShape<typeof TVShowSeasonSchema>;
type TVShowEpisodeInit = MessageInitShape<typeof TVShowEpisodeSchema>;
type TVShowDownloadInit = MessageInitShape<typeof TVShowDownloadSchema>;
type UserFileInit = MessageInitShape<typeof UserFileSchema>;

function moviesSourcePath(source: MoviesSource): string {
  switch (source) {
    case MoviesSource.IMDB_TOP_250:
      return "imdb/top-250";
    case MoviesSource.YTS:
      return "yts";
    case MoviesSource.ROTTEN_TOMATOES:
      return "rotten-tomatoes";
    case MoviesSource.TRAKT:
      return "trakt";
    case MoviesSource.UNSPECIFIED:
    case MoviesSource.IMDB_MOVIEMETER:
    default:
      return "imdb/moviemeter";
  }
}

function moviesRSSFeedURL(source: MoviesSource, authToken = "test-token"): string {
  return `https://api.chill.institute/rss/movies/${moviesSourcePath(source)}?auth_token=${encodeURIComponent(authToken)}`;
}

function buildUserSettings(init?: ConfigInit) {
  const {
    codecFilters,
    disabledIndexerIds,
    filterNastyResults,
    filterResultsWithNoSeeders,
    moviesSource,
    otherFilters,
    rememberQuickFilters,
    resolutionFilters,
    searchRedesign,
    searchResultDisplayBehavior,
    searchResultTitleBehavior,
    sortBy,
    sortDirection,
    tvShowsSource,
    search,
    catalog,
    download,
  } = init ?? {};
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, {
      codecFilters: codecFilters ?? search?.codecFilters ?? [],
      disabledIndexerIds: disabledIndexerIds ?? search?.disabledIndexerIds ?? [],
      filterNastyResults: filterNastyResults ?? search?.filterNastyResults ?? true,
      filterResultsWithNoSeeders:
        filterResultsWithNoSeeders ?? search?.filterResultsWithNoSeeders ?? false,
      otherFilters: otherFilters ?? search?.otherFilters ?? [],
      rememberQuickFilters: rememberQuickFilters ?? search?.rememberQuickFilters ?? false,
      resolutionFilters: resolutionFilters ?? search?.resolutionFilters ?? [],
      searchRedesign: searchRedesign ?? search?.searchRedesign,
      searchResultDisplayBehavior:
        searchResultDisplayBehavior ??
        search?.searchResultDisplayBehavior ??
        SearchResultDisplayBehavior.FASTEST,
      searchResultTitleBehavior:
        searchResultTitleBehavior ??
        search?.searchResultTitleBehavior ??
        SearchResultTitleBehavior.TEXT,
      sortBy: sortBy ?? search?.sortBy ?? SortBy.SEEDERS,
      sortDirection: sortDirection ?? search?.sortDirection ?? SortDirection.DESC,
    }),
    catalog: create(CatalogSettingsSchema, {
      sort: catalog?.sort,
      moviesSource: moviesSource ?? catalog?.moviesSource ?? MoviesSource.IMDB_MOVIEMETER,
      tvShowsSource:
        tvShowsSource ?? catalog?.tvShowsSource ?? TVShowsSource.TV_SHOWS_SOURCE_NETFLIX,
    }),
    download: create(DownloadSettingsSchema, download),
  });
}

export function userSettings(init?: ConfigInit) {
  return toJson(UserSettingsSchema, buildUserSettings(init));
}

export function cachedUserSettings(init?: ConfigInit) {
  return toJsonString(UserSettingsSchema, buildUserSettings(init), {
    alwaysEmitImplicit: true,
    enumAsInteger: true,
  });
}

export function indexer(init?: IndexerInit) {
  return create(UserIndexerSchema, {
    id: "yts",
    name: "YTS",
    enabled: true,
    ...init,
  });
}

export function indexersResponse(indexers: UserIndexer[]) {
  return toJson(UserGetIndexersResponseSchema, create(UserGetIndexersResponseSchema, { indexers }));
}

function deriveReleaseInfo(rawTitle: string) {
  const t = rawTitle.toLowerCase();
  const resolution =
    t.match(/\b(2160p|1080p|720p|480p)\b/)?.[1] ?? (t.includes("4k") ? "2160p" : "");
  const codec = /\b(x265|h\.?265|hevc)\b/.test(t)
    ? "x265"
    : /\b(x264|h\.?264|avc)\b/.test(t)
      ? "x264"
      : "";
  const hdr = t.match(/\b(hdr10\+?|hdr|dv|dolby vision)\b/)?.[1] ?? "";
  const cleaned = rawTitle.replace(/\.(mkv|mp4|avi|mov|webm)$/i, "");
  const groupMatch = cleaned.match(/-(\w[\w.]{2,})$/);
  const groupBoundary = groupMatch?.index ?? cleaned.length;
  const yearMatches = [...cleaned.matchAll(/\b(19\d{2}|20\d{2})\b/g)].filter(
    (m) => typeof m.index === "number" && m.index < groupBoundary,
  );
  const lastYear = yearMatches.at(-1);
  const yearStr = lastYear?.[1];
  const year = yearStr ? Number.parseInt(yearStr, 10) : undefined;
  let title = "";
  if (lastYear && typeof lastYear.index === "number" && lastYear.index > 0) {
    title = cleaned.slice(0, lastYear.index).replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
  }
  return create(ReleaseInfoSchema, { title, year, resolution, codec, hdr });
}

export function searchResult(init?: ResultInit) {
  const title = init?.title ?? "Ubuntu 24.04 LTS x264";
  return create(SearchResultSchema, {
    id: "result-1",
    title,
    indexer: "yts",
    link: "magnet:?xt=urn:btih:abc123",
    seeders: 42n,
    peers: 10n,
    size: 1073741824n,
    source: "YTS",
    uploadedAt: "2025-01-15T12:00:00Z",
    releaseInfo: deriveReleaseInfo(title),
    ...init,
  });
}

export function searchResponse(query: string, results: SearchResult[]) {
  return toJson(SearchResponseSchema, create(SearchResponseSchema, { query, results }));
}

export function movie(init?: MovieInit) {
  return create(MovieSchema, {
    id: "movie-1",
    title: "Aurora Protocol",
    year: 2010,
    rating: 8.8,
    posterUrl: "/test/poster.svg",
    externalUrl: "https://imdb.com/title/tt9000001",
    link: "magnet:?xt=urn:btih:movie123",
    seeders: 500n,
    source: MoviesSource.IMDB_MOVIEMETER,
    ...init,
  });
}

export function moviesResponse(movies: Movie[]) {
  return moviesResponseForSource(MoviesSource.IMDB_MOVIEMETER, movies);
}

export function moviesResponseForSource(source: MoviesSource, movies: Movie[]) {
  return toJson(
    GetMoviesResponseSchema,
    create(GetMoviesResponseSchema, {
      source,
      rssFeedUrl: moviesRSSFeedURL(source),
      movies,
    }),
  );
}

export function tvShow(init?: TVShowInit) {
  return create(TVShowSchema, {
    imdbId: "tt9000003",
    title: "Harbor Ward",
    year: 2025,
    posterUrl: "/test/poster.svg",
    rating: 8.7,
    overview: "A single-shift medical drama.",
    externalUrl: "https://www.imdb.com/title/tt9000003/",
    seasonCount: 1,
    status: TVShowStatus.TV_SHOW_STATUS_RETURNING,
    source: TVShowsSource.TV_SHOWS_SOURCE_HBO_MAX,
    networks: ["HBO Max"],
    ...init,
  });
}

export function tvShowsResponse(shows: TVShow[]) {
  return tvShowsResponseForSource(TVShowsSource.TV_SHOWS_SOURCE_ALL_PROVIDERS, shows);
}

export function tvShowsResponseForSource(source: TVShowsSource, shows: TVShow[]) {
  return toJson(
    GetTVShowsResponseSchema,
    create(GetTVShowsResponseSchema, {
      source,
      shows,
    }),
  );
}

export function tvShowDetail(init?: TVShowDetailInit) {
  return create(TVShowDetailSchema, {
    imdbId: "tt9000003",
    title: "Harbor Ward",
    year: 2025,
    posterUrl: "/test/poster.svg",
    backdropUrl: "/test/backdrop.svg",
    rating: 8.7,
    overview: "A single-shift medical drama.",
    externalUrl: "https://www.imdb.com/title/tt9000003/",
    seasonCount: 1,
    status: TVShowStatus.TV_SHOW_STATUS_RETURNING,
    networks: ["HBO Max"],
    genres: ["Drama"],
    ...init,
  });
}

export function tvShowSeason(init?: TVShowSeasonInit) {
  return create(TVShowSeasonSchema, {
    seasonNumber: 1,
    name: "Season 1",
    episodeCount: 8,
    airDate: "2025-01-01",
    posterUrl: "/test/season.svg",
    ...init,
  });
}

export function tvShowEpisode(init?: TVShowEpisodeInit) {
  return create(TVShowEpisodeSchema, {
    seasonNumber: 1,
    episodeNumber: 1,
    name: "Pilot",
    overview: "Episode overview",
    airDate: "2025-01-01",
    runtime: 57,
    stillUrl: "/test/episode.svg",
    rating: 8.4,
    ...init,
  });
}

export function tvShowDownload(init?: TVShowDownloadInit) {
  return create(TVShowDownloadSchema, {
    title: "Harbor.Ward.S01E01.1080p.WEBRip.x265-GROUP",
    link: "magnet:?xt=urn:btih:tvshow123",
    size: 2147483648n,
    seeders: 120n,
    resolution: "1080p",
    codec: "x265",
    quality: "WEBRip",
    indexer: "knaben",
    seasonNumber: 1,
    ...init,
  });
}

export function tvShowDetailResponse(show: TVShowDetail, seasons: TVShowSeason[]) {
  return toJson(
    GetTVShowDetailResponseSchema,
    create(GetTVShowDetailResponseSchema, {
      show,
      seasons,
    }),
  );
}

export function tvShowSeasonResponse(
  imdbId: string,
  seasonNumber: number,
  season: TVShowSeason,
  episodes: TVShowEpisode[],
) {
  return toJson(
    GetTVShowSeasonResponseSchema,
    create(GetTVShowSeasonResponseSchema, {
      imdbId,
      seasonNumber,
      season,
      episodes,
    }),
  );
}

export function tvShowSeasonDownloadsResponse(
  seasonPack: TVShowDownload | undefined,
  episodes: Array<{
    episodeNumber: number;
    download?: TVShowDownload;
    searchQuery: string;
  }>,
) {
  return toJson(
    GetTVShowSeasonDownloadsResponseSchema,
    create(GetTVShowSeasonDownloadsResponseSchema, {
      seasonPack,
      episodes,
      seasonSearchQuery: "Harbor Ward S01",
    }),
  );
}

export function userFile(init?: UserFileInit) {
  return create(UserFileSchema, {
    id: 0n,
    name: "your files",
    fileType: "FOLDER",
    isShared: false,
    createdAt: "2025-01-15T12:00:00Z",
    ...init,
  });
}

export function downloadFolderResponse(folder?: UserFile) {
  return toJson(
    GetDownloadFolderResponseSchema,
    create(GetDownloadFolderResponseSchema, { folder }),
  );
}

export function folderResponse(parent: UserFile, files: UserFile[]) {
  return toJson(
    GetFolderResponseSchema,
    create(GetFolderResponseSchema, {
      parent,
      files,
    }),
  );
}

type BingeItemInit = MessageInitShape<typeof BingeItemSchema>;
type BingeInit = MessageInitShape<typeof BingeSchema>;

const bingeTimestamp = timestampFromDate(new Date("2026-10-20T09:00:00Z"));

export function bingeItem(init?: BingeItemInit) {
  return create(BingeItemSchema, {
    imdbId: "tt9000001",
    mediaType: BingeMediaType.MOVIE,
    title: "Synthetic Feature Alpha",
    year: 2010,
    posterUrl: "/test/poster.svg",
    backdropUrl: "/test/backdrop.svg",
    rating: 8.8,
    externalUrl: "https://imdb.com/title/tt9000001",
    genres: ["Science Fiction"],
    ...init,
  });
}

export function binge(init?: BingeInit) {
  return create(BingeSchema, {
    id: "binge-latest",
    title: "Signals in the dark",
    blurb: "Three nights of quiet dread, in the order we would watch them.",
    items: [
      bingeItem({ comment: "start here, no spoilers" }),
      bingeItem({
        imdbId: "tt9000003",
        mediaType: BingeMediaType.TV_SHOW,
        title: "Synthetic Show Gamma",
        year: 2025,
        rating: 8.5,
        externalUrl: "https://www.imdb.com/title/tt9000003/",
        genres: ["Drama", "Mystery"],
        comment: "season one only",
      }),
    ],
    curatorName: "the night shift",
    createdAt: bingeTimestamp,
    updatedAt: bingeTimestamp,
    ...init,
  });
}

function bingeSummary(source: Binge): BingeSummary {
  return create(BingeSummarySchema, {
    id: source.id,
    title: source.title,
    blurb: source.blurb,
    itemCount: source.items.length,
    curatorName: source.curatorName,
    posterUrls: source.items
      .slice(0, 3)
      .map((item) => item.posterUrl)
      .filter(Boolean),
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  });
}

export function bingesResponse(
  binges: Binge[],
  options?: { canCurate?: boolean; curatorName?: string },
) {
  return toJson(
    ListBingesResponseSchema,
    create(ListBingesResponseSchema, {
      binges: binges.map(bingeSummary),
      canCurate: options?.canCurate ?? false,
      curatorName: options?.curatorName ?? "",
      latest: binges[0],
    }),
  );
}

export function searchBingeTitlesResponse(
  matches: MessageInitShape<typeof SearchBingeTitlesResponseSchema>["matches"],
) {
  return toJson(
    SearchBingeTitlesResponseSchema,
    create(SearchBingeTitlesResponseSchema, { matches }),
  );
}

export function setBingeCuratorNameResponse(displayName: string) {
  return toJson(
    SetBingeCuratorNameResponseSchema,
    create(SetBingeCuratorNameResponseSchema, { displayName }),
  );
}

export function bingeResponse(source: Binge) {
  return toJson(GetBingeResponseSchema, create(GetBingeResponseSchema, { binge: source }));
}

export function createBingeResponse(source: Binge) {
  return toJson(CreateBingeResponseSchema, create(CreateBingeResponseSchema, { binge: source }));
}

export function updateBingeResponse(source: Binge) {
  return toJson(UpdateBingeResponseSchema, create(UpdateBingeResponseSchema, { binge: source }));
}

export function deleteBingeResponse() {
  return toJson(DeleteBingeResponseSchema, create(DeleteBingeResponseSchema, {}));
}

export function bingeItemsUnresolvedError(message: string, imdbIds: string[]) {
  const detail = toBinary(
    BingeItemsUnresolvedSchema,
    create(BingeItemsUnresolvedSchema, { imdbIds }),
  );
  return {
    code: "invalid_argument",
    message,
    details: [
      { type: BingeItemsUnresolvedSchema.typeName, value: base64Encode(detail, "std_raw") },
    ],
  };
}
