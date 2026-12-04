/**
 * Cloud saves: a signed-in player's save backups, kept with their Quiver account so they follow them to another
 * computer. It rides on save backups (saves.rs): the copy sent is a backup's own zip, and a copy from the account is
 * taken in as a backup and put in place by the same Restore.
 *
 * - After a backup is made, it's sent (`sendBackup`).
 * - Before an app starts, the account's newest copy is compared with the saves here (`decide`, `beforePlay`): the
 *   same, nothing happens; the account's is newer and the saves here haven't changed since they last matched, it's
 *   put in place; both changed, the player chooses.
 * - A copy made by a newer version of the app than the one installed is never put in place by itself at that point:
 *   the older app may not read it, so the player is asked first and can update instead (`fromNewer`).
 *
 * A backup says where its saves were, but it may come from another computer, or from someone else with the player's
 * account. So its files only go to the places this computer keeps the app's saves in already; any other folder is
 * shown to the player first (`restoreBackup`), and nothing is put there by itself.
 *
 * The site keeps the limits (by default 250 MB an account, 5 copies an app, 100 MB a copy) and hands out links; the files go straight to and
 * from storage. Only apps from the catalog, and never in the way of playing: when the account can't be reached the
 * app starts as it is.
 */
import type { Entry } from "@quiverlauncher/api";
import type { native, SaveBackup, SavePlace, SavesCloud, SavesOf } from "./native";

/** One copy in the account, as the site lists it. */
export type CloudCopy = {
  id: string;
  size: number;
  hash: string;
  os: "windows" | "linux" | "macos" | "android";
  device: string;
  files: number;
  version?: string;
  reason: string;
  /** When its computer made it. */
  madeAt: number;
  /** When the account took it. */
  createdAt: number;
};
/** The account's cloud saves, with one app's copies newest first. */
export type CloudMine = {
  /** False while the site has no storage for them, or uploads are stopped (`why`). Copies can still be fetched and removed. */
  on: boolean;
  /** "paused": Quiver paused uploads for everyone. "suspended": it stopped this account's. */
  why?: "paused" | "suspended";
  limit: number;
  used: number;
  keep: number;
  maxCopy: number;
  /** False when Quiver switched cloud saves off for this app. */
  allowed: boolean;
  copies: CloudCopy[];
};
/** Everything the account keeps, by app, biggest first; each app's copies newest first. */
export type CloudUsage = {
  on: boolean;
  why?: "paused" | "suspended";
  limit: number;
  used: number;
  keep: number;
  apps: { entryId: string; name: string; slug?: string; artwork?: string; allowed: boolean; size: number; copies: CloudCopy[] }[];
};
export type CloudBegun =
  | { status: "upload"; id: string; url: string; headers: Record<string, string> }
  | { status: "have"; id: string }
  | { status: "full"; used: number; limit: number }
  | { status: "off" }
  | { status: "busy" };
/** The site's side, for the signed-in account (account.tsx). */
export type CloudApi = {
  mine: (entryId: string) => Promise<CloudMine | null>;
  usage: () => Promise<CloudUsage | null>;
  begin: (backup: { entryId: string; size: number; hash: string; os: CloudCopy["os"]; device: string; files: number; version?: string; reason: string; madeAt: number }) => Promise<CloudBegun>;
  finish: (id: string) => Promise<boolean>;
  download: (id: string) => Promise<{ url: string; size: number } | null>;
  remove: (what: { id: string } | { entryId: string }) => Promise<void>;
};

/** The site's refusal of a copy over what one can be, which it words this way (cloudSaves.ts there). */
const tooBig = (e: unknown) => /too big/i.test(String((e as { data?: unknown } | null)?.data ?? (e as Error | null)?.message ?? e));

/** How sending a backup went. "full": the account has no room. "big": over what one copy can be. */
export type Sent = "sent" | "full" | "big" | "off" | "later";

/** The last thing to say about each app's cloud saves, for its Saves tab. */
const said = new Map<string, Sent>();
export const lastSent = (id: string) => said.get(id);

type SentListener = (id: string, how: Sent, manual: boolean) => void;
const sentListeners = new Set<SentListener>();
/** Told how each send went, as it ends (store.tsx: the full-account question, and trying again later). `manual`: the player asked for it and is looking at the answer. */
export function onSent(listener: SentListener) {
  sentListeners.add(listener);
  return () => void sentListeners.delete(listener);
}

/** How long after a send that didn't get there the next try is, in turn. After the last, the next backup or start of the app sends. */
export const RETRY_AFTER = [1, 5, 15, 60].map((minutes) => minutes * 60_000);

/**
 * Tries again what didn't get there. `note` is told how every send went: one that ended "later" is tried again with
 * `attempt` after each of RETRY_AFTER in turn, until one ends another way; anything else ends the waiting for that app.
 */
