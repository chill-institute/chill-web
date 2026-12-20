import { useLayoutEffect, useRef, useState } from "react";
import { useLocation, useRouter } from "@tanstack/react-router";
import { Settings } from "lucide-react";

import { SettingsPanel, type SettingsSectionName } from "@/components/settings-panel";
import { IconButton } from "@/ui/components/icon-button";
import { SettingsModal } from "@/ui/components/settings-modal";

export const settingsPaths = {
  general: "/settings",
  search: "/settings/search",
  trackers: "/settings/trackers",
  "download-folder": "/settings/download-folder",
} as const satisfies Record<SettingsSectionName, string>;

type SettingsEntry = {
  section: SettingsSectionName;
  depth: 0 | 1 | 2;
  origin: "direct" | "gear" | "recovery";
};

declare module "@tanstack/react-router" {
  interface HistoryState {
    settings?: SettingsEntry;
  }
}

export function settingsMask(settings: SettingsEntry) {
  return {
    mask: { to: settingsPaths[settings.section] },
    state: { settings },
    resetScroll: false,
    hashScrollIntoView: false,
  };
}

export const recoveryTriggerId = "open-tracker-settings";

export function ShellSettingsMenu() {
  const router = useRouter();
  const entry = useLocation({
    select: (location) => {
      const settings = location.state.settings;
      return settings && location.maskedLocation?.pathname === settingsPaths[settings.section]
        ? settings
        : undefined;
    },
  });
  const [section, setSection] = useState<SettingsSectionName>("general");
  if (entry && entry.section !== section) setSection(entry.section);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!entry && returnFocus.current?.isConnected) return;
    returnFocus.current =
      (entry?.origin === "recovery" ? document.getElementById(recoveryTriggerId) : null) ??
      trigger.current;
  }, [entry]);

  function close() {
    if (!entry) return;
    if (entry.origin === "direct" && entry.depth > 0) {
      const unsubscribe = router.subscribe("onResolved", ({ toLocation }) => {
        unsubscribe();
        const parent = toLocation.state.settings;
        if (parent?.origin === "direct" && parent.depth === 0) {
          void router.navigate({ to: "/", replace: true });
        }
      });
      router.history.go(-entry.depth);
    } else if (entry.origin === "direct") {
      void router.navigate({ to: "/", replace: true });
    } else {
      router.history.go(-entry.depth);
    }
  }

  function changeSection(section: SettingsSectionName) {
    const origin = entry?.origin ?? "gear";
    const base = origin === "direct" ? 0 : 1;
    if (section === "general" && entry && entry.depth > base) {
      router.history.back();
      return;
    }
    const replace = !!entry && section === "general";
    const depth = entry && !replace ? (base === 0 ? 1 : 2) : base;
    void router.navigate({
      to: ".",
      search: true,
      hash: true,
      replace,
      ...settingsMask({ origin, section, depth }),
    });
  }

  return (
    <>
      <IconButton
        ref={trigger}
        onClick={() => changeSection("general")}
        aria-label="settings"
        className="focus-visible:ring-offset-surface"
      >
        <Settings aria-hidden="true" />
      </IconButton>
      <SettingsModal open={!!entry} returnFocusRef={returnFocus} onClose={close}>
        <SettingsPanel onClose={close} section={section} onSectionChange={changeSection} />
      </SettingsModal>
    </>
  );
}
