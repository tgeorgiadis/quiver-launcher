/** Catalog helpers shared by the launcher's pages. The catalog itself is @quiverlauncher/api's REST client. */
import type { Entry } from "@quiverlauncher/api";

type Way = Pick<Entry, "name" | "recommended" | "reportIssues" | "reportMinor" | "reportBroken" | "lastReleaseAt">;

/** How many players said how an app runs. */
export const reportCount = (w: Pick<Way, "recommended" | "reportIssues" | "reportBroken">) => w.recommended + w.reportIssues + w.reportBroken;

/**
 * How good the reports on an app are, summed: runs great counts 1, minor issues 3/4, major issues 1/2 (as the site
 * weighs them), doesn't run 0. Older sites don't tell minor issues apart, so theirs all count as major.
 */
export const goodReports = (w: Pick<Way, "recommended" | "reportIssues" | "reportMinor">) => {
  const minor = w.reportMinor ?? 0;
  return w.recommended + 0.75 * minor + 0.5 * (w.reportIssues - minor);
};

/**
 * How well players say an app runs, from 0 to 1: the share of good reports (`goodReports`), smoothed so one report
 * doesn't outrank many.
 */
export const feedbackScore = (w: Pick<Way, "recommended" | "reportIssues" | "reportMinor" | "reportBroken">) => (goodReports(w) + 1) / (reportCount(w) + 2);

/**
 * Best ways to play a game first, as on the website's game page, by `feedbackScore`. Ties go to more feedback, a newer
 * release, the name.
 */
export function byPlayerFeedback(a: Way, b: Way) {
  return (
    feedbackScore(b) - feedbackScore(a) ||
    reportCount(b) - reportCount(a) ||
    (b.lastReleaseAt ?? 0) - (a.lastReleaseAt ?? 0) ||
    a.name.localeCompare(b.name)
  );
}
