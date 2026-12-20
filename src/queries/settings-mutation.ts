import { clearField, clone, create, equals, isFieldSet } from "@bufbuild/protobuf";
import type { MutationOptions, QueryClient } from "@tanstack/react-query";
import {
  SearchSettingsSchema,
  UserSettingsSchema,
} from "@chill-institute/contracts/chill/v4/api_pb";

import { readStoredToken } from "@/auth/auth-storage";
import type { ChillApi } from "@/api/api";
import type { UserSettings } from "@/lib/types";
import { USER_SETTINGS_QUERY_KEY } from "@/queries/keys";
import { startSearchGeneration } from "@/queries/search-generation";

const USER_SETTINGS_MUTATION_SCOPE = { id: "user-settings" } as const;
export const USER_SETTINGS_MUTATION_KEY = ["user-settings"] as const;

export type SettingsSaveContext = {
  previousSettings?: UserSettings;
  stagedSettings?: UserSettings;
};

export type SettingsUpdate = UserSettings | ((settings: UserSettings) => UserSettings);

type SearchPreferenceField = "smartSearch" | "searchRedesign";

type MarkedSettingsWrite = {
  markedUpdate: SettingsUpdate;
  markedFields: readonly SearchPreferenceField[];
};

export type SettingsSave = SettingsUpdate | MarkedSettingsWrite;

function markSettingsWrite(
  update: SettingsUpdate,
  fields: readonly SearchPreferenceField[],
): MarkedSettingsWrite {
  return { markedUpdate: update, markedFields: fields };
}

export function writeSmartSearch(update: SettingsUpdate): MarkedSettingsWrite {
  return markSettingsWrite(update, ["smartSearch"]);
}

export function writeSearchRedesign(update: SettingsUpdate): MarkedSettingsWrite {
  return markSettingsWrite(update, ["searchRedesign"]);
}

export function writeSearchPreferences(update: SettingsUpdate): MarkedSettingsWrite {
  return markSettingsWrite(update, ["smartSearch", "searchRedesign"]);
}

function isMarkedSettingsWrite(save: SettingsSave): save is MarkedSettingsWrite {
  return typeof save === "object" && "markedUpdate" in save;
}

function updateOf(save: SettingsSave) {
  return isMarkedSettingsWrite(save) ? save.markedUpdate : save;
}

function writeIncludesField(save: SettingsSave, field: SearchPreferenceField) {
  return isMarkedSettingsWrite(save) && save.markedFields.includes(field);
}

type SettingsCacheOptions = {
  queryClient: QueryClient;
  writeCachedSettings: (settings: UserSettings) => void;
};

type SettingsApi = Pick<ChillApi, "getUserSettings" | "saveUserSettings">;

type SaveSettingsOptions = SettingsCacheOptions & {
  api: SettingsApi;
  update: SettingsSave;
};

type UserSettingsMutationOptions = SettingsCacheOptions & {
  api: SettingsApi;
  onSaved?: (saved: UserSettings, context: SettingsSaveContext | undefined) => void;
};

type ConfirmedSearchPreferences = {
  smartSearch?: boolean;
  searchRedesign?: boolean;
};

const confirmedSearchPreferencesByClient = new WeakMap<QueryClient, ConfirmedSearchPreferences>();

function recordConfirmedSearchPreferences(
  queryClient: QueryClient,
  settings: UserSettings | undefined,
) {
  const smartSearch = settings?.search?.smartSearch;
  const searchRedesign = settings?.search?.searchRedesign;
  if (smartSearch === undefined && searchRedesign === undefined) {
    confirmedSearchPreferencesByClient.delete(queryClient);
  } else {
    confirmedSearchPreferencesByClient.set(queryClient, { smartSearch, searchRedesign });
  }
}

function cacheHoldsServerSettings(queryClient: QueryClient) {
  const noEarlierSave = queryClient.isMutating({ mutationKey: USER_SETTINGS_MUTATION_KEY }) <= 1;
  const state = queryClient.getQueryState(USER_SETTINGS_QUERY_KEY);
  return noEarlierSave && state?.isInvalidated !== true;
}

