import type { RefObject } from "react";
import { Folder } from "lucide-react";
import { match } from "ts-pattern";

import { DownloadFolderPicker } from "@/auth/components/download-folder-picker";
import { SettingsSection } from "@/ui/components/settings-section";
import { Skeleton } from "@/ui/components/ui/skeleton";
import type { ChillSettings } from "@/lib/types";

import { UserErrorAlert } from "@/auth/components/user-error-alert";
import { useDownloadFolderQuery } from "@/auth/queries/download-folder";
import type { PersistPatch } from "./types";

function DownloadFolderSection({
  effective,
  persistPatch,
  open,
  onOpenChange,
  nextFocus,
}: {
  effective: ChillSettings;
  persistPatch: PersistPatch;
  open: boolean;
  nextFocus: RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
}) {
  const downloadFolderQuery = useDownloadFolderQuery();
  const content = match(downloadFolderQuery)
    .with({ status: "pending" }, () => <Skeleton className="h-9 w-full" />)
    .with({ status: "error" }, (query) => (
      <UserErrorAlert
        error={query.error}
        pending={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    ))
    .with({ status: "success" }, (dq) => {
      const hasMatchingFolder =
        effective.download.folderId === undefined ||
        dq.data.folder?.id === effective.download.folderId;

      if (!hasMatchingFolder) {
        return <Skeleton className="h-9 w-full" />;
      }

      const folderName = dq.data.folder?.name ?? "no folder selected";
      return (
        <DownloadFolderPicker
          initialFolder={dq.data.folder}
          open={open}
          nextFocus={nextFocus}
          onOpenChange={onOpenChange}
          onSave={(id) => persistPatch({ download: { folderId: id } })}
          renderTrigger={(open) => (
            <button
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-label={`Change download folder: ${folderName}`}
              title={folderName}
              className="border-border-control bg-surface hover-hover:hover:bg-hover focus-visible:ring-ring-focus focus-visible:ring-offset-app flex h-9 w-full cursor-pointer items-center gap-2 rounded border px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:bg-surface-2/30"
              type="button"
            >
              <Folder className="text-fg-2 size-4 shrink-0" aria-hidden="true" />
              <span className="text-fg-1 min-w-0 flex-1 truncate text-left">{folderName}</span>
              <span className="text-fg-3 hover-hover:hover:text-fg-1 shrink-0">
                {dq.data.folder ? "change" : "choose"}
              </span>
            </button>
          )}
        />
      );
    })
    .exhaustive();

  return <SettingsSection title="Download folder">{content}</SettingsSection>;
}

export { DownloadFolderSection };
