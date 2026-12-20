import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronLeft, House, X } from "lucide-react";

import { Button } from "@/ui/components/ui/button";
import {
  Popover,
  PopoverArrow,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/ui/components/ui/popover";
import { Separator } from "@/ui/components/ui/separator";

import { useApi } from "../api-context";
import { folderQueryOptions } from "../queries/options";
import { DownloadFolderBreadcrumb } from "./download-folder-breadcrumb";
import { DownloadFolderList } from "./download-folder-list";
import {
  ROOT_CRUMB,
  ROOT_FOLDER_ID,
  initialFolderPath,
  type FolderCrumb,
} from "./download-folder-picker-model";

type Props = {
  open?: boolean;
  nextFocus?: RefObject<HTMLElement | null>;
  onOpenChange?: (open: boolean) => void;
  initialFolder?: FolderCrumb | null;
  renderTrigger?: (open: boolean) => ReactElement;
  triggerLabel?: string;
  purpose?: string;
  onSave: (id: bigint, folder: FolderCrumb) => void;
};

export function DownloadFolderPicker({
  open: controlledOpen,
  nextFocus,
  onOpenChange,
  initialFolder,
  renderTrigger,
  triggerLabel = "change",
  purpose = "download folder",
  onSave,
}: Props) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onOpenChange ?? setLocalOpen;
  const [container, setContainer] = useState<HTMLElement | undefined>(undefined);
  const pickerRootRef = useCallback((node: HTMLSpanElement | null) => {
    setContainer(
      node?.closest<HTMLElement>('[data-slot="drawer-content"], [data-slot="dialog-content"]') ??
        undefined,
    );
  }, []);
  const nestedInDrawer = container?.dataset.slot === "drawer-content";
  const triggerRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!container || !controlledOpen) return;
    function closePicker(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    }
    window.addEventListener("keydown", closePicker, true);
    return () => window.removeEventListener("keydown", closePicker, true);
  }, [container, controlledOpen, setOpen]);
  const trigger = renderTrigger ? (
    renderTrigger(open)
  ) : (
    <Button aria-expanded={open} aria-haspopup="dialog" size="sm" type="button">
      {triggerLabel}
    </Button>
  );

  return (
    <span ref={pickerRootRef} className="contents">
      <Popover
        modal={nestedInDrawer}
        open={open}
        onOpenChange={(next, details) => {
          if (controlledOpen && !nestedInDrawer && details.reason === "focus-out") {
            details.cancel();
            return;
          }
          setOpen(next);
        }}
      >
        <PopoverTrigger ref={triggerRef} render={trigger} />

        <PopoverContent
          finalFocus={controlledOpen === undefined ? undefined : triggerRef}
          align={container?.dataset.slot === "dialog-content" ? "end" : "center"}
          aria-label={`choose ${purpose}`}
          size="flush"
          elevation="raised"
          className="w-[296px] min-w-[296px] max-w-[296px]"
          portalContainer={nestedInDrawer ? container : undefined}
          role="dialog"
          sideOffset={8}
        >
          <PickerBody
            nextFocus={nestedInDrawer ? undefined : nextFocus}
            key={open ? "open" : "closed"}
            purpose={purpose}
            initialFolder={initialFolder ?? null}
            open={open}
            onSave={(folder) => {
              onSave(folder.id, folder);
              setOpen(false);
            }}
          />

          <PopoverArrow />
        </PopoverContent>
      </Popover>
    </span>
  );
}

function PickerBody({
  nextFocus,
  purpose,
  initialFolder,
  open,
  onSave,
}: {
  nextFocus?: RefObject<HTMLElement | null>;
  purpose: string;
  initialFolder: FolderCrumb | null;
  open: boolean;
  onSave: (folder: FolderCrumb) => void;
}) {
  const api = useApi();
  const [path, setPath] = useState<FolderCrumb[]>(() => initialFolderPath(initialFolder));
  const currentFolder = path[path.length - 1] ?? ROOT_CRUMB;

  const folderQuery = useQuery({
    ...folderQueryOptions(api, currentFolder.id),
    enabled: open,
  });

  const folders = useMemo(
    () =>
      (folderQuery.data?.files ?? []).filter(
        (file) => file.fileType === "FOLDER" && file.isShared === false,
      ),
    [folderQuery.data?.files],
  );

  const navigateInto = (folder: FolderCrumb) => {
    setPath((currentPath) => [...currentPath, folder]);
  };

  const navigateBack = () => {
    setPath((currentPath) => currentPath.slice(0, -1));
  };
  const canNavigateBack = path.length > 1;

  return (
    <div className="w-[296px] min-w-0 max-w-[296px] overflow-hidden text-sm leading-title">
      <div className="flex min-w-0 items-center gap-1 py-2 pr-2 pl-1.5">
        {canNavigateBack ? (
          <button
            aria-label="Go back to parent folder"
            data-touch-target
            className="text-fg-2 hover-hover:hover:bg-hover hover-hover:hover:text-fg-1 inline-flex size-[22px] shrink-0 items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-app"
            onClick={navigateBack}
            type="button"
          >
            <span aria-hidden="true" className="touch-target" />
            <ChevronLeft className="size-3" strokeWidth={1.75} />
          </button>
        ) : (
          <span className="text-fg-3 inline-flex size-[22px] shrink-0 items-center justify-center">
            <House
              aria-label="At Your Files root"
              className="size-3"
              role="img"
              strokeWidth={1.75}
            />
          </span>
        )}

        <DownloadFolderBreadcrumb
          path={path}
          onJump={(index) => setPath(path.slice(0, index + 1))}
        />

        <PopoverClose
          aria-label="Close"
          data-touch-target
          className="text-fg-3 hover-hover:hover:bg-hover hover-hover:hover:text-fg-1 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-app"
        >
          <span aria-hidden="true" className="touch-target" />
          <X className="size-3" strokeWidth={1.75} />
        </PopoverClose>
      </div>

      <Separator />

      <DownloadFolderList
        folders={folders}
        onOpen={navigateInto}
        onRetry={() => void folderQuery.refetch()}
        state={folderQuery.status}
      />

      <Separator />

      <div className="bg-surface-2 flex justify-end px-2.5 py-2">
        <Button
          aria-label={`Use ${currentFolder.name} as ${purpose}`}
          disabled={folderQuery.status !== "success"}
          onKeyDown={(event) => {
            if (event.key === "Tab" && !event.shiftKey && nextFocus?.current) {
              event.preventDefault();
              nextFocus.current.focus();
            }
          }}
          onClick={() => onSave(currentFolder)}
          size="sm"
        >
          <Check data-icon="inline-start" />
          <ConfirmLabel current={currentFolder} />
        </Button>
      </div>
    </div>
  );
}

function ConfirmLabel({ current }: { current: FolderCrumb }) {
  if (current.id === ROOT_FOLDER_ID) return "use your files";
  if (current.name.length > 18) return "use this folder";
  return (
    <>
      use <span className="inline-block max-w-[14ch] truncate">&quot;{current.name}&quot;</span>
    </>
  );
}
