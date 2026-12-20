import { sessionExpiring } from "@/auth/auth-failure";
import { useProfileQuery } from "@/auth/queries/profile";
import { preserveDraft, type InterruptedDraft } from "../lib/interrupted-draft";
import { holdBackgroundUpdates } from "@/lib/pwa-update";
import { useLayoutEffect, useRef, useState } from "react";
import { Code, ConnectError } from "@connectrpc/connect";
import { BingeItemsUnresolvedSchema } from "@chill-institute/contracts/chill/v4/api_pb";
import { Trash2 } from "lucide-react";

import { localizeError } from "@/auth/errors";
import {
  useDeleteBinge,
  useLoadLatestBinge,
  useSaveBinge,
  useSetCuratorName,
} from "@/binges/queries/binges";
import {
  bingeDraftToInput,
  bingeToDraft,
  moveDraftItem,
  normalizeCuratorName,
  normalizeIMDbId,
  validateBingeDraft,
  type Binge,
  type BingeDraft,
  type BingeDraftErrors,
  type BingeTitlePick,
} from "@/binges/lib/types";
import { InlineNote, InlineTitle } from "@/ui/components/inline-edit";
import { BingeEditorList } from "@/binges/components/binge-editor-list";
import { BingeTitleAdder } from "@/binges/components/binge-title-adder";
import { ModalCloseButton } from "@/ui/components/modal-close-button";
import { ResponsiveModal } from "@/ui/components/responsive-modal";
import { Button } from "@/ui/components/ui/button";
import { Field, FieldLabel } from "@/ui/components/ui/field";
import { Input } from "@/ui/components/ui/input";

type Props = {
  binge?: Binge;
  recovered?: InterruptedDraft;
  curatorName: string | undefined;
  onClose: () => void;
  onSaved: (binge: Binge) => void;
  onDeleted: (id: string) => void;
};

const NO_ERRORS: BingeDraftErrors = { itemErrors: {} };

let itemKeyCounter = 0;
function newItemKey() {
  itemKeyCounter += 1;
  return `item-${itemKeyCounter}`;
}

function EditorError({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-error-text m-0 text-sm">
      {localizeError(error).message}
    </p>
  );
}

function isNameTaken(error: unknown): boolean {
  return error instanceof ConnectError && error.code === Code.AlreadyExists;
}

function isConflict(error: unknown): boolean {
  return error instanceof ConnectError && error.code === Code.FailedPrecondition;
}

const NO_UNRESOLVED: ReadonlySet<string> = new Set();

function unresolvedImdbIds(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ConnectError) || error.code !== Code.InvalidArgument) {
    return NO_UNRESOLVED;
  }
  const ids = error.findDetails(BingeItemsUnresolvedSchema).flatMap((detail) => detail.imdbIds);
  return ids.length > 0 ? new Set(ids) : NO_UNRESOLVED;
}

function unresolvedMessage(count: number): string {
  return count === 1
    ? "1 title could not be found. remove or replace the marked title."
    : `${count} titles could not be found. remove or replace the marked titles.`;
}

function requestMessage(error: unknown): string | null {
  if (error instanceof ConnectError && error.code === Code.InvalidArgument) {
    return error.rawMessage;
  }
  return null;
}

