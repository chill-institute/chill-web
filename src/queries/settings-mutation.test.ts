import { clone, create, isFieldSet } from "@bufbuild/protobuf";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  CatalogSettingsSchema,
  DownloadSettingsSchema,
  SearchSettingsSchema,
  SortBy,
  UserSettingsSchema,
} from "@chill-institute/contracts/chill/v4/api_pb";

import {
  cacheSavedSettings,
  downloadFolderChanged,
  executeUserSettingsMutation,
  invalidateFailedSettingsSave,
  prepareSettingsSave,
  settingsSaveIsCurrent,
  stagedSettingsForSave,
  USER_SETTINGS_MUTATION_KEY,
  writeSearchPreferences,
  writeSearchRedesign,
  writeSmartSearch,
  type SettingsSave,
} from "./settings-mutation";
import { USER_SETTINGS_QUERY_KEY } from "@/queries/keys";
import { searchGeneration } from "./search-generation";
import { withSaveUserSettingsResponseDefaults } from "@/api/settings-defaults";
import { applyChillSettingsPatch, resetChillSettings, type UserSettings } from "@/lib/types";

function settings(folderId: bigint): UserSettings {
  return create(UserSettingsSchema, {
    download: create(DownloadSettingsSchema, { folderId }),
  });
}

function completeSettings(folderId: bigint): UserSettings {
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema),
    catalog: create(CatalogSettingsSchema),
    download: create(DownloadSettingsSchema, { folderId }),
  });
}

function createQueryClientHarness(initial: UserSettings) {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } },
  });
  client.setQueryData(USER_SETTINGS_QUERY_KEY, initial);
  const cancelQueries = vi.spyOn(client, "cancelQueries");
  const invalidateQueries = vi.spyOn(client, "invalidateQueries");
  return {
    cancelQueries,
    invalidateQueries,
    get data() {
      return client.getQueryData<UserSettings>(USER_SETTINGS_QUERY_KEY) ?? initial;
    },
    client,
  };
}

