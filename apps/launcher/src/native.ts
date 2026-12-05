/** The Rust side of the launcher (src-tauri/src/lib.rs). */
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { currentMonitor, getCurrentWindow } from "@tauri-apps/api/window";
import type { GitlabLimit, ModSettings, ModSource, Os, Readme, SetupFile } from "@quiverlauncher/api";
import { noteFailure } from "./command-failures";
import type { GameFailure } from "./game-report";
import type { CacheUse } from "./cache";

/** Tauri's, remembering which command failed; the error is the same one, for those who check what it says. */
const invoke = <T>(...[command, args, options]: Parameters<typeof tauriInvoke>) =>
  tauriInvoke<T>(command, args, options).catch((e) => {
    noteFailure(command, e);
    throw e;
  });

/** Where a quiverlauncher:// link goes (links.rs): an app's page by its slug, or just Quiver. */
export type LinkTarget = { kind: "app"; slug: string } | { kind: "home" };

type StateFile = "library" | "installs" | "catalog" | "settings" | "collections";
/** An app in a Quiver Launcher 3 library, with its installed copy if any. */
export type OldApp = {
  name: string;
  repository?: string;
  provider: string;
  /** The catalog entry 3.x knew it as, for when its repository moved. */
  catalogId?: string;
  dir?: string;
  /** Set with `dir`: 0.0.0, as 3.x had it, when 3.x didn't know it. */
  version?: string;
  /** The program a Windows installer (MSI) put on the computer, for an app 3.x installed that way. */
  program?: string;
  /** Its copy is in one of 3.x's apps folders, not a folder the player chose for it alone. */
  inApps?: boolean;
  /** Its tags as 3.x showed them, the catalog's among them. */
  tags?: string[];
  /** The catalog's tags when 3.x last followed its entry. */
  catalogTags?: string[];
  /** The player hid it in 3.x's library. */
  hidden?: boolean;
  /** Its picture in 3.x: a file on this computer the player chose, or an https address. */
  icon?: string;
  /** The Wine prefix or Proton compatdata folder 3.x ran it in (Linux): relative when it's in the app's folder. */
  prefix?: string;
  /** What 3.x ran it with there: "wine", else the Proton the player chose for it. */
  runner?: string;
};
/** A file or folder to ask for in the page's own browser (file-picker.tsx). */
export type PickAsk = { id: number; folder: boolean; title: string; dir?: string | null; extensions: string[] };
/** A folder's folders and files, for the page's browser, with places to start from. */
export type Listing = {
  path: string;
  parent?: string | null;
  entries: { name: string; folder: boolean }[];
  places: { name: string; path: string }[];
};
/** A Quiver Launcher 3 library: the folder its apps.json is in, and its apps. */
/** A tag filter the player made in 3.x: apps with any of its tags (all, with `all`), less those with any of `exclude` (all, with `excludeAll`). */
export type OldFilter = { name: string; tags: string[]; all: boolean; exclude: string[]; excludeAll: boolean };
/** `moved`: a folder 3.x's files name for its installs is gone. */
export type V3Library = { folder: string; apps: OldApp[]; filters?: OldFilter[]; moved?: boolean };
export type Config = {
  api: string;
  convex: string;
  accountApi?: string;
  githubApi: string;
  gitlabApi: string;
  returnTo: string;
  os: Os;
  arch: string;
  appsDir: string;
  /** The download cache's folder unless the player picks another (cache.ts): `cache` in the data folder. Missing from an older build. */
  cacheDir?: string;
  /** Where anonymous usage data goes (telemetry.ts). */
  usageHost: string;
  version: string;
  /** The home folder and user name, which usage data never contains. */
  home: string | null;
  user: string | null;
  /** Under gamescope, as a Steam Deck's Game Mode runs it: TV mode comes on by itself. Missing from an older build. */
  gameMode?: boolean;
  /** An X11 desktop on Linux, where the page moves the window itself (window-bar.tsx). Missing from an older build. */
  x11?: boolean;
  /** Steam's on-screen keyboard can be brought up for a text field (keyboard.rs). Missing from an older build. */
  steamKeyboard?: boolean;
  /** Steam is running Quiver, so Quiver can't add games to it now (lib.rs). Missing from an older build. */
  steamRunsUs?: boolean;
  /** The system's version, for usage data (device.rs). Missing from an older build. */
  osVersion?: string | null;
  /** A Steam Deck, for usage data. Missing from an older build. */
  steamDeck?: boolean;
  /** How this copy was installed, for usage data (update.rs). Missing from an older build. */
  package?: string;
  /**
   * Started by a desktop or Steam shortcut, with no window (shortcut_play.rs): it quits once the game's saves are sent.
   * `upload`: started to send this app's saves after Steam stopped it, and the seconds it was played when that's still
   * to count. Missing from an older build.
   */
  shortcut?: { host: boolean; upload: [string, number | null] | null };
};
/** A desktop or Steam shortcut waiting to start an app through Quiver (shortcut_play.rs). `hidden`: it started this Quiver. */
export type ShortcutPlay = { request: number; app: string; hidden: boolean };
/** How a game ended, for usage data: it quit, or Steam's Stop or Exit Game ended it. */
export type Closed = { id: string; seconds: number; via?: "shortcut" | "shortcut_hidden"; ended?: "closed" | "stopped" };
/** The hardware specs.rs reads. */
export type PcSpecs = { cpu: string | null; gpu: string | null; ramGb: number | null };
/** A repository host's answer, fetched by the Rust side for hosts that don't send CORS headers. */
export type ProviderHttpResponse = { status: number; headers: Record<string, string>; body: string };
export type Progress = {
  id: string;
  /** `waiting`: the launcher's own, for a download waiting its turn (download-slots.ts); the Rust side never sends it. */
  phase: "waiting" | "downloading" | "installing";
  received: number;
  total: number | null;
  /** Installing in the app's own setup window (a Windows installer). */
  setup?: true;
};
export type InstallRequest = {
  id: string;
  url: string;
  filename: string;
  checksum?: string;
  folder: string;
  dir?: string;
  /** A new install goes in a folder of its own in here (one the player chose) instead of the apps folder. */
  into?: string;
  filesToAdd: string[];
  version: string;
  /** The catalog's preferred programs, for finding the one a Windows installer installed. */
  preferred?: string[];
  /** The program the app started with before an update. */
  program?: string;
  /** The player's GitHub token, with `url` a file of a GitHub repository asked for through its API (githubAsset). */
  githubToken?: string;
  /** The file's browser link, downloaded without the token when GitHub refuses the token (expired or revoked). */
  fallbackUrl?: string;
  /** The download cache, while it's on (cache.ts): the file comes from it when it's there, and is kept in it as it says. */
  cache?: CacheUse;
  /** False: a download that's a Windows setup program is kept as a file, not run (`Settings.runSetupPrograms` off). Unset: run. */
  runSetup?: boolean;
};
/** A file in the download cache (cache.rs). */
export type CachedFile = { hash: string; filename: string; path: string; source?: boolean; size: number; apps: { app: string; version: string; os?: string; arch?: string; slug?: string }[]; cachedAt: number; usedAt: number };
export type CacheStatus = { files: number; bytes: number; entries: CachedFile[] };
/** What an install did. A Windows installer (MSI) puts its files where its setup chose. */
export type Installed = {
  dir: string;
  version: string;
  /** The downloaded file's `sha256:<hex>`. Missing from the web side's stand-in for the Rust side. */
  checksum?: string;
  /** "msi" for an MSI package; "setup" for a setup program that installed outside the app's folder. */
  installer: "msi" | "setup" | null;
  /** The program a Windows installer installed, when the launcher could tell. */
  program: string | null;
  /** Where it installed, to start looking from when the player chooses its program. */
  location: string | null;
  /** Windows wants a restart to finish. */
  restart: boolean;
  /** A setup program installed it, in the app's folder or outside it. Missing from the web side's stand-in. */
  setup?: boolean;
  /** Earlier releases' copies of a single program that this release's took the place of, by their names in the app's folder. */
  replaced?: { from: string[]; to: string } | null;
};

