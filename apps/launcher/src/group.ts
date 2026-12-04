/**
 * The library in sections: by the original console, the company that made
 * it, the game (the sidebar's), the app's developer, or the first letter of its game's name (else its own). Each app is in one
 * section, by its first console or game; one with none is under Other, last.
 * And the grid's cards: a game's ports as one.
 */
import { msg, t } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import { i18n } from "@quiverlauncher/i18n";
import type { Entry } from "@quiverlauncher/api";
import { letterOf } from "./letters";

/** Consoles' short names, for Group by's "Shorten names". */
const SHORT_NAMES: Record<string, string> = {
  "Nintendo DS": "DS",
  "Nintendo 3DS": "3DS",
  "Nintendo 64": "N64",
  "Nintendo Entertainment System": "NES",
  "Super Nintendo Entertainment System": "SNES",
  "Nintendo GameCube": "GameCube",
  "Nintendo Wii": "Wii",
  "Nintendo Wii U": "Wii U",
  "Nintendo Switch": "Switch",
  "Nintendo Switch 2": "Switch 2",
  "Game Boy": "GB",
  "Game Boy Color": "GBC",
  "Game Boy Advance": "GBA",
  PlayStation: "PS1",
  "PlayStation 2": "PS2",
  "PlayStation 3": "PS3",
  "PlayStation 4": "PS4",
  "PlayStation 5": "PS5",
  "PlayStation Portable": "PSP",
  "PlayStation Vita": "Vita",
  "Sega Genesis / Mega Drive": "Genesis",
  "Sega Genesis": "Genesis",
  "Sega Master System": "Master System",
  "Sega Dreamcast": "Dreamcast",
  "Sega Saturn": "Saturn",
  "Sega Game Gear": "Game Gear",
  "Sega 32X": "32X",
  "Xbox Series X|S": "Series X|S",
  "Neo Geo: AES": "Neo Geo",
};
export const shortName = (name: string) => SHORT_NAMES[name] ?? name;

/** A console's long name with its maker cut to a letter or two, for an app page's header: Nintendo Switch 2 is N Switch 2, PlayStation Vita PS Vita, Sega Dreamcast S Dreamcast. A short one as it is. */
export const abbreviatedConsole = (name: string) =>
  name.length <= 12 ? name : name.replace(/^Nintendo /, "N ").replace(/^PlayStation/, "PS").replace(/^Sega /, "S ");

export type GroupBy = "console" | "maker" | "game" | "developer" | "letter" | "status";

// Put in the language when shown (i18n._), not here, where the module loads before any is picked.
export const GROUP_BYS: [GroupBy | "", MessageDescriptor][] = [
  ["", msg`No groups`],
  ["console", msg`Group by console`],
  ["maker", msg`Group by console maker`],
  ["game", msg`Group by game`],
  ["developer", msg`Group by developer`],
  ["letter", msg({ message: "Group by letter", comment: "Library Group by: a section for each first letter of the names" })],
  ["status", msg({ message: "Group by installed status", comment: "Library Group by: Has updates, Installed and Not installed" })],
];

/** The colours a section's background can be tinted, picked from its right-click menu. */
export const GROUP_COLORS: [string, string, MessageDescriptor][] = [
  ["red", "#ef4444", msg({ message: "Red", comment: "A colour for a library group's background" })],
  ["orange", "#f97316", msg({ message: "Orange", comment: "A colour for a library group's background" })],
  ["yellow", "#eab308", msg({ message: "Yellow", comment: "A colour for a library group's background" })],
  ["green", "#22c55e", msg({ message: "Green", comment: "A colour for a library group's background" })],
  ["blue", "#3b82f6", msg({ message: "Blue", comment: "A colour for a library group's background" })],
  ["purple", "#a855f7", msg({ message: "Purple", comment: "A colour for a library group's background" })],
  // No box behind the group, even with Group backgrounds on.
  ["transparent", "transparent", msg({ message: "Transparent", comment: "A colour for a library group's background: none, no box even with Group backgrounds on" })],
];
export const groupColor = (name?: string) => GROUP_COLORS.find(([key]) => key === name)?.[1];

export const isGroupBy = (value: unknown): value is GroupBy => GROUP_BYS.some(([key]) => key && key === value);