describe("settings mutation cache helpers", () => {
  it("snapshots and stages settings before saving", async () => {
    const previous = settings(1n);
    const next = settings(2n);
    const queryClient = createQueryClientHarness(previous);

    const context = await prepareSettingsSave({ queryClient: queryClient.client, update: next });

    expect(context.previousSettings).toBe(previous);
    expect(context.stagedSettings).toBe(next);
    expect(queryClient.data).toStrictEqual(next);
    expect(queryClient.cancelQueries).toHaveBeenCalledWith({
      queryKey: USER_SETTINGS_QUERY_KEY,
    });

    cacheSavedSettings({
      context,
      queryClient: queryClient.client,
      settings: next,
      writeCachedSettings: vi.fn(),
    });

    expect(queryClient.data).toStrictEqual(next);
  });

  it("stages function updates on top of the latest cached settings", async () => {
    const previous = settings(1n);
    const queryClient = createQueryClientHarness(previous);

    await prepareSettingsSave({
      queryClient: queryClient.client,
      update: (cached) => settings((cached.download?.folderId ?? 0n) + 1n),
    });

    expect(queryClient.data.download?.folderId).toBe(2n);
  });

  it("uses already staged settings for function updates when saving", () => {
    const staged = settings(2n);

    const out = stagedSettingsForSave(staged, (cached) =>
      settings((cached.download?.folderId ?? 0n) + 1n),
    );

    expect(out).toBe(staged);
  });

  it("does not let an older save clobber a newer staged update", async () => {
    const first = settings(1n);
    const second = settings(2n);
    const queryClient = createQueryClientHarness(settings(0n));
    const writeCachedSettings = vi.fn();

    const firstContext = await prepareSettingsSave({
      queryClient: queryClient.client,
      update: first,
    });
    await prepareSettingsSave({
      queryClient: queryClient.client,
      update: second,
    });

    expect(settingsSaveIsCurrent({ queryClient: queryClient.client, context: firstContext })).toBe(
      false,
    );

    cacheSavedSettings({
      context: firstContext,
      queryClient: queryClient.client,
      settings: first,
      writeCachedSettings,
    });

    expect(queryClient.data).toStrictEqual(second);
    expect(writeCachedSettings).not.toHaveBeenCalled();
  });

  it("preserves both edits when the first save starts without cached settings", async () => {
    const queryClient = new QueryClient();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const api = {
      getUserSettings: async () => completeSettings(0n),
      saveUserSettings: vi.fn(async (next: UserSettings) => {
        await gate;
        return next;
      }),
    };
    const save = (update: SettingsSave) =>
      executeUserSettingsMutation({
        api,
        queryClient,
        update,
        writeCachedSettings: vi.fn(),
      });
    const first = save((current) => applyChillSettingsPatch(current, { filterNastyResults: true }));
    await vi.waitFor(() => expect(api.saveUserSettings).toHaveBeenCalledOnce());
    const second = save((current) =>
      applyChillSettingsPatch(current, { rememberQuickFilters: true }),
    );
    await vi.waitFor(() =>
      expect(queryClient.getMutationCache().getAll()[1]?.state.isPaused).toBe(true),
    );
    release();
    const [, saved] = await Promise.all([first, second]);
    expect(saved.search).toMatchObject({ filterNastyResults: true, rememberQuickFilters: true });
  });

  it("ignores a save that finishes after an account switch", async () => {
    const client = new QueryClient();
    const nextAccount = completeSettings(37n);
    const writeCachedSettings = vi.fn();
    let token = "first";
    vi.stubGlobal("window", { localStorage: { getItem: () => token } });
    try {
      await executeUserSettingsMutation({
        api: {
          getUserSettings: async () => completeSettings(0n),
          saveUserSettings: async (next) => {
            token = "second";
            client.clear();
            client.setQueryData(USER_SETTINGS_QUERY_KEY, nextAccount);
            return next;
          },
        },
        queryClient: client,
        update: () => completeSettings(1n),
        writeCachedSettings,
      });
      expect(client.getQueryData(USER_SETTINGS_QUERY_KEY)).toEqual(nextAccount);
      expect(writeCachedSettings).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("serializes imperative settings mutations on the shared scope", async () => {
    const initial = completeSettings(0n);
    const queryClient = createQueryClientHarness(initial);
    let releaseFirstSave!: () => void;
    const firstSaveGate = new Promise<void>((resolve) => {
      releaseFirstSave = resolve;
    });
    const savedFolders: bigint[] = [];
    let saveCalls = 0;
    const api = {
      getUserSettings: vi.fn(async () => initial),
      saveUserSettings: vi.fn(async (next: UserSettings) => {
        saveCalls += 1;
        if (saveCalls === 1) await firstSaveGate;
        savedFolders.push(next.download?.folderId ?? 0n);
        return next;
      }),
    };
    const writeCachedSettings = vi.fn();

    const first = executeUserSettingsMutation({
      api,
      queryClient: queryClient.client,
      update: () => completeSettings(1n),
      writeCachedSettings,
    });
    await vi.waitFor(() => expect(api.saveUserSettings).toHaveBeenCalledTimes(1));

    const second = executeUserSettingsMutation({
      api,
      queryClient: queryClient.client,
      update: () => completeSettings(2n),
      writeCachedSettings,
    });
    await vi.waitFor(() =>
      expect(queryClient.client.isMutating({ mutationKey: USER_SETTINGS_MUTATION_KEY })).toBe(2),
    );
    expect(api.saveUserSettings).toHaveBeenCalledTimes(1);

    releaseFirstSave();
    await Promise.all([first, second]);

    expect(savedFolders).toEqual([1n, 2n]);
    expect(queryClient.data.download?.folderId).toBe(2n);
    expect(writeCachedSettings).toHaveBeenCalledTimes(1);
  });

  it("restores failed settings and invalidates without disturbing a newer staged update", async () => {
    const queryClient = createQueryClientHarness(settings(0n));
    const firstContext = await prepareSettingsSave({
      queryClient: queryClient.client,
      update: settings(1n),
    });

    invalidateFailedSettingsSave({ context: firstContext, queryClient: queryClient.client });

    expect(queryClient.data).toStrictEqual(settings(0n));
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: USER_SETTINGS_QUERY_KEY,
    });

    queryClient.invalidateQueries.mockClear();
    await prepareSettingsSave({
      queryClient: queryClient.client,
      update: settings(2n),
    });

    invalidateFailedSettingsSave({ context: firstContext, queryClient: queryClient.client });

    expect(queryClient.data).toStrictEqual(settings(2n));
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });

  it("detects changed download folders only when the saved value is explicit", () => {
    const previous = settings(1n);
    const changed = settings(2n);
    const missingDownload = create(UserSettingsSchema, {
      search: { sortBy: SortBy.SIZE },
    });

    expect(downloadFolderChanged(previous, changed)).toBe(true);
    expect(downloadFolderChanged(changed, changed)).toBe(false);
    expect(downloadFolderChanged(previous, missingDownload)).toBe(false);
  });
});

function smartSearchSettings(smartSearch: boolean): UserSettings {
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, { smartSearch }),
    catalog: create(CatalogSettingsSchema),
    download: create(DownloadSettingsSchema),
  });
}

