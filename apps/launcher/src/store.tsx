/**
 * The player's library and what's installed, kept on this device.
 *
 * A library item only points at its catalog entry (plus the player's own
 * overrides); names, artwork and files always come from the catalog. The
 * last catalog data seen is cached so the library shows instantly offline.
 */
import { createContext, startTransition, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { msg, plural, t } from "@lingui/core/macro";
import { ApiError, createClient, createGithub, createGitlab, createProviders, githubAsset, githubProvider, githubRepository, parseRepository, toRef, type Asset, type Client, type Console, type Entry, type Github, type Gitlab, type Os, type HistoryRelease, type Release, type SetupFile, type ReleaseScan, type ReleaseStatus, type UnverifiedRelease, type Verified, type Withdrawn, type Providers, type RepositoryRef } from "@quiverlauncher/api";
import type { HiddenApp } from "./browse-hidden";
import { hideOnApp, shownTags, type HiddenTags } from "./catalog-tags";
import type { GameFailure } from "./game-report";
import { native, type Config, type Installed, type PrepareFailed, type PrepareProgress, type SaveBackup, type ShortcutPlay, type LaunchOptions, type MovingApp, type OldApp, type OldFilter, type Progress, type StateProblem, type V3Library, type WindowsRunner } from "./native";
import { Recovery } from "./recovery";
import { assetFilterFor, bestAssets, formatChoices, installable, installedFormat, installFormat, installPreference, isMsi, keepFormat, pickedBefore, releaseFor, wantedFiles, type InstallPreference, type LinuxFormat } from "./assets";
import { cameAfter, fromSite, scanAsks, installedFile, insteadOf, newestUnblocked, sameChecksum, unverifiedFile, versionLabel, withdrawnAsBlocked } from "./versions";
import { captureError, captureFailure, captureSetupFailure, failureKind, Problem, reasonOf, reportStartupFailure, setTelemetryAppsDir, setTelemetryAppsFolders, telemetryChoice, track, type TelemetryContext } from "./telemetry";
import { appsDueToday, appsOnComputer, librarySummary } from "./usage-summary";
import { AccountProvider, useAccount } from "./account";
import { applyServer, applyServerCollections, changesFrom, hasFilters, joinAccount, matches, newKey, reordered, syncableCustom, withoutApp, type Collection } from "./sync";
import type { Platform } from "./platforms";
import { setBindings, setScrolling, type Bindings } from "./spatial";
import { musicForGame, setMusic } from "./music";
import { setUiSounds } from "./ui-sound";
import { appsOfRepository, catalogSlug, movedTo, bestGameArt, customEntry, customKey, folderNameFor, fromKey, freeFolder, isCustom, isLocal, localEntry, localKey, withGame, type CustomApp, type GameArt, type LocalApp } from "./custom";
import { artFile, artFiles, isArtAddress, type ArtSlot, type Pictures } from "./custom-art";
import { followTheme, type Theme } from "./theme";
import type { LibraryView } from "./view";
import { nearestInterfaceSize, pageZoom } from "./zoom";
import { setupFileText } from "./port-setup";
import { copiesNeeded, launchCopies, portFilesFor, withWrongInput } from "./own-copy";
import { reportSaveLocations, reportSaveWarning, savesChanged, savesOf, savesOn, savesOnComputer } from "./saves";
import { reportMissedPrograms, startPatterns } from "./start-programs";
import { folderBeforePlay } from "./sync-folder";
import { beforePlay, onSent, retries, sendBackup, sendCurrent, type CloudApi, type Conflict, type ConfirmPlaces } from "./cloud-saves";
import { activate, pick, type Language } from "@quiverlauncher/i18n";
import { providerFetch } from "./provider-fetch";
import { cacheOf, cachedReleases, cacheUse, protectedFiles, sameVersion, type CacheSettings } from "./cache";
import { requestCache } from "./cache-signal";
import { DOWNLOADS_AT_ONCE, downloadSlots } from "./download-slots";

/** The language the launcher shows in: the one picked in Settings, or else the system's nearest. */
export const languageOf = (settings: Settings): Language => settings.language ?? pick(navigator.languages);

export type { CustomApp, Collection, GameArt, LocalApp };

export type LibraryItem = {
  /** The catalog entry's id, "github:owner/repo" or "gitlab:…" for a custom app, "local:…" for a local one. */
  id: string;
  slug: string;
  /** A repository the catalog doesn't list. */
  custom?: CustomApp;
  /** On this computer only: a program already here, or a folder the player fills. Never synced. */
  local?: LocalApp;
  /** A game's artwork and consoles the player matched to an app they added; this device only. */
  art?: GameArt;
  addedAt: number;
  /** The player's own choices; empty shows the catalog's. */
  overrides?: {
    name?: string;
    /** A cover's address, which syncs with the account. */
    cover?: string;
    /** The rest of the player's pictures, and any cover from a file: this device only (custom-art.tsx). */
    pictures?: Pictures;
    tags?: string[];
    consoles?: string[];
    /**
     * Which release files Quiver installs it from, as Quiver Launcher 3's release asset filter: the player's own
     * patterns (`parseFileFilter` in assets.ts), over the catalog's. This device only.
     */
    releaseFiles?: string;
  };
  /** Changed here and not yet saved to the account. */
  pending?: { added?: boolean; name?: boolean; cover?: boolean; tags?: boolean; consoles?: boolean; removed?: boolean };
  /** The account this item last synced with. */
  account?: string;
  /** Removed here; kept until the removal reaches its account. */
  removed?: boolean;
};
/** Catalog data for a library app, with releases pulled since. */
export type CatalogEntry = Entry & {
  withdrawn?: Withdrawn[];
  /**
   * The newest release an install here can update to, as the verified release may only have another system's build.
   * `of` says which verified release and build it was looked up for (`forHereKey`); none found, no `release`.
   */
  forHere?: { of: string; release?: { version: string; releasedAt: number } };
  /**
   * The newest release an install here can update to that's still in its 48-hour wait (Quiver hasn't verified it yet),
   * and that Quiver hasn't blocked. `of` says what it was looked up for (`earlyKey`); none found, no `release`.
   * `now`: Newest right away (`Settings.appUpdates`) is on, so it's the app's update; without it, only what the
   * player can update to early by asking (`earlyOffer`). `pre`: looked up with the app's pre-releases; one looked up
   * the other way isn't the app's any more (`withEarlyFor`), and is looked up again.
   */
  early?: { of: string; release?: { version: string; releasedAt: number }; now?: true; pre?: true };
  /**
   * The site's `verified` (its newest main release), while `verified` is the newest pre-release because the player
   * chose pre-releases for this app (`withPrereleases`). Only in the store's `catalog`; never kept.
   */
  verifiedMain?: Verified;
  /**
   * The catalog's tags, while `tags` is those of them the player hasn't hidden (catalog-tags.ts). Only in the store's
   * `catalog`; never kept.
   */
  allTags?: string[];
};
export type Install = {
  /** Set for an install adopted from Quiver Launcher 3, which stays where it was. */
  dir?: string;
  /**
   * Its `dir` is in an apps folder (Quiver Launcher 3's, or this one under another name), so moving the apps folder
   * takes it along. Without it, `dir` is a folder the player chose for this app alone, which stays where they put it.
   */
  inApps?: true;
  /**
   * The console folder it's in inside its apps folder ("N64", "Emulators"): `dir` is `<apps folder>/<group>/<its
   * folder>`, so its apps folder is two up, and moving that folder keeps it in its console folder.
   */
  group?: string;
  version: string; releasedAt?: number; releaseId?: string; folder: string; executables: string[]; wine?: boolean;
  lastPlayed?: number;
  /** When it was installed here, not updated: a game's card plays the port got last until another is played (group.ts). */
  installedAt?: number;
  /** When an update to it was last installed here (the library's Recent sort). */
  updatedAt?: number;
  /** How long the player has played it, in seconds: each session the launcher started, until the app closed. */
  playTime?: number;
  /**
   * Install new releases without asking, offer them, or stay on this one, whatever the player's default
   * (`Settings.autoUpdates`). Unset: the default. Staying on a version is only ever the player's own choice.
   */
  updates?: "auto" | "ask" | "pinned";
  /** Whether this app gets pre-releases, whatever the player's default (`Settings.prereleases`). Unset: the default. */
  prereleases?: "include" | "main";
  /** A verified version Auto Update leaves alone: the one the player went back from by picking an older release. */
  skip?: string;
  /** A release the player said to skip: not offered or installed by itself, until a newer one comes. */
  declined?: string;
  /** Installed before Quiver verified it; cleared once the site verifies this version with the same file. */
  unverified?: true;
  /** Installed though Quiver blocked it, the player having insisted: why it was blocked. Cleared as `unverified` is. */
  blocked?: string;
  /** The verified release of this version isn't the file that was installed. */
  differs?: true;
  /** The installed file's checksum (`sha256:<hex>`), when it had one. */
  checksum?: string;
  /** The player's own files (a local app): never downloaded, updated or deleted. */
  local?: true;
  /** A program the player picked, started exactly where it is; for a Windows installer, the program it installed. */
  program?: string;
  /**
   * Installed by its Windows installer, wherever its setup put it: an MSI package ("msi"), or a setup program the player
   * installed outside the app's folder ("setup"). Its setup updates it and its uninstaller removes it, never on its own.
   */
  installer?: "msi" | "setup";
  /** A setup program installed it, in the app's folder or outside it: an update runs its setup window again, so it never updates on its own. */
  setup?: true;
  /** The player's own way of starting it; kept through updates. */
  launch?: LaunchOptions;
  /** The file the player picked among several for this computer, as a filter (`assetFilterFor`): updates take it again. */
  pick?: string;
  /**
   * The kind of file it was installed from (`installFormat`). On Linux, its updates keep to it, an archive, an AppImage
   * or a Flatpak bundle, until the player changes it on the app's Manage tab (`format` there).
   */
  format?: ReturnType<typeof installFormat>;
  /** The empty files its folder has, once the player or Settings chose them (Add files to folder); unset, the catalog's. Kept through updates. */
  files?: string[];
  /** The player's own copies of its game, by the catalog's setup file id (own-copy.ts). Kept through updates. */
  copies?: Record<string, OwnCopy>;
  /** The files its own setup step asked for at Play that the catalog doesn't ask for (own-copy.ts portFilesFor). Kept through updates. */
  portFiles?: SetupFile[];
};
/**
 * The player's copy of an app's game, checked and put where the app reads it; or, `yours`, one the player says they
 * set up themselves, which Quiver doesn't ask for at Play.
 */
export type OwnCopy = {
  /** Where the player keeps it (the archive, for one packed in a .zip, .7z or .rar); empty when it's `yours`. */
  path: string;
  /** The player said they set it up themselves: Quiver didn't check it or put it anywhere, and passes the game nothing. */
  yours?: true;
  /** Where Quiver put it for the app, when the catalog says where, or where it unpacked it from its archive. */
  placed?: string;
  /** The dump it matched ("US 1.0"), when it matched one. */
  dump?: string;
  /** It matched a dump the catalog lists, not only its kind of file. */
  verified?: boolean;
  /** The port's setup step says it's the wrong one: why, in its words (may be empty). Not passed, and asked for again. */
  wrong?: string;
  at: number;
};
/** A repository the catalog doesn't list, before it's added: its latest release and the files for this computer. */
export type RepositoryPreview = { app: CustomApp; latest?: Release; files: Asset[] };
/**
 * What an app is doing, or what went wrong: `download` when getting or updating it failed, not starting or deleting it;
 * `instead`, a release to install in place of one whose file was gone or wasn't the file Quiver checked.
 */
export type Job = Progress | { error: string; download?: true; instead?: Release };
/** A download that finished since the launcher started: Downloads lists it under Recently finished. */
export type Finished = { id: string; version: string; update: boolean; at: number };
/** Several files suit this computer: the player picks one. */
/**
 * `unmatched`: none of the files is marked for this computer, so these are all the release's, or the ones the site
 * didn't put on any platform. `all`: every file of the release this computer can install, for Show all files, the
 * ones a maintainer didn't tick too.
 */
export type Choice = {
  entry: Entry;
  version: string;
  assets: Asset[];
  all: Asset[];
  /** Of `all`, the files a maintainer didn't tick, by id: picking one asks first. */
  unapproved: string[];
  unmatched?: boolean;
  resolve: (asset: Asset | null) => void;
};
/** Deleting an app's files, waiting on the player's yes: `remove` takes it out of the library too, and `then` runs after. */
/** `remove`: it leaves the library too, and the player can keep its files instead of uninstalling it. */
export type Confirming = { entry: Entry; remove?: boolean; then?: () => void };
/**
 * What Quiver hasn't verified, waiting on the player's yes before it installs (`resolve(true)`): the newest release of
 * an app with no verified one, or a file of a verified release that `changed` upstream since or that Quiver has no
 * checksum for (`unchecked`), or one a maintainer didn't tick for the app, picked from Show all files (`unapproved`).
 */
/**
 * Installs that open a setup window, waiting on the player's yes while "Run setup programs for me" is off
 * (`setupAsked`): one app, or the apps of several installed or updated together (`SetupBatch`), asked about once.
 */
export type SetupAsking = { id: number; entries: Entry[]; update: boolean; resolve: (run: boolean) => void };
/**
 * Apps installed or updated together (selected ones, Update all): the first that opens a setup window asks, the ones
 * that reach theirs while it's asking join its question, and the ones after take its answer, so the player is asked
 * once for them all.
 */
export type SetupBatch = { asking?: { id: number; answer: Promise<boolean> }; answer?: boolean };
export const setupBatch = (): SetupBatch => ({});
export type Asking = {
  entry: Entry;
  version: string;
  file?: { name: string; why: "changed" | "unchecked" | "unapproved" };
  /** Why the release isn't verified, worded for players. */
  reasons: string[];
  scan?: ReleaseScan;
  /** When it's verified by itself, if nothing changes. */
  checkEndsAt?: number;
  /**
   * An update taken before Quiver offers it, of an app that has a release it does offer: `asked`, the player waits
   * 48 hours for updates and asked for this one early; `scan`, they get updates right away, and VirusTotal
   * warned of or flagged this one.
   */
  early?: "asked" | "scan";
  resolve: (install: boolean) => void;
};
/** How an install goes, as `get` takes it; `app`, a custom app's repository not in the library yet; `auto`, Auto Update's. */
/** `to`: the folder a new install goes in, in a folder of its own; the default apps folder when absent. */
/** `early`: the newest release still in its 48-hour wait, which the player asked for: it asks first. */
type InstallOptions = { app?: CustomApp; pin?: boolean; unverified?: boolean; blocked?: string; auto?: boolean; asset?: string; platform?: Os; to?: string; early?: boolean; setups?: SetupBatch };

/**
 * How a notice shows: `stays`, as a dialog to close, for one that must be read; `action`, a button on the toast that
 * undoes what it says, say; `busy`, how far (0 to 1) work it counts is, a toast with a bar that stays until the next
 * notice replaces it.
 */
export type NoticeOptions = { stays?: boolean; action?: { label: string; act: () => void }; busy?: number };

/** The port's own setup step for an app, as Play runs it before the game (port_prepare.rs). */
export type Preparing = {
  id: string;
  name: string;
  /** What it makes, as the port says. */
  label: string | null;
  progress: PrepareProgress | null;
  failed: PrepareFailed | null;
  /** Runs it again, after it failed. */
  retry: () => void;
  /** Stops it while it runs. */
  stop: () => void;
  /** Closes it, after it failed: the game doesn't start. */
  close: () => void;
};

type Launcher = {
  config: Config;
  client: Client;
  github: Github;
  /** The player's GitHub token (GITHUB_TOKEN); saving one keeps it in the keychain, none removes it. */
  githubToken?: string;
  saveGithubToken: (token: string | undefined) => Promise<void>;
  /** The player's GitLab token (GITLAB_TOKEN); saving one keeps it in the keychain, none removes it. */
  gitlabToken?: string;
  saveGitlabToken: (token: string | undefined) => Promise<void>;
  gitlab: Gitlab;
  /** The player's tokens, by repository host. */
  tokens: Record<string, string>;
  /** Saves a token for a host; none removes it. */
  saveToken: (host: string, token: string | undefined) => Promise<void>;
  /** The release hosts, with those tokens, for the apps the player added. */
  providers: Providers;
  /** The catalog's consoles, and their names by id. */
  consoles: Console[];
  consoleNames: Record<string, string>;
  /** How many apps the catalog has, the number the website's Browse shows (from the facets read anyway); undefined until known. */
  catalogTotal: number | undefined;
  /** An entry from the site (Browse's, or a game's ports) less the tags hidden here, as `catalog`'s are. */
  withShownTags: <E extends Pick<Entry, "id" | "tags">>(entry: E) => E;
  library: LibraryItem[];
  installs: Record<string, Install>;
  catalog: Record<string, CatalogEntry>;
  jobs: Record<string, Job>;
  /** Downloads finished since the launcher started, newest first; not kept when it closes. */
  finished: Finished[];
  clearFinished: () => void;
  /** Which file of a release to download, that an install asks the player, one at a time. */
  choice: Choice | null;
  /** What Quiver hasn't verified that an install asks the player about, one at a time. */
  asking: Asking | null;
  askingSetup: SetupAsking | null;
  confirming: Confirming | null;
  /** Asks the player before uninstalling (or uninstalling and removing) an app; null closes the prompt. */
  confirmUninstall: (confirming: Confirming | null) => void;
  /** The port's own setup step, running before Play starts the game (port-prepare.tsx), or how it failed. */
  preparing: Preparing | null;
  /** An app's saves here and in the account both changed: Play asks which to keep, and `answer` is called with it (null: neither, don't start). */
  savesConflict: (Conflict & { answer: (keep: "cloud" | "here" | null) => void }) | null;
  /** A backup the player asked to restore names folders this computer hasn't kept that app's saves in: they're shown, and `answer` is called with whether to go ahead (App.tsx's SavesPlacesPrompt). */
  savesPlaces: { name: string; places: Parameters<ConfirmPlaces>[0]; answer: (ok: boolean) => void } | null;
  /** Asks the player whether a backup of `name`'s saves may be put in those folders. */
  confirmSavePlaces: (name: string) => ConfirmPlaces;
  /** The app whose backup found the account full: asked about once, until a backup gets there again (App.tsx's SavesFullPrompt). Null closes it. */
  savesFull: string | null;
  closeSavesFull: () => void;
  /** Room was made in the account: the apps whose backups didn't fit send what they have now. */
  cloudCatchUp: () => void;
  /** The account's cloud saves for an app, or null when it has none: signed out, switched off, or not from the catalog. */
  cloudSavesFor: (id: string) => CloudApi | null;
  /** The app whose Play asks which of the player's programs to start; null closes the prompt. */
  choosingProgram: string | null;
  chooseProgram: (id: string | null) => void;
  /** The app whose page asks for the player's own copy of its game (own-copy-setup.tsx): `play` once it's set up, from Play. */
  /** `shortcut`: a desktop or Steam shortcut is waiting to start the game once it's set up (shortcut_play.rs). */
  settingUpCopy: { id: string; fileId?: string; play?: boolean; shortcut?: ShortcutPlay } | null;
  setUpCopy: (asking: { id: string; fileId?: string; play?: boolean; shortcut?: ShortcutPlay } | null) => void;
  /** The Quiver Launcher 3 library the launcher found by itself, until a library is brought over; undefined while it looks. */
  oldLibrary: V3Library | null | undefined;
  /**
   * Imports a Quiver Launcher 3 library's apps and tag filters, and its pictures as each kind in `slots` (the icon
   * unless said), saying how many apps are done as it goes; resolves to the names of those it couldn't.
   */
  importOld: (library: Pick<V3Library, "apps" | "filters">, onProgress?: (done: number) => void, slots?: readonly ArtSlot[]) => Promise<string[]>;
  /** The Quiver Launcher 3 library in a folder the player picked, its installs in `apps` if given: null when there isn't one. */
  findOld: (path: string, apps?: string[]) => Promise<V3Library | null>;
  /** Installs of Quiver Launcher 3's for apps in the library that show as not installed here, once found: a library brought over before Quiver could see them. */
  oldInstalls: Record<string, Install> | null;
  /** Answers the offer of `oldInstalls`: played from where they are, or left. */
  answerOldInstalls: (use: boolean) => void;
  /** Asks for the folder an app is already installed in and plays it from there, as Quiver Launcher 3's Locate existing install did. */
  locateInstall: (entry: Entry) => Promise<void>;
  remember: (entries: Entry[]) => void;
  /** Keeps catalog data for apps that aren't in the library, such as those on a copy of a shared playlist. */
  cache: (entries: Entry[]) => void;
  /**
   * Adds the app to the library and installs it: its newest release, or the one given; `pin` then keeps it on that one.
   * With no verified release, its newest that isn't blocked, once the player confirms.
   * `unverified`: a release Quiver hasn't verified, which the player confirmed.
   * `blocked`: why Quiver blocked it, for one the player insisted on.
   * `asset`: the name of the release's file the player picked, in place of the one Quiver would choose.
   * `platform`: the system whose build to install, as Windows' through Wine on Linux; later updates keep to it.
   */
  get: (entry: Entry, release?: Release, options?: GetOptions) => Promise<void>;
  /** Starts an app: `executable`, else its one program the player picked, else asks which of them, else the launcher's own choice. */
  /**
   * Starts an installed app. Without the player's copy of its game that it needs, asks for it first, unless `withoutCopy`.
   * `shortcut`: for a desktop or Steam shortcut, which starts the game itself once its saves are in line
   * (shortcut_play.rs); what Play would ask the player about first, the shortcut says to do in Quiver instead.
   */
  play: (id: string, executable?: string, withoutCopy?: boolean, shortcut?: ShortcutPlay) => Promise<void>;
  /** Runs a Windows installer's setup again, for the version installed. */
  reinstall: (id: string) => Promise<void>;
  /** Stops a download; whatever was installed before stays as it was. */
  cancel: (id: string) => void;
  /** Uninstalls the app and takes it out of the library; with `keepFiles`, only takes it out, its files left where they are. */
  remove: (id: string, keepFiles?: boolean) => Promise<void>;
  /** Deletes the app's files (to the trash), keeping it in the library to get again. */
  uninstall: (id: string) => Promise<void>;
  /** A repository from any supported host: the catalog's app when it lists it, else what adding it would install. */
  lookUpRepository: (input: string, provider?: string) => Promise<{ error: string } | { listed: Entry[] } | { preview: RepositoryPreview }>;
  /** The catalog's apps for an app the player added from its repository, once the catalog lists it; several when the repository ships several. */
  listedAs: (id: string) => Promise<Entry[]>;
  /** Repositories the player added that the catalog lists an app of now, that isn't in the library yet. */
  inCatalog: ReadonlySet<string>;
  /** Apps the player added whose repository was renamed or moved since: its name now, by app (`movedTo`). */
  moved: Readonly<Record<string, string>>;
  /** The game an app the player added plays: its artwork, consoles and "Based on". Null for none. */
  setGame: (id: string, art: GameArt | null) => void;
  /**
   * Moves an app the player added onto the catalog's app for it: same files
   * and folder, play time, launch options and the player's name, artwork and
   * tags. One from its repository then updates from the catalog; a local one's
   * files stay the player's own, never updated or deleted.
   */
  switchToCatalog: (id: string, entry: Entry) => void;
  /** Apps switched to the catalog's since the launcher started: the old key to the new. */
  switched: Record<string, string>;
  /** Adds a repository the catalog doesn't list and installs it. */
  addCustomApp: (app: CustomApp, latest: Release | undefined, art?: GameArt) => Entry;
  /** Adds a program on this computer, or makes a folder in the apps folder to fill; this device only. */
  addLocalApp: (app: { kind: "program"; path: string; name: string } | { kind: "folder"; name: string }, art?: GameArt) => Promise<Entry>;
  /** Adds an app without installing it, such as one installed but not in the library. */
  add: (entry: Entry) => void;
  /** Adds an app the player picked out, without downloading it, and says so: its card in Browse looks no different. */
  addToLibrary: (entry: Entry) => void;
  /** Adds several at once (Browse's selected apps), saying nothing: the caller says how many. */
  addAllToLibrary: (entries: Entry[]) => void;
  setUpdates: (id: string, updates: Install["updates"]) => void;
  /** The kind of file a Linux app's updates install (an archive, an AppImage, a Flatpak bundle), from its next update. */
  setFormat: (id: string, format: LinuxFormat) => void;
  /** Sets whether an installed app gets pre-releases; undefined goes back to the player's default. */
  setPrereleases: (id: string, prereleases: Install["prereleases"]) => void;
  /** Stops offering this release of an app; a newer one is offered as usual. */
  declineUpdate: (id: string, version: string) => void;
  /** Records the update as what's installed already, downloading nothing: the player has it (`installedAs`). */
  haveUpdate: (id: string, release: { version: string; releasedAt?: number }) => void;
  /** Sets how an installed app starts; nothing set goes back to the launcher's choice. */
  setLaunch: (id: string, launch: LaunchOptions) => void;
  /** The empty files the player chose for an app's folder, which updates keep to. */
  setFiles: (id: string, files: string[]) => void;
  /** Records (or, with undefined, forgets) the player's copy for one of an app's setup files. */
  setCopy: (id: string, fileId: string, copy: OwnCopy | undefined) => void;
  /** Sets the player's own name and artwork; undefined shows the catalog's. */
  customize: (id: string, overrides: { name?: string; cover?: string; pictures?: Pictures }) => void;
  /** Sets which release files an app installs from (`LibraryItem.overrides.releaseFiles`); empty takes them all again. */
  setReleaseFiles: (id: string, filter: string) => void;
  /** The player's own tags on an app; hand-picked collections are tags. */
  setTags: (id: string, tags: string[]) => void;
  /** Renames one of the player's tags on every app that has it; with no new name, takes it off them all. */
  renameTag: (from: string, to?: string) => void;
  /** The consoles the player says an app is for, by id; undefined, or the catalog's own, shows the catalog's again. */
  setConsoles: (id: string, consoles?: string[]) => void;
  /** Saved library filters, in order. */
  collections: Collection[];
  /** Adds or changes a collection; `removed` deletes it. */
  saveCollection: (collection: Collection) => void;
  /** Puts the playlists in this order, by key; the account gets the ones that moved in one save. */
  reorderCollections: (keys: string[]) => void;
  /** Changes made here that the account doesn't have yet. */
  unsynced: number;
  /** Signs out, taking the library along except the apps installed on this computer, which stay until another account signs in. */
  signOut: () => Promise<void>;
  settings: Settings;
  /** Takes the new settings, or how to change them as they are by then, for a change that may come after another. */
  setSettings: Dispatch<SetStateAction<Settings>>;
  /** A short note for the player, such as what signing in brought over; `stays` until OK, for one that must be read. */
  notice: ({ text: string } & NoticeOptions) | null;
  setNotice: (text: string | null, options?: NoticeOptions) => void;
  dismiss: (id: string) => void;
  /** The installed apps moving the apps folder takes along: those in it, and those kept elsewhere it can bring in. */
  movableApps: () => MovableApps;
  /** The app whose folder the player is renaming; null closes the prompt. */
  renaming: Entry | null;
  askRename: (entry: Entry | null) => void;
  /** The app that just closed with an error or crashed, for the dialog that offers to report it; null closes it. */
  failed: GameFailure | null;
  closeFailed: () => void;
  /** The library app the player is giving a name of their own (its id); null closes the prompt. */
  naming: string | null;
  askName: (id: string | null) => void;
  /** The app whose page is to show its Manage tab, once it's open (its id); null once it has. */
  managing: string | null;
  askManage: (id: string | null) => void;
  /**
   * The app the player is choosing a folder for: to install it in (the version and options it was going to install
   * with, if any), or move it to; null closes the prompt.
   */
  placing: Placing | null;
  /** `also`: more apps to install in the same place, chosen once for them all. */
  askPlace: (entry: Entry | null, release?: Release, options?: GetOptions, also?: Entry[]) => void;
  /** The app whose folder the player is adding files to, from its menu; null closes the prompt. */
  addingFiles: Entry | null;
  askAddFiles: (entry: Entry | null) => void;
  /** The app whose versions are open from its menu's Change version; null closes them. */
  changingVersion: Entry | null;
  changeVersion: (entry: Entry | null) => void;
  /** Renames an installed app's folder in the apps folder, as a folder can be named; resolves to the name it got. */
  renameFolder: (id: string, name: string) => Promise<string>;
  /** The apps folders, the default first: the one apps install in, and each other one apps are kept in. */
  appsFolders: () => AppsFolder[];
  /**
   * The installed apps not yet in a folder for their console, each with the apps folder it's in, and those that stay
   * at the top of the apps folder with why (`sortPlan`).
   */
  sortPlan: () => ReturnType<typeof sortPlan>;
  /** The system folder an app goes in when apps are grouped by system, by `systemKey` ("port:n64"). */
  consoleFolderOf: (id: string) => string | undefined;
  /**
   * Makes `to` the folder new apps install in, moving nothing: the apps in the old one stay there and play from it,
   * which becomes one more apps folder. Apps already in `to` become its own again.
   */
  switchAppsFolder: (to: string) => Promise<void>;
  /**
   * Moves installed apps to `to`, where apps install from then on: the default folder's (`inside`), and those in the
   * other apps folders named in `from`. Each app's new place is recorded as soon as it's there, so one that fails part
   * way loses none. Resolves to the old copies left to delete, and the apps that couldn't move (each still where it
   * was, and playable).
   */
  moveApps: (to: string, which: { inside: boolean; from: string[] }) => Promise<{ left: string[]; failed: { folder: string; why: string }[] }>;
  /**
   * Moves one installed app's folder into `to`, beside what's there, the same safe way the apps folder moves. Resolves
   * to its old copy if that couldn't all be deleted.
   */
  moveApp: (id: string, to: string) => Promise<{ left?: string }>;
  /** The apps moving now, by id, with how far each has got. */
  appMoves: Record<string, AppMove>;
};

/** What Get installs with: `to`, the folder a new install goes in; the default apps folder when absent. */
export type GetOptions = { pin?: boolean; unverified?: boolean; blocked?: string; asset?: string; platform?: Os; to?: string; early?: boolean; setups?: SetupBatch };

/** An app whose folder the player is choosing, with what it was going to install. */
export type Placing = { entry: Entry; release?: Release; options?: GetOptions; also?: Entry[] };

/** How far an app's move has got: bytes copied of its size, both 0 until it's known to be copying. */
export type AppMove = { copied: number; size: number };

/** Whether an install's folder can move to another: one Quiver put there, not a Windows installer's or the player's own. */
export const movable = (install: Install | undefined) => Boolean(install && !install.local && !install.installer);

/** `placed`: how many apps are in folders the player chose for each, which moving the apps folder leaves be. */
export type MovableApps = { inside: MovingApp[]; elsewhere: MovingApp[]; placed: number };

/** A folder apps are installed in: the default, which new apps install in, or another the player's apps are kept in. */
export type AppsFolder = { path: string; default: boolean; apps: MovingApp[] };

/**
 * Each system's folder name, by the catalog's console ids (its facets): its usual abbreviation, as its tag shows
 * (packages/ui `tagLabel`), or its name where it has none that players use, and in full for when the catalog hasn't
 * answered. In full, a system goes by the catalog's name; one the catalog adds later goes by that either way.
 */
const SYSTEM_NAMES: Record<string, [short: string, full: string]> = {
  nes: ["NES", "Nintendo Entertainment System"], snes: ["SNES", "Super Nintendo Entertainment System"], n64: ["N64", "Nintendo 64"],
  gcn: ["GCN", "GameCube"], wii: ["Wii", "Wii"], wiiu: ["Wii U", "Wii U"], switch: ["Switch", "Nintendo Switch"], switch2: ["Switch 2", "Nintendo Switch 2"],
  gb: ["GB", "Game Boy"], vb: ["VB", "Virtual Boy"], gbc: ["GBC", "Game Boy Color"], gba: ["GBA", "Game Boy Advance"], nds: ["NDS", "Nintendo DS"], "3ds": ["3DS", "Nintendo 3DS"],
  ps1: ["PS1", "PlayStation"], ps2: ["PS2", "PlayStation 2"], ps3: ["PS3", "PlayStation 3"], ps4: ["PS4", "PlayStation 4"], ps5: ["PS5", "PlayStation 5"],
  psp: ["PSP", "PlayStation Portable"], vita: ["PSV", "PlayStation Vita"],
  "og xbox": ["Xbox", "Xbox"], x360: ["X360", "Xbox 360"], xone: ["XOne", "Xbox One"], xsx: ["XSX", "Xbox Series X-S"],
  sms: ["SMS", "Sega Master System"], gg: ["GG", "Sega Game Gear"], gen: ["GEN", "Sega Genesis"], segacd: ["SCD", "Sega CD"], "32x": ["32X", "Sega 32X"], saturn: ["SAT", "Sega Saturn"], dreamcast: ["DC", "Sega Dreamcast"],
  cdi: ["CD-i", "CD-i"], "3do": ["3DO", "3DO"], ami: ["Amiga", "Amiga"], arcade: ["Arcade", "Arcade"], pc: ["PC", "PC"], mobile: ["Mobile", "Mobile"],
};

/** How system folders are named: by abbreviation (N64, GBC), the default, or in full (Nintendo 64, Game Boy Color). */
export type SystemNaming = "short" | "full";

/**
 * Which system folder an app goes in when new apps are grouped by system, as a name that stays the same whatever the
 * folders are called: "emulator", "tool" or "game" for those, each together, and for a port its system's,
 * "port:<the catalog's id>", or "port:multi" for more than one and "port:other" for none. None for the player's own
 * apps, or one they added with no system to go by.
 */
export function systemKey(entry: Pick<Entry, "id" | "projectType" | "consoles" | "basedOn">): string | undefined {
  if (isLocal(entry.id)) return undefined;
  if (entry.projectType === "emulator") return "emulator";
  if (entry.projectType === "tool") return "tool";
  if (entry.projectType === "game") return "game";
  const consoles = entry.basedOn?.console ? [entry.basedOn.console] : (entry.consoles ?? []);
  // An app the player added from a repository goes by the systems they gave it (or its game's): without one, there's
  // nothing to say it's a port of anything, so it stays where it is.
  if (isCustom(entry.id) && !consoles.length) return undefined;
  return consoles.length > 1 ? "port:multi" : consoles[0] ? `port:${consoles[0]}` : "port:other";
}

/** A system folder's usual place in the apps folder, as a path with "/" ("Ports/N64", or "Ports/Nintendo 64" in full). */
export function systemFolder(key: string, naming: SystemNaming = "short", consoleNames: Record<string, string> = {}): string {
  if (key === "emulator") return "Emulators";
  if (key === "tool") return "Tools";
  if (key === "game") return "Games";
  if (key === "port:multi") return "Ports/Multi-system";
  if (key === "port:other") return "Ports/Other";
  const id = key.replace(/^port:/, "");
  // In full, the catalog's name for it, as Settings and the library show it ("Sega Dreamcast").
  // "Xbox Series X|S" can't be a folder name as it's written: its "|" reads as "-" there.
  const full = consoleNames[id] ? folderNameFor(consoleNames[id].replace(/\s*\|\s*/g, "-")) : (SYSTEM_NAMES[id]?.[1] ?? id);
  return `Ports/${naming === "full" ? full : (SYSTEM_NAMES[id]?.[0] ?? full)}`;
}

/**
 * The folder an app goes in inside its apps folder when new apps are grouped by system, as a path with "/": emulators,
 * tools and standalone games each together, and ports in Ports, in their system's folder there (or Multi-system, for
 * more than one). None for the player's own apps, which have no system to go by.
 */
export function groupFolder(entry: Pick<Entry, "id" | "projectType" | "consoles" | "basedOn">, consoleNames: Record<string, string> = {}, naming: SystemNaming = "short"): string | undefined {
  const key = systemKey(entry);
  return key && systemFolder(key, naming, consoleNames);
}

/**
 * Where a system folder is (`key`, `systemKey`'s), as the player set it in Settings (`Settings.consoleFolders`):
 * another name or place in the apps folder (`group`, a path with "/"), or a folder of theirs anywhere else (`path`, a
 * whole path). Unset, its usual place, named as the player chose (`naming`).
 */
export function consoleHome(key: string, settings: Pick<Settings, "consoleFolders" | "systemFolderNames">, consoleNames: Record<string, string> = {}): { group: string } | { path: string } {
  const own = settings.consoleFolders?.[key];
  if (!own) return { group: systemFolder(key, settings.systemFolderNames, consoleNames) };
  return wholePath(own) ? { path: own } : { group: own };
}

/** A console folder's whole path, with `appsDir` the default apps folder. */
export const consoleHomePath = (home: { group: string } | { path: string }, appsDir: string) => ("path" in home ? home.path : joinPath(appsDir, home.group));

/** Whether a path is a whole one ("C:\Games", "/home/me/Games", "\\server\share"), not a name or a path from somewhere. */
export const wholePath = (path: string) => /^([A-Za-z]:[\\/]|[\\/])/.test(path);

/**
 * Every system folder grouping by system can make, by `systemKey`, with its name to show: emulators, tools and
 * standalone games, then each system's (the catalog's, and those with names of their own), then ports for more than
 * one system and for none. For the player to name or place any of them, apps installed or not.
 */
export function consoleFolderChoices(consoleNames: Record<string, string>): { group: string; name: string }[] {
  const ids = [...new Set([...Object.keys(SYSTEM_NAMES), ...Object.keys(consoleNames)])];
  const ports = ids.map((id) => ({ group: `port:${id}`, name: consoleNames[id] ?? SYSTEM_NAMES[id]?.[1] ?? id })).sort((a, b) => a.name.localeCompare(b.name));
  return [
    { group: "emulator", name: t`Emulators` },
    { group: "tool", name: t`Tools` },
    { group: "game", name: t`Standalone games` },
    ...ports,
    { group: "port:multi", name: t`Ports for more than one system` },
    { group: "port:other", name: t`Ports for another system` },
  ];
}

/**
 * The folder a system folder is to be in Settings, as the player typed or picked it (`typed`): what to save for it
 * (`save`, unset for its usual place, `usual`, a path with "/" in the apps folder), or why it can't be (`problem`). A folder in the apps folder is saved
 * as its place there, so it moves with the apps folder; one elsewhere as its whole path. Never the apps folder itself,
 * where its apps would be among every other, nor an installed app's folder or one inside it, which uninstalling that
 * app would take with it.
 */
export function consoleFolderChoice(
  usual: string,
  typed: string,
  appsDir: string,
  installs: Record<string, Install>,
): { save?: string; problem?: undefined } | { problem: string } {
  const trimmed = typed.trim();
  // Without the separators at its end, as a picker gives it, unless that's all there is to it ("/", "C:\").
  const bare = trimmed.replace(/[\\/]+$/, "");
  const to = bare && !bare.endsWith(":") ? bare : trimmed;
  if (!to) return {};
  if (!wholePath(to)) return { problem: t`Type the folder's whole path, or choose it with Browse…` };
  if (samePath(to, appsDir)) return { problem: t`That's the apps folder itself. Choose a folder in it, or somewhere else.` };
  for (const install of Object.values(installs)) {
    const dir = placeOf(install, appsDir);
    if (within(to, dir)) {
      const name = baseName(dir);
      return { problem: t`That's in ${name}, an app's own folder, which uninstalling it would remove. Choose another folder.` };
    }
  }
  const save = within(to, appsDir) ? relativeTo(appsDir, to) : to;
  return { save: samePath(joinPath(appsDir, save), joinPath(appsDir, usual)) ? undefined : save };
}

/** `path`, in `folder`, as its place there: a path with "/". */
const relativeTo = (folder: string, path: string) => {
  const parts: string[] = [];
  for (let at = path; !samePath(at, folder); at = parentOf(at)) parts.unshift(baseName(at));
  return parts.join("/");
};

/**
 * The installed apps right in `folder` (a console folder), by id: those whose own folder is there. One folder two
 * library entries share is listed once, as moving it takes both.
 */
export function appsRightIn(installs: Record<string, Install>, folder: string): { id: string; folder: string }[] {
  const found = Object.entries(installs).filter(([, i]) => i.dir && !i.local && !i.installer && samePath(parentOf(i.dir), folder));
  return found.filter(([, i], n) => !found.slice(0, n).some(([, o]) => samePath(o.dir!, i.dir!))).map(([id, i]) => ({ id, folder: baseName(i.dir!) }));
}

/** The apps folder an app kept in one is in: its folder's parent, or the one above its console folder (Ports/N64). */
export const rootOf = (app: { dir?: string; group?: string }) => {
  let path = parentOf(app.dir!);
  for (let up = app.group ? app.group.split(/[\\/]/).length : 0; up > 0; up--) path = parentOf(path);
  return path;
};

/** `folder` and `name` (which may be a path with "/") joined as a path, with `folder`'s own separator. */
export const joinPath = (folder: string, name: string) => `${folder.replace(/[\\/]+$/, "")}${separator(folder)}${name.split(/[\\/]/).join(separator(folder))}`;

const separator = (path: string) => (path.includes("\\") ? "\\" : "/");
/** The folder a path is in. */
export const parentOf = (path: string) => path.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");
/** A path's last part. */
const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
/** Whether two paths name one folder, however their separators, trailing slash or (on Windows) case. */
export const samePath = (a: string, b: string) => {
  const norm = (p: string) => {
    const s = p.replace(/[\\/]+/g, "/").replace(/\/$/, "");
    return /^[A-Za-z]:/.test(s) ? s.toLowerCase() : s;
  };
  return norm(a) === norm(b);
};
/**
 * Launch options after an update took away earlier releases' copies of the app's program (`replaced.from`, in its
 * folder `dir`) for this release's (`replaced.to`): a program they named, in the folder or by its full path, is now
 * the new one. Anything else stays as the player chose it.
 */
export const withReplaced = (launch: LaunchOptions | undefined, replaced: Installed["replaced"], dir: string): LaunchOptions | undefined => {
  if (!launch || !replaced) return launch;
  const now = (path: string) => {
    if (replaced.from.some((name) => samePath(path, name))) return replaced.to;
    if (replaced.from.some((name) => samePath(path, joinPath(dir, name)))) return joinPath(dir, replaced.to);
    return path;
  };
  const executable = launch.executable && now(launch.executable);
  const programs = launch.programs && [...new Set(launch.programs.map(now))];
  return { ...launch, ...(executable ? { executable } : {}), ...(programs ? { programs } : {}) };
};
/** Whether `inner` is `outer` or a folder somewhere inside it. */
const within = (inner: string, outer: string) => {
  let at = inner;
  for (let i = 0; i < 64 && at; i++) {
    if (samePath(at, outer)) return true;
    const up = parentOf(at);
    if (up === at) break;
    at = up;
  }
  return false;
};

/** The apps folders: the default (`appsDir`) first, then each other folder apps are kept in, by path. */
export function appsFolders(installs: Record<string, Install>, appsDir: string): AppsFolder[] {
  const { inside, elsewhere } = movableApps(installs);
  const folders: AppsFolder[] = [{ path: appsDir, default: true, apps: [...inside] }];
  for (const app of elsewhere) {
    const path = rootOf(app);
    const folder = folders.find((f) => samePath(f.path, path));
    if (folder) folder.apps.push(app);
    else folders.push({ path, default: false, apps: [app] });
  }
  return [folders[0], ...folders.slice(1).sort((a, b) => a.path.localeCompare(b.path))];
}

/**
 * Why `to` can't be a new default folder: it's an installed app's own folder, or inside one, where new apps would
 * install among that app's files. One inside another apps folder, or around one, is fine: each app there knows its own.
 */
export function folderClash(to: string, folders: AppsFolder[]): string | null {
  for (const f of folders) {
    for (const app of f.apps) {
      const dir = app.dir ?? joinPath(f.path, app.folder);
      const name = baseName(dir);
      if (within(to, dir)) return t`Choose a folder outside ${name}, which is an app's own folder.`;
    }
  }
  return null;
}

/**
 * The installs with those in the default folder `appsDir` kept where they are, by their folder there, as another
 * apps folder's: what they need before another folder becomes the default, so none is looked for in the new one.
 */
export function keptWhereTheyAre(installs: Record<string, Install>, appsDir: string): Record<string, Install> {
  const sep = separator(appsDir);
  const root = appsDir.replace(/[\\/]+$/, "");
  return Object.fromEntries(Object.entries(installs).map(([id, i]) => [id, i.dir ? i : { ...i, dir: `${root}${sep}${i.folder}`, inApps: true as const }]));
}

/**
 * The installs once `to` is the default folder: those kept in it under their own folder's name become its own, as if
 * installed there. One kept under another name (a move gave it "Name 2") keeps its folder.
 */
export function ownedBy(installs: Record<string, Install>, to: string): Record<string, Install> {
  return Object.fromEntries(
    Object.entries(installs).map(([id, i]) => [id, i.dir && i.inApps && samePath(parentOf(i.dir), to) && baseName(i.dir) === i.folder ? movedInside(i) : i]),
  );
}

/**
 * The installs moving the apps folder takes: those in it, and those kept in another apps folder (Quiver Launcher 3's),
 * which it can bring in. Never one in a folder the player chose for it alone (Locate existing install, or one 3.x
 * kept outside its apps folder), the player's own files, or a program a Windows installer put where Windows looks
 * after it.
 */
export function movableApps(installs: Record<string, Install>): MovableApps {
  const all = Object.entries(installs);
  return {
    inside: all.flatMap(([id, i]) => (i.dir ? [] : [{ id, folder: i.folder }])),
    // A folder of the player's own files kept in another apps folder (by changing the default) goes with that folder.
    // A Windows installer's own folder only in a system folder, where sorting put Quiver's record of it (sortPlan).
    elsewhere: all.flatMap(([id, i]) => (i.dir && i.inApps && (!i.installer || i.group) ? [{ id, folder: i.folder, dir: i.dir, ...(i.group ? { group: i.group } : {}) }] : [])),
    placed: all.filter(([, i]) => i.dir && !i.inApps && !i.local && !i.installer).length,
  };
}

/**
 * An app's entry with the consoles the player chose for it, if they did, in place of the catalog's (and its "Based
 * on"): where grouping by console puts it, as the library shows it.
 */
export function withOwnConsoles<T extends Pick<Entry, "consoles" | "basedOn">>(entry: T, own: string[] | undefined): T {
  if (!own) return entry;
  const { basedOn: _, ...rest } = entry;
  return { ...rest, consoles: own } as T;
}

/** Why an app at the top of the default apps folder stays there when the others move into console folders. */
export type StaysReason = "own" | "noConsole" | "unknown";

/**
 * The installed apps at the top of the default apps folder, as sorting into console folders takes them: those that
 * move (`moves`, each with that folder as `to`, which `moveApp` puts in its console's folder there), and those that
 * stay with why (`stays`): the player's own (a local app), an app the player added with no
 * console to go by, or one the catalog hasn't answered for. Never one in another apps folder (which may already be
 * one console's) or one chosen for it alone. `own` is the consoles the player chose for an app, by id.
 */
export function sortPlan(
  installs: Record<string, Install>,
  appsDir: string,
  catalog: Record<string, Pick<Entry, "id" | "projectType" | "consoles" | "basedOn">>,
  consoleNames: Record<string, string> = {},
  own: Record<string, string[] | undefined> = {},
  folders?: Pick<Settings, "consoleFolders" | "systemFolderNames">,
): { moves: { id: string; folder: string; to: string }[]; stays: { id: string; folder: string; why: StaysReason }[] } {
  const moves: { id: string; folder: string; to: string }[] = [];
  const stays: { id: string; folder: string; why: StaysReason }[] = [];
  for (const [id, i] of Object.entries(installs)) {
    // One in a system folder of this apps folder that's now named or placed otherwise (`folders`): it moves there.
    if (folders && i.dir && i.inApps && i.group && catalog[id] && samePath(rootOf(i), appsDir)) {
      const key = systemKey(withOwnConsoles(catalog[id], own[id]));
      const home = key && consoleHome(key, folders, consoleNames);
      if (home && ("path" in home || home.group !== i.group)) moves.push({ id, folder: i.folder, to: appsDir });
      continue;
    }
    if (i.dir) continue;
    const why: StaysReason | undefined =
      i.local || isLocal(id) ? "own"
      : !catalog[id] ? "unknown"
      : !groupFolder(withOwnConsoles(catalog[id], own[id]), consoleNames) ? "noConsole"
      : undefined;
    if (why) stays.push({ id, folder: i.folder, why });
    else moves.push({ id, folder: i.folder, to: appsDir });
  }
  // A folder two entries share moves once, with the first; the other goes with it (`moveApp`). One that stays with
  // another of its folder moving goes too, so it isn't listed as staying.
  const sameFolder = (a: { id: string }, b: { id: string }) => samePath(placeOf(installs[a.id], appsDir), placeOf(installs[b.id], appsDir));
  return {
    moves: moves.filter((a, n) => !moves.slice(0, n).some((b) => sameFolder(a, b))),
    stays: stays.filter((a, n) => !moves.some((b) => sameFolder(a, b)) && !stays.slice(0, n).some((b) => sameFolder(a, b))),
  };
}

/** The installed apps that sorting into console folders moves (`sortPlan`'s `moves`). */
export const unsortedApps = (...args: Parameters<typeof sortPlan>) => sortPlan(...args).moves;

/** Whether an install may be one of 3.x's that came over before Quiver knew which of them were in its apps folder. */
export const unsureInApps = (i: Install) => Boolean(i.dir && !i.inApps && !i.local && !i.installer);

/**
 * The installs with those 3.x has in its apps folder marked as such, or the same object when none needs it: the ones
 * a launcher before this brought over, which moving the apps folder can then bring in.
 */
export function markedInApps(installs: Record<string, Install>, old: OldApp[], folders: string[] = []): Record<string, Install> {
  const dirs = new Set(old.flatMap((a) => (a.inApps && a.dir && !a.program ? [a.dir] : [])));
  // One in any of 3.x's apps folders is too, though the library brought over doesn't list it: another 3.x copy's,
  // or one 3.x forgot.
  const inFolder = (dir: string) => folders.some((f) => samePath(parentOf(dir), f));
  const marking = Object.entries(installs).filter(([, i]) => unsureInApps(i) && (dirs.has(i.dir!) || inFolder(i.dir!)));
  return marking.length ? { ...installs, ...Object.fromEntries(marking.map(([id, i]) => [id, { ...i, inApps: true as const }])) } : installs;
}

/** An install once a move has put it in the apps folder under its own folder's name, where it needs no `dir`. */
export function movedInside({ dir: _, inApps: __, ...install }: Install): Install {
  return install;
}

/**
 * An install whose folder went from `from` to `to`, with its copies put inside it (a ROM in the app's own folder)
 * known where they are now: Play passes that path to a game told of its copy by flag or variable.
 */
export function withCopiesIn(install: Install, from: string, to: string): Install {
  if (!install.copies || samePath(from, to)) return install;
  const norm = (p: string) => p.replace(/[\\/]+/g, "/").replace(/\/$/, "");
  const fold = (p: string) => (/^[A-Za-z]:/.test(p) ? norm(p).toLowerCase() : norm(p));
  const old = `${fold(from)}/`;
  const copies = Object.fromEntries(
    Object.entries(install.copies).map(([id, c]) => [id, c.placed && fold(c.placed).startsWith(old) ? { ...c, placed: joinPath(to, norm(c.placed).slice(old.length)) } : c]),
  );
  return { ...install, copies };
}

/** Where an install's folder is: its own path, or its folder in the default apps folder `appsDir`. */
export const placeOf = (install: Install, appsDir: string) => install.dir ?? joinPath(appsDir, install.folder);

/**
 * The other installs in `id`'s very folder: two library entries for one app (an entry the catalog renamed, kept beside
 * the one it became) can both point at it. A move takes the folder once, and they go with it.
 */
export function twinsOf(installs: Record<string, Install>, id: string, appsDir: string): string[] {
  const at = installs[id];
  if (!at) return [];
  const place = placeOf(at, appsDir);
  return Object.entries(installs).flatMap(([other, i]) => (other !== id && samePath(placeOf(i, appsDir), place) ? [other] : []));
}

/**
 * The installs with `twins` recorded where `id`'s folder is now: in it, in its apps folder and console folder too. One
 * whose own folder name it has, at the top of the default apps folder, is one of that folder's own.
 */
export function withTwins(installs: Record<string, Install>, id: string, twins: string[], appsDir: string): Record<string, Install> {
  const at = installs[id];
  if (!at || !twins.length) return installs;
  const dir = placeOf(at, appsDir);
  const next = { ...installs };
  for (const twin of twins) {
    if (!next[twin]) continue;
    const { dir: _, inApps: __, group: ___, ...rest } = next[twin];
    const own = !at.group && samePath(parentOf(dir), appsDir) && baseName(dir) === rest.folder;
    next[twin] = own ? rest : { ...rest, dir, ...(at.inApps || !at.dir ? { inApps: true as const } : {}), ...(at.group ? { group: at.group } : {}) };
  }
  return next;
}

/**
 * `apps` with only the first of each folder: a folder two library entries share moves once. With, for each app kept,
 * the others in its folder, which go where it does.
 */
export function oncePerFolder<T extends { id: string }>(apps: T[], installs: Record<string, Install>, appsDir: string): { apps: T[]; twins: Map<string, string[]> } {
  const twins = new Map<string, string[]>();
  const taken = new Set<string>();
  const kept = apps.filter((a) => {
    if (taken.has(a.id)) return false;
    const others = twinsOf(installs, a.id, appsDir);
    others.forEach((o) => taken.add(o));
    if (others.length) twins.set(a.id, others);
    return true;
  });
  return { apps: kept, twins };
}

const LauncherContext = createContext<Launcher | null>(null);

export const useLauncher = () => useContext(LauncherContext)!;

/** The launcher as something under it should see it instead: Settings' sample cards, with installs made up for them. */
export function LauncherOverride({ value, children }: { value: Launcher; children: ReactNode }) {
  return <LauncherContext.Provider value={value}>{children}</LauncherContext.Provider>;
}

/**
 * A screen kept under a page (Discover, Library, a page lower in the stack) sees the launcher as it was when the page
 * covered it: a change meanwhile (a setting, App details folded) doesn't draw it all again under the page, which held
 * up the change itself (Discover's cards took most of a quarter of a second). Shown again, it comes back as it was, at
 * once, and takes what changed just after, without holding up the window (a transition), as KeptScreen does with
 * what the window passes it. Its effects go on meanwhile; a button pressed in it reads the launcher as it is
 * (useLauncherNow).
 */
export function KeptLauncher({ shown, children }: { shown: boolean; children: ReactNode }) {
  const live = useLauncher();
  const kept = useRef(live);
  const wasShown = useRef(shown);
  const [, catchUp] = useState(0);
  const back = shown && !wasShown.current;
  const value = shown && !back ? live : kept.current;
  useLayoutEffect(() => {
    kept.current = value;
    wasShown.current = shown;
  });
  useEffect(() => {
    if (back) startTransition(() => catchUp((n) => n + 1));
  }, [back]);
  return <LauncherContext.Provider value={value}>{children}</LauncherContext.Provider>;
}

const LauncherNow = createContext<{ readonly current: Launcher } | null>(null);
/**
 * The launcher as it is when a button is pressed, without drawing again with each change to it as useLauncher does:
 * for a card kept as it is while its own app doesn't change (library-tile.tsx), in a library of hundreds.
 */
export const useLauncherNow = () => useContext(LauncherNow)!;

/**
 * Each download's latest progress, kept apart from the launcher's `jobs`, which change only as a download starts,
 * moves on to installing or ends. Progress comes several times a second; put in `jobs`, each one drew the whole
 * launcher again (every page, card and menu), which kept the window too busy to answer the player while downloading.
 * Only what shows a download's bytes (useJob, useJobs) draws again as they come.
 */
const progressNow = new Map<string, Progress>();
const progressHeard = new Set<() => void>();
let progressCount = 0;
const hearProgress = (heard: () => void) => (progressHeard.add(heard), () => void progressHeard.delete(heard));
function noteProgress(p: Progress) {
  progressNow.set(p.id, p);
  progressCount++;
  progressHeard.forEach((heard) => heard());
}
/** A download starting over: its last one's bytes aren't this one's. */
const forgetProgress = (id: string) => void (progressNow.delete(id) && progressCount++);
/** Whether progress `p` is the same stage of the job as `job`: only its bytes differ. */
const sameStage = (job: Job | undefined, p: Progress) =>
  Boolean(job && !("error" in job) && job.phase === p.phase && Boolean(job.setup) === Boolean(p.setup) && (job.total ?? null) === (p.total ?? null));
const withProgress = (job: Job | undefined): Job | undefined => {
  const now = job && !("error" in job) ? progressNow.get(job.id) : undefined;
  return now && job && sameStage(job, now) ? { ...job, received: now.received } : job;
};
/** An app's job, with its download's bytes so far: draws again as they come, for that app only. */
export function useJob(id: string): Job | undefined {
  const { jobs } = useLauncher();
  useSyncExternalStore(hearProgress, () => progressNow.get(id));
  return withProgress(jobs[id]);
}
/** Every job, with each download's bytes so far: for what sums them up (Downloads, its button and line). */
export function useJobs(): Record<string, Job> {
  const { jobs } = useLauncher();
  const count = useSyncExternalStore(hearProgress, () => progressCount);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => Object.fromEntries(Object.entries(jobs).map(([id, job]) => [id, withProgress(job)!])), [jobs, count]);
}

