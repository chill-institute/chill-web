import type { Ref } from "react";
import { ArrowLeft } from "lucide-react";

import { ModalCloseButton } from "@/ui/components/modal-close-button";
import { Button } from "@/ui/components/ui/button";

function SettingsHeader({
  title,
  onBack,
  onClose,
  backRef,
  closeLabel = "Close settings",
}: {
  title: string;
  onBack?: () => void;
  onClose?: () => void;
  backRef?: Ref<HTMLButtonElement>;
  closeLabel?: string;
}) {
  return (
    <header className="border-border-faint flex shrink-0 items-center gap-2 border-b px-5 py-3 sm:px-6">
      {onBack ? (
        <span className="-ml-2 inline-flex shrink-0">
          <Button
            ref={backRef}
            variant="ghost"
            size="icon"
            aria-label="Back to settings"
            onClick={onBack}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
        </span>
      ) : null}
      <h3 className="m-0 flex-1 text-2xl">{title}</h3>
      {onClose ? <ModalCloseButton aria-label={closeLabel} onClick={onClose} /> : null}
    </header>
  );
}

export { SettingsHeader };
