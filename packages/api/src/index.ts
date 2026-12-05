/**
 * The quiverlauncher.com catalog API (https://api.quiverlauncher.com/api/v1),
 * typed after the site's public DTOs. Unknown fields are ignored.
 */
import { ApiError } from "./errors";
export type Os = "windows" | "linux" | "macos" | "android" | "ios" | "unknown";
export type Architecture = "x64" | "x86" | "arm64" | "arm" | "universal" | "unknown";
export type ProjectType = "port" | "tool" | "emulator" | "game";

/** How an app is installed: from the catalog entry, or a release's override. */
export type InstallSettings = {
  folderName: string;
  filesToAdd: string[];
  releaseAssetFilter?: string;
  preferredExecutables?: Partial<Record<"windows" | "linux" | "macos", string[]>>;
  /** Where its mods go, and the Thunderstore communities and GameBanana games they come from. */
  mods?: ModSettings;
  /** What the player brings of their own, such as their copy of the game, and how the app gets it. */
  setupFiles?: SetupFile[];
  /** Where the app keeps its saves, for the launcher's save backups. */
  saves?: SaveSettings;
};

/**
 * One place an app keeps saves: `path` under `root` (the app's folder, or one of the system's folders for apps' data).
 * Android has two roots of its own, always with `os: ["android"]`: "storage" is the device's shared storage, and
 * "picked" is the folder the app itself offers Android's file picker.
 */
export type SaveLocation = {
  root: "app" | "data" | "config" | "localData" | "documents" | "home" | "storage" | "picked";
  /** A folder, a file, or files matching one `*` in the last part ("saves/*.sav"). */
  path: string;
  /** The systems it applies to; Windows, Linux and macOS when missing. */
  os?: ("windows" | "linux" | "macos" | "android")[];
  /** "settings": the app's settings rather than progress. */
  kind?: "settings";
};
export type SaveSettings = {
  locations: SaveLocation[];
  /** Whether a save made on one system loads on another. Missing: nobody has checked. */
  crossPlatform?: boolean;
};

/** A dump an app takes of the player's copy, as No-Intro, Redump or the app's own list gives it. */
export type SetupDump = { algo: "sha1" | "sha256"; value: string; label?: string };
/**
 * Something the player provides for an app: their own copy of its game (a ROM, a disc image, or a folder of the
 * game's files). The launcher checks it and gets it to the app: puts it at `destination` (under `root`), passes its
 * path after `flag` or as an argument of its own (`positional`), or puts it in the environment variable `env`.
 */
export type SetupFile = {
  id: string;
  /** What to provide: "Super Mario 64 ROM". */
  label: string;
  /** Said when asking for it. */
  prompt?: string;
  /** Unset means it's needed to play. */
  required?: boolean;
  kind?: "file" | "folder";
  /** Relative, with / between folders. */
  destination?: string;
  /** What `destination` is in: the app's folder (unset), or the system's folders for apps' data, settings and local data. */
  root?: "app" | "data" | "config" | "localData";
  /** "--iso"; ending in "=" joins it to the path. */
  flag?: string;
  /**
   * Its path is an argument of its own, with no flag in front (`game.exe C:\roms\game.z64`), before any flags. A
   * `flag` wins. Launchers from before it ignore it: they don't ask for the copy, and start the game as they did.
   */
  positional?: boolean;
  env?: string;
  /**
   * The port's own name for it in its setup file (`{input:<name>}`): the launcher hands its path to the port's own
   * setup step and settings file. Sites from before it leave it out; launchers from before it don't ask for a copy
   * given only this way.
   */
  portInput?: string;
  /** For a folder: names it holds, to tell it's the right one. */
  contains?: string[];
  /** Without a dot. */
  extensions?: string[];
  /** Any one of them is a copy it takes. Empty: no dump is published, so any copy of the right kind is taken. */
  accepted: SetupDump[];
  /**
   * Known good dumps by CRC32 (and size), as a port's own setup file lists them. A match verifies the copy; no match
   * doesn't refuse it. Sites from before it leave it out.
   */
  crc32?: { value: string; size?: number; label?: string }[];
  /** A folder will do as well as a file. Set by the launcher, from a port's own setup file, as is `asGiven`. */
  orFolder?: boolean;
  /** Handed to the port as the player chose it: never unpacked, and only its kind checked. */
  asGiven?: boolean;
};

