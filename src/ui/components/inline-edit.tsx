import type { ComponentProps, ReactNode } from "react";
import { Pencil } from "lucide-react";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

const inlineField =
  "pr-7 rounded border-transparent bg-transparent pl-2 py-1 hover-hover:hover:bg-hover focus-visible:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring-focus dark:focus-visible:ring-ring-focus dark:bg-transparent dark:hover-hover:hover:bg-hover dark:focus-visible:bg-surface-2";
const inlineTitle =
  inlineField + " h-auto font-serif text-2xl leading-tight tracking-heading sm:text-3xl";
const inlineNote = inlineField + " min-h-0 resize-none text-fg-2 sm:text-base";

function InlineEdit({ children }: { children: ReactNode }) {
  return (
    <div className="group/edit relative -mx-2 -my-1">
      {children}
      <Pencil
        aria-hidden="true"
        className="text-fg-3 pointer-events-none absolute top-1/2 right-2 hidden size-3.5 -translate-y-1/2 pointer-coarse:block pointer-coarse:text-fg-4 hover-hover:group-hover/edit:block group-focus-within/edit:invisible"
      />
    </div>
  );
}
export function InlineTitle(props: Omit<ComponentProps<typeof Input>, "className">) {
  return (
    <InlineEdit>
      <Input {...props} className={inlineTitle} />
    </InlineEdit>
  );
}
export function InlineNote(props: Omit<ComponentProps<typeof Textarea>, "className">) {
  return (
    <InlineEdit>
      <Textarea {...props} className={inlineNote} />
    </InlineEdit>
  );
}