export function retries(attempt: (id: string) => Promise<Sent | null>, timer: { set: (run: () => void, ms: number) => unknown; clear: (handle: unknown) => void } = { set: (run, ms) => setTimeout(run, ms), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) }) {
  const waiting = new Map<string, unknown>();
  /** Apps a retry is being made for now: how it goes is the retry's to follow, not a new send's. */
  const trying = new Set<string>();
  const clear = (id: string) => {
    if (waiting.has(id)) timer.clear(waiting.get(id));
    waiting.delete(id);
  };
  const plan = (id: string, step: number) => {
    clear(id);
    if (step >= RETRY_AFTER.length) return;
    waiting.set(
      id,
      timer.set(() => {
        waiting.delete(id);
        trying.add(id);
        attempt(id)
          .catch(() => "later" as const)
          .then((how) => (trying.delete(id), how === "later" && plan(id, step + 1)));
      }, RETRY_AFTER[step]),
    );
  };
  return {
    note(id: string, how: Sent) {
      if (trying.has(id)) return;
      if (how === "later") plan(id, 0);
      else clear(id);
    },
    waiting: (id: string) => waiting.has(id),
    stop: () => [...waiting.keys()].forEach(clear),
  };
}

type Native = Pick<typeof native, "savesUpload" | "savesSynced" | "savesCloud" | "savesInfo" | "savesDownload" | "savesRestorePlan" | "savesRestore" | "savesBackup">;

/** Asks the player whether a backup may be put in folders this computer hasn't kept the app's saves in. */
export type ConfirmPlaces = (places: SavePlace[]) => Promise<boolean>;

/**
 * Puts one of an app's backups in place. A backup of the places this computer knows goes straight in; one that names
 * another folder is only restored once the player agreed to that folder. False when they didn't. Rejects with what
 * to say when it can't be restored at all.
 */
export async function restoreBackup(of: SavesOf, name: string, via: { native: Pick<Native, "savesRestorePlan" | "savesRestore">; confirm: ConfirmPlaces }): Promise<boolean> {
  const unknown = await via.native.savesRestorePlan(of, name);
  if (unknown.length && !(await via.confirm(unknown))) return false;
  await via.native.savesRestore(
    of,
    name,
    unknown.map((place) => place.template),
  );
  return true;
}

/** The systems a backup can come from (`savesOn`): the account keeps copies from these. */
const SYSTEMS = ["windows", "linux", "macos", "android"];

/**
 * Sends one backup to the account. "later" when it didn't get there (no connection, too many at once): the next
 * backup, or the next start of the app, sends what's newest then.
 */
export async function sendBackup(of: SavesOf, entryId: string, backup: SaveBackup, via: { api: CloudApi; native: Pick<Native, "savesUpload" | "savesSynced">; manual?: boolean }): Promise<Sent> {
  const done = (how: Sent) => {
    said.set(of.id, how);
    for (const listener of sentListeners) listener(of.id, how, Boolean(via.manual));
    return how;
  };
  if (!SYSTEMS.includes(backup.os)) return done("off");
  try {
    const begun = await via.api.begin({
      entryId,
      size: backup.size,
      hash: backup.hash,
      os: backup.os as CloudCopy["os"],
      device: backup.device,
      files: backup.files,
      ...(backup.version ? { version: backup.version } : {}),
      reason: backup.reason,
      madeAt: backup.at,
    });
    if (begun.status === "full" || begun.status === "off") return done(begun.status);
    if (begun.status === "busy") return done("later");
    if (begun.status === "upload") {
      await via.native.savesUpload(of.id, backup.name, begun.url, begun.headers);
      if (!(await via.api.finish(begun.id))) return done("later");
    }
    await via.native.savesSynced(of, backup.hash);
    return done("sent");
  } catch (e) {
    return done(tooBig(e) ? "big" : "later");
  }
}

/**
 * Whether an app's saves load on any system: as the catalog says, yes or no; where it doesn't say, as the player said
 * for this app on this computer (its Saves tab).
 */
export const loadsAnywhere = (entry: Pick<Entry, "launcher">, player: boolean | undefined) => entry.launcher?.saves?.crossPlatform ?? player === true;

/** How many places the catalog lists for an app's saves on a system (`catalog_templates` in saves.rs). */
const placesOn = (entry: Pick<Entry, "launcher">, os: string) =>
  (entry.launcher?.saves?.locations ?? []).filter((l) => (l.os ? (l.os as string[]).includes(os) : os !== "android") && (l.root === "storage" || l.root === "picked") === (os === "android")).length;

/**
 * Whether a copy made on Android can be used on a computer, or a computer's on Android. An app's Android build keeps
 * its saves in other places, so a copy only has somewhere to go when the catalog lists the app's places on both
 * systems, as many on each (`moves` in saves.rs pairs them), and says its saves load on any system. The player's own
 * word for it (the Saves tab's switch) is about their computers.
 */