/** The setup file a port's repository keeps for other launchers (format 1 JSON), as the site last read it. */
export type PortSetupFile = { text: string; changedAt: number };

/** A site to get mods from: "thunderstore" or "gamebanana" (the site keeps any it was given; the launcher skips ones it has no provider for). */
export type ModSource = { provider: string; sourceUrl: string };
export type ModSettings = {
  /** Inside the app's folder. */
  path: string;
  /** "folderPerMod" puts each mod in a folder of its own; anything else, their files go straight in. */
  layout?: string;
  sources: ModSource[];
};

export type LibraryArt = { capsule?: string; header?: string; hero?: string; logo?: string };

export type Verified = {
  version: string;
  releasedAt: number;
  prerelease: boolean;
  /** Every file has a SHA-256 to check downloads against. */
  pinned: boolean;
  rolling?: boolean;
};

/** Which version of a game an app is based on. */
export type BasedOn = {
  /** Console id of the version, such as "ps1" (see facets). */
  console?: string;
  /** The edition, when it matters: "Director's Cut". */
  edition?: string;
};

export type Entry = {
  id: string;
  catalogId?: string;
  /**
   * When the app's catalog card last changed (ms). A page of the catalog can be up to half an hour old, so of two
   * copies of an app the one changed later is kept.
   */
  changedAt?: number;
  slug: string;
  name: string;
  description: string;
  projectName: string;
  games: { id: string; slug: string; title: string }[];
  /** Original consoles of the games it's based on, as console ids (see facets). */
  consoles?: string[];
  /** The version of its game it's based on: the PlayStation version, a Director's Cut. */
  basedOn?: BasedOn;
  libraryArt?: LibraryArt;
  /** Its square icon: its own, else its game's. */
  artwork?: string;
  /** `artwork` is its game's icon, as it has none of its own. */
  artworkFromGame?: boolean;
  tags: string[];
  launcher: InstallSettings;
  projectType: ProjectType;
  supportedOS: Os[];
  recommended: number;
  reviewCount: number;
  /** Reports of minor or major issues: everything between Runs great and Doesn't run. */
  reportIssues: number;
  /** How many of `reportIssues` were minor issues; the rest were major. Missing when none, and from older sites. */
  reportMinor?: number;
  reportBroken: number;
  addedAt: number;
  /** The newest release upstream, approved or not. */
  lastReleaseAt?: number;
  lastReleaseVersion?: string;
  aiLevel?: "none" | "assisted" | "generated";
  /** The newest approved main release; a pre-release only for a project that publishes nothing else. */
  verified?: Verified;
  /** The newest approved pre-release, when it's newer than `verified`: for players who chose pre-releases. */
  verifiedPrerelease?: Verified;
  developer?: { key: string; name: string };
};

/** An original game, which one or more apps play. */
export type Game = {
  id: string;
  slug: string;
  /** The name most players know it by. */
  title: string;
  /** Where the title is the name, such as "US". */
  titleRegion?: string;
  /** Other names it goes by, with their region if any: "King's Field II (Japan)". */
  alternateTitles?: string[];
  /** When it first came out. */
  year?: number;
  description: string;
  artwork?: string;
  libraryArt?: LibraryArt;
  /** Console ids (see facets). */
  originalSystems: string[];
};

/** A game whose title (or another of its names) matches a search, and how many apps play it. */
export type GameMatch = {
  slug: string;
  title: string;
  /** The other name the search matched, when its title didn't. */
  matched?: string;
  art?: string;
  apps: number;
};

/** A game's page: the game and every app that plays it, in no order. */
export type GameDetail = { game: Game; entries: Entry[] };

export type Asset = {
  id: string;
  url: string;
  filename: string;
  os: Os;
  architecture: Architecture;
  format: string;
  size?: number;
  /** `sha256:<hex>` */
  checksum?: string;
  /**
   * In place of `checksum`: a file of a verified release that changed upstream
   * since, and isn't verified yet. The `sha256:<hex>` Quiver saw, which its
   * download must match; installed only once the player confirms.
   */
  unverifiedChecksum?: string;
  /** When that file is verified by itself, if nothing changes; none while the site's automatic publishing is off. */
  checkEndsAt?: number;
  /** The file's own VirusTotal scan. Missing from a site older than it, and for a file Quiver hasn't sent to be scanned. */
  scan?: ReleaseScan;
};