export function BingeEditor({
  binge,
  curatorName: initialName,
  recovered,
  onClose,
  onSaved,
  onDeleted,
}: Props) {
  const [curatorName, setCuratorName] = useState(initialName ?? "");
  const [base, setBase] = useState<Binge | undefined>(binge);
  const [draftVersion, setDraftVersion] = useState(0);
  const [draft, setDraft] = useState<BingeDraft>(() =>
    recovered
      ? {
          ...recovered.draft,
          items: recovered.draft.items.map((item) => ({ ...item, key: newItemKey() })),
        }
      : bingeToDraft(binge, newItemKey),
  );
  const [attempt, setAttempt] = useState(0);
  const [confirmation, setConfirmation] = useState<"delete" | "discard" | null>(null);
  const fields = useRef<HTMLDivElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [editingName, setEditingName] = useState(
    curatorName.trim().length === 0 || (recovered !== undefined && recovered.name !== curatorName),
  );
  const [nameDraft, setNameDraft] = useState(recovered?.name ?? curatorName);
  const profile = useProfileQuery();
  const [expired, setExpired] = useState(false);
  const [announcement, announce] = useState(recovered ? "Draft restored" : "");
  const rename = useRef<HTMLButtonElement>(null);
  const save = useSaveBinge();
  const remove = useDeleteBinge();
  const setName = useSetCuratorName();
  const loadLatest = useLoadLatestBinge();
  const busy = save.isPending || remove.isPending || setName.isPending || loadLatest.isPending;
  const editing = base !== undefined;
  const needsName = curatorName.trim().length === 0 || editingName;

  const errors = attempt ? (validateBingeDraft(draft) ?? NO_ERRORS) : NO_ERRORS;
  const name = needsName ? normalizeCuratorName(nameDraft) : undefined;
  const dirty =
    nameDraft !== curatorName ||
    draft.title !== (base?.title ?? "") ||
    draft.blurb !== (base?.blurb ?? "") ||
    draft.items.length !== (base?.items.length ?? 0) ||
    draft.items.some((item, index) => {
      const original = base?.items[index];
      return item.imdbId !== original?.imdbId || item.comment !== original.comment;
    });

  useLayoutEffect(() => {
    if (!dirty) return;
    function interrupt(event: Event) {
      if (!preserveDraft(profile.data?.userId, base, draft, nameDraft)) {
        event.preventDefault();
        setExpired(true);
      }
    }
    window.addEventListener(sessionExpiring, interrupt);
    return () => window.removeEventListener(sessionExpiring, interrupt);
  }, [dirty, profile.data?.userId, base, draft, nameDraft]);

  const requestClose = () => {
    if (busy) return;
    if (confirmation) setConfirmation(null);
    else if (dirty) setConfirmation("discard");
    else onClose();
  };

  useLayoutEffect(() => {
    if (confirmation) {
      keep.current?.focus();
    } else {
      previousFocus.current?.focus();
      previousFocus.current = null;
    }
  }, [confirmation]);

  const [addError, setAddError] = useState<string | undefined>(undefined);

  const updateComment = (key: string, comment: string) =>
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.key === key ? { ...item, comment } : item)),
    }));
  const removeItem = (key: string) => {
    const index = draft.items.findIndex((item) => item.key === key);
    const removed = draft.items[index];
    if (removed) announce(`Removed ${removed.title || removed.imdbId}`);
    const next = draft.items[index + 1] ?? draft.items[index - 1];
    const target = next ? '[data-handle="' + next.key + '"]' : '[role="combobox"]';
    fields.current?.querySelector<HTMLElement>(target)?.focus();
    setDraft((prev) => ({ ...prev, items: prev.items.filter((item) => item.key !== key) }));
  };
  const addItem = (pick: BingeTitlePick) => {
    if (draft.items.some((item) => item.imdbId === pick.imdbId)) {
      setAddError(`${pick.title || pick.imdbId} is already in this binge`);
      return;
    }
    setAddError(undefined);
    setDraft((prev) => ({
      ...prev,
      items: [...prev.items, { ...pick, key: newItemKey(), comment: "" }],
    }));
  };

  const submit = () => {
    if (busy || confirmation) return;
    setAddError(undefined);
    setAttempt((count) => count + 1);
    if (validateBingeDraft(draft) || name?.error) return;
    loadLatest.reset();
    const publish = () =>
      save.mutate(
        { id: base?.id, input: bingeDraftToInput(draft), expectedUpdatedAt: base?.updatedAt },
        {
          onSuccess: (saved) => {
            if (!saved) return;
            setBase(saved);
            onSaved(saved);
          },
        },
      );
    if (name && name.name !== curatorName) {
      save.reset();
      setName.mutate(name.name, {
        onSuccess: (savedName) => {
          setCuratorName(savedName);
          setNameDraft(savedName);
          publish();
        },
      });
      return;
    }
    publish();
  };

  const replaceWithLatest = (id: string) =>
    loadLatest.mutate(id, {
      onSuccess: (latest) => {
        if (!latest) return;
        setBase(latest);
        setDraft(bingeToDraft(latest, newItemKey));
        setDraftVersion((version) => version + 1);
        setAttempt(0);
        setAddError(undefined);
        save.reset();
      },
    });

  const nameTaken = isNameTaken(setName.error);
  const shownNameError =
    (attempt ? name?.error : undefined) ?? (nameTaken ? "that name is already taken" : undefined);
  useLayoutEffect(() => {
    if (!busy && attempt) {
      fields.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-unresolved]')
        ?.focus();
    }
  }, [attempt, busy, nameTaken, save.error]);
  const conflict = isConflict(save.error);
  const unresolved = unresolvedImdbIds(save.error);
  const unresolvedItemErrors: Record<string, string> = {};
  for (const item of draft.items) {
    if (unresolved.has(normalizeIMDbId(item.imdbId))) {
      unresolvedItemErrors[item.key] = "not found: this title could not be resolved";
    }
  }
  const markedCount = Object.keys(unresolvedItemErrors).length;
  const saveRequestMessage = unresolved.size > 0 ? null : requestMessage(save.error);
  const saveMessage =
    markedCount > 0
      ? unresolvedMessage(markedCount)
      : (saveRequestMessage ?? requestMessage(setName.error));
  const heading =
    confirmation === "delete"
      ? "delete this binge?"
      : confirmation === "discard"
        ? "discard changes?"
        : editing
          ? "edit binge"
          : "new binge";

  return (
    <ResponsiveModal
      visibleTitle
      open
      onOpenChange={(open) => !open && requestClose()}
      title={editing ? "Edit binge" : "New binge"}
      description="Title, blurb, and the movies and shows that make up this binge"
      desktopContentClassName="fixed top-6 left-1/2 max-h-[calc(100dvh-48px)] w-[min(100vw-2rem,760px)] -translate-x-1/2"
      desktopContentVariant="panel"
      drawerContentClassName="data-[vaul-drawer-direction=bottom]:max-h-[92dvh] data-[vaul-drawer-direction=bottom]:mt-0 overflow-hidden"
      drawerContentVariant="raised"
      drawerProps={{
        onEscapeKeyDown(event) {
          if (
            event.target instanceof HTMLElement &&
            event.target.matches('[role="combobox"][data-results-open="true"]')
          )
            event.preventDefault();
        },
      }}
    >
      <form
        ref={holdBackgroundUpdates}
        className="flex min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="border-border-faint flex items-center justify-between border-b px-4 py-3 sm:px-8 sm:py-4">
          <span className="sr-only" role="status">
            {announcement}
          </span>
          <h2 aria-live="polite" className="m-0 font-sans text-base font-medium tracking-normal">
            {heading}
          </h2>
          <ModalCloseButton
            onClick={requestClose}
            aria-label="Close binge editor"
            disabled={busy}
          />
        </div>

        <div
          ref={fields}
          inert={confirmation !== null}
          onFocus={(event) => {
            previousFocus.current = event.target;
          }}
          className="flex min-h-0 flex-col gap-6 overflow-y-auto overscroll-contain px-5 py-5 sm:gap-8 sm:px-8 sm:py-8"
        >
          <div className="flex shrink-0 flex-col gap-2">
            <Field data-invalid={errors.title ? "true" : undefined}>
              <FieldLabel className="sr-only" htmlFor="binge-title">
                title
              </FieldLabel>
              <InlineTitle
                id="binge-title"
                aria-describedby={errors.title ? "binge-title-error" : undefined}
                placeholder="Binge title"
                value={draft.title}
                aria-invalid={errors.title ? true : undefined}
                disabled={busy}
                autoComplete="off"
                onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
              />
              {errors.title ? (
                <p id="binge-title-error" className="text-error-text m-0 text-xs">
                  {errors.title}
                </p>
              ) : null}
            </Field>
            <Field data-invalid={errors.blurb ? "true" : undefined}>
              <FieldLabel className="sr-only" htmlFor="binge-blurb">
                blurb
              </FieldLabel>
              <InlineNote
                id="binge-blurb"
                aria-describedby={errors.blurb ? "binge-blurb-error" : undefined}
                value={draft.blurb}
                aria-invalid={errors.blurb ? true : undefined}
                disabled={busy}
                rows={1}
                placeholder="why these, why now"
                onChange={(event) => setDraft((prev) => ({ ...prev, blurb: event.target.value }))}
              />
              {errors.blurb ? (
                <p id="binge-blurb-error" className="text-error-text m-0 text-xs">
                  {errors.blurb}
                </p>
              ) : null}
            </Field>
            {needsName ? (
              <Field data-invalid={shownNameError ? "true" : undefined}>
                <FieldLabel htmlFor="binge-curator-name">your curator name</FieldLabel>
                <Input
                  id="binge-curator-name"
                  aria-describedby={shownNameError ? "binge-curator-name-error" : undefined}
                  value={nameDraft}
                  aria-invalid={shownNameError ? true : undefined}
                  disabled={busy}
                  autoComplete="off"
                  placeholder="Public name on your binges"
                  onChange={(event) => {
                    setNameDraft(event.target.value);
                    if (nameTaken) setName.reset();
                  }}
                />
                {curatorName ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setNameDraft(curatorName);
                      setEditingName(false);
                      setName.reset();
                      requestAnimationFrame(() => rename.current?.focus());
                    }}
                  >
                    cancel rename
                  </Button>
                ) : null}
                {shownNameError ? (
                  <p id="binge-curator-name-error" className="text-error-text m-0 text-xs">
                    {shownNameError}
                  </p>
                ) : null}
              </Field>
            ) : (
              <p className="text-fg-3 m-0 text-sm">
                publishing as <span className="text-fg-1">{curatorName}</span>
                {" · "}
                <button
                  type="button"
                  className="hover-hover:hover:text-fg-1 cursor-pointer underline underline-offset-4"
                  ref={rename}
                  onClick={() => {
                    setEditingName(true);
                    requestAnimationFrame(() =>
                      fields.current
                        ?.querySelector<HTMLInputElement>("#binge-curator-name")
                        ?.focus(),
                    );
                  }}
                >
                  change
                </button>
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-col gap-2">
            <div className="flex min-w-0 flex-col gap-1">
              <BingeTitleAdder
                error={errors.items ?? addError}
                items={draft.items}
                disabled={busy}
                onAdd={addItem}
              />
            </div>
            {conflict && base ? (
              <div
                role="alert"
                className="border-border-strong bg-surface-2 flex flex-col gap-3 rounded border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <p className="text-fg-1 m-0 text-sm">
                  this binge changed since you opened it. your edits are still here; loading the
                  latest version replaces them.
                </p>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => replaceWithLatest(base.id)}
                >
                  {loadLatest.isPending ? "loading…" : "load latest version"}
                </Button>
              </div>
            ) : saveMessage ? (
              <p role="alert" className="text-error-text m-0 text-sm">
                {saveMessage}
              </p>
            ) : save.error && unresolved.size === 0 ? (
              <EditorError error={save.error} />
            ) : setName.error && !nameTaken ? (
              <EditorError error={setName.error} />
            ) : null}
            {remove.error ? <EditorError error={remove.error} /> : null}
            {loadLatest.error ? <EditorError error={loadLatest.error} /> : null}

            <BingeEditorList
              key={draftVersion}
              items={draft.items}
              itemErrors={errors.itemErrors}
              unresolvedErrors={unresolvedItemErrors}
              disabled={busy}
              onComment={(key, comment) => updateComment(key, comment)}
              onRemove={removeItem}
              onMove={(key, to) => {
                const item = draft.items.find((row) => row.key === key);
                if (item)
                  announce(
                    `Moved ${item.title || item.imdbId} to position ${to + 1} of ${draft.items.length}`,
                  );
                setDraft((prev) => moveDraftItem(prev, key, to));
              }}
            />
          </div>
        </div>
        <footer className="border-border-faint flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3 sm:gap-4 sm:px-8 sm:py-4">
          {expired ? (
            <p role="alert">Session expired. Copy your edits before signing in again.</p>
          ) : null}
          {confirmation ? (
            <>
              {confirmation === "discard" ? (
                <div className="mr-auto">
                  <Button type="button" size="sm" onClick={onClose}>
                    discard changes
                  </Button>
                </div>
              ) : null}
              <Button
                ref={keep}
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmation(null)}
              >
                keep editing
              </Button>
              {confirmation === "delete" && base ? (
                <div className="ml-auto">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      remove.mutate(base.id, {
                        onSuccess: () => onDeleted(base.id),
                        onError: () => setConfirmation(null),
                      })
                    }
                  >
                    <Trash2 /> really delete
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div className="mr-auto">
                {base ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmation("delete")}
                  >
                    <Trash2 /> delete
                  </Button>
                ) : null}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={requestClose}
              >
                cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={busy}>
                {save.isPending ? "saving…" : editing ? "save binge" : "publish binge"}
              </Button>
            </>
          )}
        </footer>
      </form>
    </ResponsiveModal>
  );
}
