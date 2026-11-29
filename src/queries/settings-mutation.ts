import { clearField, clone, create, equals } from "@bufbuild/protobuf";
import type { MutationOptions, QueryClient } from "@tanstack/react-query";
import {
  SearchSettingsSchema,
  UserSettingsSchema,
} from "@chill-institute/contracts/chill/v4/api_pb";

import type { ChillApi } from "@/api/api";
import type { UserSettings } from "@/lib/types";
import { USER_SETTINGS_QUERY_KEY } from "@/queries/keys";

const USER_SETTINGS_MUTATION_SCOPE = { id: "user-settings" } as const;
export const USER_SETTINGS_MUTATION_KEY = ["user-settings"] as const;
export { USER_SETTINGS_QUERY_KEY };

export type SettingsSaveContext = {
  previousSettings?: UserSettings;
  stagedSettings?: UserSettings;
};

export type SettingsUpdate = UserSettings | ((settings: UserSettings) => UserSettings);

type SettingsCacheOptions = {
  queryClient: QueryClient;
  writeCachedSettings: (settings: UserSettings) => void;
};

type SettingsApi = Pick<ChillApi, "getUserSettings" | "saveUserSettings">;

type SaveSettingsOptions = SettingsCacheOptions & {
  api: SettingsApi;
  update: SettingsUpdate;
};

type UserSettingsMutationOptions = SettingsCacheOptions & {
  api: SettingsApi;
  onSaved?: (saved: UserSettings, context: SettingsSaveContext | undefined) => void;
};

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
}: Pick<SaveSettingsOptions, "api" | "queryClient" | "update">) {
  const current = queryClient.getQueryData<UserSettings>(USER_SETTINGS_QUERY_KEY);
  if (current && hasCompleteSettingsDomains(current)) {
    const next = stagedSettingsForSave(current, update);
    return hasCompleteSettingsDomains(next) ? next : mergeSettingsDomains(current, next);
  }

  const serverSettings = await api.getUserSettings();
  const next = applySettingsUpdate(serverSettings, update);
  return hasCompleteSettingsDomains(next) ? next : mergeSettingsDomains(serverSettings, next);
}

function withSmartSearch(settings: UserSettings, smartSearch: boolean) {
  const next = clone(UserSettingsSchema, settings);
  next.search ??= create(SearchSettingsSchema);
  next.search.smartSearch = smartSearch;
  return next;
}

function updateSetsSmartSearch(settings: UserSettings, update: SettingsUpdate) {
  if (typeof update !== "function") return true;
  const fromEnabled = update(withSmartSearch(settings, true)).search?.smartSearch;
  const fromDisabled = update(withSmartSearch(settings, false)).search?.smartSearch;
  return fromEnabled === fromDisabled;
}

function withoutSmartSearch(settings: UserSettings) {
  const next = clone(UserSettingsSchema, settings);
  if (next.search) clearField(next.search, SearchSettingsSchema.field.smartSearch);
  return next;
}

async function saveSettings({
  api,
  queryClient,
  update,
}: Pick<SaveSettingsOptions, "api" | "queryClient" | "update">) {
  const settings = await settingsForSave({ api, queryClient, update });
  const outgoing = updateSetsSmartSearch(settings, update)
    ? settings
    : withoutSmartSearch(settings);
  return api.saveUserSettings(outgoing, settings);
}

export async function prepareSettingsSave({
  queryClient,
  update,
}: Pick<SettingsCacheOptions, "queryClient"> & {
  update: SettingsUpdate;
}) {
  await queryClient.cancelQueries({ queryKey: USER_SETTINGS_QUERY_KEY });
  const previousSettings = queryClient.getQueryData<UserSettings>(USER_SETTINGS_QUERY_KEY);
  const stagedSettings = previousSettings
    ? applySettingsUpdate(previousSettings, update)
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
  SettingsUpdate,
  SettingsSaveContext
> {
  return {
    mutationKey: USER_SETTINGS_MUTATION_KEY,
    mutationFn: (update) => saveSettings({ api, queryClient, update }),
    onMutate: (update) => prepareSettingsSave({ queryClient, update }),
    onSuccess: (saved, _update, context) => {
      cacheSavedSettings({ context, queryClient, settings: saved, writeCachedSettings });
      onSaved?.(saved, context);
    },
    onError: (_error, _update, context) => {
      invalidateFailedSettingsSave({ context, queryClient });
    },
    scope: USER_SETTINGS_MUTATION_SCOPE,
  };
}

export function executeUserSettingsMutation({
  update,
  ...options
}: UserSettingsMutationOptions & { update: SettingsUpdate }) {
  const mutation = options.queryClient
    .getMutationCache()
    .build(options.queryClient, userSettingsMutationOptions(options));
  return mutation.execute(update);
}

export function smartSearchChanged(previous: UserSettings | undefined, saved: UserSettings) {
  return (previous?.search?.smartSearch ?? false) !== (saved.search?.smartSearch ?? false);
}

export function downloadFolderChanged(previous: UserSettings | undefined, saved: UserSettings) {
  const savedFolderID = saved.download?.folderId;
  return savedFolderID !== undefined && previous?.download?.folderId !== savedFolderID;
}
