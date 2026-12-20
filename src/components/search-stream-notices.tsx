import { AlertCircle } from "lucide-react";

import type { SearchStreamFailureInfo } from "@/lib/search-stream";
import { Alert, AlertDescription, AlertTitle } from "@/ui/components/ui/alert";
import { Button } from "@/ui/components/ui/button";

function SearchStreamUpdate({
  hiddenCount,
  onUpdate,
}: {
  hiddenCount: number;
  onUpdate: () => void;
}) {
  return (
    <div
      data-slot="search-stream-update"
      className="border-border-strong bg-surface-2 text-fg-2 flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-sm"
    >
      <span role="status">
        Found {hiddenCount} more {hiddenCount === 1 ? "result" : "results"}
      </span>
      <Button size="sm" onClick={onUpdate}>
        Update
      </Button>
    </div>
  );
}

function SearchStreamError({
  error,
  onRetry,
  className,
}: {
  error: SearchStreamFailureInfo;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <Alert variant="destructive" className={className}>
      <AlertCircle />
      <AlertTitle>{error.message}</AlertTitle>
      {error.retryable && onRetry ? (
        <AlertDescription>
          <div className="mt-2">
            <Button size="sm" onClick={onRetry}>
              try again
            </Button>
          </div>
        </AlertDescription>
      ) : null}
    </Alert>
  );
}

export { SearchStreamError, SearchStreamUpdate };