async function saveThroughSharedMutation({
  cached,
  save,
  serverResponds,
}: {
  cached: UserSettings | undefined;
  save: SettingsSave;
  serverResponds: (sent: UserSettings) => UserSettings;
}) {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } },
  });
  if (cached) client.setQueryData(USER_SETTINGS_QUERY_KEY, cached);
  const sent: UserSettings[] = [];
  const api = {
    getUserSettings: vi.fn(async () => smartSearchSettings(false)),
    saveUserSettings: vi.fn(async (next: UserSettings) => {
      sent.push(next);
      return serverResponds(next);
    }),
  };
  await executeUserSettingsMutation({
    api,
    queryClient: client,
    update: save,
    writeCachedSettings: vi.fn(),
  });
  const [request] = sent;
  return {
    generation: searchGeneration(client),
    requestSetsSmartSearch:
      request?.search !== undefined &&
      isFieldSet(request.search, SearchSettingsSchema.field.smartSearch),
    requestSmartSearch: request?.search?.smartSearch,
  };
}

describe("smart search writes", () => {
  it("sends a relative toggle the caller marks as a smart search write", async () => {
    const result = await saveThroughSharedMutation({
      cached: smartSearchSettings(false),
      save: writeSmartSearch((current) =>
        applyChillSettingsPatch(current, { smartSearch: !current.search?.smartSearch }),
      ),
      serverResponds: (sent) => sent,
    });

    expect(result.requestSetsSmartSearch).toBe(true);
    expect(result.requestSmartSearch).toBe(true);
    expect(result.generation).toBe(1);
  });

  it("leaves smart search out of a save that does not mark it", async () => {
    const result = await saveThroughSharedMutation({
      cached: smartSearchSettings(true),
      save: (current) => applyChillSettingsPatch(current, { filterNastyResults: false }),
      serverResponds: () => smartSearchSettings(true),
    });

    expect(result.requestSetsSmartSearch).toBe(false);
    expect(result.generation).toBe(0);
  });

  it("starts a new search generation when an imperative save reports another mode", async () => {
    const result = await saveThroughSharedMutation({
      cached: smartSearchSettings(false),
      save: (current) => applyChillSettingsPatch(current, { filterNastyResults: false }),
      serverResponds: () => smartSearchSettings(true),
    });

    expect(result.generation).toBe(1);
  });

  it("starts a new search generation after a smart search write when the prior value was unknown", async () => {
    const result = await saveThroughSharedMutation({
      cached: undefined,
      save: writeSmartSearch((current) => applyChillSettingsPatch(current, { smartSearch: false })),
      serverResponds: (sent) => sent,
    });

    expect(result.requestSmartSearch).toBe(false);
    expect(result.generation).toBe(1);
  });
});

describe("confirmed smart search", () => {
  it("passes the last server-confirmed value, never a staged write, to each queued save", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity, retry: false } },
    });
    client.setQueryData(USER_SETTINGS_QUERY_KEY, smartSearchSettings(false));
    let releaseFirstSave!: () => void;
    const firstSaveGate = new Promise<void>((resolve) => {
      releaseFirstSave = resolve;
    });
    const confirmedPerSave: (boolean | undefined)[] = [];
    const api = {
      getUserSettings: vi.fn(async () => smartSearchSettings(false)),
      saveUserSettings: vi.fn(async (next: UserSettings, confirmedSmartSearch?: boolean) => {
        confirmedPerSave.push(confirmedSmartSearch);
        if (confirmedPerSave.length === 1) {
          await firstSaveGate;
          throw new Error("save failed");
        }
        return next;
      }),
    };
    const save = (update: SettingsSave) =>
      executeUserSettingsMutation({
        api,
        queryClient: client,
        update,
        writeCachedSettings: vi.fn(),
      });

    const failedWrite = save(
      writeSmartSearch((current) => applyChillSettingsPatch(current, { smartSearch: true })),
    );
    await vi.waitFor(() => expect(api.saveUserSettings).toHaveBeenCalledTimes(1));
    const queued = save((current) =>
      applyChillSettingsPatch(current, { filterNastyResults: false }),
    );
    await vi.waitFor(() =>
      expect(client.isMutating({ mutationKey: USER_SETTINGS_MUTATION_KEY })).toBe(2),
    );
    releaseFirstSave();
    await expect(failedWrite).rejects.toThrow("save failed");
    await queued;

    expect(confirmedPerSave).toEqual([false, false]);
  });
});

