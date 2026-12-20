import { useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Code, ConnectError } from "@connectrpc/connect";

import {
  bingeMediaTypeLabel,
  bingeTitleLabel,
  normalizeIMDbId,
  pastedTitlePick,
  type BingeTitlePick,
} from "@/binges/lib/types";
import {
  BINGE_TITLE_SEARCH_MIN_LENGTH,
  bingeTitleSearchTerm,
  normalizeBingeTitleQuery,
} from "@/binges/queries/options";
import { useBingeTitleSearch, useFindBingeTitles } from "@/binges/queries/binges";
import { useIsDesktop } from "@/ui/hooks/use-is-desktop";
import { cn } from "@/ui/lib/cn";
import { useMountEffect } from "@/ui/hooks/use-effects";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/ui/components/ui/input-group";
import { Spinner } from "@/ui/components/ui/spinner";

const SEARCH_DEBOUNCE_MS = 300;

type Props = {
  error?: string;
  items: readonly BingeTitlePick[];
  disabled: boolean;
  onAdd: (pick: BingeTitlePick) => void;
};

function searchErrorMessage(error: unknown): string {
  if (error instanceof ConnectError) {
    if (error.code === Code.PermissionDenied) return "only curators can search titles";
    if (error.code === Code.Unavailable) return "title search is temporarily unavailable";
  }
  return "title search failed";
}