export type Release = {
  /** The entry's release (entryReleases id), which a review names. */
  id: string;
  version: string;
  releasedAt: number;
  prerelease: boolean;
  notes?: string;
  assets: Asset[];
  /**
   * The release's files the site doesn't offer this app's players (a maintainer didn't tick them), for a player to
   * pick by hand with Show all files. Each has the checksum Quiver saw as `unverifiedChecksum`: never an update, and
   * installed only once the player confirms. Missing from a site older than them, and when there are none.
   */
  otherAssets?: Asset[];
  installationOverride?: InstallSettings;
  /**
   * The repository ("owner/name") its host says the release is in, for a release read from the host itself. It
   * differs from the one asked for when the repository was renamed or moved to another owner since, as the host
   * still answers to the old name.
   */
  repository?: string;
};

export type Withdrawn = { version: string; reason: string; at: number };

/** How much AI wrote an app, and how the site knows. */
export type AiUse = {
  level: "none" | "assisted" | "generated";
  source: "developer" | "readme" | "signals" | "admin";
  developerAnswer?: "none" | "assisted" | "generated" | "unknown" | "credited";
  answeredBy?: string;
  answerUrl?: string;
  evidence: { kind: string; detail: string; url?: string }[];
  checkedAt: number;
};

/** A newer release the site is checking before it's offered. */
export type Checking = {
  version: string;
  releasedAt: number;
  prerelease: boolean;
  firstSeenAt: number;
  /** When the wait ends; none while a maintainer has to look at it. */
  checkEndsAt?: number;
  needsReview: boolean;
  /** Why it waits, worded for players. */
  reasons: string[];
  earlyAccess: boolean;
  upstreamUrl?: string;
};

/** VirusTotal's verdict on a release, from its most worrying file. */
export type ReleaseScan = {
  verdict: "clean" | "warning" | "flagged" | "pending" | "missing";
  /** "1 of 70 engines" call it malicious, for a warning or flag. */
  engines?: string;
  /** The report of the file the verdict is from. */
  url?: string;
};

/**
 * A release of an app's repository Quiver hasn't verified for it. An
 * "unverified" one installs only when a player picks it and confirms,
 * against the checksums the site pinned when it first saw it; a "blocked"
 * one (withdrawn, taken down, held, stopped, a file replaced, flagged) only
 * when a player insists after a stronger warning. Never an update.
 */
export type UnverifiedRelease = {
  releaseId: string;
  version: string;
  releasedAt: number;
  prerelease: boolean;
  state: "unverified" | "blocked";
  /** Why it isn't verified, or why it's blocked, worded for players. */
  reasons: string[];
  /** When it's verified by itself if nothing changes. */
  checkEndsAt?: number;
  scan?: ReleaseScan;
  /** With the checksums pinned when Quiver first saw them (none from a site older than blocked installs, when blocked). */
  assets: Asset[];
  /**
   * The release's files the site doesn't offer this app's players (a maintainer didn't tick them), for a player to
   * pick by hand with Show all files. Each has the checksum Quiver saw as `unverifiedChecksum`: never an update, and
   * installed only once the player confirms. Missing from a site older than them, and when there are none.
   */
  otherAssets?: Asset[];
  installationOverride?: InstallSettings;
  upstreamUrl?: string;
};

/**
 * Any release of an app's repository, as the app page lists them: newest
 * first, each verified, unverified or blocked, with why. Only a verified
 * one is ever an update.
 */
export type HistoryRelease = {
  releaseId: string;
  version: string;
  releasedAt: number;
  notes: string;
  prerelease: boolean;
  state: "verified" | "unverified" | "blocked";
  /** Why it isn't verified, or why it's blocked, worded for players; empty when verified. */
  reasons: string[];
  /** When it's verified by itself if nothing changes. */
  checkEndsAt?: number;
  scan?: ReleaseScan;
  /** With the checksums Quiver pinned. */
  assets: Asset[];
  /**
   * The release's files the site doesn't offer this app's players (a maintainer didn't tick them), for a player to
   * pick by hand with Show all files. Each has the checksum Quiver saw as `unverifiedChecksum`: never an update, and
   * installed only once the player confirms. Missing from a site older than them, and when there are none.
   */
  otherAssets?: Asset[];
  installationOverride?: InstallSettings;
  upstreamUrl?: string;
};