/** How long a release waits before Quiver offers it: the time there is to withdraw a harmful one. */
export const RELEASE_WAIT = 48 * 3_600_000;
/** Whether a release came out so lately that its 48-hour wait is why Quiver doesn't offer it yet. */
export const stillWaiting = (releasedAt: number | undefined, now = Date.now()) => releasedAt !== undefined && now - releasedAt < RELEASE_WAIT;
/** How long looking up a repository may take before it gives up. */
const LOOKUP_TIMEOUT = 30_000;
/** The release a player gets: the newest that isn't a pre-release, else the newest. */
const latestOf = (releases: Release[]) => releases.find((r) => !r.prerelease) ?? releases[0];
/**
 * Whether the player can rename an app's folder: one Quiver keeps in the apps
 * folder, at its top or in its console's folder there (Group by console), or
 * one kept where it is (Locate existing install, or 3.x's), renamed in place.
 * Not a program left where it is, the player's own files where they keep them,
 * or a Windows installer's, whose files are wherever its setup put them.
 */
export const renamable = (install: Install | undefined) => Boolean(install && !install.program && !install.installer && !(install.local && install.dir));
/** The name an app's folder has on disk: a located one keeps the name the player gave it, not the one Quiver would. */
export const folderNameOf = (install: Install) => (install.dir ? baseName(install.dir) : install.folder);

