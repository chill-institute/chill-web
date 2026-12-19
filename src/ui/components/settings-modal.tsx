import type { ReactNode } from "react";

import { ModalCloseButton } from "./modal-close-button";
import { ResponsiveModal } from "./responsive-modal";
import { useIsDesktop } from "../hooks/use-is-desktop";

type SettingsModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  description: string;
  title?: string;
  showHeader?: boolean;
  children: ReactNode | ((controls: { close: () => void }) => ReactNode);
};

function SettingsModalBody({
  isDesktop,
  onClose,
  title,
  showHeader,
  children,
}: {
  isDesktop: boolean;
  onClose: () => void;
  title: string;
  showHeader: boolean;
  children: ReactNode | ((controls: { close: () => void }) => ReactNode);
}) {
  const content = typeof children === "function" ? children({ close: onClose }) : children;
  return (
    <section
      data-page="settings"
      className={
        isDesktop
          ? "border-border-strong bg-surface text-fg-1 shadow-modal relative flex max-h-[min(85dvh,900px)] flex-col overflow-hidden rounded-xl border border-solid"
          : "bg-surface text-fg-1 relative flex max-h-[92dvh] flex-col overflow-hidden"
      }
    >
      {showHeader ? (
        <>
          <div className="border-border-faint flex shrink-0 items-center justify-between gap-4 border-b px-5 py-4 sm:px-6">
            <h3 className="m-0 text-2xl">{title}</h3>
            <ModalCloseButton onClick={onClose} aria-label="Close settings" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{content}</div>
        </>
      ) : (
        content
      )}
    </section>
  );
}

export function SettingsModal({
  open,
  onOpenChange,
  description,
  title = "settings",
  showHeader = true,
  children,
}: SettingsModalProps) {
  const isDesktop = useIsDesktop();
  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title="Settings"
      description={description}
      desktopContentClassName="top-1/2 left-1/2 w-[min(92vw,560px)] -translate-x-1/2 -translate-y-1/2"
      drawerContentClassName="max-h-[92dvh] overflow-hidden"
      drawerContentVariant="raised"
    >
      <SettingsModalBody
        isDesktop={isDesktop}
        onClose={() => onOpenChange(false)}
        title={title}
        showHeader={showHeader}
      >
        {children}
      </SettingsModalBody>
    </ResponsiveModal>
  );
}
