import { readCachedSearchSettings } from "@/queries/settings-cache";
import { useSaveUserSettings, useUserSettingsQuery } from "@/queries/settings-hooks";

export function useSettingsQuery() {
  return useUserSettingsQuery(readCachedSearchSettings);
}

export function useSaveSettings() {
  return useSaveUserSettings();
}

export function whenRememberingFilters(
  query: ReturnType<typeof useSettingsQuery>,
  save: () => void,
) {
  if (query.isPending || query.isPlaceholderData) {
    void query.refetch({ cancelRefetch: false }).then((result) => {
      if (result.isSuccess && result.data.search?.rememberQuickFilters) save();
    });
  } else if (query.data?.search?.rememberQuickFilters) save();
}