export type Detail = {
  entry: Entry;
  project: { name: string; description: string; repository?: string; provider: string; host?: string; website?: string; author?: string; aiUse?: AiUse };
  withdrawn: Withdrawn[];
  checking?: Checking;
  /** YouTube videos for the app's Media tab, in the order staff set. Missing from a site that has none yet. */
  media?: MediaVideo[];
  /**
   * The badges beside "Made by": Quiver's maintainers trust the developer; someone proved they develop this app.
   * Missing for an app with no developer, and from a site that doesn't send them with the details yet.
   */
  developerBadges?: { trusted: boolean; verified: boolean };
  /** How many discussions the app has, counted up to 100. Missing from a site that doesn't send it yet. */
  discussionCount?: number;
};

/** What a video is, in the order the site lists them. */
export const MEDIA_KINDS = ["trailer", "gameplay", "review", "other"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
export type MediaVideo = {
  /** The 11-character YouTube video id. */
  youtubeId: string;
  kind: MediaKind;
  title?: string;
  /** Where playback starts, in seconds. */
  start?: number;
};

/** A list a player shared from their library, public at quiverlauncher.com/lists/<slug> (sharedLists.get). */
export type SharedList = {
  slug: string;
  name: string;
  description?: string;
  owner: { name: string; avatar?: string };
  items: ({ kind: "entry"; entry: Entry } | { kind: "custom"; custom: { provider: string; host?: string; repository: string; name: string }; url: string })[];
  /** Apps on it that left the catalog. */
  unavailable: number;
  createdAt: number;
  updatedAt: number;
};

/** The site's address for a shared list. */
export const listUrl = (slug: string) => `https://quiverlauncher.com/lists/${slug}`;
/** A shared list's slug from its address (or the slug itself); null if it isn't one. */
export function listSlug(input: string): string | null {
  const m = input.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?quiverlauncher\.com\/lists\/)?([a-z0-9-]{1,100})\/?(?:[?#].*)?$/i);
  return m ? m[1].toLowerCase() : null;
}

/** How an app ran for a player: runs great, runs well with minor issues, runs poorly with major issues, or doesn't run. */
export type FeedbackTier = "runs" | "minor" | "major" | "broken";
/** A piece of feedback's tier, also from older sites, which only said "issues" (read as major, as the site does). */
export const tierOf = (f: Pick<Feedback, "result" | "tier">): FeedbackTier => f.tier ?? (f.result === "issues" ? "major" : f.result);

/** What a player said about how an app ran (reviews.list on the site). */
export type Feedback = {
  id: string;
  userId: string;
  author: string;
  avatar?: string;
  entryId: string;
  entryReleaseId?: string;
  /** The release they tested, as tagged ("v1.2.0"). */
  version?: string;
  /** Among the three answers there were first: minor and major issues are both "issues". */
  result: "runs" | "issues" | "broken";
  /** How it ran: runs great, minor or major issues, or doesn't run. Missing from older sites: `result`, "issues" being major. */
  tier?: FeedbackTier;
  body: string;
  platform?: Os;
  createdAt: number;
  updatedAt: number;
  /** Only on the player's own, while others can't see it. */
  underReview?: boolean;
  moderatorHidden?: boolean;
  /** Public answers from the app's verified developer: shown with a Developer tag. Missing from older sites. */
  replies?: FeedbackReply[];
  /** The developer says a released update fixed it: shown folded away, and it no longer counts toward the rating. */
  fixed?: { version: string; at: number };
  /** Its author said it's still broken after the developer's fix. */
  disputed?: boolean;
  /**
   * The computer it was tried on, as Quiver Launcher read it. Everyone gets them unless the author unticked them;
   * the author, the app's developer and Quiver staff get them either way. Missing from older sites.
   */
  specs?: FeedbackSpecs;
  /** With specs: whether everyone may see them. */
  specsPublic?: boolean;
};

/** The PC specs sent with feedback: the system and its version ("Windows 11", "SteamOS 3.7.13"), processor, graphics card and memory in GB. */
export type FeedbackSpecs = { osVersion?: string; cpu?: string; gpu?: string; ramGb?: number };

/** A developer's answer to feedback on their app. */
export type FeedbackReply = {
  id: string;
  userId: string;
  author: string;
  avatar?: string;
  badge: "developer";
  body: string;
  createdAt: number;
  updatedAt: number;
};

/** A developer's public profile (/developers/{key} on the site). */
export type DeveloperProfile = {
  key: string;
  name: string;
  bio?: string;
  avatar?: string;
  links: { label: string; url: string }[];
  /** Quiver's maintainers marked them a trusted creator. */
  trusted?: { at: number; note?: string };
  followers: number;
  /** Someone proved they develop these apps. */
  verified: boolean;
};

/** An app in the release status feed: enough to match a repository to its catalog entry. */
/** Plain text, or a link with the text it shows. */
export type TextPart = { text: string; href?: string };

/** News from Quiver's owner for everyone using the launcher. An edited one keeps its id. */
export type Announcement = {
  id: string;
  /** As written, with links as [display text](https://example.com). */
  message: string;
  /** The message as text and links, ready to draw; only web addresses are links. */
  parts: TextPart[];
  publishedAt: number;
  editedAt?: number;
};

export type ReleaseStatus = { id: string; slug: string; provider: string; host?: string; repository?: string };

export type Page<T> = { items: T[]; nextCursor: string | null; isDone: boolean };

export type Sort = "added" | "updated" | "rating" | "name";
export type AppQuery = {
  search?: string;
  os?: Os;
  projectType?: ProjectType;
  /** Apps of any of these kinds, such as a player's saved filters; replaces `projectType`. */
  projectTypes?: ProjectType[];
  /** Apps for any of these platforms; replaces `os`. */
  platforms?: Os[];
  /** A console id, or "maker:Nintendo" for every console a maker made. */
  console?: string;
  /** Apps for any of these consoles (ids, or "maker:Nintendo"); replaces `console`. The site takes at most MAX_SYSTEMS. */
  consoles?: string[];
  sort?: Sort;
  ai?: "no-generated" | "no-ai";
  /** Only apps with Easy setup: their game files found and put in place by the launcher. */
  setup?: "easy";
  /** Only this developer's apps (an app's `developer.key`). */
  developer?: string;
  /** Leaves out these developers' apps (keys); the site takes at most 50. Ignored with `developer`. */
  hideDevelopers?: string[];
  cursor?: string | null;
  limit?: number;
  /** Asked of the site again rather than answered from the webview's HTTP cache, which keeps a page 15 seconds: Browse's Refresh. */
  fresh?: boolean;
};

export type Console = { id: string; name: string; brand: string };
export type Facets = { total: number; consoles: Console[] };

/** A README in Markdown, and what its relative images and links resolve against. */
/** A project's README: quiverlauncher.com's copy, with when it last read it from the project's host (`fetchedAt`, missing from an older site). */
export type Readme = { markdown: string; rawBase?: string; htmlBase?: string; fetchedAt?: number };

/**
 * A catalog download that failed: the release's version and the file's name as
 * the site listed them, and whether the file was gone (a 404) or wasn't the
 * file Quiver checked.
 */
export type DownloadProblem = { version: string; file: string; problem: "missing" | "mismatch" };

/**
 * Where Quiver Launcher saw an app keep its saves: the system, and each folder as a path under one of the
 * system's folders ("data/Game/saves"). Nothing about the player or the computer.
 */
export type SaveLocationsReport = { os: "windows" | "linux" | "macos"; places: string[] };
/**
 * A save backup of an app looked like more than saves (over 16 MB, over 200 files, mostly pictures, or a folder too
 * big to back up), or the player said its folder holds their saves (`fine`): where the folder came from, the backup's
 * size and file count, and the extensions that filled it most with their share of its bytes. No file names.
 */
export type SaveWarningReport = {
  os: "windows" | "linux" | "macos";
  source: "catalog" | "found" | "player";
  bytes: number;
  files: number;
  reasons: ("big" | "many" | "media" | "tooBig")[];
  kinds: { ext: string; share: number }[];
  fine: boolean;
};
/**
 * The catalog names programs that start an app, and the app's folder holds none of them: the programs it does
 * hold, by their paths in the folder, for the version installed. Nothing about the player or the computer.
 */
export type StartProgramReport = { os: "windows" | "linux" | "macos"; version: string; programs: string[] };

export { ApiError } from "./errors";

export const DEFAULT_API = "https://api.quiverlauncher.com/api/v1";
/**
 * The same API on the Convex deployment's own host. api.quiverlauncher.com is
 * a custom domain behind Cloudflare's cache in front of it; when a player
 * can't reach that, the deployment's host still answers, uncached.
 */
export const FALLBACK_API = "https://famous-wildebeest-660.convex.site/api/v1";

export type ClientOptions = {
  /** For tests. */
  fetch?: typeof globalThis.fetch;
  /** Called once, when the default address can't be reached and FALLBACK_API answered instead. */
  onFallback?: (error: unknown) => void;
  /** Called once, the first time neither the default address nor FALLBACK_API answered. */
  onUnreachable?: (error: unknown) => void;
  /** How long a call waits for an answer before giving up on it; 20 seconds unless a test says otherwise. */
  timeoutMs?: number;
};

/** The catalog API, the same one Cloudflare caches for every player. */
export type Client = {
  apps(q?: AppQuery): Promise<Page<Entry>>;
  app(slug: string): Promise<Detail>;
  facets(): Promise<Facets>;
  /** Null when the site has no README for the app. */
  readme(slug: string): Promise<Readme | null>;
  /** Null when the app's repository has no setup file for other launchers, or the site doesn't serve them yet. */
  setupFile(slug: string): Promise<PortSetupFile | null>;
  releaseStatus(cursor?: string | null): Promise<Page<ReleaseStatus>>;
  /**
   * Approved releases, newest first: the first is what a player gets. Pre-releases newer than the newest main release
   * are left out unless `prereleases` asks for them (a project with no main release lists them either way).
   */
  releases(slug: string, limit?: number, cursor?: string | null, prereleases?: boolean): Promise<Page<Release>>;
  /** Releases Quiver hasn't verified for the app, newest first. A 404 ApiError from a site that doesn't list them yet. */
  unverifiedReleases(slug: string): Promise<UnverifiedRelease[]>;
  /** Every release of the app's repository, newest first, each with its state. A 404 ApiError from a site that doesn't list them yet. */
  releaseHistory(slug: string, limit?: number, cursor?: string | null): Promise<Page<HistoryRelease>>;
  /** What players said, newest first. */
  reviews(slug: string, cursor?: string | null, limit?: number): Promise<Page<Feedback>>;
  /** A developer's profile; null when there's none, or the site has no profiles yet. */
  developer(key: string): Promise<DeveloperProfile | null>;
  /** Up to four original games whose titles match a search of 2 or more characters; none from a site without game search. */
  matchingGames(search: string): Promise<GameMatch[]>;
  /** Null when there's no such game. */
  game(slug: string): Promise<GameDetail | null>;
  /** A shared list; null when there's none (or it stopped being shared). */
  sharedList(slug: string): Promise<SharedList | null>;
  /** The newest announcements (at most five), newest first; none from a site without them. */
  announcements(): Promise<Announcement[]>;
  /**
   * Tells the site a download of one of an app's files failed, so it reads
   * that release back from its repository straight away. Once per failed
   * install, never retried. A 404 ApiError when the site doesn't offer that file.
   */
  downloadProblem(app: Pick<Entry, "slug" | "catalogId">, report: DownloadProblem): Promise<void>;
  /**
   * Tells the site where the launcher saw an app keep its saves, which it counts for the staff who list each app's
   * save locations. A 404 ApiError when the site doesn't know the app or takes none of the places.
   */
  saveLocations(app: Pick<Entry, "slug" | "catalogId">, report: SaveLocationsReport): Promise<void>;
  /**
   * Tells the site that a save backup of an app looked like more than saves, or that the player said its folder is
   * right, which it counts for staff. A 404 ApiError when the site doesn't know the app or takes no such report.
   */
  saveWarning(app: Pick<Entry, "slug" | "catalogId">, report: SaveWarningReport): Promise<void>;
  /**
   * Tells the site that none of the programs the catalog names for an app is in its folder, so staff can be
   * suggested the right one. A 404 ApiError when the site doesn't know the app.
   */
  startProgram(app: Pick<Entry, "slug" | "catalogId">, report: StartProgramReport): Promise<void>;
};

export function createClient(base: string = DEFAULT_API, options: ClientOptions = {}): Client {
  const fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const wait = options.timeoutMs ?? 20_000;
  /**
   * Gives up on a call the site hasn't answered in `wait`, so a connection that
   * stalls (an IPv6 route that goes nowhere, a VPN swallowing it) ends in an
   * error the player can retry instead of a catalog that never loads.
   */
  async function fetchOnce(url: string, init?: RequestInit): Promise<Response> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(new DOMException("quiverlauncher.com took too long to answer", "TimeoutError")), wait);
    try {
      return await fetch(url, { ...init, signal: stop.signal });
    } finally {
      clearTimeout(timer);
    }
  }
  let origin = base;
  let unreachable = false;
  /**
   * When api.quiverlauncher.com gives no answer at all (no connection, a failed
   * TLS handshake, no answer in time, or the 499 its proxy sometimes sends) or
   * a server error, asks the deployment's own host instead, and keeps asking it
   * from then on, as Quiver Launcher 3 does. Only the default address does
   * this, so a test site never does.
   */
  async function request(path: string, init?: RequestInit): Promise<Response> {
    if (origin !== base) return fetchOnce(origin + path, init);
    let problem: unknown;
    let failed: Response | undefined;
    try {
      const response = await fetchOnce(base + path, init);
      if (response.status < 499) return response;
      problem = new ApiError(response.status, `The catalog answered ${response.status}`);
      // A server error keeps its message for the player, unless the other host answers.
      if (response.status !== 499) failed = response;
    } catch (e) {
      problem = e;
    }
    if (base === DEFAULT_API) {
      const other = await fetchOnce(FALLBACK_API + path, init).catch(() => null);
      if (other && other.status < 500) {
        // Calls already on their way get here too; only the first one tells.
        if (origin !== FALLBACK_API) options.onFallback?.(problem);
        origin = FALLBACK_API;
        return other;
      }
      if (!unreachable) {
        unreachable = true;
        options.onUnreachable?.(problem);
      }
    }
    // The player's real problem is the first one.
    if (failed) return failed;
    throw problem;
  }
  /** The site's answer, or an ApiError with its message when it refused. */
  async function answer(response: Response): Promise<Response> {
    if (response.ok) return response;
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.error?.message ?? `The catalog answered ${response.status}`);
  }
  async function get<T>(path: string, init?: RequestInit): Promise<T> {
    return (await answer(await request(path, init))).json();
  }
  const app = (slug: string) => `/apps/${encodeURIComponent(slug)}`;
  const notFound = <T,>(e: unknown): T | null => {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  };
  return {
    apps(q: AppQuery = {}) {
      const params = new URLSearchParams({ limit: String(q.limit ?? 48) });
      if (q.search?.trim()) params.set("search", q.search.trim());
      // One of each goes as the older single parameter, the same address (and cached page) as before.
      const oses = q.platforms ?? (q.os ? [q.os] : []);
      if (oses.length > 1) params.set("platforms", oses.join(","));
      else if (oses[0]) params.set("os", oses[0]);
      const types = q.projectTypes ?? (q.projectType ? [q.projectType] : []);
      if (types.length > 1) params.set("projectTypes", types.join(","));
      else if (types[0]) params.set("projectType", types[0]);
      const systems = q.consoles ?? (q.console ? [q.console] : []);
      if (systems.length > 1) {
        const ids = systems.filter((s) => !s.startsWith("maker:"));
        const makers = systems.filter((s) => s.startsWith("maker:")).map((s) => s.slice(6));
        if (ids.length) params.set("consoles", ids.join(","));
        if (makers.length) params.set("makers", makers.join(","));
      } else if (systems[0]?.startsWith("maker:")) params.set("maker", systems[0].slice(6));
      else if (systems[0]) params.set("console", systems[0]);
      if (q.sort) params.set("sort", q.sort);
      if (q.ai) params.set("ai", q.ai);
      if (q.setup) params.set("setup", q.setup);
      if (q.developer) params.set("developer", q.developer);
      else if (q.hideDevelopers?.length) params.set("hideDevelopers", q.hideDevelopers.slice(0, 50).join(","));
      if (q.cursor) params.set("cursor", q.cursor);
      return get<Page<Entry>>(`/apps?${params}`, q.fresh ? { cache: "no-cache" } : undefined);
    },
    // No slug would ask for /apps/, which answers with the catalog's first page rather than a 404; an answer with no
    // entry in it (that page, or anything else) isn't the app either.
    app: async (slug: string) => {
      if (!slug) throw new ApiError(404, "App not found");
      const detail = await get<Detail>(app(slug));
      if (!Array.isArray(detail?.entry?.games)) throw new ApiError(404, "App not found");
      return detail;
    },
    facets: () => get<Facets>("/facets"),
    readme: (slug: string) => get<Readme>(`${app(slug)}/readme`).catch(notFound<Readme>),
    setupFile: (slug: string) => get<PortSetupFile>(`${app(slug)}/setup-file`).catch(notFound<PortSetupFile>),
    releaseStatus: (cursor?: string | null) =>
      get<Page<ReleaseStatus>>(`/release-status?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`),
    releases: (slug: string, limit = 5, cursor?: string | null, prereleases?: boolean) =>
      get<Page<Release>>(
        `${app(slug)}/releases?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}${prereleases ? "&prereleases=include" : ""}`,
      ),
    unverifiedReleases: (slug: string) => get<{ items: UnverifiedRelease[] }>(`${app(slug)}/unverified-releases`).then((r) => r.items),
    releaseHistory: (slug: string, limit = 10, cursor?: string | null) =>
      get<Page<HistoryRelease>>(`${app(slug)}/release-history?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`),
    reviews: (slug: string, cursor?: string | null, limit = 12) =>
      get<Page<Feedback>>(`${app(slug)}/reviews?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`),
    developer: (key: string) => get<DeveloperProfile>(`/developers/${encodeURIComponent(key)}`).catch(notFound<DeveloperProfile>),
    async matchingGames(search: string) {
      const text = search.trim().slice(0, 200);
      if (text.length < 2) return [];
      const { items } = await get<{ items: GameMatch[] }>(`/games?search=${encodeURIComponent(text)}`);
      // A site without game search lists every game instead, which aren't matches.
      return items.filter((g) => typeof g.apps === "number");
    },
    game: (slug: string) => get<GameDetail>(`/games/${encodeURIComponent(slug)}`).catch(notFound<GameDetail>),
    sharedList: (slug: string) => get<SharedList>(`/lists/${encodeURIComponent(slug)}`).catch(notFound<SharedList>),
    // One address for every player, so Cloudflare answers them all from one copy.
    announcements: () =>
      get<{ items: Announcement[] }>("/announcements").then(
        (r) => r.items,
        (e) => notFound<Announcement[]>(e) ?? [],
      ),
    async downloadProblem({ slug, catalogId }, report) {
      // By its catalog id, which doesn't change when the app is renamed.
      const path = `${catalogId ? `/catalog-entries/${encodeURIComponent(catalogId)}` : app(slug)}/download-problem`;
      await answer(await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report) }));
    },
    async saveLocations({ slug, catalogId }, report) {
      const path = `${catalogId ? `/catalog-entries/${encodeURIComponent(catalogId)}` : app(slug)}/save-locations`;
      await answer(await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report) }));
    },
    async saveWarning({ slug, catalogId }, report) {
      const path = `${catalogId ? `/catalog-entries/${encodeURIComponent(catalogId)}` : app(slug)}/save-warning`;
      await answer(await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report) }));
    },
    async startProgram({ slug, catalogId }, report) {
      const path = `${catalogId ? `/catalog-entries/${encodeURIComponent(catalogId)}` : app(slug)}/start-program`;
      await answer(await request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report) }));
    },
  };
}

/** Which computer a release file is for, from its name. */
export { inferPlatform } from "./platform";

/** How many requests a host allows an hour, how many are left, and when it starts again. */
export type RateLimit = { limit: number; remaining: number; resetAt: number };

/** The repository hosts, and the ways to name one. */
export {
  GITEA_HOSTS,
  PROVIDERS,
  bitbucketProvider,
  bitbucketVersion,
  createGithub,
  createGitlab,
  createProviders,
  defaultHost,
  detectProvider,
  feedProvider,
  giteaProvider,
  githubAsset,
  githubProvider,
  githubRepository,
  gitlabProvider,
  hostOf,
  parseRepository,
  providerById,
  providerChoices,
  providerFor,
  providerForHost,
  toRef,
} from "./providers";
export type {
  Github,
  Gitlab,
  GitlabLimit,
  GitlabLimitReader,
  ParsedRepository,
  ProviderAuth,
  ProviderContext,
  Providers,
  ProviderTokenHelp,
  RepositoryProvider,
  RepositoryRef,
} from "./providers";