function applySettingsUpdate(settings: UserSettings, update: SettingsUpdate) {
  return typeof update === "function" ? update(settings) : update;
}

export function stagedSettingsForSave(settings: UserSettings, update: SettingsUpdate) {
  return typeof update === "function" ? settings : applySettingsUpdate(settings, update);
}

export function hasCompleteSettingsDomains(settings: UserSettings) {
  return (
    settings.search !== undefined &&
    settings.catalog !== undefined &&
    settings.download !== undefined
  );
}

export function mergeSettingsDomains(base: UserSettings, next: UserSettings): UserSettings {
  return create(UserSettingsSchema, {
    ...base,
    search: next.search ?? base.search,
    catalog: next.catalog ?? base.catalog,
    download: next.download ?? base.download,
  });
}

async function settingsForSave({
  api,
  queryClient,
  update,
}: Pick<SaveSettingsOptions, "api" | "queryClient"> & { update: SettingsUpdate }) {
  const current = queryClient.getQueryData<UserSettings>(USER_SETTINGS_QUERY_KEY);
  if (current && hasCompleteSettingsDomains(current)) {
    const next = stagedSettingsForSave(current, update);
    return hasCompleteSettingsDomains(next) ? next : mergeSettingsDomains(current, next);
  }

  const serverSettings = await api.getUserSettings();
  recordConfirmedSearchPreferences(queryClient, serverSettings);
  const next = applySettingsUpdate(serverSettings, update);
  return hasCompleteSettingsDomains(next) ? next : mergeSettingsDomains(serverSettings, next);
}

function withSearchRedesign(settings: UserSettings, searchRedesign: boolean) {
  const next = clone(UserSettingsSchema, settings);
  next.search ??= create(SearchSettingsSchema);
  next.search.searchRedesign = searchRedesign;
  return next;
}

function updateSetsSearchRedesign(settings: UserSettings, update: SettingsSave) {
  if (writeIncludesField(update, "searchRedesign")) return true;
  const apply = updateOf(update);
  if (typeof apply !== "function") {
    return (
      apply.search !== undefined &&
      isFieldSet(apply.search, SearchSettingsSchema.field.searchRedesign)
    );
  }
  const fromEnabled = apply(withSearchRedesign(settings, true)).search?.searchRedesign;
  const fromDisabled = apply(withSearchRedesign(settings, false)).search?.searchRedesign;
  return fromEnabled === fromDisabled;
}

function withoutUnmarkedSearchPreferences(settings: UserSettings, update: SettingsSave) {
  const next = clone(UserSettingsSchema, settings);
  if (!next.search) return next;
  if (!writeIncludesField(update, "smartSearch")) {
    clearField(next.search, SearchSettingsSchema.field.smartSearch);
  }
  if (!updateSetsSearchRedesign(settings, update)) {
    clearField(next.search, SearchSettingsSchema.field.searchRedesign);
  }
  return next;
}

async function saveSettings({
  api,
  queryClient,
  update,
}: Pick<SaveSettingsOptions, "api" | "queryClient" | "update">) {
  const settings = await settingsForSave({ api, queryClient, update: updateOf(update) });
  const confirmed = confirmedSearchPreferencesByClient.get(queryClient);
  return api.saveUserSettings(
    withoutUnmarkedSearchPreferences(settings, update),
    confirmed?.smartSearch,
    confirmed?.searchRedesign,
  );
}

export async function prepareSettingsSave({
  queryClient,
  update,
}: Pick<SettingsCacheOptions, "queryClient"> & {
  update: SettingsSave;
}) {
  await queryClient.cancelQueries({ queryKey: USER_SETTINGS_QUERY_KEY });
  const previousSettings = queryClient.getQueryData<UserSettings>(USER_SETTINGS_QUERY_KEY);
  if (cacheHoldsServerSettings(queryClient)) {
    recordConfirmedSearchPreferences(queryClient, previousSettings);
  }
  const stagedSettings = previousSettings
    ? applySettingsUpdate(previousSettings, updateOf(update))
    : undefined;
  if (previousSettings) {
    queryClient.setQueryData(USER_SETTINGS_QUERY_KEY, stagedSettings);
  }
  return { previousSettings, stagedSettings };
}

