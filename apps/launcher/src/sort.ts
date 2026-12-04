/**
 * How the library can be sorted: recently played, added or updated (or Recent, whichever was latest), by name or by
 * the game an app plays, best rated first, or installed apps first. Names sort without
 * a leading "The", "A" or "An", as in Quiver Launcher 3.
 */
import { msg } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import { i18n } from "@quiverlauncher/i18n";
import type { Entry } from "@quiverlauncher/api";

export type LibrarySort = "recent" | "played" | "added" | "updated" | "name" | "game" | "rating" | "installed";

// Put in the language when shown (i18n._), not here, where the module loads before any is picked.
export const LIBRARY_SORTS: [LibrarySort, MessageDescriptor][] = [
  ["recent", msg({ message: "Recent", comment: "Library sort: the app played, added, installed or updated most lately first, whichever was latest" })],
  ["played", msg`Recently played`],
  ["added", msg`Recently added`],
  ["updated", msg`Recently updated`],
  ["name", msg({ message: "App name", comment: "Library sort: by the app's name" })],
  ["game", msg({ message: "Game name", comment: "Library sort: by the game an app plays" })],
  ["rating", msg`Top rated`],
  ["installed", msg`Installed first`],
];

/** What each sort does, for its tooltip: on the sort's button, for the one chosen, and on its line in the list. */
export const SORT_TIPS: Record<LibrarySort, MessageDescriptor> = {
  recent: msg({ message: "What needs your attention, or had it lately, first: the latest of when you played it, added it, installed it or installed an update, or when a new release came out. Opening its page doesn't count. The default.", comment: "Tooltip on the library's Recent sort" }),
  played: msg({ message: "The apps you played most lately first.", comment: "Tooltip on the library's Recently played sort" }),
  added: msg({ message: "The apps you added to your library most lately first.", comment: "Tooltip on the library's Recently added sort" }),
  updated: msg({ message: "The apps with the newest release first.", comment: "Tooltip on the library's Recently updated sort" }),
  name: msg({ message: "By the app's name, A to Z.", comment: "Tooltip on the library's App name sort" }),
  game: msg({ message: "By the name of the game each app plays, A to Z.", comment: "Tooltip on the library's Game name sort" }),
  rating: msg({ message: "The apps players rate best first.", comment: "Tooltip on the library's Top rated sort" }),
  installed: msg({ message: "The apps installed on this computer first.", comment: "Tooltip on the library's Installed first sort" }),
};

export const isLibrarySort = (value: unknown): value is LibrarySort => LIBRARY_SORTS.some(([sort]) => sort === value);

/** A title as it sorts: "The Legend of Zelda" goes under L. */
export const sortTitle = (title: string) => title.trim().replace(/^(the|an?)\s+(?=\S)/i, "");

const byTitle = (a: string, b: string) => sortTitle(a).localeCompare(sortTitle(b), i18n.locale, { sensitivity: "base", numeric: true });

/** What sorting knows about an app on this computer. */
export type SortFacts = { lastPlayed?: number; addedAt?: number; installedAt?: number; updatedAt?: number; installed: boolean };

/** The game an app plays, or its own name for an app without one. */
const gameOf = (entry: Entry) => entry.games[0]?.title ?? entry.projectName;

/** When an app last had a release: its newest verified one, else its newest at all; apps the player added have none. */
const updatedAt = (entry: Entry) => entry.verified?.releasedAt ?? entry.lastReleaseAt ?? 0;

/**
 * How well players rate an app, in the order Browse's Top rated puts them: the lower bound of the 95% Wilson score
 * interval of its share of good reports, one with issues counting half. So a few reports count for less than many
 * saying the same, and apps nobody has rated, the player's own among them, come last.
 */
export function rating(entry: Pick<Entry, "recommended" | "reportIssues" | "reportBroken">): number {
  const runs = entry.recommended ?? 0;
  const issues = entry.reportIssues ?? 0;
  const n = runs + issues + (entry.reportBroken ?? 0);
  if (!n) return 0;
  const p = (runs + issues / 2) / n;
  const z2 = 1.96 ** 2;
  return (p + z2 / (2 * n) - Math.sqrt(z2 * (p * (1 - p) / n + z2 / (4 * n * n)))) / (1 + z2 / n);
}

/** Orders two apps; ties go by name. */
export function compareApps(sort: LibrarySort, a: Entry, b: Entry, facts: (entry: Entry) => SortFacts): number {
  const [fa, fb] = [facts(a), facts(b)];
  const name = byTitle(a.projectName, b.projectName);
  switch (sort) {
    case "recent": {
      // What the player should look at, or lately did: whichever was latest of played, added to the library, installed
      // here, an update installed here, or a new release out. Not opening its page.
      const latest = (f: SortFacts, e: Entry) => Math.max(f.lastPlayed ?? 0, f.addedAt ?? 0, f.installedAt ?? 0, f.updatedAt ?? 0, updatedAt(e));
      return latest(fb, b) - latest(fa, a) || name;
    }
    case "played":
      return (fb.lastPlayed ?? 0) - (fa.lastPlayed ?? 0) || name;
    case "added":
      return (fb.addedAt ?? 0) - (fa.addedAt ?? 0) || name;
    case "updated":
      return updatedAt(b) - updatedAt(a) || name;
    case "game":
      return byTitle(gameOf(a), gameOf(b)) || name;
    case "rating":
      return rating(b) - rating(a) || name;
    case "installed":
      return Number(fb.installed) - Number(fa.installed) || name;
    case "name":
      return name;
  }
}
