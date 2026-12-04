/**
 * The player's own copy of an app's game (own_copy.rs): which of the catalog's setup files apply here, which still
 * need the player's copy, and what Play tells the game about the ones it gets as an argument or environment variable.
 */
import type { Entry, SetupFile } from "@quiverlauncher/api";
import type { LaunchCopy, MissingInput, WrongInput } from "./native";
import type { Install } from "./store";

/** Whether the launcher gets the copy to the app itself: puts it somewhere, or tells the app where it is. */
export const delivered = (file: SetupFile) =>
  file.destination !== undefined || file.flag !== undefined || file.positional === true || file.env !== undefined || file.portInput !== undefined;

/**
 * The catalog's setup files for this app on this computer. None on Android and iOS, which keep an app's files to
 * itself; on a Mac an app is started through `open`, which passes no environment, so a copy it gets that way is left
 * to the app's own setup. With `install`, the ones its own setup step asked for too (portFiles).
 */
export function setupFiles(entry: Pick<Entry, "launcher"> | undefined, os: string, install?: Pick<Install, "portFiles">): SetupFile[] {
  if (os === "android" || os === "ios") return [];
  const files = withPortFiles(entry?.launcher?.setupFiles ?? [], install?.portFiles);
  return files.filter((f) => f && f.id && f.label && Array.isArray(f.accepted) && !(os === "macos" && f.env && !f.destination && !f.flag && !f.positional));
}

/** The catalog's files with the ones the port's setup step asked for: in place of the catalog's own for the same input, else after them. */
function withPortFiles(files: SetupFile[], asked: SetupFile[] | undefined): SetupFile[] {
  if (!asked?.length) return files;
  const same = (a: SetupFile, b: SetupFile) => a.portInput !== undefined && a.portInput === b.portInput;
  return [...files.map((f) => asked.find((p) => same(p, f)) ?? f), ...asked.filter((p) => !files.some((f) => same(p, f)))];
}

/**
 * The files an install's own setup step needs, for Play to ask for: those missing now, in the catalog's words when it
 * has the input (which the step needs, whatever the catalog says), and those the player gave it before. The rest of
 * what was asked is let go, as a new release may not need it.
 */
export function portFilesFor(entry: Pick<Entry, "launcher"> | undefined, install: Pick<Install, "copies" | "portFiles">, missing: MissingInput[]): SetupFile[] {
  const given = (install.portFiles ?? []).filter((f) => install.copies?.[f.id] && !missing.some((m) => m.id === f.portInput));
  return [...given, ...missing.map((m) => portFile(entry, m))];
}

/**
 * A file the port asks for, in the catalog's words when it has it. Which kinds of file or folder will do is the
 * port's to say, as its file belongs to the release installed: the catalog's entry may be from a release that took fewer.
 */
function portFile(entry: Pick<Entry, "launcher"> | undefined, input: MissingInput): SetupFile {
  const known = entry?.launcher?.setupFiles?.find((f) => f.portInput === input.id);
  const notSetUp = input.notSetUp ? { notSetUp: true } : {};
  if (known) {
    const { kind: _kind, orFolder: _orFolder, ...words } = known;
    const kinds = input.folder ? { kind: "folder" as const } : { ...(input.orFolder ? { orFolder: true } : {}), ...(input.extensions.length ? { extensions: input.extensions } : {}) };
    // One the port takes any file for keeps the catalog's kinds.
    const same = !input.folder && !input.orFolder && !input.extensions.length;
    return { ...(same ? known : words), ...kinds, required: true, ...notSetUp };
  }
  const { label, help } = input;
  const short = label.length > 80 ? `${label.slice(0, 79).replace(/\s+\S*$/, "")}…` : label;
  return {
    id: `port-${input.id}`,
    portInput: input.id,
    label: short,
    prompt: help ? `${/[.!?]$/.test(label) ? label : `${label}.`} ${help}` : label,
    ...(input.folder ? { kind: "folder" as const } : {}),
    ...(input.orFolder ? { orFolder: true } : {}),
    ...(input.asGiven ? { asGiven: true } : {}),
    extensions: input.extensions,
    accepted: [],
    ...notSetUp,
  };
}