export const acrossAndroid = (entry: Pick<Entry, "launcher">, from: string, to: string) =>
  entry.launcher?.saves?.crossPlatform === true && placesOn(entry, from) > 0 && placesOn(entry, from) === placesOn(entry, to);

/**
 * The account's newest copy this device can use: one from the same system, or from another when the app's saves load
 * anywhere. Between Android and a computer that takes more (`acrossAndroid`, given as `across`).
 */
export const usable = (copies: CloudCopy[], os: string, crossPlatform: boolean | undefined, across: (from: string) => boolean = () => false) =>
  copies.find((copy) => copy.os === os || ((copy.os === "android") === (os === "android") ? crossPlatform === true : across(copy.os)));

/**
 * What to do before an app starts, from the saves here and the account's newest copy.
 * - "same": they match.
 * - "send": only this computer's changed (or the account has none): nothing to fetch.
 * - "fetch": only the account's changed, or there are no saves here: the account's copy is put in place.
 * - "ask": both changed since they last matched, or they never did: the player chooses.
 */
export function decide(here: Pick<SavesCloud, "hash" | "synced">, newest: Pick<CloudCopy, "hash"> | undefined): "same" | "send" | "fetch" | "ask" {
  if (!newest) return "send";
  if (here.hash === newest.hash) return "same";
  if (!here.hash || here.hash === here.synced) return "fetch";
  if (newest.hash === here.synced) return "send";
  return "ask";
}

/**
 * Downloads one of the account's copies and puts it in place, after backing up the saves here. False when it names a
 * folder this computer doesn't know for the app and the player didn't agree to it: the copy is then among the app's
 * backups, and the saves are as they were. Rejects with what to say.
 */
export async function fetchCopy(of: SavesOf, copy: CloudCopy, via: { api: CloudApi; native: Pick<Native, "savesDownload" | "savesRestorePlan" | "savesRestore" | "savesSynced">; confirm: ConfirmPlaces }): Promise<boolean> {
  const link = await via.api.download(copy.id);
  if (!link) throw new Error("gone");
  const backup = await via.native.savesDownload(of, link.url, link.size, copy.hash);
  if (!(await restoreBackup(of, backup.name, via))) return false;
  await via.native.savesSynced(of, copy.hash);
  return true;
}

/** Sends the backup of the saves as they are now, when there is one the account doesn't have. */
export async function sendCurrent(of: SavesOf, entryId: string, via: { api: CloudApi; native: Native }): Promise<Sent | null> {
  const [state, info] = await Promise.all([via.native.savesCloud(of), via.native.savesInfo(of)]);
  if (state.off || !state.hash || state.hash === state.synced) return null;
  // Only a backup of the saves as they are: an older one, or what a restore replaced, isn't where the player is.
  const backup = info?.backups.find((b) => b.hash === state.hash);
  return backup ? sendBackup(of, entryId, backup, via) : null;
}

export type Conflict = {
  entry: Pick<Entry, "id" | "projectName">;
  /** The newest copy kept elsewhere: the account's, or the sync folder's. */
  cloud: CloudCopy;
  /** Where that copy is. The account's when not said. */
  from?: "folder";
  /** The newest backup of the saves here, when there is one of them as they are. */
  here?: SaveBackup;
  /** Folders that copy would go in that this computer hasn't kept the app's saves in: the player is shown them before choosing it. */
  places?: SavePlace[];
  /**
   * That copy was made by a newer version of the app than the one installed here, which may not read it: the player
   * is told both versions before choosing it, and can update first.
   */
  newer?: { cloud: string; here: string };
};

/**
 * Whether saves made by version `made` come from a newer app than the `installed` one: only when both are known and
 * `made` reads as the higher number. Anything else (the same, older, or a version that isn't a number) is let through.
 */
export function fromNewer(made: string | undefined, installed: string | undefined): boolean {
  const bare = (version: string) => version.trim().replace(/^v/i, "");
  if (!made || !installed || !/^\d/.test(bare(made)) || !/^\d/.test(bare(installed))) return false;
  return bare(made).localeCompare(bare(installed), undefined, { numeric: true }) > 0;
}

/**
 * Somewhere an app's backups are also kept, which its saves are brought in line with before it starts: the
 * player's account, or their sync folder (sync-folder.ts).
 */
export type Elsewhere = {
  /** The saves here beside the copies kept there, newest first. Null when it isn't used for this app, or can't be reached now: the app starts as it is. */
  look: () => Promise<{ hash?: string | null; synced?: string | null; os: string; copies: CloudCopy[]; anywhere?: boolean } | null>;
  /** Takes one of its copies in among the app's backups, where Restore can put it back. */
  take: (copy: CloudCopy) => Promise<SaveBackup>;
  /** Remembers that saves with this checksum match its newest copy. */
  synced: (hash: string | null) => Promise<void>;
  /** Sends the backup of the saves as they are now, when it doesn't have them. */
  sendCurrent: () => Promise<unknown>;
  from?: "folder";
};

