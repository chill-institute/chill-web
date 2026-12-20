import { ExternalLink, RefreshCw, ServerCrash } from "lucide-react";

import { publicLinks } from "../lib/public-links";
import { StatusPanel } from "./status-panel";
import { Button, ButtonLink } from "./ui/button";

type BackendUnavailableScreenProps = {
  onRetry?: () => Promise<unknown> | void;
  reloadAfterRetry?: boolean;
};

function BackendUnavailableScreen({
  onRetry,
  reloadAfterRetry = true,
}: BackendUnavailableScreenProps) {
  return (
    <StatusPanel
      icon={<ServerCrash />}
      tone="error"
      title="The Institute is having a moment…"
      description="We could not reach the API. This is usually a brief deploy blip, not a sign-out. Try again in a moment."
    >
      <div className="flex flex-col justify-center gap-5 sm:flex-row sm:flex-wrap sm:gap-x-2">
        <Button
          variant="primary"
          onClick={() => {
            void onRetry?.();
            if (reloadAfterRetry) window.location.reload();
          }}
        >
          <RefreshCw data-icon="inline-start" />
          {reloadAfterRetry ? "reload" : "try again"}
        </Button>
        <ButtonLink href="https://status.chill.institute/" target="_blank" rel="noreferrer">
          <ExternalLink data-icon="inline-start" />
          view status page
        </ButtonLink>
        <ButtonLink href={publicLinks.x} target="_blank" rel="noreferrer">
          <ExternalLink data-icon="inline-start" />
          updates on x
        </ButtonLink>
      </div>
    </StatusPanel>
  );
}

export { BackendUnavailableScreen };
