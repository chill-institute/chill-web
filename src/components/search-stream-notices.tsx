import { AlertCircle } from "lucide-react";

import type { SearchStreamFailureInfo } from "@/lib/search-stream";
import { Alert, AlertDescription, AlertTitle } from "@/ui/components/ui/alert";
import { Button } from "@/ui/components/ui/button";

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

export { SearchStreamError };
