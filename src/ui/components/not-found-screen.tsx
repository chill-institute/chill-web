import { ArrowLeft, Compass } from "lucide-react";
import type { ReactNode } from "react";

import { StatusPanel } from "./status-panel";
import { Button, ButtonLink } from "./ui/button";

type NotFoundScreenProps = {
  homeHref?: string;
  homeLabel?: string;
  children?: ReactNode;
};

function NotFoundScreen({ homeHref = "/", homeLabel = "go home", children }: NotFoundScreenProps) {
  return (
    <StatusPanel
      icon={<Compass />}
      title="page not found"
      description="nothing lives at this address. it may have moved, or the link is mistyped."
    >
      {children}
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => window.history.back()}>
          <ArrowLeft data-icon="inline-start" />
          go back
        </Button>
        <ButtonLink href={homeHref}>{homeLabel}</ButtonLink>
      </div>
    </StatusPanel>
  );
}

export { NotFoundScreen };
