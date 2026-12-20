import type { ComponentProps, ReactNode } from "react";
import { PagePanel } from "./page-panel";
import { cn } from "../lib/cn";

type StatusPanelProps = Omit<ComponentProps<typeof PagePanel>, "slot" | "emblem"> & {
  icon: ReactNode;
  title: ReactNode;
  tone?: "neutral" | "error";
};

const toneClassName = {
  neutral: "border-border-strong bg-surface-2 text-fg-2",
  error: "border-error-border bg-error-bg text-error-text",
} as const;

export function StatusPanel({ icon, tone = "neutral", ...props }: StatusPanelProps) {
  const emblem = (
    <div
      aria-hidden="true"
      className={cn(
        "flex size-14 items-center justify-center rounded-full border [&_svg]:size-7",
        toneClassName[tone],
      )}
    >
      {icon}
    </div>
  );
  return <PagePanel slot="status-panel" emblem={emblem} {...props} />;
}
