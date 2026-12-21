import { useLayoutEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { create } from "@bufbuild/protobuf";
import { ChevronRight, Radio, SlidersHorizontal, SquareTerminal } from "lucide-react";
import { UserSettingsSchema } from "@chill-institute/contracts/chill/v4/api_pb";

import { useAuth } from "@/auth/auth";
import { UserErrorAlert } from "@/auth/components/user-error-alert";
import { useSettingsQuery, useSaveSettings } from "@/queries/settings";
import {
  writeSearchPreferences,
  writeSearchRedesign,
  writeSmartSearch,
} from "@/queries/settings-mutation";
import { useIndexersQuery } from "@/queries/indexers";
import { useTheme } from "@/ui/hooks/use-theme";
import { applyChillSettingsPatch, resetChillSettings, toChillSettings } from "@/lib/types";
import { trackerIdKey } from "@/lib/trackers";
import { Button } from "@/ui/components/ui/button";

import { AccountSection } from "./settings-panel/account-section";
import { DownloadFolderSection } from "./settings-panel/download-folder-section";
import { IndexersSection } from "./settings-panel/indexers-section";
import { SearchPreferences } from "./settings-panel/search-preferences";
import { SettingsFooter } from "./settings-panel/settings-footer";
import { SettingsHeader } from "./settings-panel/settings-header";
import { ThemeSection } from "./settings-panel/theme-section";
import type { ChillSettings, UserSettings } from "@/lib/types";

const resetSearch = writeSmartSearch(resetChillSettings);
const rowClass =
  "border-border-faint hover-hover:hover:bg-hover flex min-h-13 w-full cursor-pointer items-center gap-3 border-t px-5 text-left text-sm font-medium disabled:cursor-not-allowed disabled:opacity-70 sm:px-6";

export type SettingsSectionName = "general" | "search" | "trackers" | "download-folder";

type SettingsPanelProps = {
  onClose: () => void;
  section: SettingsSectionName;
  onSectionChange: (section: SettingsSectionName) => void;
};

export function SettingsPanel({
  onClose,
  section: current,
  onSectionChange: setSection,
}: SettingsPanelProps) {
  const auth = useAuth();
  const { theme, setTheme, systemDark } = useTheme();

  const configQuery = useSettingsQuery();
  const indexersQuery = useIndexersQuery();

  const saveMutation = useSaveSettings();

  const folderOpen = current === "download-folder";
  const section = folderOpen ? "general" : current;
  const previous = useRef(section);
  const back = useRef<HTMLButtonElement>(null);
  const themeSelect = useRef<HTMLSelectElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const trackersButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (previous.current === section) return;
    const target =
      section !== "general" ? back : previous.current === "search" ? searchButton : trackersButton;
    target.current?.focus();
    previous.current = section;
  }, [section]);

  const disabled = !configQuery.data || configQuery.isPlaceholderData;
  const trackersDisabled = disabled || saveMutation.isPending || indexersQuery.isPending;

  const persistPatch = (patch: Partial<ChillSettings>) => {
    if (disabled) return;
    const update = (settings: UserSettings) => applyChillSettingsPatch(settings, patch);
    if (patch.smartSearch !== undefined && patch.searchRedesign !== undefined) {
      saveMutation.mutate(writeSearchPreferences(update));
    } else if (patch.smartSearch !== undefined) {
      saveMutation.mutate(writeSmartSearch(update));
    } else if (patch.searchRedesign !== undefined) {
      saveMutation.mutate(writeSearchRedesign(update));
    } else {
      saveMutation.mutate(update);
    }
  };

  const beforeReset =
    saveMutation.isSuccess && saveMutation.variables === resetSearch
      ? saveMutation.context?.previousSettings?.search
      : undefined;
  const resetSettings = () => {
    if (disabled || saveMutation.isPending) return;
    saveMutation.mutate(
      beforeReset
        ? writeSmartSearch((settings) => resetChillSettings(settings, beforeReset))
        : resetSearch,
    );
  };

  if (!auth.isAuthenticated) {
    return null;
  }

  if (configQuery.error) {
    return (
      <div className="bg-surface text-fg-1 flex min-h-0 flex-1 flex-col overflow-hidden">
        <SettingsHeader title="Settings" onClose={onClose} />
        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <UserErrorAlert
            error={configQuery.error}
            pending={configQuery.isFetching}
            onRetry={() => void configQuery.refetch()}
          />
        </div>
      </div>
    );
  }

  const effective = toChillSettings(configQuery.data ?? create(UserSettingsSchema));
  const trackerError = indexersQuery.error ? (
    <div className="px-5 pb-4 sm:px-6">
      <UserErrorAlert
        error={indexersQuery.error}
        pending={indexersQuery.isFetching}
        onRetry={() => void indexersQuery.refetch()}
      />
    </div>
  ) : null;
  const trackers = indexersQuery.data ?? [];
  const disabledKeys = new Set(effective.disabledIndexerIds.map(trackerIdKey));
  const selected = trackers.filter(({ id }) => !disabledKeys.has(trackerIdKey(id))).length;
  const title = section === "search" ? "Search" : section === "trackers" ? "Trackers" : "Settings";

  return (
    <div
      data-settings-panel
      aria-busy={disabled}
      className="bg-surface text-fg-1 flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <SettingsHeader
        title={title}
        onBack={section !== "general" ? () => setSection("general") : undefined}
        onClose={onClose}
        backRef={back}
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {section === "general" ? (
          <>
            <fieldset disabled={disabled} className="m-0 flex min-w-0 flex-col border-0 p-0">
              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 sm:p-6">
                <AccountSection />
                <DownloadFolderSection
                  effective={effective}
                  open={folderOpen && !disabled}
                  nextFocus={themeSelect}
                  onOpenChange={(open) => setSection(open ? "download-folder" : "general")}
                  persistPatch={persistPatch}
                />
                <div className="sm:col-span-2">
                  <ThemeSection
                    selectRef={themeSelect}
                    theme={theme}
                    setTheme={setTheme}
                    systemDark={systemDark}
                  />
                </div>
              </div>
              <button
                ref={searchButton}
                type="button"
                className={rowClass}
                disabled={disabled}
                onClick={() => setSection("search")}
              >
                <SlidersHorizontal className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
                <span className="flex-1 text-left">Manage search preferences</span>
                <ChevronRight className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                ref={trackersButton}
                type="button"
                className={rowClass}
                disabled={trackersDisabled || indexersQuery.isError}
                onClick={() => setSection("trackers")}
              >
                <Radio className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
                <span className="flex-1 text-left">Manage trackers</span>
                {!indexersQuery.isError && !disabled && trackers.length ? (
                  <span className="text-fg-3 font-normal">
                    {selected} of {trackers.length} on
                  </span>
                ) : null}
                <ChevronRight className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
              </button>
            </fieldset>
            {trackerError}
            <Link to="/auth/chilly-token" className={rowClass}>
              <SquareTerminal className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 text-left">Connect to chilly CLI &amp; MCP</span>
              <ChevronRight className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
            </Link>
            <Link to="/stremio" className={rowClass}>
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
                className="text-fg-2 size-4 shrink-0"
              >
                <path d="M12 0a1.2 1.2 0 0 0-.85.354L.353 11.15c-.47.47-.47 1.227 0 1.697L11.15 23.647a1.2 1.2 0 0 0 1.7 0l10.797-10.8c.47-.47.47-1.226 0-1.696L12.85.354A1.2 1.2 0 0 0 12 0zm-1.674 7.586a.2.2 0 0 1 .002 0 .2.2 0 0 1 .129.04l5.729 4.214a.2.2 0 0 1 0 .323l-5.73 4.213a.2.2 0 0 1-.317-.16v-8.43a.2.2 0 0 1 .187-.2z" />
              </svg>
              <span className="flex-1 text-left">Connect to Stremio</span>
              <ChevronRight className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
            </Link>
            <div className="border-border-faint border-t px-5 py-4 text-xs sm:px-6">
              <SettingsFooter />
            </div>
          </>
        ) : section === "search" ? (
          <fieldset disabled={disabled} className="m-0 flex min-w-0 flex-col border-0 p-0">
            <SearchPreferences
              effective={effective}
              persistPatch={persistPatch}
              onReset={resetSettings}
              canUndo={!!beforeReset}
              resetDisabled={disabled || saveMutation.isPending}
              disabled={disabled}
            />
          </fieldset>
        ) : (
          <fieldset disabled={trackersDisabled} className="m-0 flex min-w-0 flex-col border-0 p-0">
            {trackerError ?? (
              <IndexersSection
                effective={effective}
                indexers={trackers}
                persistPatch={persistPatch}
                disabled={trackersDisabled}
                showSummary={false}
              />
            )}
          </fieldset>
        )}
        {saveMutation.error ? (
          <div className="px-5 py-3 sm:px-6">
            <UserErrorAlert error={saveMutation.error} />
          </div>
        ) : null}
      </div>
      {section !== "general" ? (
        <footer className="border-border-faint flex shrink-0 items-center justify-end gap-3 border-t px-5 py-3 sm:px-6">
          {section === "trackers" &&
          !indexersQuery.isError &&
          !disabled &&
          trackers.length > 0 &&
          selected === 0 ? (
            <span role="status" className="text-fg-3 mr-auto text-sm">
              Turn on a tracker to search.
            </span>
          ) : null}
          <Button variant="primary" onClick={() => setSection("general")}>
            Done
          </Button>
        </footer>
      ) : null}
    </div>
  );
}