/**
 * The install with the file its setup step says is wrong marked so: it's no longer passed, and is asked for again with
 * the step's reason. The other files stay as they are.
 */
export function withWrongInput<T extends Pick<Install, "copies" | "portFiles">>(entry: Pick<Entry, "launcher"> | undefined, install: T, wrong: WrongInput): T {
  const known = withPortFiles(entry?.launcher?.setupFiles ?? [], install.portFiles).find((f) => f.portInput === wrong.id);
  const file = known ?? portFile(entry, wrong.input);
  return {
    ...install,
    ...(known ? {} : { portFiles: [...(install.portFiles ?? []), file] }),
    copies: { ...install.copies, [file.id]: { path: install.copies?.[file.id]?.path ?? "", wrong: wrong.reason, at: Date.now() } },
  };
}

/**
 * Whether the player saying they set it up themselves stands for this file. Not for one a port's setup step needs
 * while the files it leaves aren't there (`notSetUp`): Quiver starts the port with its data in a folder of its own, so
 * a setup done in the port's own window, kept beside its program, isn't what it starts with.
 */
export const setUpByPlayer = (file: SetupFile, copy: { yours?: true } | undefined): boolean => Boolean(copy?.yours) && !file.notSetUp;

/** Whether Play waits for this file: needed and not given, or given and wrong. */
export function copyNeeded(file: SetupFile, install: Pick<Install, "copies"> | undefined): boolean {
  const copy = install?.copies?.[file.id];
  const given = copy && (!copy.yours || setUpByPlayer(file, copy));
  return delivered(file) && (copy?.wrong !== undefined || (file.required !== false && !given));
}

/** The setup files Play waits for: got to the app by the launcher, and needed without the player's copy yet, or with one that's wrong. */
export function copiesNeeded(entry: Pick<Entry, "launcher"> | undefined, install: Pick<Install, "copies" | "portFiles"> | undefined, os: string): SetupFile[] {
  return setupFiles(entry, os, install).filter((f) => copyNeeded(f, install));
}

/**
 * What Play passes the game: each copy it's told about on the command line (after a flag, or on its own) or in its
 * environment, or that the port's own setup step and settings file take by its name (`portInput`), where it is now.
 * A flag wins over `positional`.
 */
export function launchCopies(entry: Pick<Entry, "launcher"> | undefined, install: Pick<Install, "copies" | "portFiles"> | undefined): LaunchCopy[] {
  const out: LaunchCopy[] = [];
  for (const file of withPortFiles(entry?.launcher?.setupFiles ?? [], install?.portFiles)) {
    const copy = install?.copies?.[file.id];
    const positional = file.positional === true && !file.flag;
    if (!copy || copy.yours || copy.wrong !== undefined || (!file.flag && !positional && !file.env && !file.portInput)) continue;
    out.push({
      ...(file.flag ? { flag: file.flag } : {}),
      ...(positional ? { positional: true } : {}),
      ...(file.env ? { env: file.env } : {}),
      ...(file.portInput ? { portInput: file.portInput } : {}),
      path: copy.placed ?? copy.path,
    });
  }
  return out;
}

/** The key in the player's copy folders for folders that hold copies for every console. */
export const EVERY_CONSOLE = "*";

/**
 * The folders the player keeps this game's copies in, to look in first: those for its consoles, then those for every
 * console, each once.
 */
export function copyFoldersFor(folders: Record<string, string[]> | undefined, consoles: string[] | undefined): string[] {
  const keys = [...(consoles ?? []), EVERY_CONSOLE];
  return [...new Set(keys.flatMap((k) => folders?.[k] ?? []))];
}

/** The player's copy folders with `folder` added to a console's (or every console's), or taken away from it. */
export function withCopyFolder(folders: Record<string, string[]> | undefined, console: string, folder: string, add: boolean): Record<string, string[]> {
  const out = { ...folders };
  const list = (out[console] ?? []).filter((f) => f !== folder);
  if (add) list.push(folder);
  if (list.length) out[console] = list;
  else delete out[console];
  return out;
}