/** The empty file that has many apps keep their saves and settings in their own folder. */
export const PORTABLE_FILE = "portable.txt";
/** Whether files can be added to an app's folder: not a program the player added from where it is, or one its Windows installer put elsewhere. */
export const filesAddable = (install: Install | undefined) => Boolean(install && !install.program && !install.installer);
/** File names without blanks or repeats; on Windows, names in different case are one file. */
export const uniqueFiles = (names: string[]) => {
  const seen = new Set<string>();
  return names.map((n) => n.trim()).filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()));
};
/**
 * The files an install keeps to itself, rather than following the catalog's: an update's are what it had, and Settings'
 * default only reaches a new install, as adding `portable.txt` to one already played would seem to lose its saves.
 */
export const installFiles = (was: Install | undefined, catalog: string[], portableByDefault: boolean | undefined) =>
  was ? was.files : portableByDefault ? uniqueFiles([...catalog, PORTABLE_FILE]) : undefined;

/** Whether this computer can install the app. */
export const availableOn = (entry: Entry, os: string) =>
  entry.supportedOS.some((o) => o === os || o === "unknown" || (os === "linux" && o === "windows"));

/**
 * The platform to ask the catalog for, for the apps this computer can run: its own, but on Linux none, as its apps and
 * Windows' both run there (through Proton or Wine) and the catalog takes one platform; what comes is narrowed to
 * `availableOn` instead. Linux asked for its own showed a Steam Deck none of Windows' apps.
 */
export const catalogOs = (os: Os) => (os === "linux" ? undefined : os);

/**
 * Whether Get can install the app on this computer: from its verified release, or with none (a nightly whose builds
 * never wait out their 48 hours, say) from its newest release upstream, after a warning.
 */
export const canGet = (entry: Entry, os: string) => availableOn(entry, os) && Boolean(entry.verified || entry.lastReleaseVersion);

/**
 * Whether Quiver knows which release an install is. A copy it doesn't (3.x's 0.0.0, v3.rs: one the player unzipped and
 * pointed Quiver at, or 3.x didn't know) has no release date, which an install from a release always has.
 */
export const versionKnown = (install: Partial<Pick<Install, "version" | "releasedAt">> | undefined) =>
  !(bare(install?.version ?? "") === "0.0.0" && !install?.releasedAt);

/**
 * Whether an install can update by itself. A Windows installer's setup waits for the player. A copy whose version
 * Quiver doesn't know has every release as its update, the one it already has, or an older one when it's newer than
 * the verified release, so only the player can tell whether to take it.
 */
export const updatesByItself = (install: Partial<Pick<Install, "installer" | "setup" | "version" | "releasedAt">> | undefined) =>
  !install?.installer && !install?.setup && versionKnown(install);

/**
 * An install as the release the player says it already is, nothing downloaded: a copy whose version Quiver didn't know,
 * or an app that updated itself past the version Quiver installed. It's then as an update to that release would have
 * left it, so the next release is its update. What Quiver knew of the files it installed (their release, checksum, a
 * block or a difference from the verified file) was of the old ones, and a release skipped is behind it now.
 */
export function installedAs(install: Install, release: { version: string; releasedAt?: number }): Install {
  const { releaseId: _, checksum: __, differs: ___, blocked: ____, unverified: _____, declined: ______, skip: _______, ...kept } = install;
  return { ...kept, version: release.version, releasedAt: release.releasedAt };
}

/**
 * Whether an app's update opens a setup window that waits for the player: one installed by its setup program or an MSI
 * package. Update all leaves these out, as each needs the player there; they update one at a time, from their own button.
 */
export const updatesWithSetup = (install: Pick<Install, "installer" | "setup"> | undefined) => Boolean(install?.setup || install?.installer);

/**
 * The setup window an install opens whatever "Run setup programs for me" says, which the player is asked about first
 * while it's off: an app its setup installed (as every setup Quiver Launcher 4.0.0-beta.8 ran) updates through its
 * setup again, and a Windows Installer package (MSI) always installs through Windows Installer. None while it's on, or
 * off Windows.
 */
export const setupAsked = (settings: Pick<Settings, "runSetupPrograms">, os: string, was: Pick<Install, "setup"> | undefined, filename: string): "setup" | "msi" | undefined =>
  os !== "windows" || settings.runSetupPrograms ? undefined : was?.setup ? "setup" : isMsi(filename) ? "msi" : undefined;

/**
 * How an app updates: its own choice, else the player's default (`Settings.autoUpdates`). Unset: it offers them. One
 * that can't update by itself (`updatesByItself`) offers them either way.
 */
export const updatesOf = (settings: Pick<Settings, "autoUpdates">, install: Partial<Pick<Install, "updates" | "installer" | "setup" | "version" | "releasedAt">> | undefined): "auto" | "pinned" | undefined => {
  const updates = install?.updates ?? (settings.autoUpdates ? "auto" : undefined);
  return updates === "ask" || (updates === "auto" && !updatesByItself(install)) ? undefined : updates;
};

/** Whether an app gets pre-releases: its own choice, else the player's default. */
export const wantsPrereleases = (settings: Pick<Settings, "prereleases">, install: Pick<Install, "prereleases"> | undefined) =>
  install?.prereleases ? install.prereleases === "include" : Boolean(settings.prereleases);

/** The app's newest verified main release, whatever the player chose; a pre-release only for a project with nothing else. */
export const mainRelease = (entry: CatalogEntry) => entry.verifiedMain ?? entry.verified;

/** A project that only publishes pre-releases: every player gets its newest. */
export const onlyPrereleases = (entry: CatalogEntry) => Boolean(mainRelease(entry)?.prerelease);

/** The entry as the site sent it, without the player's pre-release choice. */
export function withMainRelease(entry: CatalogEntry): CatalogEntry {
  if (!entry.verifiedMain) return entry;
  const { verifiedMain, ...rest } = entry;
  return { ...rest, verified: verifiedMain };
}

/**
 * The entry for a player who chose pre-releases for it: its newest verified pre-release, when it's newer than its main
 * release, is the release it updates to. Every reader of `verified` then follows the choice.
 */
export function withPrereleases(entry: CatalogEntry, wants: boolean): CatalogEntry {
  const main = withMainRelease(entry);
  return wants && main.verifiedPrerelease ? { ...main, verified: main.verifiedPrerelease, verifiedMain: main.verified } : main;
}

/**
 * The entry without what was looked up early (`CatalogEntry.early`) for the other choice of pre-releases than the
 * app's now, so it's looked up again: on main releases, a pre-release is never the app's update.
 */
export function withEarlyFor(entry: CatalogEntry, wants: boolean): CatalogEntry {
  if (!entry.early || Boolean(entry.early.pre) === wants) return entry;
  const { early: _, ...rest } = entry;
  return rest;
}

/**
 * The saved entries that are whole. 4.0.0-beta.4 could save an app's page with no entry in it (an app with no slug
 * asked for /apps/, which answers with the catalog's first page): one with no games or tags left the library unable to
 * show. Without it, the app's entry is asked for again, or made again for an app the player added.
 */
export function usableCatalog(catalog: Record<string, CatalogEntry>) {
  const whole = (e: CatalogEntry | null | undefined) => Boolean(e?.id && Array.isArray(e.games) && Array.isArray(e.tags));
  if (Object.values(catalog).every(whole)) return catalog;
  return Object.fromEntries(Object.entries(catalog).filter(([, e]) => whole(e)));
}

/** The entry with every tag the catalog gave it, the ones the player hid among them. */
export function withAllTags(entry: CatalogEntry): CatalogEntry {
  if (!entry.allTags) return entry;
  const { allTags, ...rest } = entry;
  return { ...rest, tags: allTags };
}

/**
 * `entries` laid over the catalog's own, or the catalog itself when they change nothing in it. Asked ahead as the focus
 * or the pointer rests on a card (its ways to play, Browse's shelves), they mostly come back as the catalog has them
 * already: a new catalog for each drew the whole library again, a stall of a few hundred milliseconds in a large one
 * that the d-pad and the keys stuttered on.
 */
export function mergedInto(catalog: Record<string, CatalogEntry>, entries: Entry[]) {
  let next: Record<string, CatalogEntry> | undefined;
  for (const e of entries) {
    const was = (next ?? catalog)[e.id];
    if (was && (older(e, was) || (Object.keys(e) as (keyof Entry)[]).every((k) => sameValue(was[k], e[k])))) continue;
    next ??= { ...catalog };
    next[e.id] = { ...was, ...e };
  }
  return next ?? catalog;
}
/**
 * Whether `e` is an older copy of the app than `was`: the site keeps a page of the catalog up to half an hour, so a
 * shelf or Browse page can carry an app as it was before a change its own page already brought (a new setup, a
 * start program), and laying that over it would undo the change until the app's page was opened again.
 */
export const older = (e: Entry, was: Entry | undefined) => e.changedAt !== undefined && was?.changedAt !== undefined && e.changedAt < was.changedAt;
/** What's kept of an app with `e` laid over it, unless `e` is an older copy (`older`). */
export const withNewer = <T extends Entry>(was: CatalogEntry | undefined, e: T): CatalogEntry => (was && older(e, was) ? was : { ...was, ...e });
const sameValue = (a: unknown, b: unknown) => a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

/** Entries as they're kept: each the site's own. The same object when none had the player's choice in it. */
function keptAsSent(catalog: Record<string, CatalogEntry>) {
  if (!Object.values(catalog).some((e) => e.verifiedMain || e.allTags)) return catalog;
  return Object.fromEntries(Object.entries(catalog).map(([id, e]) => [id, withMainRelease(withAllTags(e))]));
}

/** "v1.2" and "1.2" are the same release. */
const bare = (version: string) => version.trim().replace(/^v/i, "");

/**
 * The site's verified release when it's one that was withdrawn since: the site
 * should have moved verified back to an earlier release, and until it has,
 * nothing installs this one without the player choosing it and insisting.
 */
export const pulledVerified = (entry: CatalogEntry | undefined) => {
  const verified = entry?.verified?.version;
  return verified ? entry.withdrawn?.find((w) => bare(w.version) === bare(verified)) : undefined;
};

const newerThan = (release: { version: string; releasedAt?: number }, install: Install) => bare(install.version) !== bare(release.version) && cameAfter(release, install);

/** What `forHere` was looked up for: this verified release, and the kind of build installed. */
export const forHereKey = (verified: { version: string }, install: Install) =>
  `${bare(verified.version)}:${install.wine ? "windows" : "own"}:${install.installer === "msi" ? "msi" : "files"}`;

/** Whether there might be an update, which only the app's releases can say: the catalog's verified release is newer. */
export const mayUpdate = (entry: CatalogEntry | undefined, install: Install | undefined) =>
  // Only newer releases: a pulled one rolls back through the withdrawn warning instead, and a withdrawn one is never an update.
  Boolean(entry?.verified && install && !install.local && !pulledVerified(entry) && newerThan(entry.verified, install));

/**
 * What `early` was looked up for: the newest release upstream, and the kind of build installed (this computer's own,
 * for an app not installed yet). None when there's nothing to look up: the newest is the one installed, or the
 * verified one, which updates as it always has.
 */
export const earlyKey = (entry: Pick<Entry, "lastReleaseVersion" | "verified"> | undefined, install: Install | undefined) => {
  const newest = entry?.lastReleaseVersion;
  if (!newest || install?.local || (install && bare(newest) === bare(install.version)) || (entry.verified && bare(newest) === bare(entry.verified.version))) return undefined;
  return `${bare(newest)}:${install?.wine ? "windows" : "own"}:${install?.installer === "msi" ? "msi" : "files"}`;
};

/**
 * The release still in its 48-hour wait that this install could update to, whichever way apps update. None once it's
 * withdrawn, and none until `early` is looked up, as for `forHere`.
 */
export function earlyRelease(entry: CatalogEntry | undefined, install: Install | undefined) {
  const found = entry?.early;
  const release = found?.release;
  if (!release || !install || found.of !== earlyKey(entry, install) || !stillEarly(entry!, release)) return undefined;
  return newerThan(release, install) ? release : undefined;
}

/**
 * Whether a release looked up early (`CatalogEntry.early`) is still one: not withdrawn since, nor verified since, as a
 * main release or a pre-release. A verified one is offered as any verified release is, or not at all: a pre-release to
 * an app on main releases, say. `early` is only looked up again once a newer release comes.
 */
const stillEarly = (entry: CatalogEntry, release: { version: string }) =>
  !entry.withdrawn?.some((w) => bare(w.version) === bare(release.version)) &&
  ![entry.verified, entry.verifiedMain, entry.verifiedPrerelease].some((v) => v && bare(v.version) === bare(release.version));

/**
 * The newest release upstream that a card says isn't offered yet: one newer than the verified release. None once
 * `early` was looked up for an install and found no release this computer can take (only another system's build, or
 * an updater's files), as that one is never offered here, however long the wait.
 */
export function notOfferedYet(entry: CatalogEntry | undefined, install: Install | undefined) {
  const newest = entry?.lastReleaseVersion;
  const verified = entry?.verified;
  if (!newest || !verified || bare(newest) === bare(verified.version) || (entry.lastReleaseAt ?? 0) <= (verified.releasedAt ?? 0)) return undefined;
  const of = earlyKey(entry, install);
  return of && entry.early?.of === of && !entry.early.release ? undefined : newest;
}

/**
 * For an app that isn't installed yet, the release ahead of the verified one that this computer could install: the
 * newest with a file for it. None until `early` is looked up, or once it's withdrawn.
 */
function earlyToGet(entry: CatalogEntry | undefined) {
  const found = entry?.early;
  const release = found?.release;
  if (!release || found.of !== earlyKey(entry, undefined)) return undefined;
  return stillEarly(entry!, release) ? release : undefined;
}

/** With Newest right away, that release as the one Install takes. */
export const earlyGet = (entry: CatalogEntry | undefined) => (entry?.early?.now ? earlyToGet(entry) : undefined);

/** Waiting 48 hours, that release as what the player can install in the verified one's place, by asking: Install latest. */
export const earlyGetOffer = (entry: CatalogEntry | undefined, install: Install | undefined) => (install || entry?.early?.now ? undefined : earlyToGet(entry));

/** With Newest right away, the release this computer takes ahead of the verified one: an install's update, or what Install gets. */
export const earlyHereFor = (entry: CatalogEntry | undefined, install: Install | undefined) => (install ? earlyUpdate(entry, install) : earlyGet(entry));

/** With Newest right away, that release as the app's update. */
export const earlyUpdate = (entry: CatalogEntry | undefined, install: Install | undefined) => (entry?.early?.now ? earlyRelease(entry, install) : undefined);

/**
 * Waiting 48 hours, that release as what the player can update this one app to early, by asking: never offered by
 * itself, and not for an app pinned to its version.
 */
export const earlyOffer = (entry: CatalogEntry | undefined, install: Install | undefined) =>
  entry?.early?.now || install?.updates === "pinned" ? undefined : earlyRelease(entry, install);

/**
 * The release this install could update to, whatever the player chose to do about it. None until `forHere` is looked
 * up: a false update is worse than one that shows a moment late, as installing it could replace what works.
 */
export function updateFor(entry: CatalogEntry | undefined, install: Install | undefined) {
  const early = earlyUpdate(entry, install);
  if (early) return early;
  if (!mayUpdate(entry, install)) return undefined;
  const found = entry!.forHere;
  if (found?.of !== forHereKey(entry!.verified!, install!)) return undefined;
  return found.release && newerThan(found.release, install!) ? found.release : undefined;
}

/** The update the player said to skip, while it's still the one there is. */
export function declinedUpdate(entry: CatalogEntry | undefined, install: Install | undefined) {
  const update = updateFor(entry, install);
  return update && install?.declined && bare(install.declined) === bare(update.version) ? update : undefined;
}

/** Auto Update leaves this release alone: the player went back from it. */
export function skipped(entry: CatalogEntry | undefined, install: Install | undefined) {
  const update = updateFor(entry, install);
  return Boolean(update && install?.skip && bare(install.skip) === bare(update.version));
}

export function hasUpdate(entry: CatalogEntry | undefined, install: Install | undefined) {
  return Boolean(updateFor(entry, install) && install?.updates !== "pinned" && !declinedUpdate(entry, install));
}

/**
 * The launch options an app keeps when an update changes what it is here, a Windows build (`wine`, on Linux) or one
 * for this system: its flags, and for a Windows build the prefix chosen for it, as one that came from 3.x isn't
 * known to be a Windows build until it updates. The executable and what runs it are the other build's.
 */
export function launchAcross(old: LaunchOptions, wine: boolean): LaunchOptions | undefined {
  const kept = { ...(old.command ? { command: old.command } : {}), ...(wine && old.prefix ? { prefix: old.prefix } : {}) };
  return Object.keys(kept).length ? kept : undefined;
}

/**
 * The install a Quiver Launcher 3 app comes over with, staying where 3.x put
 * it; none when it wasn't installed. It has no release date, so its version
 * number says which releases are newer. A version 3.x didn't know comes as
 * 3.x's own 0.0.0 (v3.rs), so any verified release is an update.
 */
export function adoptedInstall(old: OldApp, entry: Entry, os: Os): Install | undefined {
  if (!old.dir || !old.version) return undefined;
  const executables = entry.launcher.preferredExecutables?.[os as "windows" | "linux" | "macos"] ?? [];
  // One 3.x installed with its Windows installer starts the program it linked.
  const msi = old.program ? { installer: "msi" as const, program: old.program } : {};
  const inApps = old.inApps && !old.program ? { inApps: true as const } : {};
  // On Linux, it keeps running in the prefix 3.x ran it in, with what ran it there: what the game set up is in it.
  const runner = old.runner === "wine" ? { runner: { kind: "wine" as const } } : old.runner ? { runner: { kind: "proton" as const, path: old.runner } } : {};
  const launch = old.prefix && os === "linux" ? { launch: { prefix: old.prefix, ...runner } } : {};
  return { dir: old.dir, version: old.version, folder: entry.launcher.folderName || entry.slug, executables: old.program ? [] : executables, ...msi, ...inApps, ...launch };
}

/**
 * An app the player has pointed at a new folder, given the install it had: what they chose and its history stay, and
 * what described the old copy goes, as the folder says what's there now.
 */
export function relocatedInstall(now: Install | undefined, found: Install): Install {
  if (!now) return found;
  const { lastPlayed, installedAt, updatedAt, playTime, updates, skip, declined, launch, pick, files } = now;
  return { ...found, lastPlayed, installedAt, updatedAt, playTime, updates, skip, declined, launch, pick, files };
}

/** Whether starting an app failed because its folder is gone: lib.rs's FOLDER_GONE. */
export const folderGone = (job: Job | undefined) => Boolean(job && "error" in job && job.error === "This app's folder isn't there any more.");

const NO_PROGRAM = "Couldn't find a program to start in this app's folder.";
/** Whether starting an app failed because Quiver can't tell which program starts it: lib.rs's NO_PROGRAM. */
export const noProgram = (job: Job | undefined) => Boolean(job && "error" in job && job.error === NO_PROGRAM);

/** Whether the player can point Quiver at where an app is: it has no install here, or the one here lost its folder. Never during a download, or for the player's own files. */
export const locatable = (id: string, install: Install | undefined, job: Job | undefined) =>
  !isLocal(id) && !install?.local && (!install || folderGone(job)) && !(job && !("error" in job));

/**
 * The catalog's entry for a 3.x app: the one 3.x knew first, as one repository can ship several apps, each with an
 * entry of its own (a port of two games); else the one for its repository.
 */
export function catalogMatch<T>(old: OldApp, ids: Map<string, T>, now?: string): T | undefined {
  const ref = old.repository ? v3Ref(old.provider, old.repository) : null;
  // Under its name now too, when it was renamed or moved since 3.x knew it (`movedTo`), as the catalog follows a rename.
  const byName = (repository: string) => (ref ? ids.get(customKey(ref.provider, repository, ref.host)) : undefined);
  const byRepository = ref ? (byName(ref.repository) ?? (now ? byName(now) : undefined)) : undefined;
  return (old.catalogId && ids.get(`id:${old.catalogId}`)) || byRepository || undefined;
}

/**
 * The install an app has after bringing a 3.x library over again: what it has here stays, so one downloaded since
 * isn't pointed back at 3.x's copy, unless that's another of 3.x's folders, which is the one 3.x says is this app's.
 */
export function keptInstall(now: Install | undefined, adopted: Install): Install {
  if (!now) return adopted;
  if (now.dir && now.dir !== adopted.dir) return { ...now, ...adopted };
  // The same copy, which a launcher from before it knew could come along with the apps folder now learns can.
  return now.dir === adopted.dir && adopted.inApps && !now.inApps ? { ...now, inApps: true } : now;
}

/** A 3.x app's repository: GitHub, GitLab, or the Codeberg that 3.x added. */
export const v3Ref = (provider: string, repository: string): RepositoryRef | null => {
  if (provider === "gitlab") return { provider: "gitlab", repository };
  if (provider === "codeberg") return { provider: "gitea", host: "codeberg.org", repository };
  if (provider === "github" && githubRepository(repository)) return { provider: "github", repository };
  return null;
};

/** The installs 3.x has for apps in the library that have none here, by app. */
export function looseInstalls(apps: OldApp[], ids: Map<string, { id: string }>, library: LibraryItem[], installs: Record<string, Install>, catalog: Record<string, Entry>, os: Os) {
  const loose: Record<string, Install> = {};
  const has = (id: string | undefined): id is string => Boolean(id && library.some((i) => i.id === id && !i.removed));
  for (const old of apps) {
    // A catalog app that couldn't be read when it came over is in the library as a custom one.
    const ref = old.repository ? v3Ref(old.provider, old.repository) : null;
    const custom = ref ? customKey(ref.provider, ref.repository, ref.host) : undefined;
    const id = [catalogMatch(old, ids)?.id, custom].find(has);
    if (!id || loose[id] || installs[id] || !catalog[id]) continue;
    const install = adoptedInstall(old, catalog[id], os);
    if (install) loose[id] = install;
  }
  return loose;
}

/**
 * The tags the player gave a 3.x app, which come over as their own: its tags less the catalog's, the ones 3.x last
 * had from it and the entry's now (a 3.x from before it kept them has only those), as many as the tag field takes.
 */
export function importedTags(old: OldApp, entry: Entry): string[] {
  const catalogs = new Set([...(old.catalogTags ?? []), ...entry.tags, ...(entry.consoles ?? [])].map((t) => t.toLowerCase()));
  const own = (old.tags ?? []).map((t) => t.trim().slice(0, 50)).filter((t) => t && !catalogs.has(t.toLowerCase()));
  return own.filter((t, i) => own.findIndex((o) => o.toLowerCase() === t.toLowerCase()) === i).slice(0, 20);
}