/** A game as Discord shows it while it runs: its name, and a picture Discord can fetch from the web. */
/** A window's place and size, in the screen's pixels. */
export type Rect = { x: number; y: number; width: number; height: number };
export type WindowRect = Rect & { minWidth: number; minHeight: number };
export type DiscordGame ={ name: string; image?: string };

/** How the player wants an app started, when the launcher's own choice isn't right. */
export type LaunchOptions = {
  /** The program to start: inside the app's folder (relative), or anywhere else by its full path, such as a game its installer put on another drive. */
  executable?: string;
  runner?: { kind: "direct" } | { kind: "wine" } | { kind: "proton"; path: string };
  /** What Settings runs every Windows program with on Linux, where the app has no runner of its own (never saved with an app). */
  windowsRunner?: WindowsRunner;
  /** The Wine prefix (a Proton's compatdata folder) to run it in on Linux, in place of the one Quiver keeps: relative when it's in the app's folder. */
  prefix?: string;
  /** As Steam takes them: `NAME=value` first sets the environment, `%command%` is where the game goes, otherwise arguments. */
  command?: string;
  /** The programs Play starts, relative to the app's folder: with more than one, Play asks which. The launcher itself reads only `executable`. */
  programs?: string[];
  /** The player's copies of the game that it's told about as an argument or environment variable (own-copy.ts); never saved. */
  copies?: LaunchCopy[];
  /** The port's own setup file as the catalog has it (port-setup.ts), for what it starts its program with; never saved. */
  setupFile?: string;
};
/** One of the player's copies, and how the game is told where it is: after `flag`, on its own (`positional`), or in `env`. */
export type LaunchCopy = { flag?: string; positional?: boolean; env?: string; portInput?: string; path: string };
/** The port's own setup step (port_prepare.rs), when Play runs it first: what it makes, as the port says. */
export type PrepareAsk = { label: string | null };
/** A file the port's own setup step needs that the player hasn't given (port_prepare.rs). */
export type MissingInput = {
  id: string;
  label: string;
  help: string | null;
  folder: boolean;
  orFolder: boolean;
  asGiven: boolean;
  extensions: string[];
};
/** A file the setup step says is wrong, why (in the port's words, or empty), and what to ask for again. */
export type WrongInput = { id: string; reason: string; input: MissingInput };
/** How far the setup step has got: 0 to 1 when it said, and what it's doing. */
export type PrepareProgress = { id: string; fraction: number | null; text: string };
/** Why the setup step didn't finish. */
export type PrepareFailed = {
  code: number | null;
  /** The last lines it printed. */
  lines: string[];
  /** It printed nothing for an hour. */
  stuck: boolean;
  /** The player stopped it. */
  stopped: boolean;
  hint: string | null;
  /** It never started: why. */
  problem: string | null;
  /** The file it says is wrong, when it's one the player chooses. */
  wrong?: WrongInput | null;
};
/** What checking the player's copy found (own_copy.rs). */
export type CheckedCopy = {
  ok: boolean;
  /** It matched a dump the catalog lists, not just its kind of file. */
  verified: boolean;
  dump?: string | null;
  problem?: string | null;
  size: number;
  sha1?: string | null;
};
/** A file or folder of the player's as a setup they share names it (own_copy.rs): never what's in it. */
export type SharedCopy = {
  name: string;
  folder: boolean;
  size: number;
  sha1?: string | null;
  /** Where it is in the app's folder, with / between, when it's in there. */
  inside?: string | null;
  /** For a folder: a few of the names in it. */
  contains: string[];
};
/** How far checking or putting a copy in place has got. */
export type CopyProgress = { id: string; step: "check" | "place"; done: number; total: number };
export type Proton = { name: string; path: string };
/** An installed app to move: its folder in the apps folder, or one kept elsewhere (`dir`), as Quiver Launcher 3's are. */
/** `group`: the console folder it's in inside its apps folder ("N64"), which it keeps in the new one. */
export type MovingApp = { id: string; folder: string; dir?: string; group?: string };
/** How far a move has got: `done` of `total` apps, and `copied` of `size` bytes of `folder` while it copies to another drive. */
export type AppsMoving = { done: number; total: number; folder: string; copied: number; size: number };
/** What runs Windows programs on Linux, chosen in Settings for every app: unset, Automatic. */
export type WindowsRunner = { kind: "wine" } | { kind: "proton"; path: string };

/** An installed app, for a desktop or Steam shortcut. */
export type ShortcutRequest = {
  /** The app, which the shortcut names to Quiver. */
  id: string;
  name: string;
  folder: string;
  dir?: string;
  preferred: string[];
  wine: boolean;
  /** A program the player picked, started exactly. */
  program?: string;
  launch?: LaunchOptions;
  art: { icon?: string; header?: string; capsule?: string; hero?: string; logo?: string };
};

