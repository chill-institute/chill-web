import { fromJsonString, toJsonString } from "@bufbuild/protobuf";
import { BingeSchema } from "@chill-institute/contracts/chill/v4/api_pb";
import * as v from "valibot";
import { BingeMediaType, type Binge, type BingeDraft } from "./types";

const key = "chill.interrupted-binge";
const snapshot = v.object({
  userId: v.string(),
  expires: v.number(),
  base: v.optional(v.string()),
  name: v.string(),
  draft: v.object({
    title: v.string(),
    blurb: v.string(),
    items: v.array(
      v.object({
        imdbId: v.string(),
        title: v.string(),
        year: v.number(),
        mediaType: v.enum(BingeMediaType),
        posterUrl: v.string(),
        comment: v.string(),
      }),
    ),
  }),
});
export type InterruptedDraft = v.InferOutput<typeof snapshot>;
export function preserveDraft(
  userId: string | undefined,
  base: Binge | undefined,
  draft: BingeDraft,
  name: string,
) {
  if (!userId) return false;
  try {
    const saved = v.parse(snapshot, {
      userId,
      expires: Date.now() + 30 * 60_000,
      base: base && toJsonString(BingeSchema, base),
      draft,
      name,
    });
    sessionStorage.setItem(key, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}
export function pendingDraft(): InterruptedDraft | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const saved = v.parse(snapshot, JSON.parse(raw));
    if (saved.expires > Date.now()) return saved;
  } catch {
    clearDraft();
    return undefined;
  }
  clearDraft();
}
export function clearDraft() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    return;
  }
}
export function resumeDraft(saved: InterruptedDraft, userId: string) {
  if (saved.userId !== userId || saved.expires <= Date.now()) return;
  try {
    return {
      binge: saved.base ? fromJsonString(BingeSchema, saved.base) : undefined,
      recovered: saved,
    };
  } catch {
    return undefined;
  }
}
