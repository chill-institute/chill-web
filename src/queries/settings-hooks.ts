import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { useApi } from "@/auth/api-context";
import { useAuth } from "@/auth/auth";
import { invalidateDownloadFolder } from "@/auth/queries/download-folder";
import type { UserSettings } from "@/lib/types";
import { INDEXERS_QUERY_KEY } from "@/queries/keys";
import { writeCachedSettings } from "@/queries/settings-cache";
import {
  downloadFolderChanged,
  userSettingsMutationOptions,
  type SettingsSaveContext,
} from "@/queries/settings-mutation";
import { userSettingsQueryOptions } from "@/queries/user-settings-options";

type ReadCachedSettings = () => UserSettings | undefined;

type SettingsSavedHandler = (options: {
  context: SettingsSaveContext | undefined;
  queryClient: QueryClient;
  saved: UserSettings;
}) => void;

export function useUserSettingsQuery(readCachedSettings: ReadCachedSettings) {
  const api = useApi();
  const auth = useAuth();

  return useQuery({
    ...userSettingsQueryOptions(api, {
      read: readCachedSettings,
      write: writeCachedSettings,
    }),
    enabled: auth.isAuthenticated,
  });
}

export function useSaveUserSettings(onSaved?: SettingsSavedHandler) {
  const api = useApi();
  const queryClient = useQueryClient();

  return useMutation(
    userSettingsMutationOptions({
      api,
      queryClient,
      writeCachedSettings,
      onSaved: (saved, context) => {
        onSaved?.({ context, queryClient, saved });
        const before = context?.previousSettings?.search?.disabledIndexerIds;
        const after = saved.search?.disabledIndexerIds ?? [];
        if (!before || before.length !== after.length || before.some((id) => !after.includes(id))) {
          void queryClient.invalidateQueries({ queryKey: INDEXERS_QUERY_KEY });
        }
        if (downloadFolderChanged(context?.previousSettings, saved)) {
          void invalidateDownloadFolder(queryClient);
        }
      },
    }),
  );
}