export type ModFile = { id: string; name: string; url: string; size: number; description: string };
export type ModPackage = {
  /** `thunderstore:Owner-Name` or `gamebanana:123`. */
  key: string;
  provider: "thunderstore" | "gamebanana";
  name: string;
  author: string;
  description: string;
  version: string;
  updated: number;
  downloads: number;
  rating: number;
  icon: string | null;
  url: string;
  nsfw: boolean;
  dependencies: string[];
  files: ModFile[];
};
export type InstalledMod = { key: string; name: string; version: string; files: string[]; file: string };
/** A newer Quiver Launcher (`check_update`). */
export type LauncherUpdate = {
  version: string;
  notes: string;
  url: string;
  preview: boolean;
  /** Why it can't install itself here: the player gets the release page instead. */
  manual?: string | null;
};
/** A saved file the launcher won't start over (see `state_problems`). */
export type StateProblem = { name: StateFile; problem: "damaged" | "missing" };
/** A snapshot of the library, with when it was taken and how many apps it has. */
export type Snapshot = { id: string; at: number; apps: number };
/** What the controller used last calls its buttons (gamepad.rs): its kind, and its face buttons' labels by place. */
export type PadLabels = {
  kind: "xbox" | "playstation" | "nintendo" | "steam" | "other";
  south: string;
  east: string;
  west: string;
  north: string;
  /** Its presses come as Steam's desktop layout's keys (a Steam Deck's own controls in its desktop): A Enter, B Escape, Y Space, X Steam's keyboard. */
  desktop?: boolean;
};

/** An app, as the Rust side needs it named for its saves. */
export type SavesOf = {
  id: string;
  folder: string;
  dir?: string;
  wine: boolean;
  /** The prefix the player chose for it in Launch options. */
  prefix?: string;
  /** The catalog's places for its saves. */
  locations: { root: string; path: string; os?: string[] }[];
  version?: string;
  /** What it's called, to find folders named like it. */
  names: string[];
};
export type SaveBackup = {
  /** Its file's name, which names it to restore and remove. */
  name: string;
  at: number;
  size: number;
  files: number;
  version?: string | null;
  /** "played", "manual", "update", "uninstall" or "restore". */
  reason: string;
  device: string;
  /** The system its saves are for: "windows" for a Windows app run through Wine. */
  os: string;
  /** The checksum of the save files in it, which is how two copies are told apart. */
  hash: string;
};
/** An app's saves as cloud saves compares them (cloud-saves.ts). */
export type SavesCloud = {
  /** The checksum of the saves as they are now; none when there are none here. */
  hash?: string | null;
  /** Their checksum when they last matched the account's newest copy. */
  synced?: string | null;
  /** The player switched cloud saves off for this app. */
  off: boolean;
  os: "windows" | "linux" | "macos" | "android";
  /** The player said this app's saves load on any system. */
  anywhere?: boolean;
};
/** An app's saves beside its backups in the sync folder (sync-folder.ts). */
export type SavesFolder = {
  /** The checksum of the saves as they are now; none when there are none here. */
  hash?: string | null;
  /** Their checksum when they last matched the folder's newest backup. */
  synced?: string | null;
  os: "windows" | "linux" | "macos";
  /** False when the folder can't be found now: a drive that isn't plugged in. */
  there: boolean;
  /** The folder's backups of the app, newest first. The first arrived whole. */
  copies: SaveBackup[];
  /** The player said this app's saves load on any system. */
  anywhere?: boolean;
};
/** What the sync folder holds for one app. `label`: what its folder there is called. */
export type SyncFolderApp = { id: string; label: string; copies: number; size: number; newest: SaveBackup };
/** A place an app's saves are in: as a backup names it, and the folder that is on this computer. */
export type SavePlace = { template: string; path: string; exists: boolean };
export type SavesInfo = {
  places: SavePlace[];
  /** Who said where they are. */
  from: "you" | "catalog" | "found" | "none";
  backups: SaveBackup[];
  /** The player switched cloud saves off for this app. */
  cloudOff?: boolean;
  /** The player said this app's saves load on any system, where the catalog doesn't say so. */
  anywhere?: boolean;
  /** Signs that the places hold more than saves, for the tab to ask about (saves.rs `looks`). */
  look?: SavesLook | null;
  /** Android only: what stands between Quiver and the app's saves, which Android keeps from other apps. */
  device?: {
    /** A place is in the device's shared storage, and Quiver may not read it yet (all files access). */
    needsFiles: boolean;
    /** A place is in the folder the app offers Android's file picker, and none is picked (or Android took it back). */
    needsPick: boolean;
    /** The picked folder's name. */
    picked?: string | null;
  };
};
/** Signs that a backup holds more than saves, and what filled it most. */
export type SavesLook = { reasons: ("big" | "many" | "media" | "tooBig")[]; bytes: number; files: number; kinds: { ext: string; share: number }[] };
/** What to tell the catalog about how an app's backups look; `key` marks it sent. */
export type SavesWarning = SavesLook & { os: "windows" | "linux" | "macos"; source: "catalog" | "found" | "player"; fine: boolean; key: string };

