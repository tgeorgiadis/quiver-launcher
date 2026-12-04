/**
 * Unsent player feedback, kept for each account and app so it survives
 * switching tabs, leaving the app page or restarting the launcher. It's
 * removed once the feedback is shared or the form is cancelled, and
 * forgotten after 30 days. It also says what the form needs before it can
 * be shared.
 */
import { OS_NAMES } from "@quiverlauncher/ui";
import type { FeedbackTier } from "@quiverlauncher/api";

export type ReviewDraft = {
  result: FeedbackTier;
  platform: string;
  releaseId: string;
  body: string;
  /** Whether other players see the PC specs, once the player changed it. */
  specsPublic?: boolean;
};
/** The longest note the site accepts (reviews:save on the website). */
export const NOTE_LIMIT = 1024;
/** The tested release when the player doesn't know which it was: shared as no release. */
export const NOT_SURE = "not-sure";
const KEEP_FOR = 30 * 24 * 60 * 60 * 1000;
// "issues" is a draft from before minor and major issues were told apart: major.
const RESULTS: readonly string[] = ["runs", "minor", "major", "issues", "broken"];
const key = (userId: string, entryId: string) => `quiver-review-draft:${userId}:${entryId}`;

export function readDraft(userId: string, entryId: string): ReviewDraft | null {
  try {
    const raw = localStorage.getItem(key(userId, entryId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<ReviewDraft> & { savedAt?: number };
    if (
      typeof d.savedAt !== "number" ||
      Date.now() - d.savedAt > KEEP_FOR ||
      !RESULTS.includes(d.result as string) ||
      typeof d.platform !== "string" ||
      (d.platform !== "" && !(d.platform in OS_NAMES)) ||
      typeof d.releaseId !== "string" ||
      typeof d.body !== "string"
    ) {
      localStorage.removeItem(key(userId, entryId));
      return null;
    }
    return {
      result: (d.result as string) === "issues" ? "major" : (d.result as FeedbackTier),
      platform: d.platform,
      releaseId: d.releaseId,
      body: d.body,
      ...(typeof d.specsPublic === "boolean" ? { specsPublic: d.specsPublic } : {}),
    };
  } catch {
    return null;
  }
}

export function saveDraft(userId: string, entryId: string, draft: ReviewDraft) {
  try {
    localStorage.setItem(key(userId, entryId), JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    // Storage is full or unavailable: the form still works, it just isn't kept.
  }
}

export function clearDraft(userId: string, entryId: string) {
  try {
    localStorage.removeItem(key(userId, entryId));
  } catch {
    // Nothing was kept.
  }
}

/**
 * What the feedback still needs before it can be shared, so a report can be made sense of: the platform; the release,
 * or Not sure, picked on purpose, when the app has releases to pick from; and for anything but "runs", a note on what
 * went wrong.
 */
export function missing({ result, platform, releaseId, body }: ReviewDraft, hasReleases: boolean): "platform" | "release" | "note" | null {
  if (!platform) return "platform";
  if (hasReleases && !releaseId) return "release";
  if (result !== "runs" && !body.trim()) return "note";
  return null;
}