/**
 * The catalog's tags the player took off a 3.x app, which 3.x let them: those it last had from the catalog that the
 * app no longer had there, and the catalog still gives it. None from a 3.x that didn't keep the catalog's.
 */
export function removedTags(old: OldApp, entry: Entry): string[] {
  const kept = new Set((old.tags ?? []).map((t) => t.trim().toLowerCase()));
  const was = new Set((old.catalogTags ?? []).map((t) => t.toLowerCase()));
  return entry.tags.filter((t) => was.has(t.toLowerCase()) && !kept.has(t.toLowerCase()));
}

/**
 * The library with one of the player's tags renamed on every app that has it, whatever its case, or taken off them
 * all without `to`. An app that has the new name already keeps it once, and only the apps changed are new objects.
 */
export function retagged(library: LibraryItem[], from: string, to?: string): LibraryItem[] {
  const old = from.toLowerCase();
  const name = to?.trim().slice(0, 50);
  return library.map((i) => {
    const have = i.overrides?.tags ?? [];
    if (!have.some((t) => t.toLowerCase() === old)) return i;
    const renamed = have.map((t) => (t.toLowerCase() === old ? name : t)).filter((t): t is string => Boolean(t));
    const tags = renamed.filter((t, n) => renamed.findIndex((o) => o.toLowerCase() === t.toLowerCase()) === n);
    return { ...i, overrides: { ...i.overrides, tags: tags.length ? tags : undefined }, pending: i.account ? { ...i.pending, tags: true } : i.pending };
  });
}

/**
 * What a 3.x library brings along besides its apps, as far as it can say before the catalog is asked: the apps
 * with tags of the player's own (those 3.x didn't have from the catalog, or any on an app the catalog doesn't
 * know), its tag filters, its hidden apps and the pictures the player chose (Add Custom Image). Only apps it knows
 * where they come from come over: `left` counts the others.
 */
export function bringsAlong({ apps, filters }: Pick<V3Library, "apps" | "filters">) {
  const coming = apps.filter((a) => a.repository || a.catalogId);
  const own = (a: OldApp) => {
    // A catalog app from a 3.x that didn't keep the catalog's tags can't tell them apart.
    if (!a.catalogTags && a.catalogId) return false;
    const catalogs = new Set((a.catalogTags ?? []).map((t) => t.toLowerCase()));
    return (a.tags ?? []).some((t) => !catalogs.has(t.toLowerCase()));
  };
  return {
    tagged: coming.filter(own).length,
    filters: filters?.length ?? 0,
    hidden: coming.filter((a) => a.hidden).length,
    pictures: coming.filter((a) => a.icon && !isArtAddress(a.icon)).length,
    left: apps.length - coming.length,
  };
}

/** An app with the pictures it had in 3.x, in each place that has none of the player's here; the same app when none is new. */
export function withOldPictures(item: LibraryItem, pictures: Pictures): LibraryItem {
  const have = item.overrides?.pictures ?? {};
  // A cover from an address is the account's cover, which the player may have set.
  const unset = Object.entries(pictures).filter(([slot]) => !have[slot as ArtSlot] && !(slot === "cover" && item.overrides?.cover));
  return unset.length ? { ...item, overrides: { ...item.overrides, pictures: { ...have, ...Object.fromEntries(unset) } } } : item;
}

/**
 * An app brought over from 3.x: its id here, the tags 3.x matched its filters on, and what a playlist matches here:
 * its tags and platforms.
 */
export type ImportedApp = { id: string; old: string[]; tags: string[]; platforms?: Entry["supportedOS"] };

/** 3.x's tags for a platform, which a playlist here filters by platform instead. */
const PLATFORM_TAGS: Record<string, Platform> = { windows: "windows", linux: "linux", macos: "macos", mac: "macos", osx: "macos", android: "android" };

/**
 * The playlist filters that could show what a 3.x filter showed, the closest first: its platforms' tags as platforms
 * (any of them; or one, with all of one other tag), then its tags as tags (any of them). None for one that leaves
 * tags out, as a playlist can't.
 */
function rulesFor(f: OldFilter): Pick<Collection, "tags" | "platforms">[] {
  if (!f.tags.length || f.exclude.length) return [];
  const platforms = [...new Set(f.tags.flatMap((t) => PLATFORM_TAGS[t.toLowerCase()] ?? []))];
  const tags = f.tags.filter((t) => !PLATFORM_TAGS[t.toLowerCase()]);
  const rules: Pick<Collection, "tags" | "platforms">[] = [];
  if (platforms.length && (f.all ? platforms.length === 1 && tags.length <= 1 : !tags.length)) rules.push({ tags, platforms });
  if (!f.all || f.tags.length === 1) rules.push({ tags: f.tags });
  return rules;
}

/**
 * Playlists for the player's 3.x tag filters, each showing the apps its filter showed. One a playlist's filters can
 * follow keeps following them (rulesFor), with any app it showed that they don't find here (one tagged with a
 * console, say) picked for it; when they'd find more than it showed, the next. Any other is a playlist of the apps
 * it showed, picked by hand, and none when it showed none.
 */
export function importedPlaylists(filters: OldFilter[], apps: ImportedApp[]): Pick<Collection, "name" | "tags" | "platforms" | "apps">[] {
  const has = (tags: string[], want: string[], all: boolean) => {
    const set = new Set(tags.map((t) => t.toLowerCase()));
    return all ? want.every((t) => set.has(t.toLowerCase())) : want.some((t) => set.has(t.toLowerCase()));
  };
  // As 3.x filtered (TagHelper.MatchesDisplayFilter).
  const shows = (f: OldFilter, tags: string[]) => (!f.tags.length || has(tags, f.tags, f.all)) && (!f.exclude.length || !has(tags, f.exclude, f.excludeAll));
  return filters.flatMap((f) => {
    const name = f.name.slice(0, 60);
    const showed = [...new Set(apps.filter((a) => shows(f, a.old)).map((a) => a.id))];
    for (const rule of rulesFor(f)) {
      const facts = (a: ImportedApp) => ({ tags: a.tags, consoles: [], installed: false, platforms: a.platforms });
      const found = new Set(apps.filter((a) => matches({ ...rule, consoles: [] }, facts(a))).map((a) => a.id));
      const picked = showed.filter((id) => !found.has(id));
      if ([...found].every((id) => showed.includes(id))) return [{ name, ...rule, ...(picked.length ? { apps: picked } : {}) }];
    }
    return showed.length ? [{ name, tags: [], apps: showed }] : [];
  });
}

/** `work` on each item, `at` at a time, its results in the items' order; `each` after each one. */
async function inTurns<T, R>(items: T[], at: number, work: (item: T) => Promise<R>, each?: () => void): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]);
      each?.();
    }
  };
  await Promise.all(Array.from({ length: Math.min(at, items.length) }, worker));
  return results;
}

/** Whether TV mode, the library and Browse's larger look, is on: turned on, or left to itself in Steam's Game Mode. */
export const tvModeOn = (settings: Pick<Settings, "tvMode">, config: Pick<Config, "gameMode">) =>
  settings.tvMode === "on" || (settings.tvMode !== "off" && Boolean(config.gameMode));

/** This computer's preferences; they don't sync. */
export type Settings = {
  /** The download cache (cache.ts): what it keeps, where, and how much. Unset, off. */
  cache?: CacheSettings;
  /** What runs Windows programs on Linux, for every app without a runner of its own; unset, Automatic (a Proton, else Wine). */
  windowsRunner?: WindowsRunner;
  /**
   * The folders the player keeps their game copies (ROMs, disc images) in, by console id; `*` for every console. A
   * game's setup looks there first (own-copy.ts).
   */
  copyFolders?: Record<string, string[]>;
  /** Asked once where those folders are: in the setup, or by the banner for a player set up before it (own-copy-settings.tsx). */
  copyFoldersAsked?: boolean;
  /** An app's page's Project details folded away, for every app. */
  projectDetailsClosed?: boolean;
  /** TV mode: on, off, or unset, on by itself in Steam's Game Mode. */
  tvMode?: "on" | "off";
  fullscreen?: boolean;
  /** The system's title bar over the window; unset, the window's buttons are in the top bar instead. */
  systemTitleBar?: boolean;
  /** Closing the window hides it in the tray, the launcher still running (tray.rs; Windows only). */
  closeToTray?: boolean;
  /** Discord doesn't show what the player is playing, or that they're in Quiver (discord.rs). */
  discordPresenceOff?: boolean;
  /** The top bar's buttons in the player's order (top-bar-buttons.tsx); unset, the usual one. */
  topBarOrder?: string[];
  /** The top bar's buttons the player hid; Settings always shows. Unset, none, or TV mode on Android (topBarHidden). */
  topBarHidden?: string[];
  /** The top bar's home button (Quiver Launcher's logo, to the library): the logo and name, or none; unset, just its icon. */
  topBarHome?: "full" | "icon" | "none";
  /** The top bar's colour: its usual solid colour, see-through ("match", Transparent), or its usual colour fading out downwards; unset, Transparent. */
  topBarColor?: "flat" | "match" | "gradient";
  /** The top bar's buttons that act (Change layout, TV mode, Announcements) show their names beside their icons. */
  topBarNames?: boolean;
  /** The top bar's buttons that open a page (Community, Downloads, Settings) show their names beside their icons; unset, they do. */
  topBarPageNames?: boolean;
  scale?: number;
  /** How many times as far a mouse wheel's turn scrolls, as in Quiver Launcher 3 (spatial.ts); unset, the system's. */
  scrollSpeed?: number;
  /** The wheel and the d-pad's steps scroll at once, not easing there. */
  smoothScrollOff?: boolean;
  /** Settings' parts start folded away when a section opens (settings-page.tsx's useFolding); unset, open. */
  settingsStartFolded?: boolean;
  /** Settings' parts open or folded as the player left them, kept between starts: each part's, by section and heading. */
  settingsRememberFolds?: boolean;
  /** Settings keeps two columns even in a wide window (its 3-column layout turned off): parts open under their headings, not beside their list. */
  settingsThreeColumnsOff?: boolean;
  settingsFolds?: Record<string, boolean>;
  /** A sound file played behind the launcher, looped (music.ts), as in Quiver Launcher 3. */
  music?: string;
  /** Its volume, 0 to 1; unset, music.ts's default. */
  musicVolume?: number;
  /** Settings → Sounds: no tick as a card's picked (ui-sound.ts). */
  selectionSoundOff?: boolean;
  /** A picture behind the library's grid (library-background.tsx), as in Quiver Launcher 3. */
  libraryBackground?: string;
  /** Its opacity, 0 to 1; unset, library-background.tsx's default. */
  libraryBackgroundOpacity?: number;
  /** How strongly whatever's behind the library's grid shows, 0 to 3 (0, 33, 67 or 100%); unset, from the picture's opacity before, else 2. */
  libraryBackgroundLevel?: number;
  /** How fast it moves, 0 to 3 (slow, as made, faster, fastest): bubbles, waves, and the game colours' changes; unset, 1. */
  libraryBackgroundSpeed?: number;
  /** The bubbles' and waves' colour, one of the groups' colours (group.ts); unset, the accent colour. */
  libraryBackgroundColor?: string;
  /** Game colours: the game under the pointer's (unset), or every game's in turn by themselves ("auto"), as often as Speed says. */
  libraryBackgroundGames?: "hover" | "auto" | "banner";
  /** What's behind the library's grid (library-background.tsx): the picture, something moving, or nothing; unset, the picture if there is one. */
  libraryBackgroundEffect?: "off" | "picture" | "bubbles" | "waves" | "game";
  /** Light or dark; unset follows the system. */
  theme?: Theme;
  /** The language Quiver shows in (@quiverlauncher/i18n); unset follows the system. */
  language?: Language;
  /** New installs get `portable.txt` in their folder, beside what the catalog asks for. */
  portableByDefault?: boolean;
  /**
   * A download that's a Windows setup program is run while it installs (setup.rs), and Play starts what it installed.
   * Unset: it's kept in the app's folder as a file, for the player to run. An app its setup already installed still
   * updates through its setup either way.
   */
  runSetupPrograms?: boolean;
  /** How many downloads run at once (download-slots.ts); unset: DOWNLOADS_AT_ONCE. */
  downloadsAtOnce?: number;
  /** Every new install asks where it goes first (Install to…), whichever button started it. */
  askWhereToInstall?: boolean;
  /** New installs go in a folder for their console inside the apps folder (`groupFolder`). */
  groupByConsole?: boolean;
  /**
   * The system folders the player named or put elsewhere, by `systemKey` ("port:n64"): another
   * place in the apps folder, as a path with "/" ("Ports/Nintendo 64"), or a whole path anywhere ("D:\\N64"), which
   * moving the apps folder leaves be. This device's own, as the apps folder is (`consoleHome`).
   */
  consoleFolders?: Record<string, string>;
  /** System folders by abbreviation (N64), unset, or in full (Nintendo 64): their usual names (`systemFolder`). */
  systemFolderNames?: SystemNaming;
  /** Apps hidden from the library here. */
  hidden?: string[];
  /** The strip above the library doesn't offer the updates waiting; the Downloads button's count and page still do. */
  updatesBannerOff?: boolean;
  /** The updates the player said Not now to on that strip, as "app@version" (`updateKeysOf`): it's back for a new one. */
  updatesPutAway?: string[];
  /** The catalog's tags hidden here: everywhere, on one app, or as they're added (catalog-tags.ts). */
  hiddenTags?: HiddenTags;
  /** Keyboard and controller bindings; unset uses the defaults. */
  keys?: Bindings;
  pad?: Bindings;
  /** Controllers don't move around the launcher. */
  padOff?: boolean;
  /** No hints along the bottom for what a controller's buttons do. */
  padHintsOff?: boolean;
  /** Holding buttons together doesn't close the game being played (src-tauri/src/session.rs). */
  closeComboOff?: boolean;
  /** The buttons that close it, as gamepad.rs names them; unset is Start + Select (CLOSE_COMBOS in controls.tsx). */
  closeCombo?: string[];
  /** The library in sections by original console: what groupBy "console" was before there were other sections. */
  byConsole?: boolean;
  /** The library in sections (group.ts); unset is one piece. */
  groupBy?: string;
  /** How the library was last in sections, for a right-click on Group by's icon to put it back (library-view.tsx). */
  lastGroupBy?: string;
  /** A colour the player gave a library section, by how it's grouped and its name ("console:N64"): its background's tint (group.ts GROUP_COLORS). */
  groupColors?: Record<string, string>;
  /** The library sections the player pinned to the top, by how they're grouped and their name ("console:N64"). */
  pinnedGroups?: string[];
  /** The port the player chose for a game's combined card (library-tile.tsx), by the game's id: what its Play starts. */
  gamePorts?: Record<string, string>;
  /** Browse lists apps already in the library too. */
  browseShowsLibrary?: boolean;
  /** How Browse's cards look and which details they show (browse-cards.ts); only what differs from the defaults. */
  browseCards?: { look?: string; details?: string[]; wrap?: boolean };
  /** Apps hidden from Browse here (browse-hidden.ts); apart from `hidden`, the library's. */
  browseHidden?: HiddenApp[];
  /** How the library is sorted (sort.ts); unset is recently played. */
  librarySort?: string;
  /** The library's tab, when it's one kept (library.tsx keepsTab); unset is All. */
  libraryTab?: string;
  /** The library's filters (library.tsx keptFilters); unset is none. */
  libraryFilters?: Record<string, string | string[]>;
  /** The platforms whose apps the library shows here (platforms.ts); unset is this device's own. */
  platforms?: string[];
  /** How the library shows its apps (view.ts); only what differs from the defaults. */
  library?: Partial<LibraryView>;
  /** The Sidebar layout's sidebar as wide as the player dragged it, in the page's pixels; unset fits the window. */
  sidebarWidth?: number;
  /** Anonymous usage data turned off here (telemetry.ts); signed in, the account's setting wins. */
  telemetryOff?: boolean;
  /** The player said yes to usage data here, which it needs first in some countries (telemetry.ts). */
  telemetryConsent?: boolean;
  /** The first-run notice about usage data was answered. */
  telemetryNoticeSeen?: boolean;
  /** Cloud saves switched off for every app: save backups stay on this computer (cloud-saves.ts). */
  cloudSavesOff?: boolean;
  /** The player was told their cloud saves are full; not told again until a backup gets there. */
  cloudFullTold?: boolean;
  /** A folder of the player's own that save backups are also kept in, for Dropbox, OneDrive or Syncthing to sync (sync-folder.ts). */
  syncFolder?: string;
  /** Quiver Launcher has started here before. */
  launched?: boolean;
  /** The first-run notice offering to bring over a Quiver Launcher 3 library was answered. */
  oldLibraryNoticeSeen?: boolean;
  /** A Quiver Launcher 3 library was brought over here (importOld). */
  cameFromV3?: boolean;
  /** The library's tip for players from 3.x, that the playlists can go down the left as its tag filters did, was answered. */
  playlistsTipSeen?: boolean;
  /** A library that was here already was looked over once for installs of Quiver Launcher 3's, and any offered were answered. */
  oldInstallsChecked?: boolean;
  /** The first start's setup (setup.tsx) was finished or skipped. */
  setupDone?: boolean;
  /**
   * Which releases apps update to (app-updates.tsx): unset, only the ones Quiver verified; "newest", the newest it
   * hasn't blocked, as soon as it's out, without asking.
   */
  appUpdates?: "newest";
  /** Asked once which: in the setup, or by the banner for a player set up before it. */
  appUpdatesAsked?: boolean;
  /** Apps install their updates by themselves, unless an app says otherwise (`Install.updates`). Unset: they offer them. */
  autoUpdates?: boolean;
  /** Apps get pre-releases too, unless an app says otherwise (`Install.prereleases`). Unset: main releases only. */
  prereleases?: boolean;
  /** Offer preview releases of Quiver Launcher too. */
  previewUpdates?: boolean;
  /**
   * The kind of file new Linux installs take when a release has more than one (`installPreference`): `automatic`, or
   * unset, asks. Settings > Apps, Download format; `preferFlatpak` is an earlier test build's checkbox.
   */
  preferredInstallFormat?: InstallPreference;
  preferFlatpak?: boolean;
  /** Announcements dismissed here, by id (announcements.ts). */
  dismissedAnnouncements?: string[];
  /** Where earlier versions kept the player's GitHub token, as plain text; it moves to the keychain's token map on start. */
  githubToken?: string;
};

/** The player's repository tokens, by host: in the keychain (secret_set), sent only to their host, never synced. */
const REPOSITORY_TOKENS = "repositoryTokens";
/** Where earlier versions kept the GitHub and GitLab tokens; they move into the map above on start. */
const GITHUB_TOKEN = "githubToken";
const GITLAB_TOKEN = "gitlabToken";

/** The tokens from the keychain, moving earlier versions' GitHub and GitLab tokens there first. */
async function repositoryTokens(settings: Settings | null): Promise<Record<string, string>> {
  const raw = await native.secretGet(REPOSITORY_TOKENS).catch(() => null);
  let tokens: Record<string, string> = {};
  try {
    tokens = raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    tokens = {};
  }
  const [github, gitlab] = await Promise.all([
    native.secretGet(GITHUB_TOKEN).catch(() => null),
    native.secretGet(GITLAB_TOKEN).catch(() => null),
  ]);
  if (github && !tokens["github.com"]) tokens["github.com"] = github;
  if (gitlab && !tokens["gitlab.com"]) tokens["gitlab.com"] = gitlab;
  const moved = Boolean(settings?.githubToken);
  if (settings?.githubToken) {
    tokens["github.com"] = settings.githubToken;
    delete settings.githubToken;
    await native.writeState("settings", settings).catch(() => {});
  }
  if (github || gitlab || moved) {
    const saved = await native.secretSet(REPOSITORY_TOKENS, JSON.stringify(tokens)).then(
      () => true,
      () => false,
    );
    // The map has them now; the old keys would only be a second copy. Only removed once the map is safely saved.
    if (saved) {
      if (github) await native.secretSet(GITHUB_TOKEN, null).catch(() => {});
      if (gitlab) await native.secretSet(GITLAB_TOKEN, null).catch(() => {});
    }
  }
  return tokens;
}

/** An app as usage data names it: a catalog app by its slug; one the player added only by where it's from. */
export const appRef = (id: string, slug: string) => ({
  slug: isCustom(id) || isLocal(id) ? null : slug,
  source: isLocal(id) ? "local" : isCustom(id) ? "custom" : "catalog",
});

/** An app being played, as usage data names it: a catalog app with its version too; one the player added stays named only by kind. */
export const playedRef = (ref: ReturnType<typeof appRef>, version: string) => ({ ...ref, version: ref.slug ? version : null });

/** How long after starting usage data counts what's in the library. */
const USAGE_COUNTED_AFTER_MS = 20_000;

type Saved = {
  settings: Settings;
  config: Config;
  library: LibraryItem[];
  installs: Record<string, Install>;
  catalog: Record<string, CatalogEntry>;
  collections: Collection[];
  githubToken?: string;
  gitlabToken?: string;
  /** The player's tokens, by repository host. */
  tokens: Record<string, string>;
};

/** What usage data says about this copy of the launcher, and takes out of what it sends. */
export const telemetryContext = (config: Config): TelemetryContext => ({
  host: config.usageHost,
  version: config.version,
  os: config.os,
  arch: config.arch,
  osVersion: config.osVersion,
  steamDeck: config.steamDeck,
  package: config.package,
  gameMode: config.gameMode,
  home: config.home,
  user: config.user,
  appsDir: config.appsDir,
});

/** The launcher can't go on to the point where usage data starts by itself. */
export const startupFailed = () => native.config().then((config) => reportStartupFailure(telemetryContext(config)), () => {});

export function LauncherProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [problems, setProblems] = useState<StateProblem[]>([]);
  const [broken, setBroken] = useState<Error | null>(null);
  useEffect(() => {
    // A file that can't be read isn't started over: the first save would replace what a snapshot could restore.
    native.stateProblems().then((found) => {
      if (found.length) {
        found.forEach((p) => captureError(new Error(`A saved file is ${p.problem}: ${p.name}`), { handled: "recovery" }));
        void startupFailed();
        return setProblems(found);
      }
      return Promise.all([
        native.config(),
        native.readState<LibraryItem[]>("library"),
        native.readState<Record<string, Install>>("installs"),
        native.readState<Record<string, CatalogEntry>>("catalog"),
        native.readState<Settings>("settings"),
        native.readState<Collection[]>("collections"),
      ]).then(async ([config, library, installs, catalog, settings, collections]) => {
        // The language picked here before anything shows, not the system's for a moment first.
        await activate(languageOf(settings ?? {})).catch(() => {});
        // Without them GitHub and GitLab still answer, at their lower limits.
        const tokens = await repositoryTokens(settings).catch(() => ({}) as Record<string, string>);
        if (settings?.scale) settings.scale = nearestInterfaceSize(settings.scale);
        setSaved({ config, library: library ?? [], installs: installs ?? {}, catalog: usableCatalog(catalog ?? {}), settings: settings ?? {}, collections: collections ?? [], tokens, githubToken: tokens["github.com"], gitlabToken: tokens["gitlab.com"] });
      });
    }).catch((e) => setBroken(e instanceof Error ? e : new Error(String(e))));
  }, []);
  // To the last-resort boundary (main.tsx), for its message and report, not a window left blank.
  if (broken) throw broken;
  if (problems.length) return <Recovery problems={problems} />;
  if (!saved) return null;
  return (
    <AccountProvider config={saved.config}>
      <LauncherState saved={saved}>{children}</LauncherState>
    </AccountProvider>
  );
}