export const native = {
  /** Whether holding these buttons together closes the game being played (unset: Start + Select). */
  closeCombo: (on: boolean, buttons?: string[]) => invoke<void>("close_combo", { on, buttons: buttons ?? null }),
  config: () => invoke<Config>("config"),
  /** The processor, graphics card and memory, for feedback (specs.rs); what can't be read is null. Missing from an older build, which rejects. */
  pcSpecs: () => invoke<PcSpecs>("pc_specs"),
  readState: <T>(name: StateFile) => invoke<T | null>("read_state", { name }),
  writeState: (name: StateFile, value: unknown) => invoke<void>("write_state", { name, value }),
  stateProblems: () => invoke<StateProblem[]>("state_problems"),
  listSnapshots: () => invoke<Snapshot[]>("list_snapshots"),
  restoreSnapshot: (id: string) => invoke<void>("restore_snapshot", { id }),
  startEmptyLibrary: () => invoke<void>("start_empty_library"),
  /** Fails with "cancelled" when the player stops it, "missing" when its file is gone (a 404), or "mismatch" when the download isn't the file its checksum names. */
  install: (request: InstallRequest) => invoke<Installed>("install", { request }),
  /** Downloads a release file into the download cache only (cache.ts). Fails with "cancelled", "missing" or "mismatch" as an install does. */
  cacheFetch: (request: InstallRequest) => invoke<void>("cache_fetch", { request }),
  cacheFetchCancel: () => invoke<void>("cache_fetch_cancel"),
  onCacheProgress: (handler: (p: { id: string; received: number; total?: number | null }) => void) =>
    listen<{ id: string; received: number; total?: number | null }>("cache-progress", (e) => handler(e.payload)),
  /** What's in the cache. `names`, apps' ids to their slugs, names the folders of files an older build kept by hash, which move to them. */
  cacheStatus: (dir: string, names?: Record<string, string>) => invoke<CacheStatus>("cache_status", { dir, names: names ?? null }),
  cacheHas: (dir: string, checksums: string[]) => invoke<boolean[]>("cache_has", { dir, checksums }),
  /** Clears what a launcher closed mid-download left in the cache (`.incoming`, half-written files); nothing while a fetch is under way. How many files went. */
  cacheClean: (dir: string) => invoke<number>("cache_clean", { dir }),
  /** Rotates the cache down to `limit` bytes (null: no limit), never the files of `protect`. */
  cacheTrim: (dir: string, limit: number | null, protect: string[]) => invoke<void>("cache_trim", { dir, limit, protect }),
  /** Removes these files (by hash), or every one Quiver kept there. */
  cacheRemove: (dir: string, hashes?: string[]) => invoke<void>("cache_remove", { dir, hashes: hashes ?? null }),
  /** Shows the cache folder settings.json names, else the default one. */
  cacheOpen: () => invoke<void>("cache_open"),
  /** Keeps an app's README and the pictures it shows (their resolved addresses), unless it's kept as it is already. Whether it kept it. */
  cacheReadmeSave: (dir: string, app: string, slug: string, readme: Readme, images: string[]) =>
    invoke<boolean>("cache_readme_save", { dir, app, slug, readme: { markdown: readme.markdown, rawBase: readme.rawBase, htmlBase: readme.htmlBase, fetchedAt: readme.fetchedAt }, images }),
  /** The README the cache keeps of an app, its pictures as data: addresses; null when there's none. */
  cacheReadmeRead: (dir: string, app: string, slug: string) => invoke<(Readme & { keptAt: number; images: Record<string, string> }) | null>("cache_readme_read", { dir, app, slug }),
  /** Shows an app's folder in the cache; fails while none of its files are kept. */
  cacheOpenApp: (app: string) => invoke<void>("cache_open_app", { app }),
  /** Starts an app; `id` names it in `onAppClosed` once it closes. `presence` is what Discord shows the player playing while it runs. */
  launch: (id: string | undefined, folder: string, dir: string | undefined, preferred: string[], wine: boolean, program?: string, launch?: LaunchOptions, presence?: DiscordGame) =>
    invoke<void>("launch", { id, folder, dir, preferred, wine, program, launch, presence }),
  portPrepareMissing: (folder: string, dir: string | undefined, launch: LaunchOptions) => invoke<MissingInput[]>("port_prepare_missing", { folder, dir, launch }),
  /** The port's own setup step, when Play should run it before the game (port_prepare.rs). */
  portPrepareNeeded: (folder: string, dir: string | undefined, launch: LaunchOptions) => invoke<PrepareAsk | null>("port_prepare_needed", { folder, dir, launch }),
  /** Runs it, as Play would run the game; fails with a PrepareFailed. */
  portPrepare: (id: string, folder: string, dir: string | undefined, preferred: string[], wine: boolean, launch: LaunchOptions) =>
    invoke<void>("port_prepare", { id, folder, dir, preferred, wine, launch }),
  portPrepareStop: (id: string) => invoke<void>("port_prepare_stop", { id }),
  onPortPrepareProgress: (handler: (p: PrepareProgress) => void) => listen<PrepareProgress>("port-prepare-progress", (e) => handler(e.payload)),
  /** Opens all the setup step printed on its last run. */
  openSetupLog: (id: string) => invoke<void>("open_setup_log", { id }),
  /** Discord's Rich Presence on or off (discord.rs), with its words in the player's language. */
  setDiscordPresence: (enabled: boolean, texts: { idle: string; button: string }) => invoke<void>("set_discord_presence", { enabled, texts }),
  /** An app started with an id has closed, after running this long; one a shortcut started says how it ended. */
  onAppClosed: (handler: (p: Closed) => void) => listen<Closed>("app-closed", (e) => handler(e.payload)),
  /**
   * Android: asks for the app the last run of Quiver started, when Android closed that run before the player came
   * back. It comes as `onAppClosed`, once. Nothing comes elsewhere.
   */
  playedWhileClosed: () => invoke<void>("played_while_closed"),
  /** An app the launcher started closed with an error right after starting, or crashed (game_log.rs). */
  onAppFailed: (handler: (p: GameFailure) => void) => listen<GameFailure>("app-failed", (e) => handler(e.payload)),
  /** The end of what an app (by its id) last wrote as it ran, for a report of it; empty when it wrote nothing. */
  gameLog: (app: string) => invoke<string>("game_log", { app }),
  /** The links to Quiver's pages that came since the page last asked (links.rs), oldest first. */
  takeLinks: () => invoke<LinkTarget[]>("take_links"),
  /** A link to one of Quiver's pages came, for `takeLinks`. */
  onLinks: (handler: () => void) => listen("open-links", () => handler()),
  /** The shortcuts waiting for this Quiver to start their app: for a page that's only now ready. */
  shortcutRequests: () => invoke<ShortcutPlay[]>("shortcut_requests"),
  /** A shortcut asks this Quiver to start an app. */
  onShortcutPlay: (handler: (p: ShortcutPlay) => void) => listen<ShortcutPlay>("shortcut-play", (e) => handler(e.payload)),
  /** Hands a shortcut the app's command, as `launch` would start it, for the shortcut to start. */
  shortcutStart: (
    request: number,
    id: string,
    folder: string,
    dir: string | undefined,
    preferred: string[],
    wine: boolean,
    program?: string,
    launch?: LaunchOptions,
    presence?: DiscordGame,
  ) => invoke<void>("shortcut_start", { request, id, folder, dir, preferred, wine, program, launch, presence }),
  /** Tells a shortcut its app won't start: the player said no, or the window says why. */
  shortcutRefuse: (request: number, why: string) => invoke<void>("shortcut_refuse", { request, why }),
  /** The saves of a game a shortcut started are sent: a Quiver it started can quit. */
  shortcutDone: () => invoke<void>("shortcut_done"),
  /** Shows the window of a Quiver a shortcut started, for a question, or hides it again. */
  shortcutWindow: (show: boolean) => invoke<void>("shortcut_window", { show }),
  /** Where an app's saves are and its backups (saves.rs). */
  savesInfo: (of: SavesOf) => invoke<SavesInfo | null>("saves_info", { of }),
  /** Backs up an app's saves if they changed; null when there was nothing new. Fails while the app runs. */
  savesBackup: (of: SavesOf, reason: "manual" | "update" | "uninstall") => invoke<SaveBackup | null>("saves_backup", { of, reason }),
  /** Puts a backup back, after backing up what's there; resolves to how many files. */
  /**
   * The folders restoring a backup would write to that this computer doesn't keep the app's saves in yet, for the
   * player to agree to. None for a backup of the places known here. Fails when a place is nowhere an app saves.
   */
  savesRestorePlan: (of: SavesOf, name: string) => invoke<SavePlace[]>("saves_restore_plan", { of, name }),
  /** `confirmed`: the places of `savesRestorePlan` the player agreed to. Without them a backup naming one isn't restored. */
  savesRestore: (of: SavesOf, name: string, confirmed: string[] = []) => invoke<number>("saves_restore", { of, name, confirmed }),
  savesRemove: (id: string, name: string) => invoke<void>("saves_remove", { id, name }),
  /** The folder the player says an app saves in, or none to go back to Quiver's choice. */
  savesChoose: (of: SavesOf, path?: string) => invoke<SavesInfo | null>("saves_choose", { of, path }),
  /** Android: asks the player to let Quiver read the device's shared storage. Resolves once they're back. */
  savesFilesAsk: (of: SavesOf) => invoke<SavesInfo | null>("saves_files_ask", { of }),
  /** Android: the player picks the app's save folder in Android's file picker. Rejects with "cancelled" when they back out. */
  savesPick: (of: SavesOf) => invoke<SavesInfo | null>("saves_pick", { of }),
  savesOpen: (of: SavesOf, template: string) => invoke<void>("saves_open", { of, template }),
  /** Before an app starts: notes what's in its likely save places, so `savesPlayed` can tell where it saved. */
  savesWatch: (of: SavesOf) => invoke<void>("saves_watch", { of }),
  /** After an app closed: remembers where it saved and backs its saves up if they changed. */
  savesPlayed: (of: SavesOf) => invoke<SaveBackup | null>("saves_played", { of }),
  /** The folders the launcher saw an app save in that the catalog hasn't been told about, and the system they're for. */
  savesToReport: (of: SavesOf) => invoke<{ os: "windows" | "linux" | "macos"; places: string[] }>("saves_to_report", { of }),
  /** The saves as they are now and when they last matched the account, for cloud saves. */
  savesCloud: (of: SavesOf) => invoke<SavesCloud>("saves_cloud", { of }),
  /** Remembers that saves with this checksum match the account's newest copy. */
  savesSynced: (of: SavesOf, hash: string | null) => invoke<void>("saves_synced", { of, hash }),
  savesCloudOff: (of: SavesOf, off: boolean) => invoke<void>("saves_cloud_off", { of, off }),
  /** Says whether one app's saves load on any system, for when the catalog doesn't say. */
  savesAnywhere: (of: SavesOf, anywhere: boolean) => invoke<void>("saves_anywhere", { of, anywhere }),
  /** Sends one backup to the link the site signed for it. */
  savesUpload: (id: string, name: string, url: string, headers: Record<string, string>) => invoke<void>("saves_upload", { id, name, url, headers }),
  /** Downloads a copy from the account and takes it in among the app's backups, where `savesRestore` can put it back. */
  savesDownload: (of: SavesOf, url: string, size: number, hash: string) => invoke<SaveBackup>("saves_download", { of, url, size, hash }),
  /**
   * The sync folder (sync_folder.rs): a folder of the player's own that backups are also kept in. The folder to use
   * for the one they picked: that one, or a "Quiver Saves" folder inside it.
   */
  savesFolderChoose: (path: string) => invoke<string>("saves_folder_choose", { path }),
  /** Every app with backups in the sync folder, the one backed up last first. */
  savesFolderSummary: (folder: string) => invoke<{ there: boolean; apps: SyncFolderApp[] }>("saves_folder_summary", { folder }),
  savesFolderOpen: (folder: string) => invoke<void>("saves_folder_open", { folder }),
  /** An app's saves as they are now, and the folder's backups of them. */
  savesFolderState: (of: SavesOf, folder: string) => invoke<SavesFolder>("saves_folder_state", { of, folder }),
  /** Remembers that saves with this checksum match the folder's newest backup. */
  savesFolderSynced: (of: SavesOf, folder: string, hash: string | null) => invoke<void>("saves_folder_synced", { of, folder, hash }),
  /** Keeps one of the app's backups in the folder too, as its newest. */
  savesFolderPut: (of: SavesOf, folder: string, name: string) => invoke<SaveBackup>("saves_folder_put", { of, folder, name }),
  /** Takes one of the folder's backups in among the app's own, where `savesRestore` can put it back. */
  savesFolderTake: (of: SavesOf, folder: string, name: string) => invoke<SaveBackup>("saves_folder_take", { of, folder, name }),
  /** Those places were sent to the catalog: they aren't offered by `savesToReport` again. */
  savesReported: (of: SavesOf, places: string[]) => invoke<void>("saves_reported", { of, places }),
  /** The player said the places Quiver backs up hold their saves: the tab stops asking while they stay the places. */
  savesFine: (of: SavesOf) => invoke<SavesInfo | null>("saves_fine", { of }),
  /** How an app's backups look, when the catalog hasn't been told yet; null with nothing to tell. */
  savesWarning: (of: SavesOf) => invoke<SavesWarning | null>("saves_warning", { of }),
  /** That report was sent (or refused): `savesWarning` doesn't offer it again. */
  savesWarned: (of: SavesOf, key: string) => invoke<void>("saves_warned", { of, key }),
  /** Stops an app's install while it downloads; the install then fails with "cancelled". */
  cancelInstall: (id: string) => invoke<void>("cancel_install", { id }),
  /** Fails with "cancelled" when the player says no to Windows uninstalling it. */
  uninstall: (folder: string, dir?: string) => invoke<void>("uninstall", { folder, dir }),
  secretGet: (key: string) => invoke<string | null>("secret_get", { key }),
  secretSet: (key: string, value: string | null) => invoke<void>("secret_set", { key, value }),
  /** GitLab's request limit, read by the Rust side: the page can't see GitLab's rate-limit headers. */
  gitlabLimit: (url: string, token: string | null) => invoke<GitlabLimit>("gitlab_limit", { url, token }),
  /** A repository host's API answer, fetched by Rust for a host that doesn't send CORS headers. */
  providerHttp: (url: string, headers: Record<string, string>) => invoke<ProviderHttpResponse>("provider_http", { request: { url, headers } }),
  /** Opens a sign-in page in the browser; resolves once it returns to the launcher. */
  browserSignIn: (url: string) => invoke<{ code: string } | { error: string }>("browser_sign_in", { url }),
  /** Stops waiting for the sign-in: browserSignIn then resolves to the error "cancelled". Starting another does this too. */
  browserSignInCancel: () => invoke<void>("browser_sign_in_cancel"),
  /** Full screen, or back; `systemTitleBar` is the setting, which full screen on Windows needs to know. */
  setFullscreen: (on: boolean, systemTitleBar: boolean) => invoke<void>("set_fullscreen", { on, titleBar: systemTitleBar }),
  /** The system's title bar back on, or off for the launcher's own buttons (a Mac always keeps its own). */
  setSystemTitleBar: (on: boolean) => invoke<void>("set_system_title_bar", { on }),
  /** Close to tray on or off, and the tray menu's words in the player's language (tray.rs; Windows only). */
  setTray: (closeToTray: boolean, open: string, quit: string) => invoke<void>("set_tray", { closeToTray, open, quit }),
  /** Whether Windows starts this copy of the launcher, in the tray, as the player signs in. */
  startWithWindows: () => invoke<boolean>("start_with_windows"),
  setStartWithWindows: (on: boolean) => invoke<void>("set_start_with_windows", { on }),
  /** The window's own buttons, for the top bar when the system's title bar is off. */
  minimize: () => getCurrentWindow().minimize(),
  toggleMaximize: () => getCurrentWindow().toggleMaximize(),
  closeWindow: () => getCurrentWindow().close(),
  /** The screen the window is on, in its own pixels, and the system's scale for it; null when it can't say. WebView2's `window.screen` is the window's size instead. */
  screen: () =>
    currentMonitor()
      .then((m) => (m ? { width: m.size.width, height: m.size.height, scale: m.scaleFactor } : null)),
  startDragging: () => getCurrentWindow().startDragging(),
  /** The window's place and size in the screen's pixels, and the smallest it can be. */
  windowRect: () => invoke<WindowRect>("window_rect"),
  setWindowRect: (r: Rect) => invoke<void>("set_window_rect", { ...r }),
  setWindowPosition: (x: number, y: number) => invoke<void>("set_window_position", { x, y }),
  /** Whether the window fills the screen: maximized, or full screen. */
  windowState: async () => {
    const window = getCurrentWindow();
    const [maximized, fullscreen] = await Promise.all([window.isMaximized(), window.isFullscreen()]);
    return { maximized, fullscreen };
  },
  onWindowResized: (handler: () => void) => getCurrentWindow().onResized(handler),
  /** The window's title bar and colour scheme; null follows the system. */
  setTheme: (theme: "light" | "dark" | null) => invoke<void>("set_theme", { theme }),
  logError: (message: string) => invoke<void>("log_error", { message }),
  findV3Library: () => invoke<V3Library | null>("find_v3_library"),
  /** Every Quiver Launcher 3 apps folder on this computer: an app in one is in an apps folder, whichever library came over. */
  v3AppsFolders: () => invoke<string[]>("v3_apps_folders"),
  /** The Quiver Launcher 3 library in a folder, or the folder around it; with `apps`, its installs in those Apps folders too. */
  findV3LibraryIn: (path: string, apps?: string[]) => invoke<V3Library | null>("find_v3_library_in", { path, apps }),
  /** The install in a folder the player says holds an app: null when it doesn't. */
  findExistingInstall: (path: string) => invoke<{ version: string; program?: string | null } | null>("find_existing_install", { path }),
  /** Asks for a sound file to play behind the launcher (music.ts), opening in `dir` when given; null when the player cancels. */
  pickMusic: (title: string, dir?: string) => invoke<string | null>("pick_music", { title, dir }),
  /** The music file's bytes, to play. */
  readMusic: (path: string) => invoke<ArrayBuffer>("read_music", { path }),
  /** Asks for a picture to show behind the library's grid (library-background.tsx), opening in `dir` when given; null when the player cancels. */
  pickBackground: (title: string, dir?: string) => invoke<string | null>("pick_background", { title, dir }),
  /** The background picture's bytes, to show. */
  readBackground: (path: string) => invoke<ArrayBuffer>("read_background", { path }),
  /** Asks for a picture and keeps a copy sized for `slot`; the copy's name (custom-art.tsx), null if they cancel. */
  pickArtwork: (title: string, slot: string) => invoke<string | null>("pick_artwork", { title, slot }),
  /** Keeps a copy of a picture on this computer for `slot`, as picking one does: one an app had in Quiver Launcher 3. */
  importArtwork: (path: string, slot: string) => invoke<string>("import_artwork", { path, slot }),
  /** Deletes the kept pictures other than these. */
  keepArtwork: (files: string[]) => invoke<void>("keep_artwork", { files }),
  /** Asks for a folder on this computer, opening in `dir` when given; null when the player cancels. */
  pickFolder: (title: string, dir?: string) => invoke<string | null>("pick_folder", { title, dir }),
  /** In Steam's Game Mode, the pickers ask the page's own browser (file-picker.tsx) instead of the system's dialog. */
  onPick: (handler: (ask: PickAsk) => void) => listen<PickAsk>("pick", (e) => handler(e.payload)),
  /** The page's browser's answer to a pick: the path chosen, or null for Cancel. */
  picked: (id: number, path: string | null) => invoke<void>("picked", { id, path }),
  /** What's in a folder, for the page's browser: `path`, or the home folder. */
  browse: (path: string | null) => invoke<Listing>("browse", { path }),
  /** Resolves to what to tell the player. */
  createShortcut: (request: ShortcutRequest) => invoke<string>("create_shortcut", { request }),
  /** `bypass` names the game itself in the shortcut instead of starting it through Quiver (no cloud saves). */
  addToSteam: (request: ShortcutRequest, bypass = false) => invoke<string>("add_to_steam", { request, bypass }),
  addSelectedToSteam: (requests: ShortcutRequest[], bypass = false) => invoke<string>("add_selected_to_steam", { requests, bypass }),
  /** How far Add selected to Steam has got: games ready of the selection's. */
  onSteamProgress: (handler: (p: { done: number; total: number }) => void) => listen<{ done: number; total: number }>("steam-progress", (e) => handler(e.payload)),
  /** Quiver Launcher itself as a non-Steam game, with its own artwork; says what happened. */
  addQuiverToSteam: () => invoke<string>("add_quiver_to_steam"),
  openUrl: (url: string) => invoke<void>("open_url", { url }),
  /** Android: puts the launcher behind the other apps, as Home does. */
  toBackground: () => invoke<void>("to_background"),
  checkUpdate: (preview: boolean) => invoke<LauncherUpdate | null>("check_update", { preview }),
  /** Installs the update and restarts on it; this copy closes. */
  installUpdate: (version: string) => invoke<void>("install_update", { version }),
  onUpdateProgress: (handler: (p: { done: number; total?: number | null }) => void) =>
    listen<{ done: number; total?: number | null }>("update-progress", (e) => handler(e.payload)),
  /** Opens an installed app's folder in the file manager. */
  openFolder: (id: string) => invoke<void>("open_folder", { id }),
  /** Makes a folder in the apps folder (or finds it), opens it, and resolves to its name. */
  createAppFolder: (name: string) => invoke<string>("create_app_folder", { name }),
  /** Renames an installed app's folder in the apps folder (and its Proton prefix); fails while the launcher has it running. */
  /** `dir`: the folder's own path, for one not at the top of the apps folder (in its console's folder). */
  renameAppFolder: (id: string, from: string, to: string, dir?: string) => invoke<void>("rename_app_folder", { id, from, to, dir: dir ?? null }),
  /** Those of `names` that are files in an installed app's folder. */
  appFiles: (folder: string, dir: string | undefined, names: string[]) => invoke<string[]>("app_files", { folder, dir, names }),
  /** Adds empty files to an installed app's folder and takes others away; returns those that stayed because they weren't empty. */
  setAppFiles: (id: string, folder: string, dir: string | undefined, add: string[], remove: string[]) => invoke<string[]>("set_app_files", { id, folder, dir, add, remove }),
  /** Why these installed apps can't move to `to`, or null. */
  appsFolderRefusal: (to: string, apps: MovingApp[]) => invoke<string | null>("apps_folder_refusal", { to, apps }),
  /**
   * Moves the installed apps to `to`, which becomes the apps folder: those in it, and those kept elsewhere (with a
   * `dir`), as Quiver Launcher 3's are. `inside`: the apps now there under their own folder's name; `left`: old copies
   * that couldn't all be deleted.
   */
  moveAppsFolder: (to: string, apps: MovingApp[]) => invoke<{ appsDir: string; inside: string[]; left: string[]; failed: { folder: string; why: string }[] }>("move_apps_folder", { to, apps }),
  /** Opens an apps folder (the default, or one an installed app is kept in) in the file manager. */
  openAppsFolder: (path: string) => invoke<void>("open_apps_folder", { path }),
  /** Whether each apps folder is there (a drive not plugged in isn't), and the bytes free on its drive. */
  appsFolderStates: (paths: string[]) => invoke<{ exists: boolean; free?: number | null }[]>("apps_folder_states", { paths }),
  /** Removes a console folder its apps all moved out of, once nothing's left in it, and "Ports" around it if that's empty too. */
  removeEmptyConsoleFolder: (path: string) => invoke<void>("remove_empty_console_folder", { path }),
  /** Removes the default apps folder's system folders with nothing in them (Ports\\N64 after its apps went elsewhere). */
  removeEmptySystemFolders: () => invoke<void>("remove_empty_system_folders"),
  /**
   * Moves one app's folder into `to`, beside what's there: `dir`, its folder there; `left`, its old copy if that
   * couldn't all be deleted.
   */
  /** `record`: how the app is recorded once there (in an apps folder, in a console folder), for a move the launcher closes during. */
  moveApp: (id: string, folder: string, dir: string | undefined, to: string, record: { inApps: boolean; group?: string }) =>
    invoke<{ dir: string; left?: string | null }>("move_app", { id, folder, dir, to, inApps: record.inApps, group: record.group ?? null }),
  /** An old copy a move couldn't delete once the app was recorded in its new place. */
  onMoveLeft: (handler: (path: string) => void) => listen<string>("app-move-left", (e) => handler(e.payload)),
  /** How far an app's move has got, in bytes copied (when it's copied to another drive). */
  onAppMoving: (handler: (m: { id: string; copied: number; size: number }) => void) => listen<{ id: string; copied: number; size: number }>("app-moving", (e) => handler(e.payload)),
  onAppsMoving: (handler: (m: AppsMoving) => void) => listen<AppsMoving>("apps-moving", (e) => handler(e.payload)),
  /** An app is in its new folder (`dir`), mid-move. */
  onAppMoved: (handler: (m: { id: string; dir: string }) => void) => listen<{ id: string; dir: string }>("app-moved", (e) => handler(e.payload)),
  /** Asks for a program on this computer, looking in `dir` first; null when the player cancels. */
  pickProgram: (dir?: string) => invoke<string | null>("pick_program", { dir }),
  modPackages: (source: ModSource) => invoke<ModPackage[]>("mod_packages", { source }),
  modFiles: (pkg: ModPackage) => invoke<ModFile[]>("mod_files", { package: pkg }),
  installedMods: (folder: string, dir?: string) => invoke<InstalledMod[]>("installed_mods", { folder, dir }),
  installMod: (folder: string, dir: string | undefined, config: ModSettings, pkg: ModPackage, file: ModFile) =>
    invoke<InstalledMod>("install_mod", { folder, dir, config, package: pkg, file }),
  uninstallMod: (folder: string, dir: string | undefined, config: ModSettings, key: string) => invoke<void>("uninstall_mod", { folder, dir, config, key }),
  /** Writes the release the player says an app's folder holds into its version file, as installing it does. */
  markVersion: (folder: string, dir: string | undefined, version: string) => invoke<void>("mark_version", { folder, dir, version }),
  /** True when Steam was asked: the launcher runs under Steam or Gamescope. */
  steamKeyboard: (open: boolean) => invoke<boolean>("steam_keyboard", { open }),
  /** Asks which program starts an installed app; relative to its folder, unless it's a program the player added. */
  pickExecutable: (folder: string, dir?: string, program?: string) => invoke<string | null>("pick_executable", { folder, dir, program }),
  /** The programs in an installed app's folder, relative to it. */
  listPrograms: (folder: string, dir?: string) => invoke<string[]>("list_programs", { folder, dir }),
  /** The executable Play starts when the player hasn't chosen one (relative to the app's folder when it's inside); null when Quiver doesn't pick a file. */
  foundProgram: (folder: string, dir: string | undefined, preferred: string[], wine: boolean) => invoke<string | null>("found_program", { folder, dir, preferred, wine }),
  /** Whether Android no longer has an app Quiver installed from an APK; always false elsewhere. */
  androidAppGone: (folder: string, dir?: string) => invoke<boolean>("android_app_gone", { folder, dir }),
  /** The kinds of file in an installed app's folder (extensions, not names), for an error report. */
  fileKinds: (folder: string, dir?: string) => invoke<string[]>("file_kinds", { folder, dir }),
  /** The programs in an app's folder when it has none of `preferred`; null when it has one, or `preferred` is empty. */
  missedPrograms: (folder: string, dir: string | undefined, preferred: string[], wine: boolean) =>
    invoke<string[] | null>("missed_programs", { folder, dir, preferred, wine }),
  listProtons: () => invoke<Proton[]>("list_protons"),
  /** What Automatic runs Windows programs with on Linux, by name (a Proton, else Wine); null with neither. */
  automaticRunner: () => invoke<string | null>("automatic_runner"),
  /** Asks for a Proton folder the launcher didn't find. */
  pickProton: () => invoke<string | null>("pick_proton"),
  /** A prefix Quiver Launcher 3 kept in an app's folder: where it is, and whether it's Wine's own and not a Proton's. */
  oldPrefix: (folder: string, dir?: string) => invoke<[string, boolean] | null>("old_prefix", { folder, dir }),
  controllers: () => invoke<string[]>("controllers"),
  onControllers: (handler: (names: string[]) => void) => listen<string[]>("pads", (e) => handler(e.payload)),
  controllerLabels: () => invoke<PadLabels | null>("controller_labels"),
  onControllerLabels: (handler: (labels: PadLabels | null) => void) => listen<PadLabels | null>("pad-labels", (e) => handler(e.payload)),
  onPad: (handler: (p: { key: string; down: boolean }) => void) => listen<{ key: string; down: boolean }>("pad", (e) => handler(e.payload)),
  onProgress: (handler: (p: Progress) => void) => listen<Progress>("install-progress", (e) => handler(e.payload)),
  /** Copies that could be the player's, in the places players keep them (own_copy.rs). */
  /** `folders`: where the player keeps this game's console's copies, looked in first; what's found there is `mine`. */
  findCopies: (file: SetupFile, folders: string[] = []) => invoke<{ path: string; size: number; mine?: boolean }[]>("find_copies", { file, folders }),
  /** Asks for the player's copy: a file of the kinds it can be, or a folder. */
  pickCopy: (file: SetupFile, dir?: string) => invoke<string | null>("pick_copy", { file, dir }),
  /**
   * A copy picked packed in a .zip, .7z or .rar the app doesn't read, unpacked into the app's folder: the files in it
   * that could be the copy. Null when it isn't packed.
   */
  unpackCopy: (folder: string, dir: string | undefined, file: SetupFile, path: string) =>
    invoke<{ path: string; size: number }[] | null>("unpack_copy", { folder, dir, file, path }),
  /** Takes away what unpackCopy unpacked for a copy the player didn't go on with, unless `keep` (the copy the game has now) is in it. */
  dropUnpackedCopy: (folder: string, dir: string | undefined, file: SetupFile, keep?: string) =>
    invoke<void>("drop_unpacked_copy", { folder, dir, file, keep: keep || null }),
  checkCopy: (file: SetupFile, path: string) => invoke<CheckedCopy>("check_copy", { file, path }),
  /** Reads a file or folder for a setup the player shares: its progress comes as a copy's does, under the id "shared". */
  sharedCopy: (folder: string, dir: string | undefined, path: string) => invoke<SharedCopy>("shared_copy", { folder, dir, path }),
  /**
   * Puts a checked copy where the app reads it; where it went, or null when the app is told by flag or variable. One
   * unpacked from an archive that goes nowhere else is placed where it was unpacked.
   */
  placeCopy: (folder: string, dir: string | undefined, wine: boolean, file: SetupFile, path: string) =>
    invoke<string | null>("place_copy", { folder, dir, wine, file, path }),
  /** What's already where the app reads its copy, put there by the player before Quiver knew of it: its path, or null. */
  copyInPlace: (folder: string, dir: string | undefined, wine: boolean, file: SetupFile) => invoke<string | null>("copy_in_place", { folder, dir, wine, file }),
  copyPresent: (folder: string, dir: string | undefined, wine: boolean, file: SetupFile, path: string) =>
    invoke<boolean>("copy_present", { folder, dir, wine, file, path }),
  /** What a port's Settings tab shows, from its own setup file (port_config.rs); null when it has nothing to show. */
  portSettings: (folder: string, dir: string | undefined, wine: boolean, setupFile: string | undefined) =>
    invoke<PortSettings | null>("port_settings", { folder, dir, wine, setupFile }),
  /** Changes one of a port's settings; what the tab shows after. */
  setPortSetting: (folder: string, dir: string | undefined, wine: boolean, setupFile: string | undefined, id: string, pick: PortPick) =>
    invoke<PortSettings | null>("set_port_setting", { folder, dir, wine, setupFile, id, pick }),
  onCopyProgress: (handler: (p: CopyProgress) => void) => listen<CopyProgress>("copy-progress", (e) => handler(e.payload)),
};

/** A port setting's new value: a choice by its place in the list, or a slider's number. */
export type PortPick = { choice: number } | { value: number };

/** One row of a port's Settings tab (port_config.rs's Shown). */
export type PortSetting = {
  id: string;
  label: string;
  help: string | null;
  group: string | null;
  advanced: boolean;
  /** False while the setting only applies to another value of some other setting: shown greyed out. */
  enabled: boolean;
  /** The other setting and choice it's used with, as [label, choice], when the file says. */
  needs: [string, string] | null;
  /** Passed on the command line at Play, not written to a file. */
  commandLine: boolean;
  choices: string[] | null;
  chosen: number | null;
  /** What the file has, when it's none of the choices. */
  other: string | null;
  slider: { min: number; max: number; step: number; value: number | null; text: string | null } | null;
};

export type PortSettings = {
  settings: PortSetting[];
  /** Settings files that couldn't be read: their settings aren't shown. */
  unreadable: string[];
};
