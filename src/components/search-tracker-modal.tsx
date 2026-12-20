import { TrackerModal, type TrackerModalProps } from "@/components/tracker-modal";
import { isSearchRedesignEnabled } from "@/lib/search-mode";
import type { UserSettings } from "@/lib/types";

function SearchTrackerModal({
  settings,
  ...props
}: TrackerModalProps & { settings: UserSettings | undefined }) {
  if (!isSearchRedesignEnabled(settings)) return null;
  return <TrackerModal {...props} />;
}

export { SearchTrackerModal };
