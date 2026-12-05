/**
 * Sharing how the player set an app up (share-setup-ui.tsx): the game files of theirs it needed and where each went, sent
 * to the website (playerSetups.send) for Quiver staff or the app's developer to approve, so Quiver sets the next
 * player up the same way. Only a file's name, size and hash are sent, read by own_copy.rs, never the file.
 */
import type { Entry } from "@quiverlauncher/api";
import { hasEasySetup } from "@quiverlauncher/ui";
import type { SharedCopy } from "./native";
import type { Install } from "./store";

/** As the website's limits (playerSetups.ts). */
export const MAX_SHARED_FILES = 8;
export const SHARED_NOTE_MAX = 500;
export const SHARED_LABEL_MAX = 80;

/** How the game got a file: put in the app's folder, or asked for by the game itself. */
export type SharedWay = "folder" | "asked";

/** One file or folder in the form. */
export type SharedRow = {
  /** Where it is on this computer, to tell rows apart. Never sent. */
  path: string;
  copy: SharedCopy;
  way: SharedWay;
  /** Where it goes in the app's folder, with / between. */
  destination: string;
  /** What the player calls it; its name when empty. */
  label: string;
};

/** What the website takes for one file (playerSetups.send's `files`). */
export type SharedFile = {
  name: string;
  kind?: "folder";
  size?: number;
  sha1?: string;
  label?: string;
  destination?: string;
  contains?: string[];
};
export type SharedSetup = { slug: string; os: "windows" | "linux" | "macos"; version: string; files: SharedFile[]; note?: string; credit: boolean };
/** What became of the setup the player shared for an app (playerSetups.mine). */
export type OwnSetup = { status: "new" | "approved" | "rejected"; reason?: string; sentAt: number };

/** A row for a file just read: one in the app's folder goes where it is; any other, the player says. */
export function sharedRow(path: string, copy: SharedCopy): SharedRow {
  return { path, copy, way: copy.inside ? "folder" : "asked", destination: copy.inside ?? copy.name, label: "" };
}

/** Why a place in the app's folder can't be one, in a few words; null when it can. The website checks it in full. */
export function destinationProblem(destination: string): "empty" | "outside" | null {
  const path = destination.trim().replace(/\\/g, "/");
  if (!path) return "empty";
  if (path.startsWith("/") || /^[a-zA-Z]:/.test(path) || path.split("/").some((part) => part === ".." || part === "." || !part)) return "outside";
  return null;
}

/** The rows as the website takes them. */
export function sharedFiles(rows: SharedRow[]): SharedFile[] {
  return rows.map(({ copy, way, destination, label }) => ({
    name: copy.name,
    ...(copy.folder ? { kind: "folder" as const } : { size: copy.size, sha1: copy.sha1 ?? undefined }),
    ...(label.trim() ? { label: label.trim().slice(0, SHARED_LABEL_MAX) } : {}),
    ...(way === "folder" ? { destination: destination.trim().replace(/\\/g, "/") } : {}),
    ...(copy.folder && copy.contains.length ? { contains: copy.contains } : {}),
  }));
}

/**
 * Whether a setup of this app can be shared from here: one from the catalog, installed on a computer (a phone keeps
 * an app's files to itself). An app set up from a file of the player's own isn't in the catalog.
 */
export function canShareSetup(entry: Pick<Entry, "id" | "slug">, install: Pick<Install, "local"> | undefined, os: string): os is SharedSetup["os"] {
  return Boolean(install && !install.local && entry.slug) && (os === "windows" || os === "linux" || os === "macos");
}

/**
 * Whether the app's page asks for a setup: a port (rebuilt from a game the player brings, where an emulator or a tool
 * comes whole) the catalog has no easy setup for, which the player has played, and hasn't said "Not now" to.
 */
export function asksForSetup(entry: Entry, install: Pick<Install, "local" | "lastPlayed"> | undefined, os: string, hidden: string[] | undefined): boolean {
  return canShareSetup(entry, install, os) && !hasEasySetup(entry) && Boolean(install?.lastPlayed) && !hidden?.includes(entry.id) && entry.projectType === "port";
}
