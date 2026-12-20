import type { ReactNode } from "react";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty";

type EmptyStateProps = {
  description?: ReactNode;
  icon: string;
  title: string;
  action?: ReactNode;
};

export function EmptyState({ description, icon, title, action }: EmptyStateProps) {
  return (
    <Empty className="flex-none gap-5 px-4 pt-[12svh]">
      <EmptyHeader className="gap-1">
        <EmptyMedia aria-hidden="true" className="mb-3 text-2xl leading-none">
          {icon}
        </EmptyMedia>
        <EmptyTitle variant="display">{title}</EmptyTitle>
        {description ? <p className="text-fg-2 m-0 text-sm">{description}</p> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
