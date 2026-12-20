import type { ElementType, ReactNode } from "react";
import { FullscreenCenter } from "./fullscreen-center";
import { cn } from "../lib/cn";

type PagePanelProps = {
  slot: "auth-page" | "status-panel";
  emblem?: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  as?: ElementType;
  contentClassName?: string;
  className?: string;
};

export function PagePanel({
  slot,
  emblem,
  title,
  description,
  children,
  as,
  contentClassName,
  className,
}: PagePanelProps) {
  const branded = slot === "auth-page";
  return (
    <FullscreenCenter as={as} contentClassName={cn("max-w-[480px]", contentClassName)}>
      <div
        data-slot={slot}
        className={cn(
          "border-border-strong bg-surface shadow-press w-full overflow-hidden rounded-xl border",
          className,
        )}
      >
        {emblem || title || description ? (
          <div
            className={cn(
              "border-border-strong flex flex-col items-center border-b px-7 py-6 text-center",
              branded ? "gap-5 sm:gap-6" : "gap-4",
            )}
          >
            {emblem}
            <div className="w-full min-w-0 wrap-break-word">
              {title ? (
                <h1
                  className={cn(
                    "m-0",
                    branded
                      ? "text-[1.625rem] leading-none sm:text-4xl"
                      : "text-2xl leading-tight sm:text-3xl",
                  )}
                >
                  {title}
                </h1>
              ) : null}
              {description ? (
                <p className="text-fg-3 mx-auto mt-1 max-w-prose text-sm leading-tight">
                  {description}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        {children ? <div className="flex flex-col gap-4 px-7 py-6">{children}</div> : null}
      </div>
    </FullscreenCenter>
  );
}
