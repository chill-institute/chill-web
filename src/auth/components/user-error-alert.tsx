import { AlertCircle, LogIn, RefreshCw } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/ui/components/ui/alert";
import { Button } from "@/ui/components/ui/button";

import { useGetPutioStartURL } from "../api-context";
import { prepareSignInAgainURL } from "../auth";
import { localizeError, type LocalizedErrorRecoveryAction } from "../errors";

type UserErrorAlertProps = {
  error: unknown;
  className?: string;
  onRetry?: () => void;
  pending?: boolean;
};

function renderAction(
  action: LocalizedErrorRecoveryAction,
  onSignInAgain: () => void,
  onRetry: () => void,
  pending: boolean,
) {
  switch (action.kind) {
    case "retry":
      return (
        <Button key={action.kind} size="sm" disabled={pending} onClick={onRetry}>
          <RefreshCw />
          {action.label}
        </Button>
      );
    case "sign-in-again":
      return (
        <Button key={action.kind} size="sm" onClick={onSignInAgain}>
          <LogIn />
          {action.label}
        </Button>
      );
  }

  const exhaustive: never = action;
  throw new Error(`Unhandled recovery action: ${JSON.stringify(exhaustive)}`);
}

export function UserErrorAlert({
  error,
  className,
  onRetry,
  pending = false,
}: UserErrorAlertProps) {
  const getPutioStartURL = useGetPutioStartURL();
  const localized = localizeError(error);
  const suggestion = localized.recoverySuggestion;

  const actions = suggestion?.actions ?? [];
  const recovery: readonly LocalizedErrorRecoveryAction[] =
    onRetry && !actions.some((action) => action.kind === "retry")
      ? [{ kind: "retry", label: "retry" }, ...actions]
      : actions;
  const handleSignInAgain = () => {
    window.location.assign(prepareSignInAgainURL(getPutioStartURL));
  };

  return (
    <Alert variant="destructive" className={className}>
      <AlertCircle />
      <AlertTitle>{localized.message}</AlertTitle>
      {suggestion?.description ? (
        <AlertDescription>{suggestion.description}</AlertDescription>
      ) : null}
      {recovery.length ? (
        <div className="col-start-2 mt-2 flex flex-wrap gap-2">
          {recovery.map((action) =>
            renderAction(
              action,
              handleSignInAgain,
              onRetry ?? (() => window.location.reload()),
              pending,
            ),
          )}
        </div>
      ) : null}
    </Alert>
  );
}
