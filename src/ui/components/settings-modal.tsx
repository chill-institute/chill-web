import type { ReactNode, RefObject } from "react";

import { ResponsiveModal } from "./responsive-modal";
import { useIsDesktop } from "../hooks/use-is-desktop";

type SettingsModalProps = {
  open: boolean;
  returnFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
};

export function SettingsModal({ open, returnFocusRef, onClose, children }: SettingsModalProps) {
  const isDesktop = useIsDesktop();
  return (
    <ResponsiveModal
      visibleTitle
      open={open}
      returnFocusRef={returnFocusRef}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Settings"
      description="Adjust your chill preferences, download folder, and search filters."
      desktopContentClassName="top-1/2 left-1/2 w-[min(92vw,560px)] -translate-x-1/2 -translate-y-1/2"
      drawerContentClassName="data-[vaul-drawer-direction=bottom]:max-h-[92dvh] data-[vaul-drawer-direction=bottom]:mt-0 overflow-hidden"
      drawerContentVariant="raised"
    >
      <section
        data-page="settings"
        className={
          isDesktop
            ? "border-border-strong bg-surface text-fg-1 shadow-modal relative flex max-h-[min(85dvh,900px)] flex-col overflow-hidden rounded-xl border border-solid"
            : "bg-surface text-fg-1 relative flex max-h-[92dvh] flex-col overflow-hidden"
        }
      >
        {children}
      </section>
    </ResponsiveModal>
  );
}