const within = <T>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

/**
 * Before an app starts: brings its saves in line with the account's. Resolves to whether to start it ("stop" only
 * when the player closed the question), with `problem` when the account's copy couldn't be put in place.
 */
export function beforePlay(
  of: SavesOf,
  entry: Pick<Entry, "id" | "projectName" | "launcher">,
  via: { api: CloudApi; native: Native; ask: (conflict: Conflict) => Promise<"cloud" | "here" | null>; changed: (id: string) => void },
): Promise<{ go: boolean; fetched?: CloudCopy; problem?: string }> {
  const account: Elsewhere = {
    async look() {
      const state = await via.native.savesCloud(of);
      if (state.off) return null;
      // Never long in the way of playing.
      const mine = await within(via.api.mine(entry.id), 6000);
      return mine?.on && mine.allowed ? { ...state, copies: mine.copies } : null;
    },
    async take(copy) {
      const link = await via.api.download(copy.id);
      if (!link) throw new Error("gone");
      return via.native.savesDownload(of, link.url, link.size, copy.hash);
    },
    synced: (hash) => via.native.savesSynced(of, hash),
    sendCurrent: () => sendCurrent(of, entry.id, via),
  };
  return inLine(of, entry, account, via);
}

/**
 * Brings an app's saves in line with the copies kept somewhere else, before it starts: the same, nothing happens;
 * only the other side changed since they last matched, its newest copy is put in place; both changed, the player
 * chooses. Whatever is put in place goes through `restoreBackup`, wherever it came from.
 */
export async function inLine(
  of: SavesOf,
  entry: Pick<Entry, "id" | "projectName" | "launcher">,
  elsewhere: Elsewhere,
  via: { native: Pick<Native, "savesInfo" | "savesRestorePlan" | "savesRestore" | "savesBackup">; ask: (conflict: Conflict) => Promise<"cloud" | "here" | null>; changed: (id: string) => void },
): Promise<{ go: boolean; fetched?: CloudCopy; problem?: string }> {
  const { from } = elsewhere;
  const state = await elsewhere.look().catch(() => null);
  if (!state) return { go: true };
  const newest = usable(state.copies, state.os, loadsAnywhere(entry, state.anywhere), (from) => acrossAndroid(entry, from, state.os));
  const hereNow = async () => (await via.native.savesInfo(of).catch(() => null))?.backups.find((b) => b.hash === state.hash);
  /** This computer's saves stay: the other copy has been seen, so it isn't asked about again, and these go up. */
  const keepHere = async (copy: CloudCopy) => {
    await elsewhere.synced(copy.hash).catch(() => {});
    await via.native.savesBackup(of, "manual").catch(() => null);
    void elsewhere.sendCurrent().catch(() => {});
    return { go: true };
  };
  const fetch = async (copy: CloudCopy) => {
    // A copy for a folder this computer doesn't know is never put there by itself: the player sees the folder first.
    let choice: "cloud" | "here" | null = "cloud";
    try {
      const confirm: ConfirmPlaces = async (places) => (choice = await via.ask({ entry, cloud: copy, here: await hereNow(), places, ...(from ? { from } : {}) })) === "cloud";
      const backup = await elsewhere.take(copy);
      if (await restoreBackup(of, backup.name, { native: via.native, confirm })) {
        await elsewhere.synced(copy.hash);
        via.changed(of.id);
        return { go: true, fetched: copy };
      }
    } catch (e) {
      return { go: true, problem: typeof e === "string" ? e : "" };
    }
    // The copy was taken in as a backup either way.
    via.changed(of.id);
    return choice ? keepHere(copy) : { go: false };
  };
  const what = decide(state, newest);
  if (what === "same") {
    if (state.synced !== state.hash) await elsewhere.synced(state.hash ?? null).catch(() => {});
    return { go: true };
  }
  if (what === "send" || !newest) {
    // Catching up on a backup that didn't get there; the app doesn't wait for it.
    void elsewhere.sendCurrent().catch(() => {});
    return { go: true };
  }
  // Saves from a newer version of the app than the one here: the player says before this one is given them.
  const newer = fromNewer(newest.version, of.version) ? { cloud: newest.version!, here: of.version! } : undefined;
  if (what === "fetch" && !newer) return fetch(newest);
  const choice = await via.ask({ entry, cloud: newest, here: await hereNow(), ...(newer ? { newer } : {}), ...(from ? { from } : {}) });
  if (!choice) return { go: false };
  if (choice === "cloud") return fetch(newest);
  return keepHere(newest);
}
