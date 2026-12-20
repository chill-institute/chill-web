import { useLayoutEffect, useRef, useState } from "react";
import { GripVertical, Trash2 } from "lucide-react";

import { bingeMediaTypeLabel, type BingeItemDraft } from "@/binges/lib/types";
import { cn } from "@/ui/lib/cn";
import { IconButton } from "@/ui/components/icon-button";
import { InlineNote } from "@/ui/components/inline-edit";

type Props = {
  items: BingeItemDraft[];
  itemErrors: Record<string, string>;
  unresolvedErrors: Record<string, string>;
  disabled: boolean;
  onComment: (key: string, comment: string) => void;
  onRemove: (key: string) => void;
  onMove: (key: string, to: number) => void;
};

const ROW_SELECTOR = '[data-slot="binge-editor-item"]';

export function BingeEditorList({
  items,
  itemErrors,
  unresolvedErrors,
  disabled,
  onComment,
  onRemove,
  onMove,
}: Props) {
  const listRef = useRef<HTMLOListElement>(null);
  const count = useRef(items.length);
  useLayoutEffect(() => {
    if (items.length > count.current)
      listRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
    count.current = items.length;
  }, [items.length]);
  const [drag, setDrag] = useState<{ key: string; to: number } | null>(null);
  const dropIndex = (clientY: number, from: number) => {
    const rows = Array.from(listRef.current?.querySelectorAll(ROW_SELECTOR) ?? []);
    const before = rows.findIndex((row) => {
      const box = row.getBoundingClientRect();
      return clientY < box.top + box.height / 2;
    });
    if (before === -1) return rows.length - 1;
    return before > from ? before - 1 : before;
  };

  const moveAndKeepFocus = (key: string, to: number) => {
    const rows = Array.from(listRef.current?.querySelectorAll(ROW_SELECTOR) ?? []);
    const tops = rows.map((row) => row.getBoundingClientRect().top);
    onMove(key, to);
    requestAnimationFrame(() => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      rows.forEach((row, i) => {
        const offset = (tops[i] ?? 0) - row.getBoundingClientRect().top;
        if (offset)
          row.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], {
            duration: 180,
            easing: "ease-out",
          });
      });
    });
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-handle="${key}"]`)?.focus(),
    );
  };

  if (items.length === 0) {
    return (
      <div className="text-fg-3 py-8 text-center text-sm">search above to add the first title</div>
    );
  }

  const from = items.findIndex((entry) => entry.key === drag?.key);
  return (
    <ol ref={listRef} aria-label="titles in this binge" className="m-0 flex list-none flex-col p-0">
      {items.map((item, index) => {
        const name = item.title || item.imdbId;
        const kind = bingeMediaTypeLabel(item.mediaType);

        const commentError = itemErrors[item.key];
        const error = commentError ?? unresolvedErrors[item.key];
        const description = error ? `${item.key}-error` : undefined;
        return (
          <li
            key={item.key}
            data-slot="binge-editor-item"
            className={cn(
              "border-border-faint relative flex items-center gap-2 border-b py-4 last:border-b-0 last:pb-0 sm:gap-4 sm:py-5",
              drag?.key === item.key && "opacity-50",
              drag?.to === index &&
                from > index &&
                "before:bg-fg-1 before:absolute before:inset-x-0 before:top-0 before:h-0.5",
              drag?.to === index &&
                from < index &&
                "after:bg-fg-1 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5",
            )}
          >
            <button
              type="button"
              data-handle={item.key}
              aria-label={`move ${name}, position ${index + 1} of ${items.length}`}
              disabled={disabled}
              className="-ml-2 self-stretch text-fg-3 hover-hover:hover:text-fg-1 focus-visible:ring-ring-focus flex w-8 shrink-0 cursor-grab touch-none items-center justify-center focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset active:cursor-grabbing"
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                setDrag({ key: item.key, to: index });
              }}
              onPointerMove={(event) => {
                if (drag?.key !== item.key) return;
                const to = dropIndex(event.clientY, index);
                if (to !== drag.to) setDrag({ key: item.key, to });
              }}
              onPointerUp={(event) => {
                const to = dropIndex(event.clientY, index);
                if (drag?.key === item.key && to !== index) moveAndKeepFocus(item.key, to);
                setDrag(null);
              }}
              onLostPointerCapture={() => setDrag(null)}
              data-vaul-no-drag=""
              aria-keyshortcuts="ArrowUp ArrowDown"
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp" && index > 0) {
                  event.preventDefault();
                  moveAndKeepFocus(item.key, index - 1);
                }
                if (event.key === "ArrowDown" && index < items.length - 1) {
                  event.preventDefault();
                  moveAndKeepFocus(item.key, index + 1);
                }
              }}
            >
              <GripVertical className="size-4" aria-hidden="true" />
            </button>
            <span className="bg-surface-2 border-border-strong relative self-start aspect-[2/3] w-11 shrink-0 overflow-hidden rounded-sm border sm:w-14">
              {item.posterUrl ? (
                <img
                  src={item.posterUrl}
                  alt=""
                  decoding="async"
                  loading="lazy"
                  className="absolute inset-0 size-full object-cover"
                />
              ) : null}
            </span>
            <div className="-mt-0.5 flex min-w-0 flex-1 flex-col gap-2 self-start">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-fg-1 font-serif text-lg leading-tight tracking-heading wrap-anywhere sm:text-xl">
                  {name}
                </span>
                <span className="text-fg-3 inline-flex items-baseline gap-1.5 text-sm">
                  {item.year > 0 ? item.year : null}
                  {item.year > 0 && kind ? <span aria-hidden="true">·</span> : null}
                  {kind}
                </span>
              </div>
              <InlineNote
                aria-label={`note for ${name}`}
                aria-invalid={commentError ? true : undefined}
                aria-describedby={commentError ? description : undefined}
                placeholder="Add a note"
                value={item.comment}
                disabled={disabled}
                rows={1}
                onChange={(event) => onComment(item.key, event.target.value)}
              />
              {error ? (
                <p id={description} className="text-error-text m-0 text-xs">
                  {error}
                </p>
              ) : null}
            </div>
            <IconButton
              type="button"
              aria-label={`remove ${name}`}
              data-unresolved={error && !commentError ? "" : undefined}
              aria-describedby={commentError ? undefined : description}
              disabled={disabled}
              onClick={() => onRemove(item.key)}
            >
              <Trash2 />
            </IconButton>
          </li>
        );
      })}
    </ol>
  );
}