export function BingeTitleAdder({ error, items, disabled, onAdd }: Props) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const retrying = useRef<string | null>(null);
  const request = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = useId();
  const desktop = useIsDesktop();
  useMountEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  });
  const pastedId = normalizeIMDbId(text);
  const search = useBingeTitleSearch(pastedId ? "" : query);
  const findTitles = useFindBingeTitles();

  const updateText = (value: string) => {
    setText(value);
    request.current++;
    setHighlight(0);
    setFocused(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setQuery(value), SEARCH_DEBOUNCE_MS);
  };
  const matches = search.data?.matches ?? [];
  const searching = normalizeBingeTitleQuery(query).length >= BINGE_TITLE_SEARCH_MIN_LENGTH;
  const matchesAreForText =
    bingeTitleSearchTerm(query) === bingeTitleSearchTerm(text) && !search.isPlaceholderData;
  const pending = searching && (!matchesAreForText || search.isPending || search.isFetching);
  const open = focused && (pastedId !== "" || (searching && text.length > 0));
  const added = (pick: BingeTitlePick) => items.some((item) => item.imdbId === pick.imdbId);
  const results = pastedId
    ? [pastedTitlePick(pastedId)]
    : matchesAreForText && !search.error
      ? matches
      : [];
  const choices = results.filter((pick) => !added(pick));
  const active = choices[highlight] ?? choices[0];
  const optionId = (pick: BingeTitlePick) => listId + "-" + pick.imdbId;
  const dismiss = () => {
    request.current++;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setFocused(false);
  };

  const add = (pick: BingeTitlePick) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setText("");
    request.current++;
    setHighlight(0);
    setQuery("");
    onAdd(pick);
  };

  const addFirstMatchForText = async () => {
    const submitted = text;
    const token = ++request.current;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setQuery(submitted);
    const found = await findTitles(submitted).catch(() => []);
    const first = found.find((pick) => !added(pick));
    if (first && token === request.current) add(first);
  };

  return (
    <div className="relative flex min-w-0 flex-col gap-2">
      <label htmlFor={listId + "-input"} className="text-sm font-medium">
        add a title
      </label>
      <InputGroup className="h-10">
        <InputGroupAddon>
          <Plus aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          id={`${listId}-input`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${listId}-error` : undefined}
          onFocus={() => {
            setFocused(true);
            setQuery(text);
          }}
          onBlur={() => {
            dismiss();
            setQuery("");
          }}
          onClick={() => {
            if (!focused) {
              setFocused(true);
              setQuery(text);
            }
          }}
          aria-activedescendant={open && active ? optionId(active) : undefined}
          placeholder={
            desktop
              ? "Search movies and TV shows or paste an IMDb link"
              : "Search or paste an IMDb link"
          }
          value={text}
          aria-controls={open && results.length ? listId : undefined}
          aria-autocomplete="list"
          role="combobox"
          data-results-open={open}
          aria-expanded={open && results.length > 0}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => updateText(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              dismiss();
              return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (!choices.length) return;
              event.preventDefault();
              setFocused(true);
              const step = event.key === "ArrowDown" ? 1 : -1;
              const next = open ? (highlight + step + choices.length) % choices.length : 0;
              const pick = choices[next];
              if (pick) {
                setHighlight(next);
                document.getElementById(optionId(pick))?.scrollIntoView({ block: "nearest" });
              }
              return;
            }
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (active && open) {
              add(active);
              return;
            }
            if (pastedId) {
              add(pastedTitlePick(pastedId));
              return;
            }
            if (!open) setFocused(true);
            const term = bingeTitleSearchTerm(text);
            if (retrying.current === term) return;
            if (matchesAreForText && search.error) {
              request.current++;
              retrying.current = term;
              void search.refetch().finally(() => {
                if (retrying.current === term) retrying.current = null;
              });
              return;
            }
            if (!matchesAreForText || search.isPending) void addFirstMatchForText();
          }}
        />
      </InputGroup>
      {error ? (
        <p id={`${listId}-error`} className="text-error-text m-0 text-xs">
          {error}
        </p>
      ) : null}
      {open ? (
        <div
          id={results.length ? listId : undefined}
          role={results.length ? "listbox" : undefined}
          aria-busy={pending ? true : undefined}
          onMouseDown={(event) => event.preventDefault()}
          className={cn(
            "border-border-strong bg-surface shadow-press z-10 max-h-72 overflow-y-auto overscroll-contain rounded border p-1",
            desktop && items.length >= 2 ? "absolute inset-x-0 top-full mt-1 max-h-60" : "relative",
          )}
        >
          {!pastedId && matchesAreForText && search.error ? (
            <p role="alert" className="text-error-text m-0 p-2 text-sm">
              {searchErrorMessage(search.error)}. press Enter to retry.
            </p>
          ) : results.length ? (
            results.map((pick) => {
              const duplicate = added(pick);
              const kind = bingeMediaTypeLabel(pick.mediaType);
              return (
                <button
                  type="button"
                  role="option"
                  key={pick.imdbId}
                  id={optionId(pick)}
                  tabIndex={-1}
                  aria-selected={active === pick}
                  disabled={duplicate}
                  onPointerMove={() => {
                    const index = choices.indexOf(pick);
                    if (index >= 0) setHighlight(index);
                  }}
                  onClick={() => add(pick)}
                  className="aria-selected:bg-hover flex w-full cursor-pointer items-center gap-3 rounded-sm p-2 text-left disabled:cursor-default disabled:bg-surface-2"
                >
                  {pastedId ? (
                    <span className="text-sm">
                      add <span>{pastedId}</span>
                    </span>
                  ) : (
                    <>
                      {pick.posterUrl ? (
                        <img
                          alt=""
                          src={pick.posterUrl}
                          loading="lazy"
                          className="h-12 w-8 shrink-0 rounded-sm object-cover"
                        />
                      ) : (
                        <span className="bg-surface-2 h-12 w-8 shrink-0 rounded-sm" />
                      )}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-fg-1 wrap-anywhere">
                          {bingeTitleLabel(pick.title, pick.year)}
                        </span>
                        <span className="text-fg-3 text-sm">
                          {kind}
                          {kind ? " · " : ""}
                          {pick.imdbId}
                        </span>
                      </span>
                    </>
                  )}
                  {duplicate ? (
                    <span className="text-fg-3 ml-auto text-sm">already added</span>
                  ) : !pastedId ? (
                    <span className="text-fg-3 text-sm">+ add</span>
                  ) : null}
                </button>
              );
            })
          ) : pending ? (
            <p role="status" className="text-fg-3 m-0 flex items-center gap-2 px-2.5 py-2 text-xs">
              <Spinner className="size-3" /> searching…
            </p>
          ) : (
            <p role="status" className="text-fg-3 m-0 px-2.5 py-2 text-xs">
              no titles found
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