function searchRedesignSettings(searchRedesign: boolean | undefined): UserSettings {
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, { searchRedesign }),
    catalog: create(CatalogSettingsSchema),
    download: create(DownloadSettingsSchema),
  });
}

async function saveSearchRedesign({
  cached,
  save,
  serverResponds,
}: {
  cached: UserSettings | undefined;
  save: SettingsSave;
  serverResponds: (sent: UserSettings) => UserSettings;
}) {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } },
  });
  if (cached) client.setQueryData(USER_SETTINGS_QUERY_KEY, cached);
  const sent: UserSettings[] = [];
  const api = {
    getUserSettings: vi.fn(async () => cached ?? searchRedesignSettings(false)),
    saveUserSettings: vi.fn(
      async (next: UserSettings, _confirmedSmartSearch?: boolean, confirmedRedesign?: boolean) => {
        sent.push(next);
        const fallback = clone(UserSettingsSchema, next);
        fallback.search ??= create(SearchSettingsSchema);
        fallback.search.searchRedesign = confirmedRedesign;
        return withSaveUserSettingsResponseDefaults({
          fallback,
          response: serverResponds(next),
        });
      },
    ),
  };
  await executeUserSettingsMutation({
    api,
    queryClient: client,
    update: save,
    writeCachedSettings: vi.fn(),
  });
  const [request] = sent;
  return {
    generation: searchGeneration(client),
    requestSetsSearchRedesign:
      request?.search !== undefined &&
      isFieldSet(request.search, SearchSettingsSchema.field.searchRedesign),
    requestSearchRedesign: request?.search?.searchRedesign,
    saved: client.getQueryData<UserSettings>(USER_SETTINGS_QUERY_KEY),
  };
}

const resetSearch = writeSmartSearch(resetChillSettings);

function sparseSearchSettingsResponse() {
  return create(UserSettingsSchema, {
    search: create(SearchSettingsSchema, { filterNastyResults: false }),
    catalog: create(CatalogSettingsSchema),
    download: create(DownloadSettingsSchema),
  });
}