/** Words in a game's or file's name that say nothing about which game it is. */
const NOISE = new Set(["the", "of", "a", "an", "and", "rom", "iso", "disc", "disk", "image", "file", "files", "game", "copy", "usa", "us", "eu", "europe", "japan", "jp", "ntsc", "pal", "rev", "version", "v1", "en", "fr", "de"]);

/**
 * A name's words that tell games apart: lowercase, without its extension, punctuation or the words above, and without
 * the tags in brackets that ROM sets add ("(USA)", "(Rev 1)", "(SGB Enhanced)"), which say which dump, not which game.
 */
export function nameWords(name: string): string[] {
  const base = name.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
  return base
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !NOISE.has(w));
}

/** Tags that mark a dump as not the game as sold: put after the one that is. */
const UNFINISHED = /\((?:[^)]*\b)?(?:beta|proto|prototype|demo|sample|kiosk|debug|hack|pirate|unl|aftermarket)\b[^)]*\)/i;

/** Longer words weigh more: "goldeneye" says which game far more than a "007" another game shares. */
const weight = (list: string[]) => list.reduce((sum, w) => sum + w.length, 0);

/**
 * How well a file's name fits a title, 0 to 1: how much of the title is in it, and how much of it is the title, so
 * "Duke Nukem - Zero Hour" doesn't pass for "F-Zero X" on one word, and "F-Zero X" beats a longer name that also has it.
 */
function fit(file: string[], title: string[]): { covers: number; score: number } {
  const words = new Set(file);
  const shared = title.filter((w) => words.has(w));
  if (!shared.length) return { covers: 0, score: 0 };
  const covers = weight(shared) / weight(title);
  const own = weight(shared) / Math.max(1, weight([...words]));
  return { covers, score: (2 * covers * own) / (covers + own) };
}

/**
 * The copies found, split into the ones whose file names look like this game, best first, and the rest, nearest
 * first. `titles` are the game's names (the original games' titles and the app's), and `label` the copy's own, which
 * comes first where it names a game of its own: an Oracle of Seasons ROM before the Oracle of Ages one the app also
 * plays. Dumps marked Beta, Proto, Demo and the like come after the one as sold.
 */
export function rankCopies<T extends { path: string }>(found: T[], titles: string[], label = ""): { likely: T[]; others: T[] } {
  const wanted = [...titles, label].map(nameWords).filter((w) => w.length > 0);
  if (!wanted.length) return { likely: [], others: found };
  const own = nameWords(label);
  const scored = found.map((f, i) => {
    const name = f.path.split(/[\\/]/).pop() ?? f.path;
    const words = nameWords(name);
    const fits = wanted.map((title) => fit(words, title));
    const best = fits.reduce((a, b) => (b.score > a.score ? b : a));
    // Most of a title in the name, and not just one word of it among many others.
    const likely = fits.some((x) => x.covers >= 0.6 && (x.covers === 1 || x.score >= 0.4));
    const byLabel = own.length ? fit(words, own) : { covers: 0, score: 0 };
    // A name missing one of the title's words is another game, however short the word: "Donkey Kong Country" isn't
    // "Donkey Kong Country 2", though it's nearer it in length than "Donkey Kong Country 2 - Diddy's Kong Quest".
    const whole = (byLabel.covers === 1 ? 2 : 0) + (fits.some((x) => x.covers === 1) ? 1 : 0);
    return { f, i, likely, whole, s: best.score * (UNFINISHED.test(name) ? 0.7 : 1), byLabel: byLabel.score };
  });
  const order = (a: (typeof scored)[number], b: (typeof scored)[number]) => b.whole - a.whole || b.byLabel - a.byLabel || b.s - a.s || a.i - b.i;
  return {
    likely: scored.filter((c) => c.likely).sort(order).map((c) => c.f),
    others: scored.filter((c) => !c.likely).sort((a, b) => b.s - a.s || a.i - b.i).map((c) => c.f),
  };
}

/** A size for the player: "32 MB", "7.3 GB". */
export function sizeText(bytes: number): string {
  if (bytes >= 1 << 30) return `${(bytes / (1 << 30)).toFixed(1)} GB`;
  if (bytes >= 1 << 20) return `${Math.round(bytes / (1 << 20))} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