/** The grid's sections: not by game, where a game's ports are one card (or, apart, a heading over each app). */
export const GRID_GROUP_BYS = GROUP_BYS.filter(([key]) => key !== "game");
export const gridGroupBy = (by?: GroupBy) => (by === "game" ? undefined : by);

/** What the catalog knows of the consoles: their names and who made each. */
export type ConsoleFacts = { names: Record<string, string>; makers: Record<string, string>; status?: (entry: Entry) => AppStatus };

/** Where an app is on this computer, for Group by status. */
export type AppStatus = "update" | "installed" | "missing";
/** Group by status's sections, in this order. */
const statusNames = (): Record<AppStatus, string> => ({
  update: t({ message: "Has updates", comment: "Library section, Group by status: installed apps with an update waiting" }),
  installed: t({ message: "Installed", comment: "Library section, Group by status: apps installed on this computer" }),
  missing: t({ message: "Not installed", comment: "Library section, Group by status: apps in the library but not on this computer" }),
});

/** The section an app goes in; `other` for one with none. */
function sectionOf(entry: Entry, by: GroupBy, { names, makers, status }: ConsoleFacts, other: string) {
  if (by === "status") return statusNames()[status?.(entry) ?? "missing"];
  const id = entry.consoles?.[0];
  if (by === "console") return id ? (names[id] ?? id.toUpperCase()) : other;
  if (by === "maker") {
    const maker = id && makers[id];
    return !maker || maker === "OtherPlatforms" ? other : maker;
  }
  if (by === "game") return entry.games[0]?.title ?? other;
  if (by === "letter") return letterOf(entry.games[0]?.title ?? entry.projectName);
  return entry.developer?.name ?? other;
}

/** The apps in their sections, in order by name, Other last; each section keeps the apps' order. */
export function sections(entries: Entry[], by: GroupBy, facts: ConsoleFacts): [string, Entry[]][] {
  const other = t({ message: "Other", comment: "Library section for apps with no console, maker, game or developer" });
  const groups = new Map<string, Entry[]>();
  for (const e of entries) {
    const name = sectionOf(e, by, facts, other);
    groups.set(name, [...(groups.get(name) ?? []), e]);
  }
  if (by === "status") {
    const order = Object.values(statusNames());
    return [...groups].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  }
  return [...groups].sort(([a], [b]) => (a === other ? 1 : b === other ? -1 : a.localeCompare(b, i18n.locale)));
}

/** A game in the library, by its ports there: the one to play first, then the rest. */
export type Stack = { game: Entry["games"][number]; ports: Entry[] };
export const isStack = (card: Entry | Stack): card is Stack => "ports" in card;

/** What a game's card knows of its ports on this computer. */
export type PortFacts = { lastPlayed?: number; installedAt?: number; installed: boolean };

/**
 * The apps as the grid's cards: a game's ports as one card, where the first of them is, and apps of no game, or the
 * only port of their game, as they are. Each app goes under its first game, so none shows twice. In a game, the port played last comes first, or one
 * installed since, not played yet, as the one the player just chose; then those installed, then the best recommended;
 * else in the order given.
 */
export function stacks(entries: Entry[], facts: (entry: Entry) => PortFacts): (Entry | Stack)[] {
  const cards: (Entry | Stack)[] = [];
  const games = new Map<string, Stack>();
  for (const e of entries) {
    const game = e.games[0];
    const stack = game && games.get(game.id);
    if (stack) stack.ports.push(e);
    else if (game) {
      const made = { game, ports: [e] };
      games.set(game.id, made);
      cards.push(made);
    } else cards.push(e);
  }
  const latest = (f: PortFacts) => (f.installed ? Math.max(f.lastPlayed ?? 0, f.installedAt ?? 0) : 0);
  for (const { ports } of games.values())
    ports.sort((a, b) => {
      const [fa, fb] = [facts(a), facts(b)];
      return latest(fb) - latest(fa) || Number(fb.installed) - Number(fa.installed) || b.recommended - a.recommended;
    });
  // A game with one port here keeps that app's own card, as with the option off.
  return cards.map((c) => (isStack(c) && c.ports.length === 1 ? c.ports[0] : c));
}