function LauncherState({ saved, children }: { saved: Saved; children: ReactNode }) {
  const [config, setConfig] = useState(saved.config);
  const account = useAccount();
  const [allItems, setLibrary] = useState(saved.library);
  const [installs, setInstalls] = useState(saved.installs);
  // As the site sent them; `catalog`, below, has each player's pre-release choice in it.
  const [rawCatalog, setRawCatalog] = useState(() => keptAsSent(saved.catalog));
  // What's written back may be from `catalog`: kept as the site sent it.
  const setCatalog: Dispatch<SetStateAction<Record<string, CatalogEntry>>> = useCallback(
    (next) => setRawCatalog((c) => keptAsSent(typeof next === "function" ? next(c) : next)),
    [],
  );
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const jobsNow = useRef(jobs);
  jobsNow.current = jobs;
  // Downloads past the setting's number wait their turn (download-slots.ts).
  const atOnce = useRef(DOWNLOADS_AT_ONCE);
  const slots = useRef<ReturnType<typeof downloadSlots>>(null!);
  slots.current ??= downloadSlots(() => atOnce.current);
  const [appMoves, setAppMoves] = useState<Record<string, AppMove>>({});
  // The apps moving and installing this moment, kept as they change rather than as of a render: one mustn't start
  // while the other is under way, even when both start together (an automatic update during Sort into console folders).
  const moving = useRef(new Set<string>());
  const installing = useRef(new Set<string>());
  // The folder the player chose for an app not installed yet (Install to…), so Try again after a failed download
  // installs there too.
  const chosenFolder = useRef(new Map<string, string>());
  const [finished, setFinished] = useState<Finished[]>([]);
  // Which file to download, asked one app at a time: Update all can come to several at once.
  const [choices, setChoices] = useState<Choice[]>([]);
  // Asked one at a time, in turn: Update all can come to several.
  const [questions, setQuestions] = useState<Asking[]>([]);
  const [setupQuestions, setSetupQuestions] = useState<SetupAsking[]>([]);
  const [confirming, confirmUninstall] = useState<Confirming | null>(null);
  const [renaming, askRename] = useState<Entry | null>(null);
  const [failed, setFailed] = useState<GameFailure | null>(null);
  const closeFailed = useCallback(() => setFailed(null), []);
  const [naming, askName] = useState<string | null>(null);
  const [managing, askManage] = useState<string | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const askPlace = (entry: Entry | null, release?: Release, options?: GetOptions, also?: Entry[]) => setPlacing(entry ? { entry, release, options, ...(also?.length ? { also } : {}) } : null);
  const [addingFiles, askAddFiles] = useState<Entry | null>(null);
  const [changingVersion, changeVersion] = useState<Entry | null>(null);
  const [choosingProgram, chooseProgram] = useState<string | null>(null);
  const [savesConflict, setSavesConflict] = useState<Launcher["savesConflict"]>(null);
  const [preparing, setPreparing] = useState<Preparing | null>(null);
  const [savesPlaces, setSavesPlaces] = useState<Launcher["savesPlaces"]>(null);
  const [savesFull, setSavesFull] = useState<string | null>(null);
  const [settingUpCopy, setUpCopy] = useState<Launcher["settingUpCopy"]>(null);
  const [oldLibrary, setOldLibrary] = useState<V3Library | null | undefined>(undefined);
  const [oldInstalls, setOldInstalls] = useState<Record<string, Install> | null>(null);
  const [notice, showNotice] = useState<Launcher["notice"]>(null);
  const setNotice = useMemo<Launcher["setNotice"]>(() => (text, options) => showNotice(text === null ? null : { text, ...options }), []);
  // A moved app's old copy goes once its new place is saved (lib.rs's write_state); one that couldn't all go is said.
  useEffect(() => {
    const off = native.onMoveLeft((path) => setNotice(t`An app moved, but some of its old copy couldn't be deleted. You can delete ${path} yourself.`, { stays: true }));
    return () => void off.then((stop) => stop());
  }, [setNotice]);
  const library = useMemo(() => allItems.filter((i) => !i.removed), [allItems]);
  /** The player's release files filter for an app, if they set one. */
  const releaseFilesOf = (id: string) => library.find((i) => i.id === id)?.overrides?.releaseFiles;
  // The consoles the player chose for an app, by id: where grouping by console puts it, as the library shows it.
  const ownConsoles = useMemo(() => Object.fromEntries(library.flatMap((i) => (i.overrides?.consoles ? [[i.id, i.overrides.consoles]] : []))), [library]);
  // The catalog comes from the site's REST API, which Cloudflare caches for every player; only the account uses Convex.
  const client = useMemo(() => createClient(config.api, {
        onFallback: (e) => track("catalog_fallback_used", { reason: reasonOf(e), error: failureKind(e) }),
        onUnreachable: (e) => track("catalog_load_failed", { reason: reasonOf(e), error: failureKind(e) }),
      }), [config.api]);
  const [tokens, setTokens] = useState(saved.tokens);
  const tokensNow = useRef(tokens);
  tokensNow.current = tokens;
  const providers = useMemo(() => createProviders({ tokens, fetch: providerFetch }), [tokens]);
  const [gitlabToken, setGitlabToken] = useState(saved.gitlabToken);
  const gitlab = useMemo(() => createGitlab(config.gitlabApi, gitlabToken, native.gitlabLimit), [config.gitlabApi, gitlabToken]);
  /** A custom app's releases, newest first. */
  const releasesOf = (app: Pick<CustomApp, "provider" | "host" | "repository">) => providers.releases(app);
  const [consoles, setConsoles] = useState<Console[]>([]);
  const [catalogTotal, setCatalogTotal] = useState<number>();
  useEffect(
    () =>
      void client.facets().then(
        (f) => {
          setConsoles(f.consoles);
          if (typeof f.total === "number" && f.total > 0) setCatalogTotal(f.total);
        },
        () => {},
      ),
    [client],
  );
  const consoleNames = useMemo(() => Object.fromEntries(consoles.map((c) => [c.id, c.name])), [consoles]);
  const [allCollections, setCollections] = useState(saved.collections);
  const collections = useMemo(() => allCollections.filter((c) => !c.removed).sort((a, b) => a.order - b.order), [allCollections]);
  usePersist("collections", allCollections);

  useEffect(() => {
    // A library that has apps already is past bringing one over.
    if (saved.library.length) {
      setOldLibrary(null);
      // Unless it came over before Quiver could see all of 3.x's installs: asked once, and again if the catalog can't be read.
      if (!saved.settings.oldInstallsChecked)
        native
          .findV3Library()
          .then(async (old) => {
            const ids = old?.apps.some((a) => a.dir) ? await catalogRepositories() : new Map<string, { id: string }>();
            const loose = looseInstalls(old?.apps ?? [], ids, saved.library, saved.installs, saved.catalog, saved.config.os);
            if (Object.keys(loose).length) setOldInstalls(loose);
            else setSettings((s) => ({ ...s, oldInstallsChecked: true }));
          })
          .catch(() => {});
    } else native.findV3Library().then(setOldLibrary, () => setOldLibrary(null));
    // 3.x's installs brought over before Quiver told those in its apps folder from those placed on purpose.
    if (Object.values(saved.installs).some(unsureInApps))
      Promise.all([native.findV3Library().catch(() => null), native.v3AppsFolders().catch(() => [])])
        .then(([old, folders]) => setInstalls((i) => markedInApps(i, old?.apps ?? [], folders)))
        .catch(() => {});
    // Its bytes alone go to what shows them (useJob); `jobs` changes as the download moves on a stage.
    const off = native.onProgress((p) => {
      noteProgress(p);
      if (!sameStage(jobsNow.current[p.id], p)) setJobs((j) => (sameStage(j[p.id], p) ? j : { ...j, [p.id]: p }));
    });
    const closed = native.onAppClosed(({ id, seconds }) => setInstalls((i) => (i[id] ? { ...i, [id]: { ...i[id], playTime: (i[id].playTime ?? 0) + seconds } } : i)));
    return () => void [off, closed].forEach((o) => o.then((stop) => stop()));
  }, [saved]);

  // Every folder the player's apps are in is a path usage data never carries.
  const folderPaths = appsFolders(installs, config.appsDir)
    .map((f) => f.path)
    .join("\n");
  useEffect(() => setTelemetryAppsFolders(folderPaths.split("\n")), [folderPaths]);

  usePersist("library", allItems);
  usePersist("installs", installs);
  usePersist("catalog", rawCatalog);
  const [settings, setSettings] = useState(saved.settings);
  usePersist("settings", settings);
  const downloadsAtOnce = settings.downloadsAtOnce ?? DOWNLOADS_AT_ONCE;
  useEffect(() => {
    atOnce.current = downloadsAtOnce;
    slots.current.changed();
  }, [downloadsAtOnce]);
  // Each app's verified release as the player chose: the newest pre-release for an app that gets them. What was looked
  // up early for the other choice is left out, and looked up again.
  const prereleasesOn = Boolean(settings.prereleases);
  // Its tags are those the player hasn't hidden; never a console's, which says what the app is for.
  const hiddenTags = settings.hiddenTags;
  const isConsole = (tag: string) => Object.hasOwn(consoleNames, tag);
  const catalog = useMemo(() => {
    let shown = rawCatalog;
    for (const [id, entry] of Object.entries(rawCatalog)) {
      const wants = wantsPrereleases({ prereleases: prereleasesOn }, installs[id]);
      const released = withEarlyFor(entry.verifiedPrerelease && wants ? withPrereleases(entry, true) : entry, wants);
      const tags = shownTags(hiddenTags, id, entry.tags, isConsole);
      const now = tags === entry.tags ? released : { ...released, tags: [...tags], allTags: entry.tags };
      if (now === entry) continue;
      if (shown === rawCatalog) shown = { ...rawCatalog };
      shown[id] = now;
    }
    return shown;
  }, [rawCatalog, installs, prereleasesOn, hiddenTags, consoleNames]); // eslint-disable-line react-hooks/exhaustive-deps
  const withShownTags = useMemo(() => {
    const made = new WeakMap<object, object>();
    return <E extends Pick<Entry, "id" | "tags">>(entry: E): E => {
      const tags = shownTags(hiddenTags, entry.id, entry.tags, isConsole);
      if (tags === entry.tags) return entry;
      if (!made.has(entry)) made.set(entry, { ...entry, tags: [...tags] });
      return made.get(entry) as E;
    };
  }, [hiddenTags, consoleNames]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Whether this app gets pre-releases: what's asked of the site's releases for it. */
  const prereleasesFor = (id: string) => wantsPrereleases(settings, installs[id]);
  const [githubToken, setGithubToken] = useState(saved.githubToken);
  const github = useMemo(() => createGithub(config.githubApi, githubToken), [config.githubApi, githubToken]);
  // What usage data reads later on, as it stands by then.
  const forUsage = useRef({ library, installs, catalog, settings, client });
  forUsage.current = { library, installs, catalog, settings, client };
  // Cloud saves are for the catalog's apps, for a signed-in player who hasn't switched them off. Read when a backup
  // is made or an app starts, as things stand by then.
  const cloudNow = useRef<Launcher["cloudSavesFor"]>(() => null);
  cloudNow.current = (id) => (savesOn(config.os) && !settings.cloudSavesOff && !isLocal(id) && catalog[id]?.slug ? account.cloudSaves : null);
  // The sync folder takes every app's backups, the player's own apps too, signed in or not.
  const syncFolder = savesOnComputer(config.os) ? settings.syncFolder : undefined;
  /** Said once each time the launcher runs: a folder on a drive that's unplugged fails for every backup. */
  const folderFailed = useRef(false);
  /** Keeps a backup that was just made in the sync folder too. Never waited for by Play; resolves once it's there, or failed. */
  const sendToFolder = (id: string, install: Install, made: SaveBackup) => {
    const folder = forUsage.current.settings.syncFolder;
    if (!folder || !savesOnComputer(config.os)) return Promise.resolve();
    return native.savesFolderPut(savesOf(id, install, forUsage.current.catalog[id]), folder, made.name).then(
      () => ((folderFailed.current = false), savesChanged(id)),
      (e) => {
        if (folderFailed.current) return;
        folderFailed.current = true;
        setNotice(typeof e === "string" ? e : t`Couldn't write to your sync folder. Your backups are on this computer.`, { stays: true });
      },
    );
  };
  /** Sends a backup that was just made to the sync folder and to the account. Never waited for by Play; resolves once both are done. */
  const sendToCloud = (id: string, install: Install, made: SaveBackup | null | undefined): Promise<unknown> => {
    const folder = made ? sendToFolder(id, install, made) : Promise.resolve();
    const api = made && cloudNow.current(id);
    if (!api || !made) return folder;
    const cloud = native
      .savesCloud(savesOf(id, install, forUsage.current.catalog[id]))
      .then((state) => (state.off ? null : sendBackup(savesOf(id, install, forUsage.current.catalog[id]), id, made, { api, native })))
      .then(() => savesChanged(id))
      .catch(() => {});
    return Promise.all([folder, cloud]);
  };
  // How each send to the account went (cloud-saves.ts). One that didn't get there is tried again after 1, 5, 15 and 60
  // minutes. One the account had no room for is said once, with ways to make room, and sent when there is some.
  const noRoomFor = useRef(new Set<string>());
  /** Sends an app's saves as they are now, when the account doesn't have them. */
  const sendNow = useRef(async (id: string) => {
    const api = cloudNow.current(id);
    const install = forUsage.current.installs[id];
    if (!api || !install) return null;
    return sendCurrent(savesOf(id, install, forUsage.current.catalog[id]), id, { api, native }).finally(() => savesChanged(id));
  });
  const cloudCatchUp = useRef(() => {
    for (const id of noRoomFor.current) void sendNow.current(id).catch(() => {});
  });
  useEffect(() => {
    const again = retries((id) => sendNow.current(id));
    const off = onSent((id, how, manual) => {
      again.note(id, how);
      if (how === "sent") {
        noRoomFor.current.delete(id);
        setSettings((s) => (s.cloudFullTold ? { ...s, cloudFullTold: undefined } : s));
      }
      if (how !== "full") return;
      noRoomFor.current.add(id);
      // Where the player asked for the send, the answer is in front of them already.
      if (manual || forUsage.current.settings.cloudFullTold) return;
      setSettings((s) => ({ ...s, cloudFullTold: true }));
      setSavesFull(id);
    });
    return () => (off(), again.stop());
  }, []);
  /**
   * After an app closed: where it saved (only when the backup worked) and whether its backups look like more than
   * saves, for the catalog to list for everyone. Only from players who share usage data, and only for the catalog's own
   * apps.
   */
  const tellCatalog = (id: string, install: Install, backedUp: boolean) => {
    const entry = forUsage.current.catalog[id];
    // Android's launcher finds no places by itself, and what it backs up is what staff or the player named.
    if (!entry?.slug || !telemetryChoice().enabled || !savesOnComputer(config.os)) return;
    const of = savesOf(id, install, entry);
    const client = forUsage.current.client;
    void (backedUp ? reportSaveLocations(of, entry, { toReport: native.savesToReport, reported: native.savesReported, send: (app, report) => client.saveLocations(app, report) }) : Promise.resolve())
      .then(() => reportSaveWarning(of, entry, { warning: native.savesWarning, warned: native.savesWarned, send: (app, report) => client.saveWarning(app, report) }))
      .catch(() => {});
  };
  useEffect(() => {
    const closed = native.onAppClosed(({ id, seconds, via, ended }) => {
      const { catalog, installs } = forUsage.current;
      track("app_closed", { ...playedRef(appRef(id, catalog[id]?.slug ?? ""), installs[id]?.version ?? ""), seconds, via: via ?? "play", ...(ended ? { ended } : {}) });
      // Its saves, backed up if the session changed them.
      const install = installs[id];
      const sent =
        install && savesOn(config.os)
          ? native.savesPlayed(savesOf(id, install, catalog[id])).then(
              (made) => {
                if (made) savesChanged(id);
                tellCatalog(id, install, true);
                return sendToCloud(id, install, made);
              },
              // Refused as too big to be saves, say: the catalog hears of that too.
              () => tellCatalog(id, install, false),
            )
          : Promise.resolve();
      // A Quiver a shortcut started quits once they're sent (shortcut_play.rs).
      if (via) void sent.finally(() => native.shortcutDone().catch(() => {}));
    });
    // How far a port's own setup step has got.
    const prepareOff = native.onPortPrepareProgress((progress) => setPreparing((p) => (p && p.id === progress.id && !p.failed ? { ...p, progress } : p)));
    // One that closed with an error right after starting, or crashed: its dialog offers to report it (game-report-prompt.tsx).
    const failedOff = native.onAppFailed((failure) => {
      const { catalog, installs } = forUsage.current;
      const id = failure.id;
      // Only an app there's a name and an install to show for: one that's gone since says nothing, now or later.
      if (!id || !installs[id] || !catalog[id]) return;
      track("app_failed", { ...playedRef(appRef(id, catalog[id].slug), installs[id].version), kind: failure.kind });
      setFailed({ ...failure, at: Date.now() });
    });
    // Once the catalog and the account have had time to come in, so its counts are of the library as it is.
    const counted = setTimeout(() => {
      if (!telemetryChoice().enabled) return;
      const { library, installs, catalog, settings } = forUsage.current;
      track("library_loaded", librarySummary(library, installs, catalog, settings, telemetryChoice().signedIn));
      // Not marked as counted with nothing to count yet: a first start's apps are counted once it has some.
      const apps = appsOnComputer(library, installs, catalog, settings);
      if (apps.length && appsDueToday(new Date())) apps.forEach((app) => track("app_on_computer", app));
    }, USAGE_COUNTED_AFTER_MS);
    return () => {
      clearTimeout(counted);
      void closed.then((stop) => stop());
      void failedOff.then((stop) => stop());
      void prepareOff.then((stop) => stop());
    };
  }, []);
  // On Android a player can remove an app in the system's settings, which Quiver isn't told about. Checked when Quiver
  // comes back into view, so its card offers Install rather than a Play that can only fail.
  const forAndroid = useRef({ installs, jobs });
  forAndroid.current = { installs, jobs };
  useEffect(() => {
    if (config.os !== "android") return;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      for (const [id, install] of Object.entries(forAndroid.current.installs)) {
        void native.androidAppGone(install.folder, install.dir).then(
          (gone) => {
            const job = forAndroid.current.jobs[id];
            // One being got again is on its way back.
            if (!gone || (job && !("error" in job))) return;
            setInstalls(({ [id]: _, ...rest }) => rest);
            setJobs(({ [id]: _, ...rest }) => rest);
          },
          () => {},
        );
      }
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [config.os]);
  // Start + Select, or the buttons the player chose, close the game being played (gamepad.rs), unless they turned it off.
  const closeCombo = settings.closeCombo?.join("+");
  useEffect(() => void native.closeCombo(!settings.closeComboOff, closeCombo?.split("+")).catch(() => {}), [settings.closeComboOff, closeCombo]);
  const tv = tvModeOn(settings, config);
  // Again as the window changes: TV mode's going full screen, or the launcher moving to another screen.
  useEffect(() => {
    const apply = () => document.documentElement.style.setProperty("zoom", String(pageZoom(settings.scale ?? 1, tv, window.innerWidth, window.innerHeight)));
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, [settings.scale, tv]);
  // TV mode fills the screen, as a console does, and leaving it puts the window back: unless full screen is the
  // player's own choice (Settings), which stays. Not at the start without TV mode, which would undo --fullscreen.
  const wasTv = useRef(false);
  useEffect(() => {
    if (tv === wasTv.current) return;
    wasTv.current = tv;
    if (!settings.fullscreen) void native.setFullscreen(tv, Boolean(settings.systemTitleBar)).catch(() => {});
  }, [tv]); // eslint-disable-line react-hooks/exhaustive-deps
  // TV mode is dark whatever the theme, as a console's screen is: its pages over it too.
  const theme = tv ? "dark" : settings.theme;
  useEffect(() => {
    void native.setTheme(theme ?? null).catch(() => {});
    return followTheme(theme);
  }, [theme]);
  useEffect(() => void activate(languageOf(settings)).catch(() => {}), [settings.language]);
  useEffect(() => {
    setBindings(settings);
    setScrolling(settings);
    setMusic(settings);
    setUiSounds(settings);
  }, [settings]);

  // Catalog data for library apps: refreshed at start and every so often, fetched for apps another device added.
  const fetched = useRef(new Set<string>());
  const [moved, setMoved] = useState<Record<string, string>>({});
  // Every half hour, look again for new releases.
  const [round, setRound] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => (fetched.current.clear(), setRound((r) => r + 1)), 30 * 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    for (const item of library) {
      if (fetched.current.has(item.id)) continue;
      fetched.current.add(item.id);
      const { custom, local, art } = item;
      // Nothing to look up for a local app.
      if (local) {
        setCatalog((c) => (c[item.id] ? c : { ...c, [item.id]: localEntry(item.id, local, art) }));
        continue;
      }
      if (custom) {
        releasesOf(custom).then(
          (releases) => {
            setCatalog((c) => ({ ...c, [item.id]: { ...customEntry(item.id, custom, latestOf(releases), art), forHere: c[item.id]?.forHere, early: c[item.id]?.early } }));
            // Renamed or moved since: the catalog may list it under its name now, which its page then offers to switch to.
            const now = movedTo(custom, releases);
            if (now) setMoved((m) => (m[item.id] === now ? m : { ...m, [item.id]: now }));
          },
          () => setCatalog((c) => (c[item.id] ? c : { ...c, [item.id]: customEntry(item.id, custom, undefined, art) })),
        );
        continue;
      }
      client.app(item.slug).then(
        (d) => setCatalog((c) => ({ ...c, [item.id]: { ...d.entry, withdrawn: d.withdrawn, forHere: c[item.id]?.forHere, early: c[item.id]?.early } })),
        () => {},
      );
    }
  }, [library, client, github, gitlab, providers, round]); // eslint-disable-line react-hooks/exhaustive-deps

  // Signed in: fold the account's library in, live.
  const userId = account.user?.id;
  useEffect(() => {
    if (!userId || !account.items) return;
    const server = account.items;
    setLibrary((local) => {
      const joined = joinAccount(local, userId);
      const next = applyServer(joined, server, userId);
      // Apps on this computer only don't go to the account, so they aren't counted.
      const fromDevice = local.filter((i) => !i.account && !i.local).length;
      const fromAccount = next.filter((i) => !local.some((l) => l.id === i.id)).length;
      if (fromDevice || fromAccount)
        setNotice(t`Library synced: ${plural(fromDevice, { one: "# app", other: "# apps" })} from this computer, ${fromAccount} from your account.`);
      return JSON.stringify(next) === JSON.stringify(local) ? local : next;
    });
  }, [userId, account.items]); // eslint-disable-line react-hooks/exhaustive-deps

  // Signed in: save what changed here.
  const pushing = useRef(false);
  useEffect(() => {
    const changes = userId ? changesFrom(allItems, userId) : [];
    if (!userId || !changes.length || pushing.current) return;
    pushing.current = true;
    const sent = new Set(allItems.filter((i) => i.pending && i.account === userId && (!i.custom || syncableCustom(i.custom))));
    (async () => {
      // Refused changes come back; they can't succeed by retrying, so they count as done too.
      for (let i = 0; i < changes.length; i += 100) await account.save(changes.slice(i, i + 100));
    })()
      .then(() =>
        // Untouched since sending: done. A removal that reached its account is gone.
        setLibrary((l) => l.flatMap((i) => (!sent.has(i) ? [i] : i.removed ? [] : [{ ...i, pending: undefined }]))),
      )
      .catch(() => {})
      .finally(() => (pushing.current = false));
  }, [allItems, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Signed in: collections follow the account, and changes made here are saved to it.
  useEffect(() => {
    if (!userId || !account.collections) return;
    const server = account.collections;
    setCollections((local) => {
      const next = applyServerCollections(local, server, userId);
      return JSON.stringify(next) === JSON.stringify(local) ? local : next;
    });
  }, [userId, account.collections]); // eslint-disable-line react-hooks/exhaustive-deps
  const pushingCollections = useRef(false);
  useEffect(() => {
    const changed = allCollections.filter((c) => c.pending && c.account === userId);
    // Until the site has collections, they stay on this device.
    if (!userId || !account.collections || !changed.length || pushingCollections.current) return;
    pushingCollections.current = true;
    const sent = new Set(changed);
    account
      .saveCollections(changed)
      .then(() => setCollections((all) => all.flatMap((c) => (!sent.has(c) ? [c] : c.removed ? [] : [{ ...c, pending: undefined }]))))
      .catch(() => {})
      .finally(() => (pushingCollections.current = false));
  }, [allCollections, userId, account.collections]); // eslint-disable-line react-hooks/exhaustive-deps

  // Automatic updates waiting on a file Quiver hasn't verified, by app and version: until when.
  const waiting = useRef(new Map<string, number>());
  // Apps set to update by themselves; never a Windows installer's, whose setup window waits for the player, nor one
  // whose file for this computer Quiver hasn't verified yet, which waits until it's verified or the player updates it.
  useEffect(() => {
    for (const item of library) {
      const entry = catalog[item.id];
      const install = installs[item.id];
      const update = updateFor(entry, install);
      const waits = update && (waiting.current.get(`${item.id}@${bare(update.version)}`) ?? 0) > Date.now();
      if (entry && updatesOf(settings, install) === "auto" && !jobs[item.id] && hasUpdate(entry, install) && !skipped(entry, install) && !waits)
        void installEntry(entry, undefined, { auto: true });
    }
  }, [catalog, settings.autoUpdates]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The newest of an app's releases this computer can install: for an install, of the build it has. */
  const releaseHere = (entry: Entry, list: Release[], custom: boolean, was?: Install, platform?: Os) => {
    const pulled = catalog[entry.id]?.withdrawn ?? [];
    const listed = list.filter((r) => !pulled.some((w) => bare(w.version) === bare(r.version)));
    // A custom app takes its newest that isn't a pre-release, as `latestOf`; a file it picked that's named differently now, it picks again.
    const pool = custom && listed.some((r) => !r.prerelease) ? listed.filter((r) => !r.prerelease) : listed;
    return releaseFor(pool, config.os, config.arch, {
      filter: custom ? undefined : (r) => (r.installationOverride ?? entry.launcher).releaseAssetFilter,
      kind: was ? (was.installer === "msi" ? "msi" : "files") : undefined,
      platform: platform ?? (was ? (was.wine ? "windows" : config.os) : undefined),
      files: releaseFilesOf(entry.id),
    });
  };

  // The catalog's verified release may only have another system's build: which release an install here can update to
  // is for its releases to say. Asked once for each verified release, only of apps it's newer than what's installed.
  const lookingUp = useRef(new Set<string>());
  useEffect(() => {
    for (const item of library) {
      const entry = catalog[item.id];
      const install = installs[item.id];
      if (!entry || !install || !mayUpdate(entry, install)) continue;
      const of = forHereKey(entry.verified!, install);
      const asked = `${item.id}@${of}`;
      if (entry.forHere?.of === of || lookingUp.current.has(asked)) continue;
      lookingUp.current.add(asked);
      const custom = isCustom(item.id) ? (item.custom ?? fromKey(item.id)) : null;
      (custom ? releasesOf(custom) : client.releases(entry.slug, 100, null, prereleasesFor(item.id)).then((p) => p.items))
        .then((list) => {
          const found = releaseHere(entry, list, Boolean(custom), install);
          const release = found && { version: found.version, releasedAt: found.releasedAt };
          setCatalog((c) => (c[item.id] ? { ...c, [item.id]: { ...c[item.id], forHere: { of, ...(release ? { release } : {}) } } } : c));
        })
        // Offline, or the site's down: no update shows, and it's asked again when something next changes.
        .catch(() => {})
        .finally(() => lookingUp.current.delete(asked));
    }
  }, [catalog, installs, library, client]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * The release an install (or a new one) here takes ahead of the verified one, with Newest right away or when the
   * player asks to update early: the newest in
   * the site's history that isn't blocked or withdrawn and has a file for this computer, when Quiver hasn't verified
   * it yet. None when that newest is verified. Only releases the site has seen, so its files are checked against what
   * Quiver saw of them.
   */
  const earlyHere = (entry: Entry, history: HistoryRelease[], was?: Install, platform?: Os) => {
    // On main releases, a project's pre-releases aren't updates, unless it publishes nothing else.
    const known = catalog[entry.id] ?? entry;
    const mainOnly = !prereleasesFor(entry.id) && Boolean(mainRelease(known)) && !onlyPrereleases(known);
    const open = withdrawnAsBlocked(history, (r) => r.version, catalog[entry.id]?.withdrawn).filter((r) => r.state !== "blocked" && r.assets.length > 0 && !(mainOnly && r.prerelease));
    const here = releaseHere(entry, open.map(fromSite), false, was, platform);
    const found = here && open.find((r) => r.releaseId === here.id);
    return found?.state === "unverified" ? found : undefined;
  };

  // Which release still in its 48-hour wait each install could update to, asked once for each newest release
  // upstream. With Newest right away it's the app's update (`now`); otherwise only what the player can ask for.
  const newestRightAway = settings.appUpdates === "newest";
  const lookingEarly = useRef(new Set<string>());
  useEffect(() => {
    // The setting changed: what was looked up stays, and is the update or isn't.
    if (Object.values(catalog).some((e) => e.early && Boolean(e.early.now) !== newestRightAway))
      setCatalog((c) =>
        Object.fromEntries(
          Object.entries(c).map(([id, e]) => {
            if (!e.early) return [id, e];
            const { now: _, ...early } = e.early;
            return [id, { ...e, early: newestRightAway ? { ...early, now: true as const } : early }];
          }),
        ),
      );
    for (const item of library) {
      const entry = catalog[item.id];
      const install = installs[item.id];
      // An app not installed yet, too: what Install takes with Newest right away, or Install latest offers.
      const of = !isCustom(item.id) && earlyKey(entry, install);
      if (!entry || !of || entry.early?.of === of) continue;
      // Pre-releases or not, as the release history is read for them (`earlyHere`).
      const pre = prereleasesFor(item.id);
      const asked = `${item.id}@${of}${pre ? ":pre" : ""}`;
      if (lookingEarly.current.has(asked)) continue;
      lookingEarly.current.add(asked);
      client
        .releaseHistory(entry.slug, 100)
        .then(({ items }) => {
          const found = earlyHere(entry, items, install);
          const release = found && { version: found.version, releasedAt: found.releasedAt };
          const early = { of, ...(release ? { release } : {}), ...(newestRightAway ? { now: true as const } : {}), ...(pre ? { pre: true as const } : {}) };
          setCatalog((c) => (c[item.id] ? { ...c, [item.id]: { ...c[item.id], early } } : c));
        })
        // Offline, or a site without the history: only verified updates show, and it's asked again when something next changes.
        // (The setting changing meanwhile is put right by the next pass, above.)
        .catch(() => {})
        .finally(() => lookingEarly.current.delete(asked));
    }
  }, [catalog, installs, library, client, newestRightAway]); // eslint-disable-line react-hooks/exhaustive-deps

  // An app installed unverified turns verified once the site verifies that
  // version, if it's the same file; otherwise the player hears it differs. A
  // file still in its own wait is looked at again once that's over; when
  // isn't known, next time the launcher starts.
  const compared = useRef(new Map<string, number>());
  useEffect(() => {
    for (const [id, install] of Object.entries(installs)) {
      const entry = catalog[id];
      const key = `${id}@${install.version}`;
      if (!install.unverified || install.differs || !entry?.verified || bare(entry.verified.version) !== bare(install.version) || (compared.current.get(key) ?? 0) > Date.now()) continue;
      compared.current.set(key, Infinity);
      client
        .releases(entry.slug, 5, null, true)
        .then(({ items }) => {
          const release = items.find((r) => bare(r.version) === bare(install.version));
          if (!release) return;
          const file = installedFile(install.checksum, release);
          if (file === "waiting") {
            const ends = release.assets.find((a) => a.unverifiedChecksum && install.checksum && sameChecksum(a.unverifiedChecksum, install.checksum))?.checkEndsAt;
            if (ends) compared.current.set(key, ends);
            return;
          }
          setInstalls((i) => {
            const now = i[id];
            if (now?.version !== install.version) return i;
            if (file === "differs") return { ...i, [id]: { ...now, differs: true } };
            const { unverified: _, differs: __, blocked: ___, ...verified } = now;
            return { ...i, [id]: verified };
          });
        })
        .catch(() => compared.current.delete(key));
    }
  }, [catalog, installs]); // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (id: string, error: unknown, download = false, instead?: Release) =>
    setJobs((j) => ({
      ...j,
      [id]: { error: error instanceof Error ? error.message : String(error), ...(download ? { download: true as const } : {}), ...(instead ? { instead } : {}) },
    }));

  /** Asks the player about something Quiver hasn't verified; resolves to whether they said to install it. */
  function ask(question: Omit<Asking, "resolve">) {
    return new Promise<boolean>((resolve) => {
      const asked: Asking = {
        ...question,
        resolve: (yes) => {
          setQuestions((q) => q.filter((x) => x !== asked));
          resolve(yes);
        },
      };
      setQuestions((q) => [...q, asked]);
    });
  }

  const setupAsks = useRef(0);
  /**
   * Asks the player whether to open an install's setup window (`setupAsked`); resolves to whether they said to. Of a
   * batch, asked once: joining the question already open for it, or taking the answer it was given.
   */
  function askSetup(entry: Entry, update: boolean, batch?: SetupBatch): Promise<boolean> {
    if (batch?.answer !== undefined) return Promise.resolve(batch.answer);
    const open = batch?.asking;
    if (open) {
      setSetupQuestions((q) => q.map((x) => (x.id === open.id && !x.entries.some((e) => e.id === entry.id) ? { ...x, entries: [...x.entries, entry] } : x)));
      return open.answer;
    }
    const id = ++setupAsks.current;
    const answer = new Promise<boolean>((resolve) => {
      setSetupQuestions((q) => [
        ...q,
        {
          id,
          entries: [entry],
          update,
          resolve: (run) => {
            setSetupQuestions((all) => all.filter((x) => x.id !== id));
            if (batch) (batch.answer = run), delete batch.asking;
            resolve(run);
          },
        },
      ]);
    });
    if (batch) batch.asking = { id, answer };
    return answer;
  }

  /** Asks the player which file of a release to download, after any app asked about before it; null: they cancelled. */
  function chooseFile(choice: Omit<Choice, "resolve">) {
    return new Promise<Asset | null>((resolve) => {
      const asked: Choice = {
        ...choice,
        resolve: (asset) => {
          setChoices((c) => c.filter((x) => x !== asked));
          resolve(asset);
        },
      };
      setChoices((c) => [...c, asked]);
    });
  }

  /**
   * The newest release of an app with no verified one that isn't blocked, from
   * the site's history (the list Change version reads, a hundred at a time);
   * from a site without it, its list of unverified ones.
   */
  async function newestUnverified(entry: Entry) {
    const history = await client.releaseHistory(entry.slug, 100).then(
      (page): (HistoryRelease | UnverifiedRelease)[] => page.items,
      (e) => {
        if (e instanceof ApiError && e.status === 404) return client.unverifiedReleases(entry.slug);
        throw e;
      },
    );
    return newestUnblocked(withdrawnAsBlocked(history, (r) => r.version, catalog[entry.id]?.withdrawn));
  }

  /**
   * A release's files the site doesn't offer this app's players, from its history: what Show all files adds. None
   * when it can't be read, or the site is older than them.
   */
  async function otherFilesOf(slug: string, version: string) {
    const history = await client.releaseHistory(slug, 100).catch(() => undefined);
    return history?.items.find((r) => bare(r.version) === bare(version))?.otherAssets ?? [];
  }

  /**
   * `app` is the custom app's repository, when it isn't in the library yet; `auto`, an update nobody asked for just
   * now, which doesn't ask: one whose file Quiver hasn't verified waits for it instead.
   */
  /** Installs or updates an app, never one that's moving: its folder is on its way somewhere else. */
  /**
   * An app's versions as the download cache has them, for installing while quiverlauncher.com can't be reached: the
   * catalog's verified one first when it's there, else the newest kept. None while the cache is off.
   */
  async function keptReleases(entry: Entry): Promise<Release[]> {
    const cache = config.cacheDir || settings.cache?.dir ? cacheOf(settings.cache, config.cacheDir ?? "") : undefined;
    if (!cache?.on) return [];
    const kept = cachedReleases((await native.cacheStatus(cache.dir).catch(() => null))?.entries ?? [], entry.id);
    const verified = (catalog[entry.id] ?? entry).verified?.version;
    return verified ? [...kept.filter((r) => sameVersion(r.version, verified)), ...kept.filter((r) => !sameVersion(r.version, verified))] : kept;
  }

  async function installEntry(entry: Entry, chosen?: Release, options: InstallOptions = {}) {
    if (moving.current.has(entry.id)) {
      // An automatic update tries again next time.
      if (!options.auto) setNotice(t`Wait for it to finish moving, then try again.`);
      return;
    }
    installing.current.add(entry.id);
    if (options.to) chosenFolder.current.set(entry.id, options.to);
    // Installed since: an update goes where the app is.
    else if (installs[entry.id]) chosenFolder.current.delete(entry.id);
    const to = options.to ?? chosenFolder.current.get(entry.id);
    try {
      await installNow(entry, chosen, to ? { ...options, to } : options);
    } finally {
      installing.current.delete(entry.id);
    }
  }

  async function installNow(entry: Entry, chosen: Release | undefined, options: InstallOptions) {
    const { app, pin = false, blocked, auto = false } = options;
    const updatesByItself = updatesOf(settings, installs[entry.id]) === "auto";
    // The player's own files are never downloaded over.
    if (isLocal(entry.id) || installs[entry.id]?.local) return;
    forgetProgress(entry.id);
    setJobs((j) => ({ ...j, [entry.id]: { id: entry.id, phase: "downloading", received: 0, total: null } }));
    const ref = appRef(entry.id, entry.slug);
    const was = installs[entry.id];
    const from = was?.version;
    const portableByDefault = settings.portableByDefault && config.os !== "android" && config.os !== "ios";
    // Kept as a file, not run: never for an app its setup already installed, whose update goes through its setup again.
    const keepSetup = !settings.runSetupPrograms && !was?.setup;
    // The player's, for asking before a setup window opens anyway (`setupAsked`).
    const setupSettings = { runSetupPrograms: settings.runSetupPrograms };
    // The player's, read here: further down, `settings` is the catalog's for installing it.
    const groupByConsole = Boolean(settings.groupByConsole);
    // The kind of file a new Linux install takes, when a release has more than one: unset, the player picks.
    const preference = installPreference(settings);
    // The download cache, as the player set it: the file from it when it's there, and kept in it as its mode says.
    const cacheNow = config.cacheDir || settings.cache?.dir ? cacheOf(settings.cache, config.cacheDir ?? "") : undefined;
    const systemFolders = { consoleFolders: settings.consoleFolders, systemFolderNames: settings.systemFolderNames };
    let version = chosen?.version ?? entry.verified?.version;
    let format: string | undefined;
    // A release Quiver hasn't verified, or a file of one it has, that the player said to install.
    let unverified = Boolean(options.unverified);
    // What was downloaded, for telling the site when its file was gone or wasn't the one Quiver checked.
    let tried: { release: Release; asset: Asset } | undefined;
    const custom = isCustom(entry.id) ? (app ?? allItems.find((i) => i.id === entry.id)?.custom ?? fromKey(entry.id)) : null;
    // An update installs the same kind as before: a Windows installer's setup, or files in the app's folder.
    const kind = was ? (was.installer === "msi" ? "msi" : "files") : undefined;
    // The system whose build it runs: the player's choice, else the one installed, so an update keeps to Windows' build
    // through Wine. Switching drops the file picked for the other one.
    const platform = options.platform ?? (was?.wine ? "windows" : undefined);
    const lastPick = options.platform && was && options.platform !== (was.wine ? "windows" : config.os) ? undefined : was?.pick;
    // The player's own release files filter: only the files it keeps are installed, unless they click one themselves.
    const mine = releaseFilesOf(entry.id);
    const wanted = (list: Asset[]) => wantedFiles(list, mine);
    const noAnswer = () => new Problem(msg`Couldn't reach quiverlauncher.com. Check your connection and try again.`);
    const stop = (stage: "unverified_prompt" | "file_choice" | "setup_prompt") => {
      setJobs(({ [entry.id]: _, ...rest }) => rest);
      track("app_install_cancelled", { ...ref, version: version ?? null, update: Boolean(from), stage });
    };
    track("app_install_started", { ...ref, version: version ?? null, update: Boolean(from), verified: !unverified, blocked: Boolean(blocked) });
    try {
      // The newest this computer can install, which may not be the newest there is: what a new install starts from, and an update goes to.
      const listed = chosen
        ? undefined
        : custom
          ? await releasesOf(custom)
          : (await client.releases(entry.slug, 100, null, prereleasesFor(entry.id)).catch(async () => {
              // quiverlauncher.com out of reach (offline): the versions the download cache has, each checked as ever.
              const kept = await keptReleases(entry);
              if (kept.length) return { items: kept };
              throw noAnswer();
            })).items;
      const here = listed && releaseHere(entry, listed, Boolean(custom), was, options.platform);
      // Newest right away, or the player asked to update early: the newest release still in its 48-hour wait, when
      // it's newer than the verified one and than what's installed. Read from the site again here, so one blocked
      // since is never taken. No answer, or a site without the history: the verified one, as ever.
      let early: HistoryRelease | undefined;
      if ((newestRightAway || options.early) && !chosen && !custom) {
        const history = await client.releaseHistory(entry.slug, 100).then((page) => page.items, () => undefined);
        const found = history && earlyHere(entry, history, was, options.platform);
        if (found && (!here || found.releasedAt > here.releasedAt) && (!was || newerThan(found, was))) early = found;
        // What the card offers was looked up once, for the newest release upstream, and may be out of date since: one
        // blocked, or a pre-release on main releases. What was just read puts it right, so it isn't offered again.
        const of = history && !options.platform && earlyKey(catalog[entry.id] ?? entry, was);
        if (of) {
          const release = found && { version: found.version, releasedAt: found.releasedAt };
          const pre = prereleasesFor(entry.id);
          const saved = { of, ...(release ? { release } : {}), ...(newestRightAway ? { now: true as const } : {}), ...(pre ? { pre: true as const } : {}) };
          setCatalog((c) => (c[entry.id] ? { ...c, [entry.id]: { ...c[entry.id], early: saved } } : c));
        }
      }
      // With Newest right away it installs without asking: by itself whatever VirusTotal says, as the player chose not
      // to wait, and when the player asks for it, unless VirusTotal warned of or flagged it (not while it's still
      // scanning). Waiting 48 hours, the player who asked for it is always asked, as for any unverified release. An
      // automatic update takes the verified one meanwhile, or waits when there's none newer.
      if (early && (!newestRightAway || (!auto && scanAsks(early.scan)))) {
        if (auto) {
          if (!here || !was || !newerThan(here, was)) {
            waiting.current.set(`${entry.id}@${bare(early.version)}`, early.checkEndsAt ?? Infinity);
            setJobs(({ [entry.id]: _, ...rest }) => rest);
            return;
          }
          early = undefined;
        } else if (!(await ask({ entry, version: early.version, reasons: early.reasons, scan: early.scan, checkEndsAt: early.checkEndsAt, early: newestRightAway ? "scan" : "asked" }))) return stop("unverified_prompt");
      }
      if (early) unverified = true;
      let release = chosen ?? (early ? fromSite(early) : here) ?? (custom ? latestOf(listed!) : listed![0]);
      // An update with no release for the build installed: never another system's file in its place.
      const stray = Boolean(was && listed?.length && !here);
      // No verified release: its newest that isn't blocked, once the player says so, as Quiver Launcher 3 offers it.
      if (!release && !custom) {
        const newest = await newestUnverified(entry).catch(() => {
          throw noAnswer();
        });
        if (newest) {
          version = newest.version;
          if (newest.state !== "verified") {
            if (!(await ask({ entry, version: newest.version, reasons: newest.reasons, scan: newest.scan, checkEndsAt: newest.checkEndsAt }))) return stop("unverified_prompt");
            unverified = true;
          }
          release = fromSite(newest);
        }
      }
      if (!release) throw new Problem(custom ? msg`This repository has no releases yet.` : msg`This app has no approved release yet.`);
      // An update that comes to the version installed, or an older one, has nothing to do: never the same files put
      // back, nor an older release, by a button or an automatic update that said a newer one. Putting them back is for
      // Reinstall, of a file that differs; going back, for the player's own choice of version.
      if (was && !chosen && !options.platform && !was.differs && !newerThan(release, was)) {
        setJobs(({ [entry.id]: _, ...rest }) => rest);
        if (!auto) {
          const name = entry.projectName;
          const installed = versionLabel(was.version);
          setNotice(t`${name} already has ${installed}, the newest release it can update to.`);
        }
        return;
      }
      version = release.version;
      const settings = release.installationOverride ?? entry.launcher;
      // The file the player picked on the app's Releases tab: that one, unless it isn't the kind installed.
      const clicked = options.asset ? release.assets.find((a) => a.filename === options.asset) : undefined;
      let candidates = stray
        ? []
        : clicked
          ? !kind || isMsi(clicked.filename) === (kind === "msi") ? [clicked] : []
          : formatChoices(wanted(release.assets), config.os, config.arch, settings.releaseAssetFilter, kind, platform, was ? "automatic" : preference);
      // A file the player picked that a later release names differently: they pick again, even from one.
      const missed = !stray && !candidates.length && !clicked && Boolean(custom && settings.releaseAssetFilter);
      if (missed) candidates = formatChoices(wanted(release.assets), config.os, config.arch, undefined, kind, platform, was ? "automatic" : preference);
      // An update keeps to the kind of file installed, an archive, an AppImage or a Flatpak bundle, without asking.
      if (was && !clicked && config.os === "linux") candidates = keepFormat(candidates, installedFormat(was, pickedBefore(candidates, lastPick)));
      let [asset, ...others] = candidates;
      // An automatic update never stops to ask: it waits until the launcher starts again, or the player updates it.
      const waitForPlayer = (until = Infinity) => {
        waiting.current.set(`${entry.id}@${bare(release!.version)}`, until);
        setJobs(({ [entry.id]: _, ...rest }) => rest);
      };
      if (!asset && kind && bestAssets(wanted(release.assets), config.os, config.arch).length && !bestAssets(wanted(release.assets), config.os, config.arch, undefined, kind).length)
        throw new Problem(
          kind === "msi"
            ? msg`This release has no Windows installer (MSI) to update it with. Uninstall it, then get it again to install this release's download.`
            : msg`This release only comes as a Windows installer (MSI). Uninstall it, then get it again to install it that way.`,
        );
      // A phone or tablet is a device, not a computer.
      const filter = mine?.trim() ?? "";
      const filtered = Boolean(filter) && installable(release.assets, config.os).length > 0 && !installable(wanted(release.assets), config.os).length;
      const noDownload = filtered
        ? msg`None of this release's files match your release files filter "${filter}". Change it under Release files, on the app's Manage tab.`
        : config.os === "android"
          ? msg`This release has no download for your device.`
          : msg`This release has no download for your computer.`;
      // Of the release's files, the ones this computer can install, of the kind installed.
      const ofKind = (list: Asset[]) => installable(list, config.os).filter((a) => !kind || isMsi(a.filename) === (kind === "msi"));
      const approved = ofKind(wanted(release.assets));
      // None marked for this computer: the player picks from the files there are, as they may know which runs. Files
      // the site put on no platform aren't marked for it either (a PS5 or Switch build can be one), so several of them
      // ask the same way, not as files for this computer.
      const unmatched = !asset || (others.length > 0 && asset.os === "unknown");
      if (!asset && !stray) [asset, ...others] = approved;
      if (!asset && auto) return waitForPlayer();
      // The file the player picked last time, when it's still one of these: taken again without asking.
      const again = asset && pickedBefore([asset, ...others], lastPick);
      let pick = lastPick;
      // The release's files a maintainer didn't tick, which Show all files offers too, once the player is asked.
      let unapproved: Asset[] = [];
      // Picked by name: later releases keep to it, as to a file picked from several.
      if (clicked) {
        const files = installable(release.assets, config.os).map((a) => a.filename);
        pick = files.length > 1 ? assetFilterFor(clicked.filename, files) : undefined;
      } else if (again) asset = again;
      else if (!asset || others.length || missed || unmatched) {
        if (auto) return waitForPlayer();
        unapproved = stray || custom ? [] : ofKind(wanted(release.otherAssets ?? (await otherFilesOf(entry.slug, release.version))));
        if (!asset && !unapproved.length) throw new Problem(noDownload);
        const choices = asset ? [asset, ...others] : [];
        const all = [...approved, ...unapproved];
        const picked = await chooseFile({ entry, version: release.version, assets: choices, all, unapproved: unapproved.map((a) => a.id), unmatched });
        if (!picked) return stop("file_choice");
        asset = picked;
        // Told apart from every file it could have been, as Show all files may have offered any of them.
        const files = [...new Set([...choices, ...all].map((a) => a.filename))];
        pick = assetFilterFor(picked.filename, files);
      }
      if (!asset) throw new Problem(noDownload);
      // One a maintainer didn't tick always asks first, whatever the release: it's installed as the developer
      // published it, checked against the file Quiver saw. A file of a verified release that isn't verified itself asks
      // first, as an unverified release does. An automatic update takes one that changed with Newest right away, as it
      // would an unverified release, since it's still checked against what Quiver saw of it; never one Quiver has no
      // checksum for. Otherwise it waits: until the site says it's verified by itself, else till the launcher starts
      // again.
      const chose = asset;
      const why = unapproved.some((a) => a.id === chose.id) ? "unapproved" : !custom && !unverified ? unverifiedFile(asset, release) : undefined;
      if (why === "changed" && auto && newestRightAway) unverified = true;
      else if (why) {
        if (auto) return waitForPlayer(asset.checkEndsAt ?? Infinity);
        // One a maintainer didn't tick with its own scan: the scan, as it may not have finished.
        const scan = why === "unapproved" ? asset.scan : undefined;
        if (!(await ask({ entry, version: release.version, file: { name: asset.filename, why }, reasons: [], scan, checkEndsAt: why === "unapproved" ? undefined : asset.checkEndsAt }))) return stop("unverified_prompt");
        unverified = true;
      }
      // A setup window that opens though the player turned running setup programs off: only once they say so.
      const viaSetup = setupAsked(setupSettings, config.os, was, asset.filename);
      if (viaSetup) {
        if (auto) return waitForPlayer();
        // Waiting on the player, not downloading, while they're asked.
        setJobs((j) => ({ ...j, [entry.id]: { id: entry.id, phase: "waiting", received: 0, total: null } }));
        if (!(await askSetup(entry, Boolean(was), options.setups))) return stop("setup_prompt");
        setJobs((j) => ({ ...j, [entry.id]: { id: entry.id, phase: "downloading", received: 0, total: null } }));
      }
      format = installFormat(asset.filename);
      // One folder, one app: uninstalling either would take the other's files. A new install keeps clear of names apps
      // use in other apps folders too, as Quiver keeps an app's Proton prefix, icon and Steam art by its folder's
      // name; one installed already keeps its folder, as before, so an update never leaves its files behind.
      const otherInstalls = Object.entries(installs).flatMap(([id, i]) => (id !== entry.id ? [i] : []));
      const taken = (installs[entry.id] ? otherInstalls.filter((i) => !i.dir) : otherInstalls).map((i) => i.folder);
      const folder = freeFolder(settings.folderName?.trim() || entry.slug, installs[entry.id]?.folder, taken);
      const runs = asset.os === "windows" ? "windows" : (config.os as "windows" | "linux" | "macos");
      const executables = settings.preferredExecutables?.[runs] ?? [];
      tried = { release, asset };
      const catalogFiles = settings.filesToAdd ?? [];
      const files = installFiles(was, catalogFiles, portableByDefault);
      // A new install in a folder the player chose; the default apps folder is where they go anyway.
      const chosenFolder = !was && options.to && !samePath(options.to, config.appsDir) ? options.to : undefined;
      // Grouped by console: in the default apps folder, in its console's folder there. Any other folder (another
      // apps folder, which may already be one console's, or one chosen for it alone) is exactly where it goes.
      const desktop = config.os !== "android" && config.os !== "ios";
      const key = !was && desktop && groupByConsole && !chosenFolder ? systemKey(withOwnConsoles(catalog[entry.id] ?? entry, ownConsoles[entry.id])) : undefined;
      // Its system folder where the player put it: named their way in the apps folder, or a folder elsewhere.
      const home = key ? consoleHome(key, systemFolders, consoleNames) : undefined;
      const group = home && "group" in home ? home.group : undefined;
      const into = home ? consoleHomePath(home, config.appsDir) : chosenFolder;
      // A console folder elsewhere is never made here: on a drive that isn't connected, the app would go on another.
      if (home && "path" in home) {
        const [state] = await native.appsFolderStates([home.path]).catch(() => [{ exists: true }]);
        const where = home.path;
        if (state && !state.exists) throw new Problem(msg`Quiver can't find ${where}, where this console's apps go. If it's on a drive, connect it, or change the folder in Settings › Apps.`);
      }
      // An update writes over the app's folder, where many apps keep their saves: backed up first, as they are.
      if (was && savesOn(config.os))
        await native.savesBackup(savesOf(entry.id, was, catalog[entry.id] ?? entry), "update").then(
          (made) => made && (savesChanged(entry.id), sendToCloud(entry.id, was, made)),
          () => {},
        );
      // A GitHub repository's file through GitHub's API, with the player's token, which a private repository's needs.
      // A token GitHub refuses (expired or revoked) falls back to the browser link, as before the token was saved.
      // The token and API are the ones its releases were listed with: its host's.
      const githubHost = custom?.provider === "github" ? (custom.host ?? "github.com") : undefined;
      const hostToken = githubHost ? tokensNow.current[githubHost] : undefined;
      const viaApi = githubHost && hostToken ? githubAsset(githubProvider.apiBase(githubHost), custom!.repository, asset.id) : undefined;
      // Waiting for a slot shows as Waiting; its download shows as it starts.
      const waits = () => setJobs((j) => ({ ...j, [entry.id]: { id: entry.id, phase: "waiting", received: 0, total: null } }));
      const starts = () => setJobs((j) => (j[entry.id] && !("error" in j[entry.id]) && (j[entry.id] as Progress).phase === "waiting" ? { ...j, [entry.id]: { id: entry.id, phase: "downloading", received: 0, total: null } } : j));
      const done = await slots.current.run(entry.id, () => (starts(), native.install({
        id: entry.id,
        url: viaApi ?? asset.url,
        ...(viaApi && { githubToken: hostToken, fallbackUrl: asset.url }),
        filename: asset.filename,
        // A file still in its own wait is checked against what Quiver saw of it, as any other.
        checksum: asset.checksum ?? asset.unverifiedChecksum,
        folder,
        dir: was?.dir,
        into,
        filesToAdd: files ?? catalogFiles,
        version: release.version,
        preferred: executables,
        program: was?.installer ? was.program : undefined,
        ...(cacheNow && { cache: cacheUse(cacheNow, { id: entry.id, version: release.version, os: asset.os, arch: asset.architecture, slug: entry.slug }, protectedFiles(installs)) }),
        ...(keepSetup && { runSetup: false }),
      })), waits);
      // Installed only, keeping every system's files or source code: those come once it's in, in the background.
      if (cacheNow?.mode === "installed" && (cacheNow.allPlatforms || cacheNow.sources) && !custom) requestCache([entry.id]);
      // A Windows installer's program, when Quiver can't tell which it is: the player says, as in Quiver Launcher 3.
      const msi = Boolean(done.installer);
      const program = msi ? (done.program ?? (await native.pickProgram(done.location ?? undefined).catch(() => null)) ?? undefined) : undefined;
      const name = entry.projectName;
      if (done.restart) setNotice(t`${name} is installed. Windows says to restart the computer to finish setting it up.`, { stays: true });
      // Picking a version only installs it; staying on it is the player's own choice (`pin`).
      // Going back from the verified release: Auto Update waits for the next one rather than undoing it.
      const known = catalog[entry.id] ?? entry;
      const newest = (was && known.verified && known.forHere?.of === forHereKey(known.verified, was) && known.forHere.release) || known.verified;
      const skip = chosen && newest && release.releasedAt < newest.releasedAt ? newest.version : undefined;
      // The same version again keeps what the player said about the next one.
      const declined = was?.declined && bare(was.version) === bare(release.version) ? was.declined : undefined;
      // The file's own, which tells it from the one its release is verified with later.
      const checksum = done.checksum ?? asset.checksum ?? asset.unverifiedChecksum;
      setInstalls((i) => {
        const updates = pin ? "pinned" : i[entry.id]?.updates;
        // Installed now, or as long ago as it was before this update (an install from before there was a time, none).
        const installedAt = i[entry.id] ? i[entry.id].installedAt : Date.now();
        // An update installed now: when, for the library's Recent sort.
        const updatedAt = i[entry.id] ? Date.now() : undefined;
        // The other system's build in place of the one there was: the programs the player picked, and what ran them,
        // were the old build's. Its command line stays.
        const wine = asset.os === "windows" && config.os === "linux";
        const old = i[entry.id]?.launch;
        // A program the player chose that the update took away (an earlier release's copy of it) is now this one's.
        const launch = withReplaced(old && Boolean(i[entry.id]?.wine) !== wine ? launchAcross(old, wine) : old, done.replaced, done.dir);
        // Kept where it was, or in the folder it went in: one that's an apps folder already is one of its apps.
        const dir = into && !msi ? done.dir : i[entry.id]?.dir;
        const inApps = into && !msi ? Boolean(group) || appsFolders(i, config.appsDir).some((f) => samePath(f.path, into)) : i[entry.id]?.inApps;
        const kept = into && !msi ? group : i[entry.id]?.group;
        return { ...i, [entry.id]: { dir, ...(inApps ? { inApps: true as const } : {}), ...(kept ? { group: kept } : {}), lastPlayed: i[entry.id]?.lastPlayed, ...(installedAt ? { installedAt } : {}), ...(updatedAt ? { updatedAt } : {}), playTime: i[entry.id]?.playTime, ...(i[entry.id]?.copies ? { copies: i[entry.id].copies } : {}), ...(i[entry.id]?.portFiles ? { portFiles: i[entry.id].portFiles } : {}), ...(launch ? { launch } : {}), ...(updates ? { updates } : {}), ...(skip ? { skip } : {}), ...(declined ? { declined } : {}), ...(unverified ? { unverified: true } : {}), ...(blocked ? { blocked } : {}), ...(checksum ? { checksum } : {}), ...(pick ? { pick } : {}), ...(format ? { format: format as Install["format"] } : {}), ...(files ? { files } : {}), version: release.version, releasedAt: release.releasedAt, releaseId: release.id, folder, executables: msi ? [] : executables, ...(done.installer ? { installer: done.installer, ...(program ? { program } : {}) } : {}), ...(done.setup ? { setup: true as const } : {}), ...(wine ? { wine: true } : {}) } };
      });
      setJobs(({ [entry.id]: _, ...rest }) => rest);
      setFinished((f) => [{ id: entry.id, version: release.version, update: Boolean(from), at: Date.now() }, ...f.filter((d) => d.id !== entry.id)]);
      if (from) track("app_updated", { ...ref, from, to: release.version, auto: !chosen && updatesByItself, verified: !unverified, blocked: Boolean(blocked), format });
      else track("app_installed", { ...ref, version: release.version, verified: !unverified, blocked: Boolean(blocked), format });
    } catch (error) {
      // A Windows installer's setup the player closed is cancelled too.
      if (error === "cancelled") {
        setJobs(({ [entry.id]: _, ...rest }) => rest);
        track("app_install_cancelled", { ...ref, version: version ?? null, update: Boolean(from), stage: "installing", format: format ?? null });
        return;
      }
      let problem = error;
      let instead: Release | undefined;
      // Its file gone, or not the one Quiver checked: said in words the player can act on, a 404 never as the
      // network's fault. The site hears of it, once, and reads that release again; the newest other verified
      // release is offered in its place.
      if ((error === "missing" || error === "mismatch") && tried) {
        const { release, asset } = tried;
        const file = asset.filename;
        const listed = versionLabel(release.version);
        problem = new Problem(
          error === "missing" ? msg`${file} was removed from ${listed} by its developer.` : msg`This download doesn't match the file Quiver checked, so it wasn't installed.`,
        );
        if (!custom) {
          void client.downloadProblem(entry, { version: release.version, file, problem: error }).catch(() => {});
          const fits = (r: Release) => bestAssets(wantedFiles(r.assets, releaseFilesOf(entry.id)), config.os, config.arch, (r.installationOverride ?? entry.launcher).releaseAssetFilter, kind).length > 0;
          instead = insteadOf((await client.releases(entry.slug, 5, null, prereleasesFor(entry.id)).catch(() => null))?.items ?? [], release.version, was, fits);
        }
      }
      fail(entry.id, problem, true, instead);
      // By the first error: "missing" and "mismatch" say exactly what `problem` then words for the player.
      track("app_install_failed", { ...ref, version: version ?? null, update: Boolean(from), reason: reasonOf(problem), error: failureKind(error), format: format ?? null });
      captureFailure("install", problem, { ...ref, version: version ?? null, update: Boolean(from), format: format ?? null });
    }
  }

  function add(entry: Entry, own: Pick<LibraryItem, "custom" | "local" | "art"> = {}) {
    setLibrary((l) => {
      const mine = l.find((i) => i.id === entry.id);
      // The account knows GitHub and GitLab: an app from another host stays on this computer.
      const syncable = !own.custom || syncableCustom(own.custom);
      const added = syncable ? { pending: { ...mine?.pending, added: true }, account: userId ?? mine?.account, removed: undefined } : { removed: undefined };
      if (mine) return mine.removed ? l.map((i) => (i === mine ? { ...i, ...added } : i)) : l;
      // A local app stays on this computer, out of the account.
      return [...l, { id: entry.id, slug: entry.slug, addedAt: Date.now(), ...own, ...(userId && !own.local && syncable ? added : {}) }];
    });
  }


  /** Deletes an app's files; a local app's are the player's own and stay. */
  async function uninstall(id: string) {
    const install = installs[id];
    if (!install || install.local) return;
    // Its folder is on its way somewhere else: nothing's removed, from the library either.
    if (moving.current.has(id)) {
      setNotice(t`Wait for it to finish moving, then try again.`);
      throw "cancelled";
    }
    // Its saves are kept: in a folder of the app's own they'd go with it, and elsewhere a reinstall may want them back.
    if (savesOn(config.os))
      await native.savesBackup(savesOf(id, install, catalog[id]), "uninstall").then(
        (made) => sendToCloud(id, install, made),
        () => {},
      );
    await native.uninstall(install.folder, install.dir);
    chosenFolder.current.delete(id);
    track("app_uninstalled", appRef(id, catalog[id]?.slug ?? allItems.find((i) => i.id === id)?.slug ?? ""));
  }

  /** Every app the catalog lists, with its repository. */
  async function catalogStatuses() {
    const all: ReleaseStatus[] = [];
    for (let cursor: string | null = null, done = false; !done; ) {
      const page = await client.releaseStatus(cursor);
      all.push(...page.items);
      [cursor, done] = [page.nextCursor, page.isDone];
    }
    return all;
  }

  /** Repositories the catalog lists, to send them to the catalog's app instead. */
  async function catalogRepositories() {
    const ids = new Map<string, { id: string; slug: string }>();
    for (const s of await catalogStatuses()) {
      if (s.repository) ids.set(customKey(s.provider, s.repository, s.host), s);
      // And by its id, as Quiver Launcher 3 kept it (importOld), under a key no provider has.
      ids.set(`id:${s.id}`, s);
    }
    return ids;
  }

  /** The catalog's apps for each of `statuses`, as far as the site says. */
  const entriesOf = async (statuses: ReleaseStatus[]) =>
    (await Promise.all(statuses.map((s) => client.app(s.slug).catch(() => null)))).flatMap((detail) => (detail ? [detail.entry] : []));

  /** The catalog's apps for a repository, or a preview of its latest release. */
  async function lookUpRepository(input: string, chosen?: string): ReturnType<Launcher["lookUpRepository"]> {
    // A link to an app's page on quiverlauncher.com: that app, asked for alone.
    const slug = catalogSlug(input);
    if (slug)
      return client.app(slug).then(
        (detail) => ({ listed: [detail.entry] }),
        (e) => ({ error: e instanceof ApiError && e.status === 404 ? t`Quiver's catalog has no app at that address.` : e instanceof Error ? e.message : String(e) }),
      );
    let parsed = parseRepository(input, chosen);
    if (!parsed) return { error: t`Enter a repository: owner/name, or its address on a forge.` };
    if (parsed.provider === "unknown") {
      const host = parsed.host;
      const detected = await providers.detect(host).catch(() => null);
      if (!detected) return { error: t`Quiver couldn't tell what kind of forge ${host} is. Choose its kind and try again.` };
      parsed = parseRepository(input, detected);
      if (!parsed) return { error: t`That address isn't a repository on ${host}.` };
    }
    const repository = toRef(parsed);
    // Already added: its page.
    const key = customKey(repository.provider, repository.repository, repository.host);
    if (library.some((i) => i.id === key) && catalog[key]) return { listed: [catalog[key]] };
    try {
      const listed = await entriesOf(appsOfRepository(await catalogStatuses().catch((): ReleaseStatus[] => []), repository));
      if (listed.length) return { listed };
      const releases = await releasesOf(repository);
      // Under an old name: the catalog's app under its name now.
      const now = movedTo(repository, releases);
      const renamed = now ? await entriesOf(appsOfRepository(await catalogStatuses().catch((): ReleaseStatus[] => []), repository, now)) : [];
      if (renamed.length) return { listed: renamed };
      const latest = latestOf(releases);
      const app: CustomApp = { ...repository, name: repository.repository.split("/").at(-1)! };
      return { preview: { app, latest, files: latest ? bestAssets(latest.assets, config.os, config.arch) : [] } };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }

  // Fetched once a session, for the pages of apps the player added; again after a failure.
  const listed = useRef<ReturnType<typeof catalogStatuses> | null>(null);
  const statuses = () =>
    (listed.current ??= catalogStatuses().catch((e) => {
      listed.current = null;
      throw e;
    }));
  const [switched, setSwitched] = useState<Record<string, string>>({});
  const [statusList, setStatusList] = useState<ReleaseStatus[]>([]);
  // The repositories the player added that the catalog lists now, for a mark on their cards; only asked with one to ask about.
  const hasCustom = library.some((i) => i.custom);
  useEffect(() => {
    if (!hasCustom) return;
    let live = true;
    statuses().then(
      (all) => live && setStatusList(all),
      () => {},
    );
    return () => void (live = false);
  }, [hasCustom]); // eslint-disable-line react-hooks/exhaustive-deps
  const inCatalog = useMemo(
    () => new Set(library.flatMap((i) => (i.custom && appsOfRepository(statusList, i.custom, moved[i.id]).some((s) => !library.some((l) => l.id === s.id)) ? [i.id] : []))),
    [library, statusList, moved],
  );
  // The pictures nothing uses any more: replaced, or their app removed. Once a run, as the library was saved at the last.
  useEffect(() => {
    void native.keepArtwork(artFiles(allItems.map((i) => i.overrides?.pictures))).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Adds a custom app for a repository; the caller installs it. */
  function addCustom(custom: CustomApp, latest?: Release, art?: GameArt) {
    const entry = customEntry(customKey(custom.provider, custom.repository, custom.host), custom, latest, art);
    setCatalog((c) => ({ ...c, [entry.id]: entry }));
    add(entry, { custom, art });
    return entry;
  }

  /** Saves a token for a host; none removes it. */
  async function saveToken(host: string, token: string | undefined) {
    const next = { ...tokensNow.current };
    if (token?.trim()) next[host] = token.trim();
    else delete next[host];
    await native.secretSet(REPOSITORY_TOKENS, JSON.stringify(next));
    tokensNow.current = next;
    setTokens(next);
    if (host === "github.com") setGithubToken(next[host]);
    if (host === "gitlab.com") setGitlabToken(next[host]);
  }

  const value: Launcher = {
    config,
    client,
    github,
    githubToken,
    saveGithubToken: async (token) => saveToken("github.com", token),
    gitlab,
    gitlabToken,
    saveGitlabToken: async (token) => saveToken("gitlab.com", token),
    tokens,
    saveToken,
    providers,
    consoles,
    consoleNames,
    catalogTotal,
    withShownTags,
    collections,
    saveCollection: (c) => {
      if (!c.removed && !allCollections.some((x) => x.key === c.key))
        track(c.follows ? "playlist_followed" : "playlist_created", c.follows ? undefined : { has_filters: hasFilters(c), apps: c.apps?.length ?? 0 });
      setCollections((all) => {
        const synced = c.account ?? userId;
        const next = { ...c, account: synced, pending: synced ? true : undefined };
        // Never synced: a removal just deletes it.
        const keep = c.removed && !synced ? [] : [next];
        return all.some((x) => x.key === c.key) ? all.flatMap((x) => (x.key === c.key ? keep : [x])) : [...all, ...keep];
      });
    },
    reorderCollections: (keys) => setCollections((all) => reordered(all, keys, userId)),
    setTags: (id, tags) =>
      setLibrary((l) => l.map((i) => (i.id !== id ? i : { ...i, overrides: { ...i.overrides, tags: tags.length ? tags : undefined }, pending: i.account ? { ...i.pending, tags: true } : i.pending }))),
    renameTag: (from, to) => setLibrary((l) => retagged(l, from, to)),
    setConsoles: (id, consoles) => {
      const theirs = catalog[id]?.consoles ?? [];
      const same = consoles && consoles.length === theirs.length && consoles.every((c) => theirs.includes(c));
      const set = same ? undefined : consoles;
      setLibrary((l) => l.map((i) => (i.id !== id ? i : { ...i, overrides: { ...i.overrides, consoles: set }, pending: i.account ? { ...i.pending, consoles: true } : i.pending })));
    },
    library,
    notice,
    setNotice,
    add: (entry) => add(entry),
    addToLibrary(entry) {
      setCatalog((c) => ({ ...c, [entry.id]: withNewer(c[entry.id], entry) }));
      if (!library.some((i) => i.id === entry.id)) track("app_added", { kind: "catalog", slug: entry.slug });
      add(entry);
      const name = entry.projectName;
      setNotice(t`${name} is in your library.`);
    },
    addAllToLibrary(entries) {
      setCatalog((c) => ({ ...c, ...Object.fromEntries(entries.map((e) => [e.id, withNewer(c[e.id], e)])) }));
      for (const entry of entries) {
        if (library.some((i) => i.id === entry.id)) continue;
        track("app_added", { kind: "catalog", slug: entry.slug });
        add(entry);
      }
    },
    setUpdates: (id, updates) => setInstalls((i) => (i[id] ? { ...i, [id]: { ...i[id], updates } } : i)),
    // A file picked by its kind (".appimage") named the kind it was: a pick by name still tells files of the new one apart.
    setFormat: (id, format) =>
      setInstalls((i) => {
        if (!i[id]) return i;
        const { pick, ...rest } = i[id];
        return { ...i, [id]: { ...rest, format, ...(pick && !pick.startsWith(".") ? { pick } : {}) } };
      }),
    setPrereleases: (id, prereleases) =>
      setInstalls((i) => {
        if (!i[id]) return i;
        const { prereleases: _, ...install } = i[id];
        return { ...i, [id]: prereleases ? { ...install, prereleases } : install };
      }),
    declineUpdate: (id, version) => setInstalls((i) => (i[id] ? { ...i, [id]: { ...i[id], declined: version } } : i)),
    haveUpdate: (id, release) => {
      const install = installs[id];
      if (!install) return;
      setInstalls((i) => (i[id] ? { ...i, [id]: installedAs(i[id], release) } : i));
      // In its folder too, as installing it would: locating the folder again keeps the version.
      native.markVersion(install.folder, install.dir, release.version).catch((e) => void native.logError(`Couldn't record ${release.version} in ${install.folder}'s folder: ${e}`));
    },
    setLaunch: (id, launch) =>
      setInstalls((i) => {
        if (!i[id]) return i;
        const { launch: _, ...install } = i[id];
        const set = Object.fromEntries(Object.entries(launch).filter(([, v]) => v !== undefined && v !== "")) as LaunchOptions;
        return { ...i, [id]: Object.keys(set).length ? { ...install, launch: set } : install };
      }),
    setFiles: (id, files) => setInstalls((i) => (i[id] ? { ...i, [id]: { ...i[id], files } } : i)),
    setCopy: (id, fileId, copy) =>
      setInstalls((i) => {
        if (!i[id]) return i;
        const { [fileId]: _, ...rest } = i[id].copies ?? {};
        const copies = copy ? { ...rest, [fileId]: copy } : rest;
        const { copies: __, ...install } = i[id];
        return { ...i, [id]: Object.keys(copies).length ? { ...install, copies } : install };
      }),
    lookUpRepository(input) {
      // A lookup that never answers ends with a message, and the button tries again.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<{ error: string }>((resolve) => {
        timer = setTimeout(() => resolve({ error: t`Looking it up took too long. Check your connection and try again.` }), LOOKUP_TIMEOUT);
      });
      return Promise.race([lookUpRepository(input), late]).finally(() => clearTimeout(timer));
    },
    async listedAs(id) {
      const app = allItems.find((i) => i.id === id)?.custom ?? (isCustom(id) ? fromKey(id) : null);
      return app ? entriesOf(appsOfRepository(await statuses(), app, moved[id])) : [];
    },
    inCatalog,
    moved,
    setGame(id, art) {
      setLibrary((l) => l.map((i) => (i.id === id ? { ...i, art: art ?? undefined } : i)));
      setCatalog((c) => (c[id] ? { ...c, [id]: withGame(c[id], art) } : c));
    },
    switchToCatalog(id, entry) {
      const old = library.find((i) => i.id === id);
      if (!(old?.custom || old?.local) || library.some((i) => i.id === entry.id)) return;
      setCatalog((c) => ({ ...c, [entry.id]: withNewer(c[entry.id], entry) }));
      const synced = userId ?? old.account;
      const moved: LibraryItem = {
        id: entry.id,
        slug: entry.slug,
        addedAt: old.addedAt,
        ...(old.overrides ? { overrides: old.overrides } : {}),
        ...(synced ? { account: synced, pending: { added: true } } : {}),
      };
      // The old one goes as a removal does: from its account too, once synced.
      setLibrary((l) => [...l.flatMap((i) => (i.id === entry.id ? [] : i.id !== id ? [i] : i.account ? [{ ...i, removed: true, pending: { removed: true } }] : [])), moved]);
      // Its files stay where they are; the catalog's releases replace them on its next update.
      setInstalls(({ [id]: was, ...rest }) => {
        if (!was) return rest;
        // A local app's files stay the player's own, under the catalog's name for them.
        if (was.local) return { ...rest, [entry.id]: was };
        const { releaseId: _, ...install } = was;
        const executables = entry.launcher.preferredExecutables?.[config.os as "windows" | "linux" | "macos"] ?? was.executables;
        return { ...rest, [entry.id]: { ...install, executables, unverified: true } };
      });
      setCollections((all) =>
        all.map((c) => {
          if (c.removed || !(c.apps?.includes(id) || c.icon === id)) return c;
          const account = c.account ?? userId;
          return { ...c, apps: c.apps?.map((a) => (a === id ? entry.id : a)), ...(c.icon === id ? { icon: entry.id } : {}), account, pending: account ? true : undefined };
        }),
      );
      setSwitched((m) => ({ ...m, [id]: entry.id }));
    },
    switched,
    addCustomApp(app, latest, art) {
      const entry = addCustom(app, latest, art);
      track("app_added", { kind: "repository", host: app.provider });
      void installEntry(entry, undefined, { app });
      return entry;
    },
    async addLocalApp(app, art) {
      const id = localKey();
      let local: LocalApp;
      let install: Install;
      if (app.kind === "program") {
        // It starts where it is, from its own folder.
        const cut = Math.max(app.path.lastIndexOf("/"), app.path.lastIndexOf("\\")) + 1;
        const file = app.path.slice(cut);
        local = { kind: "program", path: app.path, name: app.name };
        // A Windows program on Linux runs through Wine.
        const wine = config.os === "linux" && /\.(exe|bat|cmd)$/i.test(file);
        install = { local: true, version: "", dir: app.path.slice(0, cut), folder: file, executables: [], program: app.path, ...(wine ? { wine } : {}) };
      } else {
        const folder = await native.createAppFolder(folderNameFor(app.name));
        local = { kind: "folder", folder, name: app.name };
        install = { local: true, version: "", folder, executables: [] };
      }
      const entry = localEntry(id, local, art);
      setCatalog((c) => ({ ...c, [id]: entry }));
      add(entry, { local, art });
      setInstalls((i) => ({ ...i, [id]: install }));
      track("app_added", { kind: app.kind, host: null });
      return entry;
    },
    settings,
    setSettings,
    setReleaseFiles: (id, filter) => {
      const releaseFiles = filter.trim() || undefined;
      setLibrary((l) => l.map((i) => (i.id !== id ? i : { ...i, overrides: { ...i.overrides, releaseFiles } })));
      // Which release it can update to is looked up again, by the new filter.
      setCatalog((c) => {
        if (!c[id]?.forHere) return c;
        const { forHere: _, ...entry } = c[id];
        return { ...c, [id]: entry };
      });
    },
    customize: (id, { name, cover, pictures }) =>
      setLibrary((l) =>
        l.map((i) => {
          if (i.id !== id) return i;
          const was = i.overrides ?? {};
          const pending = i.account
            ? { ...i.pending, ...(name !== was.name ? { name: true } : {}), ...(cover !== was.cover ? { cover: true } : {}) }
            : i.pending;
          return { ...i, overrides: { ...was, name, cover, pictures }, pending };
        }),
      ),
    unsynced: userId ? changesFrom(allItems, userId).length : 0,
    async signOut() {
      track("signed_out");
      await account.signOut();
      // Apps installed here stay in the library, still the account's, so signing back in carries on and another account leaves them out.
      setLibrary((l) => l.filter((i) => i.local || installs[i.id]));
      setCollections([]);
      setNotice(t`Signed out. Apps installed on this computer stay in your library; sign in to see the rest.`);
    },
    installs,
    catalog,
    jobs,
    finished,
    clearFinished: () => setFinished([]),
    choice: choices[0] ?? null,
    asking: questions[0] ?? null,
    askingSetup: setupQuestions[0] ?? null,
    confirming,
    confirmUninstall,
    choosingProgram,
    chooseProgram,
    savesConflict,
    preparing,
    savesPlaces,
    confirmSavePlaces: (name) => (places) => new Promise((resolve) => setSavesPlaces({ name, places, answer: (ok) => (setSavesPlaces(null), resolve(ok)) })),
    savesFull,
    closeSavesFull: () => setSavesFull(null),
    cloudCatchUp: () => cloudCatchUp.current(),
    cloudSavesFor: (id) => cloudNow.current(id),
    settingUpCopy,
    setUpCopy,
    cache: (entries) => setCatalog((c) => mergedInto(c, entries)),
    remember: (entries) => {
      const known = new Set(library.map((i) => i.id));
      const fresh = entries.filter((e) => known.has(e.id));
      if (fresh.length) setCatalog((c) => mergedInto(c, fresh));
    },
    async get(entry, release, options) {
      if (jobs[entry.id] && !("error" in jobs[entry.id])) return;
      // Its verified release was withdrawn: only one the player picks installs, from its versions.
      const pulled = !release && pulledVerified(catalog[entry.id] ?? entry);
      if (pulled) {
        const version = versionLabel(pulled.version);
        const name = entry.projectName;
        // The reason is the site's, as it gave it.
        const reason = pulled.reason;
        return setNotice(t`${version} of ${name} was withdrawn: ${reason} Choose another version from its page.`, { stays: true });
      }
      // The player asks to choose where each new app goes: whichever button this came from, the folder first.
      const desktop = config.os !== "android" && config.os !== "ios";
      if (settings.askWhereToInstall && desktop && !installs[entry.id] && !options?.to && !isLocal(entry.id)) return askPlace(entry, release, options);
      setCatalog((c) => ({ ...c, [entry.id]: withNewer(c[entry.id], entry) }));
      add(entry);
      await installEntry(entry, release, { pin: options?.pin, unverified: options?.unverified || Boolean(options?.blocked), blocked: options?.blocked, asset: options?.asset, platform: options?.platform, to: options?.to, early: options?.early, setups: options?.setups });
    },
    async play(id, executable, withoutCopy, shortcut) {
      /**
       * A shortcut's app doesn't start: with what to say, which a Quiver the shortcut started shows its window for
       * first, so it stays open with it rather than quitting with nothing left to do.
       */
      const refuse = (why?: string) => {
        if (why) setNotice(why, { stays: Boolean(shortcut) });
        if (!shortcut) return;
        const shown = why && shortcut.hidden ? native.shortcutWindow(true).catch(() => {}) : Promise.resolve();
        void shown.then(() => native.shortcutRefuse(shortcut.request, why ?? "")).catch(() => {});
      };
      const saved = installs[id];
      if (!saved) return refuse(shortcut ? t`That shortcut's app isn't installed any more.` : undefined);
      const name = catalog[id]?.projectName ?? saved.folder;
      if (appMoves[id]) return refuse(t`Wait for it to finish moving, then play it.`);
      // What the port's own setup file starts its program with, for a catalog app whose folder holds none (port-setup.ts).
      const desktop = config.os !== "android" && config.os !== "ios";
      const slug = catalog[id]?.slug;
      const setupFile = slug && desktop ? await setupFileText(client, slug) : undefined;
      // The files its own setup step needs and the player hasn't given, whatever the catalog asks for: asked for with
      // the catalog's, rather than the step run to fail without them.
      let portFiles = saved.portFiles;
      if (desktop && !withoutCopy) {
        const starting = { ...saved.launch, copies: launchCopies(catalog[id], saved), ...(setupFile ? { setupFile } : {}) };
        const missing = (await native.portPrepareMissing(saved.folder, saved.dir, starting).catch(() => null)) ?? [];
        const asked = portFilesFor(catalog[id], saved, missing);
        if (asked.length || portFiles?.length) {
          portFiles = asked;
          setInstalls((i) => (i[id] ? { ...i, [id]: { ...i[id], portFiles: asked } } : i));
        }
      }
      const install: Install = portFiles ? { ...saved, portFiles } : saved;
      // The game needs the player's own copy, which Quiver gets to it: asked for first.
      // From a shortcut too, which waits meanwhile: a Quiver it started shows its window for the question, and
      // whatever the player chooses that plays (the copy, Play without it, already set up) starts it through the shortcut.
      if (!withoutCopy && copiesNeeded(catalog[id], install, config.os).length) {
        if (shortcut?.hidden) await native.shortcutWindow(true).catch(() => {});
        return setUpCopy({ id, play: true, ...(shortcut ? { shortcut } : {}) });
      }
      // The programs the player picked for Play: one starts; more, and they choose (a shortcut starts the first).
      const programs = install.launch?.programs ?? [];
      if (!executable && programs.length > 1 && !shortcut) return chooseProgram(id);
      const chosen = executable ?? programs[0];
      const launch = { ...install.launch, ...(chosen ? { executable: chosen } : {}), windowsRunner: settings.windowsRunner, copies: launchCopies(catalog[id], install) };
      let program = install.program;
      // A Windows installer's program the player didn't choose after its setup: they choose it now.
      if (install.installer && !program) {
        if (shortcut) return refuse(t`Play ${name} from Quiver once, to choose the program its setup installed.`);
        program = (await native.pickProgram().catch(() => null)) ?? undefined;
        if (!program) return;
      }
      setInstalls((i) => ({ ...i, [id]: { ...i[id], lastPlayed: Date.now(), ...(program ? { program } : {}) } }));
      const ref = appRef(id, catalog[id]?.slug ?? allItems.find((i) => i.id === id)?.slug ?? "");
      const played = { ...playedRef(ref, install.version), wine: Boolean(install.wine), via: shortcut ? (shortcut.hidden ? "shortcut_hidden" : "shortcut") : "play" };
      const asking = (conflict: Conflict) => new Promise<"cloud" | "here" | null>((resolve) => setSavesConflict({ ...conflict, answer: (keep) => (setSavesConflict(null), resolve(keep)) }));
      // A Quiver a shortcut started has no window: it shows one for the question, and hides it again once answered.
      const ask = !shortcut?.hidden
        ? asking
        : async (conflict: Conflict) => {
            await native.shortcutWindow(true).catch(() => {});
            try {
              return await asking(conflict);
            } finally {
              void native.shortcutWindow(false).catch(() => {});
            }
          };
      // On the player's Discord profile while it runs: its square icon, else its box art.
      const entry = catalog[id];
      const presence = entry?.projectName ? { name: entry.projectName, image: entry.artwork || entry.libraryArt?.capsule || entry.libraryArt?.header || undefined } : undefined;
      // Its saves brought in line with the account's first (cloud-saves.ts): a newer copy from another computer is put
      // in place, and when both changed the player says which to keep.
      const cloud = cloudNow.current(id);
      if (cloud && entry) {
        const synced = await beforePlay(savesOf(id, { ...install, program }, entry), entry, {
          api: cloud,
          native,
          changed: savesChanged,
          ask,
        }).catch(() => ({ go: true }) as Awaited<ReturnType<typeof beforePlay>>);
        if (!synced.go) return refuse();
        const device = synced.fetched?.device;
        if (device) setNotice(t`Your saves from ${device} were put in place. The saves that were here are backed up.`);
        else if (synced.problem !== undefined) setNotice(synced.problem || (config.os === "android" ? t`Couldn't get your cloud saves. The app starts with the saves on this device.` : t`Couldn't get your cloud saves. The app starts with the saves on this computer.`), { stays: true });
      }
      // And with the sync folder's (sync-folder.ts), the same way, for any app and with no account.
      if (syncFolder) {
        const named = entry ?? { id, projectName: install.folder };
        const synced = await folderBeforePlay(savesOf(id, { ...install, program }, entry), named, syncFolder, {
          native,
          changed: savesChanged,
          ask,
        }).catch(() => ({ go: true }) as Awaited<ReturnType<typeof folderBeforePlay>>);
        if (!synced.go) return refuse();
        const device = synced.fetched?.device;
        if (device) setNotice(t`Your saves from ${device} were put in place from your sync folder. The saves that were here are backed up.`);
        else if (synced.problem !== undefined) setNotice(synced.problem || t`Couldn't get the saves in your sync folder. The app starts with the saves on this computer.`, { stays: true });
      }
      // What's in its likely save places now, to tell afterwards where it saved (saves.rs). Never in the way of playing.
      if (savesOnComputer(config.os)) await native.savesWatch(savesOf(id, { ...install, program }, catalog[id])).catch(() => {});
      // The catalog's programs as they are now: a fix to them reaches this app without an update.
      const patterns = program || launch?.executable ? install.executables : startPatterns(install, entry, config.os);
      const starting = setupFile ? { ...launch, setupFile } : launch;
      // The port's own setup step first, when it hasn't run for this release or these copies (port_prepare.rs), in a
      // window a shortcut's Quiver shows for it. It failing, or the player stopping it, starts nothing.
      const prepare = config.os !== "android" && config.os !== "ios" ? await native.portPrepareNeeded(install.folder, install.dir, starting).catch(() => null) : null;
      if (prepare) {
        if (shortcut?.hidden) await native.shortcutWindow(true).catch(() => {});
        const done = await new Promise<boolean | "asked">((resolve) => {
          const attempt = () => {
            setPreparing({ id, name, label: prepare.label, progress: null, failed: null, retry: attempt, stop: () => void native.portPrepareStop(id).catch(() => {}), close: () => (setPreparing(null), resolve(false)) });
            native.portPrepare(id, install.folder, install.dir, patterns, Boolean(install.wine), starting).then(
              () => (setPreparing(null), resolve(true)),
              (e: unknown) => {
                const failed: PrepareFailed = e && typeof e === "object" && "lines" in e ? (e as PrepareFailed) : { code: null, lines: [], stuck: false, stopped: false, hint: null, problem: String(e) };
                track("port_prepare_failed", { ...ref, ...(failed.code !== null ? { code: failed.code } : {}), stuck: failed.stuck, stopped: failed.stopped, started: failed.problem === null });
                if (failed.stopped) return void (setPreparing(null), resolve(false));
                // It says which file is wrong: that one is asked for again, and Play goes on from there.
                const { wrong } = failed;
                // Any other way it ends is one to look into: reported with its last lines, as the player sees them.
                if (!wrong) captureSetupFailure({ ...playedRef(ref, install.version), wine: Boolean(install.wine) }, failed);
                if (wrong) {
                  setPreparing(null);
                  setInstalls((i) => (i[id] ? { ...i, [id]: withWrongInput(catalog[id], i[id], wrong) } : i));
                  setUpCopy({ id, play: true, ...(shortcut ? { shortcut } : {}) });
                  return resolve("asked");
                }
                setPreparing((p) => (p && p.id === id ? { ...p, failed } : p));
              },
            );
          };
          attempt();
        });
        if (done === "asked") return;
        if (!done) return refuse();
        track("port_prepared", ref);
      }
      // From a shortcut, the shortcut starts it, so Steam ties its overlay, controls and Stop to the game; a window a
      // shortcut's Quiver showed for a question goes, so the game is in front.
      if (shortcut?.hidden) await native.shortcutWindow(false).catch(() => {});
      const started = shortcut
        ? native.shortcutStart(shortcut.request, id, install.folder, install.dir, patterns, Boolean(install.wine), program, starting, presence)
        : native.launch(id, install.folder, install.dir, patterns, Boolean(install.wine), program, starting, presence);
      await started.then(
        () => {
          musicForGame();
          track("app_launched", played);
          // None of them is in its folder: which programs are, for the catalog to learn the right one. Only from players
          // who share usage data, only for the catalog's own apps, and never in the way of playing.
          if (entry?.slug && !program && !launch?.executable && telemetryChoice().enabled)
            void reportMissedPrograms(install, entry, patterns, config.os, { missed: native.missedPrograms, send: (app, report) => client.startProgram(app, report) }).catch(() => {});
        },
        async (e) => {
          // Windows asked for administrator rights and the player said no.
          if (e === "cancelled") return;
          fail(id, e);
          // What went wrong is on its card, in a window a shortcut's Quiver shows for it.
          if (shortcut?.hidden) void native.shortcutWindow(true).catch(() => {});
          track("app_launch_failed", { ...played, reason: reasonOf(e), error: failureKind(e) });
          // No program found: what is there says why, since it's different apps on every system.
          const kinds = e === NO_PROGRAM ? await native.fileKinds(install.folder, install.dir).catch(() => null) : null;
          const report = () => captureFailure("launch", e, { ...ref, wine: Boolean(install.wine), ...(kinds ? { kinds: kinds.join(",") } : {}) });
          if (config.os !== "android") return report();
          // Removed in Android's settings while Quiver stayed in view: its card offers Install again, and there's nothing to report.
          void native.androidAppGone(install.folder, install.dir).then((gone) => (gone ? setInstalls(({ [id]: _, ...rest }) => rest) : report()), report);
        },
      );
    },
    async reinstall(id) {
      const install = installs[id];
      const entry = catalog[id];
      if (!install || !entry || (jobs[id] && !("error" in jobs[id]))) return;
      const custom = isCustom(id) ? (allItems.find((i) => i.id === id)?.custom ?? fromKey(id)) : null;
      const same = (r: { version: string }) => bare(r.version) === bare(install.version);
      try {
        const release = custom
          ? (await releasesOf(custom)).find(same)
          : ((await client.releases(entry.slug, 100, null, true).catch(async (e) => {
              const kept = await keptReleases(entry);
              if (kept.length) return { items: kept };
              throw e;
            })).items.find(same) ??
            (install.unverified ? (await client.unverifiedReleases(entry.slug).catch(() => [])).filter(same).map(fromSite)[0] : undefined));
        const version = versionLabel(install.version);
        if (!release) throw new Problem(msg`${version} can't be installed again: its release isn't available any more.`);
        await installEntry(entry, release, { unverified: Boolean(install.unverified), blocked: install.blocked });
      } catch (e) {
        fail(id, e, true);
        captureFailure("reinstall", e, appRef(id, entry.slug));
      }
    },
    async remove(id, keepFiles) {
      if (keepFiles) {
        // Its folder is on its way somewhere else: it stays, as it would for an uninstall.
        if (moving.current.has(id)) return void setNotice(t`Wait for it to finish moving, then try again.`);
        // Only out of the library: its folder stays as it is, for Locate existing install to find again.
        chosenFolder.current.delete(id);
      }
      // Saying no when Windows asks to uninstall it keeps it, in the library too.
      else if (await uninstall(id).then(() => false, (e) => (captureFailure("remove", e, appRef(id, catalog[id]?.slug ?? "")), e === "cancelled"))) return;
      track("app_removed", { ...appRef(id, catalog[id]?.slug ?? ""), ...(keepFiles && installs[id] && !installs[id].local ? { kept_files: true } : {}) });
      setInstalls(({ [id]: _, ...rest }) => rest);
      // A synced app is removed from its account too; one that never synced just goes.
      setLibrary((l) =>
        l.flatMap((i) =>
          i.id !== id ? [i] : i.account ? [{ ...i, removed: true, pending: { removed: true } }] : [],
        ),
      );
      // A playlist holds library apps: it comes off the player's playlists with it, a catalog app as well as one they
      // added themselves (issues 555 and 559). Adding it again doesn't put it back on them.
      setCollections((all) => withoutApp(all, id, userId));
      setJobs(({ [id]: _, ...rest }) => rest);
    },
    uninstall: (id) =>
      uninstall(id).then(
        () => setInstalls(({ [id]: _, ...rest }) => rest),
        (e) => void (e !== "cancelled" && (fail(id, e), captureFailure("uninstall", e, appRef(id, catalog[id]?.slug ?? "")))),
      ),
    oldLibrary,
    findOld: (path, apps) => native.findV3LibraryIn(path, apps),
    oldInstalls,
    answerOldInstalls(use) {
      const loose = oldInstalls;
      setOldInstalls(null);
      setSettings((s) => ({ ...s, oldInstallsChecked: true }));
      // Anything installed here since it was found stays.
      if (use && loose) setInstalls((i) => ({ ...loose, ...i }));
    },
    async locateInstall(entry) {
      const name = entry.projectName;
      const was = installs[entry.id];
      const path = await native.pickFolder(t`Choose the folder ${name} is installed in`);
      if (!path) return;
      const found = await native.findExistingInstall(path).catch(() => null);
      const install = found && adoptedInstall({ name, provider: "github", dir: path, version: found.version, program: found.program ?? undefined }, catalog[entry.id] ?? entry, config.os);
      if (!install) return setNotice(t`That folder doesn't have an installed app in it.`, { stays: true });
      // From its page it may not be in the library yet.
      setCatalog((c) => ({ ...c, [entry.id]: withNewer(c[entry.id], entry) }));
      add(entry);
      // Anything installed here while the player was choosing stays.
      setInstalls((i) => ({ ...i, [entry.id]: i[entry.id] === was ? relocatedInstall(was, install) : i[entry.id] }));
      // What it failed with is over, not a download that's started since.
      setJobs(({ [entry.id]: job, ...rest }) => (job && !("error" in job) ? { ...rest, [entry.id]: job } : rest));
    },
    /**
     * Adds the 3.x apps, keeping their installs: the catalog's as the catalog has them (found by repository, or by
     * the entry 3.x knew), any other from a supported host as a custom app. Returns the names of those it couldn't:
     * ones 3.x didn't say where they're from. The player's tag filters come over as playlists.
     */
    async importOld({ apps, filters = [] }, onProgress, slots = ["icon"]) {
      const ids = await catalogRepositories();
      let done = 0;
      // Each asks the site, or its repository's host, so several at a time; then they're added in the library's order.
      const found = await inTurns(apps, 6, async (old) => {
        const listed = async (match: { slug: string } | undefined) => (match ? await client.app(match.slug).catch(() => null) : null);
        const detail = await listed(catalogMatch(old, ids));
        if (detail) return { kind: "catalog" as const, detail };
        const ref = old.repository ? v3Ref(old.provider, old.repository) : null;
        if (!ref) return null;
        // Not in the catalog: a custom app, with its game's artwork and consoles as adding one picks them. A
        // repository whose releases can't be read now (gone, or GitHub's hourly limit) still comes over, installs
        // and all: its releases are read when its page is opened.
        const custom: CustomApp = { ...ref, name: old.name };
        const [releases, art] = await Promise.all([releasesOf(custom).catch(() => null), bestGameArt(client, old.name).catch(() => undefined)]);
        // Renamed or moved since 3.x knew it: the catalog's app under its name now.
        const now = movedTo(custom, releases);
        const renamed = now ? await listed(catalogMatch(old, ids, now)) : null;
        if (renamed) return { kind: "catalog" as const, detail: renamed };
        return { kind: "custom" as const, custom, latest: releases ? latestOf(releases) : undefined, art };
      }, () => onProgress?.(++done));
      const missing: string[] = [];
      const tags = new Map<string, string[]>();
      // The catalog's tags they took off an app in 3.x, which stay off it here.
      const removed = new Map<string, string[]>();
      const hidden: string[] = [];
      const imported: ImportedApp[] = [];
      // The pictures the player had for them, to keep a copy of once they're in: by app.
      const pictures: [string, string][] = [];
      apps.forEach((old, i) => {
        const it = found[i];
        if (!it) return void missing.push(old.name);
        let entry: Entry;
        if (it.kind === "catalog") {
          const { detail } = it;
          entry = detail.entry;
          setCatalog((c) => ({ ...c, [detail.entry.id]: { ...detail.entry, withdrawn: detail.withdrawn, forHere: c[detail.entry.id]?.forHere, early: c[detail.entry.id]?.early } }));
          add(entry);
        } else entry = addCustom(it.custom, it.latest, it.art);
        const install = adoptedInstall(old, entry, config.os);
        if (install) setInstalls((i) => ({ ...i, [entry.id]: keptInstall(i[entry.id], install) }));
        const own = importedTags(old, entry);
        if (own.length) tags.set(entry.id, own);
        const off = removedTags(old, entry).filter((t) => !isConsole(t));
        if (off.length) removed.set(entry.id, off);
        if (old.hidden) hidden.push(entry.id);
        // One they chose themselves, for any app; an address, only for their own, as a catalog app's was the catalog's.
        if (old.icon && (!isArtAddress(old.icon) || it.kind === "custom")) pictures.push([entry.id, old.icon]);
        const have = library.find((l) => l.id === entry.id)?.overrides?.tags ?? [];
        imported.push({ id: entry.id, old: old.tags ?? [], tags: [...entry.tags, ...have, ...own], platforms: entry.supportedOS });
      });
      // Their tags join any the app has here already, and the apps they hid in 3.x stay hidden.
      if (tags.size)
        setLibrary((l) =>
          l.map((i) => {
            const own = tags.get(i.id);
            if (!own) return i;
            const have = i.overrides?.tags ?? [];
            const all = [...have, ...own.filter((t) => !have.some((h) => h.toLowerCase() === t.toLowerCase()))].slice(0, 20);
            return all.length === have.length ? i : { ...i, overrides: { ...i.overrides, tags: all }, pending: i.account ? { ...i.pending, tags: true } : i.pending };
          }),
        );
      if (hidden.length) setSettings((s) => ({ ...s, hidden: [...new Set([...(s.hidden ?? []), ...hidden])] }));
      if (removed.size)
        setSettings((s) => ({ ...s, hiddenTags: [...removed].reduce((h, [id, off]) => off.reduce((next, tag) => hideOnApp(next, id, tag, true), h), s.hiddenTags ?? {}) }));
      // Their pictures, as each kind of picture the player chose for them (OldPictures), where the app has none of the
      // player's here already. A file is copied in for each, sized for it, as picking one does; one that can't be read
      // is left out.
      const kept = new Map<string, Pictures>();
      await Promise.all(
        pictures.flatMap(([id, picture]) =>
          slots.map(async (slot) => {
            const value = isArtAddress(picture) ? picture : await native.importArtwork(picture, slot).then(artFile, () => undefined);
            if (value) kept.set(id, { ...kept.get(id), [slot]: value });
          }),
        ),
      );
      if (kept.size) setLibrary((l) => l.map((i) => (kept.has(i.id) ? withOldPictures(i, kept.get(i.id)!) : i)));
      // Their tag filters, as playlists; one named as a playlist here already leaves that one as it is.
      const names = new Set(collections.map((c) => c.name.toLowerCase()));
      const playlists = importedPlaylists(filters, imported).filter((p) => !names.has(p.name.toLowerCase()) && names.add(p.name.toLowerCase()));
      if (playlists.length)
        setCollections((all) => [
          ...all,
          ...playlists.map((p, i) => ({ key: newKey(), consoles: [], ...p, order: collections.length + i, account: userId, pending: userId ? true : undefined })),
        ]);
      // The player brought a library over: the one found by itself isn't offered again. Whose tag filters ran down the
      // left, which the library's tip offers again.
      setSettings((s) => ({ ...s, cameFromV3: true }));
      setOldLibrary(null);
      setOldInstalls(null);
      return missing;
    },
    dismiss: (id) => setJobs(({ [id]: _, ...rest }) => rest),
    movableApps: () => movableApps(installs),
    appsFolders: () => appsFolders(installs, config.appsDir),
    sortPlan: () => sortPlan(installs, config.appsDir, catalog, consoleNames, ownConsoles, settings),
    consoleFolderOf: (id) => (catalog[id] && !isLocal(id) ? systemKey(withOwnConsoles(catalog[id], ownConsoles[id])) : undefined),
    async switchAppsFolder(to) {
      const from = config.appsDir;
      if (samePath(to, from)) return;
      // Saved before the default changes, so even a launcher closed mid-way finds every app: each one in the old folder
      // is recorded where it is, which is where it already was.
      const kept = keptWhereTheyAre(installs, from);
      await native.writeState("installs", kept);
      setInstalls(kept);
      const switched = await native.moveAppsFolder(to, []);
      setInstalls((i) => ownedBy(i, switched.appsDir));
      setConfig((c) => ({ ...c, appsDir: switched.appsDir }));
      setTelemetryAppsDir(switched.appsDir);
      track("apps_folder_changed", { kept: movableApps(installs).inside.length });
    },
    renaming,
    askRename,
    failed,
    closeFailed,
    naming,
    askName,
    managing,
    askManage,
    placing,
    askPlace,
    addingFiles,
    askAddFiles,
    changingVersion,
    changeVersion,
    async renameFolder(id, name) {
      const install = installs[id];
      if (!install || !renamable(install)) throw new Problem(msg`This app's folder can't be renamed.`);
      if (jobs[id] && !("error" in jobs[id])) throw new Problem(msg`Wait for its download to finish, then rename its folder.`);
      if (!name.trim()) throw new Problem(msg`Enter a name for its folder.`);
      const folder = folderNameFor(name);
      if (folder === folderNameOf(install) && folder === install.folder) return folder;
      // One folder, one app, as installing keeps it: none other in the same folder by that name.
      const from = placeOf(install, config.appsDir);
      const to = joinPath(parentOf(from), folder);
      const taken = Object.entries(installs).some(([other, i]) => other !== id && samePath(placeOf(i, config.appsDir), to));
      if (taken) throw new Problem(msg`Another app in your library uses a folder named ${folder}. Choose another name.`);
      await native.renameAppFolder(id, install.folder, folder, install.dir);
      setInstalls((i) => ({ ...i, [id]: { ...withCopiesIn(i[id], from, to), folder, ...(i[id].dir ? { dir: to } : {}) } }));
      // A folder the player fills keeps its name in the library too, which its page shows.
      const item = library.find((i) => i.id === id);
      if (item?.local?.kind === "folder") {
        const local: LocalApp = { ...item.local, folder };
        setLibrary((l) => l.map((i) => (i.id === id ? { ...i, local } : i)));
        setCatalog((c) => ({ ...c, [id]: localEntry(id, local, item.art) }));
      }
      track("app_folder_renamed", appRef(id, catalog[id]?.slug ?? item?.slug ?? ""));
      return folder;
    },
    async moveApps(to, which) {
      let now = installs;
      // The default folder's apps left behind when apps go to another folder that becomes the default stay findable.
      if (!which.inside && !samePath(to, config.appsDir)) {
        now = keptWhereTheyAre(installs, config.appsDir);
        await native.writeState("installs", now);
        setInstalls(now);
      }
      const { inside, elsewhere } = movableApps(now);
      // Those in the folders asked for, and with the default folder's own its apps in console folders.
      const kept = elsewhere.filter((a) => which.from.some((f) => samePath(rootOf(a), f)) || (which.inside && samePath(rootOf(a), config.appsDir)));
      // A folder two library entries share moves once, and both go with it.
      const { apps, twins } = oncePerFolder([...inside, ...kept], now, config.appsDir);
      const all = apps.flatMap((a) => [a.id, ...(twins.get(a.id) ?? [])]);
      if (all.some((id) => installing.current.has(id) || moving.current.has(id))) throw new Problem(msg`Wait for downloads to finish first`);
      for (const id of all) moving.current.add(id);
      // Each app is recorded where it is the moment it gets there: a move that stops part way, or a launcher closed
      // mid-move, leaves every app findable. It's in an apps folder still (or one that couldn't move stays in the
      // old one), so it comes along with the next move.
      const stop = await native.onAppMoved(({ id, dir }) =>
        setInstalls((i) => (i[id] ? withTwins({ ...i, [id]: { ...withCopiesIn(i[id], placeOf(i[id], config.appsDir), dir), dir, inApps: true } }, id, twins.get(id) ?? [], config.appsDir) : i)),
      );
      try {
        const moved = await native.moveAppsFolder(to, apps);
        setInstalls((i) => {
          let next = { ...i };
          for (const id of moved.inside) if (next[id]) next[id] = movedInside(next[id]);
          // Those in a folder another entry moved: where it is now, in the apps folder that is the default now.
          for (const [id, others] of twins) next = withTwins(next, id, others, moved.appsDir);
          return next;
        });
        setConfig((c) => ({ ...c, appsDir: moved.appsDir }));
        setTelemetryAppsDir(moved.appsDir);
        track("apps_folder_moved", { apps: inside.length, elsewhere: kept.length, failed: moved.failed.length });
        return { left: moved.left, failed: moved.failed };
      } finally {
        stop();
        for (const id of all) moving.current.delete(id);
      }
    },
    appMoves,
    async moveApp(id, to) {
      // As it is now, not as of the render that offered the move: Sort into console folders moves one after another.
      const install = now.current.installs[id];
      // A Windows installer's folder here holds only Quiver's record of it, the program staying where its setup put it:
      // that goes in its system folder with the others.
      const sorting = samePath(to, config.appsDir) && settings.groupByConsole && Boolean(install?.installer) && (!install?.dir || Boolean(install.group));
      if (!movable(install) && !sorting) throw new Problem(msg`This app's folder can't be moved.`);
      if (installing.current.has(id)) throw new Problem(msg`Wait for its download to finish, then move it.`);
      if (moving.current.has(id)) return {};
      // Another library entry in its very folder goes with it.
      const twins = twinsOf(now.current.installs, id, config.appsDir);
      if (twins.some((t) => installing.current.has(t) || moving.current.has(t))) throw new Problem(msg`Wait for its download to finish, then move it.`);
      for (const t of [id, ...twins]) moving.current.add(t);
      setAppMoves((m) => ({ ...m, [id]: { copied: 0, size: 0 } }));
      const stop = await native.onAppMoving((m) => m.id === id && setAppMoves((all) => (all[id] ? { ...all, [id]: { copied: m.copied, size: m.size } } : all)));
      try {
        // Into the default apps folder while apps are grouped by console: its console's folder, where the player put
        // it (`consoleHome`), or the one it was in when there's none to work out now. Another folder is exactly where
        // it goes.
        const sorted = samePath(to, config.appsDir) && settings.groupByConsole;
        const key = sorted ? systemKey(withOwnConsoles(catalog[id] ?? { id, projectType: "port" }, ownConsoles[id])) : undefined;
        const home = key ? consoleHome(key, settings, consoleNames) : sorted && install.group ? { group: install.group } : undefined;
        const group = home && "group" in home ? home.group : undefined;
        // A console folder elsewhere is the player's for those apps alone, which moving the apps folder leaves be.
        const listed = !(home && "path" in home) && appsFolders(installs, config.appsDir).some((f) => samePath(f.path, to));
        const moved = await native.moveApp(id, install.folder, install.dir, home ? consoleHomePath(home, to) : to, { inApps: listed, group });
        setInstalls((i) => {
          const now = i[id];
          if (!now) return i;
          const { dir: _, inApps: __, group: ___, ...rest } = withCopiesIn(now, placeOf(now, config.appsDir), moved.dir);
          // In the default folder under its own name: one of its apps like any other.
          const own = !group && samePath(parentOf(moved.dir), config.appsDir) && baseName(moved.dir) === now.folder;
          const next = { ...i, [id]: own ? rest : { ...rest, dir: moved.dir, ...(listed ? { inApps: true as const } : {}), ...(group ? { group } : {}) } };
          return withTwins(next, id, twins, config.appsDir);
        });
        track("app_moved", { ...appRef(id, catalog[id]?.slug ?? ""), appsFolder: listed });
        return moved.left ? { left: moved.left } : {};
      } finally {
        stop();
        for (const t of [id, ...twins]) moving.current.delete(t);
        setAppMoves(({ [id]: _, ...rest }) => rest);
      }
    },
    cancel: (id) => void (slots.current.cancel(id) || native.cancelInstall(id).catch(() => {})),
  };
  const now = useRef(value);
  now.current = value;
  // Desktop and Steam shortcuts start their app through Quiver (shortcut_play.rs): Play's steps, then the shortcut
  // starts the game itself. Those that asked before this page was ready are answered now.
  // Not before the account has loaded: until then cloud saves are off, and the game would start without the account's.
  useEffect(() => {
    if (!account.ready) return;
    const answer = (asked: ShortcutPlay) => void now.current.play(asked.app, undefined, false, asked);
    const listening = native.onShortcutPlay(answer);
    void native.shortcutRequests().then((waiting) => waiting.forEach(answer), () => {});
    return () => void listening.then((stop) => stop());
  }, [account.ready]);
  // A Quiver started to send an app's saves after Steam's Exit Game stopped it: backs them up, now the game has
  // closed, sends them, counts the session if no one did, and quits.
  const uploading = useRef(false);
  const upload = config.shortcut?.upload;
  useEffect(() => {
    if (!upload || uploading.current || !account.ready) return;
    uploading.current = true;
    const [id, seconds] = upload;
    const install = installs[id];
    if (seconds !== null) track("app_closed", { ...playedRef(appRef(id, catalog[id]?.slug ?? ""), install?.version ?? ""), seconds, via: "shortcut_hidden", ended: "handed_off" });
    const send = async () => {
      if (!install || !savesOn(config.os)) return;
      const of = savesOf(id, install, catalog[id]);
      const made = await native.savesPlayed(of).catch(() => null);
      if (made) savesChanged(id);
      // Backed up already (the game closed before Steam stopped it): the newest backup, which the account may not have.
      const newest = made ?? (await native.savesInfo(of).catch(() => null))?.backups[0];
      await sendToCloud(id, install, newest);
    };
    void send()
      .catch(() => {})
      .finally(() => native.shortcutDone().catch(() => {}));
  }, [account.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <LauncherNow.Provider value={now}>
      <LauncherContext.Provider value={value}>{children}</LauncherContext.Provider>
    </LauncherNow.Provider>
  );
}

/** Saves a state file whenever it changes after the first render. */
function usePersist(name: "library" | "installs" | "catalog" | "settings" | "collections", value: unknown) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else native.writeState(name, value);
  }, [name, value]);
}