export function settingsSaveIsCurrent({
  context,
  queryClient,
}: Pick<SettingsCacheOptions, "queryClient"> & {
  context: SettingsSaveContext | undefined;
}) {
  const currentSettings = queryClient.getQueryData<UserSettings>(USER_SETTINGS_QUERY_KEY);
  return (
    context?.stagedSettings === undefined ||
    (currentSettings !== undefined &&
      equals(UserSettingsSchema, currentSettings, context.stagedSettings))
  );
}

export function cacheSavedSettings({
  context,
  queryClient,
  settings,
  writeCachedSettings,
}: SettingsCacheOptions & {
  context?: SettingsSaveContext;
  settings: UserSettings;
}) {
  if (!settingsSaveIsCurrent({ context, queryClient })) {
    return;
  }

  queryClient.setQueryData(USER_SETTINGS_QUERY_KEY, settings);
  writeCachedSettings(settings);
}

export function invalidateFailedSettingsSave({
  context,
  queryClient,
}: Pick<SettingsCacheOptions, "queryClient"> & {
  context: SettingsSaveContext | undefined;
}) {
  if (settingsSaveIsCurrent({ context, queryClient })) {
    void queryClient.invalidateQueries({ queryKey: USER_SETTINGS_QUERY_KEY });
  }
}

export function userSettingsMutationOptions({
  api,
  onSaved,
  queryClient,
  writeCachedSettings,
}: UserSettingsMutationOptions): MutationOptions<
  UserSettings,
  Error,
  SettingsSave,
  SettingsSaveContext
> {
  const account = readStoredToken();
  return {
    mutationKey: USER_SETTINGS_MUTATION_KEY,
    mutationFn: (update) => {
      if (readStoredToken() !== account) throw new Error("Account changed");
      return saveSettings({ api, queryClient, update });
    },
    onMutate: async (update) => {
      const cold = !queryClient.getQueryData(USER_SETTINGS_QUERY_KEY);
      if (cold) {
        const base = await queryClient.fetchQuery({
          queryKey: ["user-settings-save-base"],
          queryFn: ({ signal }) => api.getUserSettings(signal),
          gcTime: 0,
        });
        if (readStoredToken() !== account) throw new Error("Account changed");
        queryClient.setQueryData<UserSettings>(
          USER_SETTINGS_QUERY_KEY,
          (current) => current ?? base,
        );
      }
      const context = await prepareSettingsSave({ queryClient, update });
      return cold ? { stagedSettings: context.stagedSettings } : context;
    },
    onSuccess: (saved, update, context) => {
      if (readStoredToken() !== account) return;
      recordConfirmedSearchPreferences(queryClient, saved);
      cacheSavedSettings({ context, queryClient, settings: saved, writeCachedSettings });
      if (searchModeChanged(update, context?.previousSettings, saved)) {
        startSearchGeneration(queryClient);
      }
      onSaved?.(saved, context);
    },
    onError: (_error, _update, context) => {
      if (readStoredToken() === account) invalidateFailedSettingsSave({ context, queryClient });
    },
    scope: USER_SETTINGS_MUTATION_SCOPE,
  };
}

export function executeUserSettingsMutation({
  update,
  ...options
}: UserSettingsMutationOptions & { update: SettingsSave }) {
  const mutation = options.queryClient
    .getMutationCache()
    .build(options.queryClient, userSettingsMutationOptions(options));
  return mutation.execute(update);
}

function searchModeChanged(
  save: SettingsSave,
  previous: UserSettings | undefined,
  saved: UserSettings,
) {
  if (previous === undefined) return writeIncludesField(save, "smartSearch");
  return (previous.search?.smartSearch ?? false) !== (saved.search?.smartSearch ?? false);
}

export function downloadFolderChanged(previous: UserSettings | undefined, saved: UserSettings) {
  const savedFolderID = saved.download?.folderId;
  return savedFolderID !== undefined && previous?.download?.folderId !== savedFolderID;
}