describe("search redesign saves", () => {
  it("sends an explicit true search redesign write and caches the saved value", async () => {
    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(false),
      save: writeSearchRedesign((current) =>
        applyChillSettingsPatch(current, { searchRedesign: true }),
      ),
      serverResponds: (sent) => sent,
    });

    expect(result.requestSetsSearchRedesign).toBe(true);
    expect(result.requestSearchRedesign).toBe(true);
    expect(result.saved?.search?.searchRedesign).toBe(true);
  });

  it("starts a new search generation when a search redesign save changes the mode", async () => {
    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(false),
      save: writeSearchRedesign((current) =>
        applyChillSettingsPatch(current, { searchRedesign: true }),
      ),
      serverResponds: (sent) => sent,
    });

    expect(result.saved?.search?.searchRedesign).toBe(true);
    expect(result.generation).toBe(1);
  });

  it("starts a new search generation after a search redesign write when the prior value was unknown", async () => {
    const result = await saveSearchRedesign({
      cached: undefined,
      save: writeSearchRedesign((current) =>
        applyChillSettingsPatch(current, { searchRedesign: true }),
      ),
      serverResponds: (sent) => sent,
    });

    expect(result.saved?.search?.searchRedesign).toBe(true);
    expect(result.generation).toBe(1);
  });

  it("sends an explicit false search redesign write and caches the saved value", async () => {
    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(true),
      save: writeSearchRedesign((current) =>
        applyChillSettingsPatch(current, { searchRedesign: false }),
      ),
      serverResponds: (sent) => sent,
    });

    expect(result.requestSetsSearchRedesign).toBe(true);
    expect(result.requestSearchRedesign).toBe(false);
    expect(result.saved?.search?.searchRedesign).toBe(false);
  });

  it("sends search redesign when writeSearchPreferences marks it", async () => {
    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(false),
      save: writeSearchPreferences((current) =>
        applyChillSettingsPatch(current, { searchRedesign: true, smartSearch: true }),
      ),
      serverResponds: (sent) => sent,
    });

    expect(result.requestSetsSearchRedesign).toBe(true);
    expect(result.requestSearchRedesign).toBe(true);
  });

  it("leaves search redesign out of a domain-only update", async () => {
    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(true),
      save: () =>
        create(UserSettingsSchema, {
          download: create(DownloadSettingsSchema, { folderId: 7n }),
        }),
      serverResponds: sparseSearchSettingsResponse,
    });

    expect(result.requestSetsSearchRedesign).toBe(false);
    expect(result.saved?.search?.searchRedesign).toBe(true);
  });

  it("leaves search redesign out of an unmarked direct settings update", async () => {
    const update = applyChillSettingsPatch(searchRedesignSettings(true), {
      filterNastyResults: false,
    });

    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(true),
      save: update,
      serverResponds: sparseSearchSettingsResponse,
    });

    expect(result.requestSetsSearchRedesign).toBe(false);
    expect(result.saved?.search?.searchRedesign).toBe(true);
  });

  it("leaves search redesign out of unrelated saves and preserves stored true", async () => {
    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(true),
      save: (current) => applyChillSettingsPatch(current, { filterNastyResults: false }),
      serverResponds: sparseSearchSettingsResponse,
    });

    expect(result.requestSetsSearchRedesign).toBe(false);
    expect(result.saved?.search?.searchRedesign).toBe(true);
  });

  it("leaves search redesign out of unrelated saves and preserves stored false", async () => {
    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(false),
      save: (current) => applyChillSettingsPatch(current, { filterNastyResults: false }),
      serverResponds: sparseSearchSettingsResponse,
    });

    expect(result.requestSetsSearchRedesign).toBe(false);
    expect(result.saved?.search?.searchRedesign).toBe(false);
  });

  it("preserves search redesign and omits it on the wire when reset", async () => {
    const result = await saveSearchRedesign({
      cached: searchRedesignSettings(true),
      save: resetSearch,
      serverResponds: sparseSearchSettingsResponse,
    });

    expect(result.requestSetsSearchRedesign).toBe(false);
    expect(result.saved?.search?.searchRedesign).toBe(true);
  });

  it("passes the last server-confirmed search redesign value to each queued save", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity, retry: false } },
    });
    client.setQueryData(USER_SETTINGS_QUERY_KEY, searchRedesignSettings(false));
    let releaseFirstSave!: () => void;
    const firstSaveGate = new Promise<void>((resolve) => {
      releaseFirstSave = resolve;
    });
    const confirmedPerSave: (boolean | undefined)[] = [];
    const api = {
      getUserSettings: vi.fn(async () => searchRedesignSettings(false)),
      saveUserSettings: vi.fn(
        async (next: UserSettings, _smart?: boolean, confirmedSearchRedesign?: boolean) => {
          confirmedPerSave.push(confirmedSearchRedesign);
          if (confirmedPerSave.length === 1) {
            await firstSaveGate;
            throw new Error("save failed");
          }
          return next;
        },
      ),
    };
    const save = (update: SettingsSave) =>
      executeUserSettingsMutation({
        api,
        queryClient: client,
        update,
        writeCachedSettings: vi.fn(),
      });

    const failedWrite = save(
      writeSearchRedesign((current) => applyChillSettingsPatch(current, { searchRedesign: true })),
    );
    await vi.waitFor(() => expect(api.saveUserSettings).toHaveBeenCalledTimes(1));
    const queued = save((current) =>
      applyChillSettingsPatch(current, { filterNastyResults: false }),
    );
    await vi.waitFor(() =>
      expect(client.isMutating({ mutationKey: USER_SETTINGS_MUTATION_KEY })).toBe(2),
    );
    releaseFirstSave();
    await expect(failedWrite).rejects.toThrow("save failed");
    await queued;

    expect(confirmedPerSave).toEqual([false, false]);
  });
});
