import type { RefObject } from "react";

import { SettingsHeader } from "@/components/settings-panel/settings-header";
import { TrackerList } from "@/components/tracker-list";
import type { TrackerOutcome } from "@/lib/trackers";
import type { UserIndexer } from "@/lib/types";
import { ResponsiveModal } from "@/ui/components/responsive-modal";
import { Button } from "@/ui/components/ui/button";
import { useIsDesktop } from "@/ui/hooks/use-is-desktop";

type TrackerModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  indexers: readonly UserIndexer[];
  disabledIndexerIds: readonly string[];
  onChange: (disabledIndexerIds: string[]) => void;
  disabled?: boolean;
  lastSearch?: readonly TrackerOutcome[];
  liveTrackers?: readonly TrackerOutcome[];
};

function TrackerModal({
  open,
  onOpenChange,
  returnFocusRef,
  indexers,
  disabledIndexerIds,
  onChange,
  disabled = false,
  lastSearch,
  liveTrackers,
}: TrackerModalProps) {
  const isDesktop = useIsDesktop();
  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      returnFocusRef={returnFocusRef}
      title="Trackers"
      description="choose which trackers to search."
      desktopContentClassName="top-1/2 left-1/2 w-[min(92vw,560px)] -translate-x-1/2 -translate-y-1/2"
      drawerContentClassName="data-[vaul-drawer-direction=bottom]:max-h-[92dvh] data-[vaul-drawer-direction=bottom]:mt-0 overflow-hidden"
      drawerContentVariant="raised"
    >
      <section
        data-page="trackers"
        className={
          isDesktop
            ? "border-border-strong bg-surface text-fg-1 shadow-modal relative flex max-h-[min(85dvh,900px)] flex-col overflow-hidden rounded-xl border border-solid"
            : "bg-surface text-fg-1 relative flex max-h-[92dvh] flex-col overflow-hidden"
        }
      >
        <SettingsHeader
          title="Trackers"
          closeLabel="Close trackers"
          onClose={() => onOpenChange(false)}
        />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <TrackerList
            indexers={indexers}
            disabledIndexerIds={disabledIndexerIds}
            onChange={onChange}
            disabled={disabled}
            lastSearch={lastSearch}
            liveTrackers={liveTrackers}
          />
        </div>
        <footer className="border-border-faint flex shrink-0 items-center justify-end gap-3 border-t px-5 py-3 sm:px-6">
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </footer>
      </section>
    </ResponsiveModal>
  );
}

export { TrackerModal, type TrackerModalProps };
