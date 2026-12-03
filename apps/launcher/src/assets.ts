import type { Asset, Os } from "@quiverlauncher/api";

/** Checksums, signatures, symbols and source archives: never the app itself. */
export const AUXILIARY =
  /\.(json|sha\d*|md5|sig|asc|minisig|pdb|txt)$|(^|[._-])(checksums?|sha\d*sums?|sources?|src|debug|symbols)([._-]|$)/i;
/** What the launcher can install, best first. */
const FORMATS = [
  /\.zip$/i,
  /\.7z$/i,
  /\.(tar\.gz|tgz)$/i,
  /\.(tar\.xz|txz)$/i,
  /\.(tar\.zst|tzst)$/i,
  /\.(tar\.bz2|tbz2?)$/i,
  /\.tar$/i,
  /\.rar$/i,
  /\.appimage$/i,
  /\.flatpak$/i,
  /\.exe$/i,
  /\.apk$/i,
  // A Windows script, which some apps release instead of a program: an installer that fetches and builds the app,
  // say. It runs as the app's program, as a double click would.
  /\.(bat|cmd)$/i,
  // A Windows installer last: its setup asks the player where to put it, and usually to allow it.
  /\.msi$/i,
  // No file extension: a bare program, or a file a host names without one ("Game-v1.2-Windows"),
  // which the install names from its contents. Dots in a version or ".x86_64" aren't extensions.
  /^(?!.*\.[a-z][a-z0-9]{0,4}$)/i,
];

/** A Windows installer package, whose own setup installs it. */
export const isMsi = (name: string) => /\.msi$/i.test(name);

/** A Windows batch script, which only Windows runs: Wine has no PowerShell, which the ones apps release mostly use. */
const isScript = (name: string) => /\.(bat|cmd)$/i.test(name);

/** An Android app, which Android installs. */
const isApk = (name: string) => /\.apk$/i.test(name);

/** An archive Quiver unpacks: on Android, one an app ships its APK in ("Game-Android.zip"). */
const isArchive = (name: string) => FORMATS.slice(0, 8).some((f) => f.test(name));

/** The kind of file an app was installed from, for usage data, as Quiver Launcher 3 sends it. */
export function installFormat(name: string) {
  if (/\.flatpak$/i.test(name) || (/\.zip$/i.test(name) && /flatpak/i.test(name))) return "flatpak";
  if (isMsi(name)) return "msi";
  if (/\.appimage$/i.test(name)) return "appimage";
  if (isApk(name)) return "apk";
  return isArchive(name) ? "archive" : "executable";
}

/** A Flatpak bundle, zipped as some releases ship one ("Game-flatpak.zip"), ranks as a bundle: after the regular builds. */
const FLATPAK_BUNDLE = /(^|[\s._-])flatpak([\s._-]|$)/i;
const FLATPAK_RANK = FORMATS.findIndex((f) => f.test("app.flatpak"));
function formatRank(name: string) {
  const rank = FORMATS.findIndex((f) => f.test(name));
  return rank >= 0 && FLATPAK_BUNDLE.test(name) ? Math.max(rank, FLATPAK_RANK) : rank;
}

/** How well a file's architecture suits this computer's, best 0; -1 when it can't run. */
const archRank = (a: Asset, arch: string) =>
  a.architecture === arch ? 0 : a.architecture === "universal" || a.architecture === "unknown" ? 1 : arch === "x64" && a.architecture === "x86" ? 2 : -1;

/**
 * The systems whose files this computer runs, its own first. Files the site couldn't place on a platform are tried
 * only when none are for this one; Linux runs Windows builds through Wine when there's no Linux build. `platform`, one
 * of these the player chose (Windows' build on Linux), goes first.
 */
const osFallbacks = (os: Os, platform?: Os): Os[] => {
  const all: Os[] = os === "linux" ? [os, "unknown", "windows"] : [os, "unknown"];
  return platform && all.includes(platform) ? [platform, ...all.filter((o) => o !== platform)] : all;
};

/** A file this computer can install and run: the player can pick it themselves, as on the app's Releases tab. */
export const runsHere = (asset: Asset, os: Os, arch: string) =>
  installable([asset], os).length > 0 && osFallbacks(os).includes(asset.os) && archRank(asset, arch) >= 0;

/**
 * Whether a release has `platform`'s build (Windows' on Linux) for this computer: what installing it with that choice
 * would take is that build, or a file the site couldn't place on a platform, not the other one's.
 */
export const hasBuildFor = (assets: Asset[], os: Os, arch: string, platform: Os, filter?: string, kind?: "msi" | "files") =>
  bestAssets(assets, os, arch, filter, kind, platform).some((a) => a.os === platform || a.os === "unknown");

/**
 * The systems a release's files are marked for, when they're all others: none for one that runs here, or one built for
 * this system on another architecture, whose name wouldn't explain anything.
 */
export function otherSystems(assets: Asset[], os: Os, arch: string): Os[] {
  if (assets.some((a) => runsHere(a, os, arch))) return [];
  const files = assets.filter((a) => !AUXILIARY.test(a.filename) && formatRank(a.filename) >= 0);
  if (files.some((a) => a.os === os)) return [];
  return [...new Set(files.map((a) => a.os).filter((o) => o !== "unknown"))];
}

/**
 * The newest of these releases (newest first) that this computer can install, as the catalog's verified release may
 * only have another system's build. With `platform`, it keeps to that system's build: an update doesn't move a player
 * between a native build and Windows' through Wine. Only where none has a native build does one here take Windows',
 * as an app that came over from Quiver Launcher 3 may be running that without saying so. `files` is the player's own
 * release files filter.
 */
export function releaseFor<R extends { assets: Asset[] }>(
  releases: R[],
  os: Os,
  arch: string,
  { filter, kind, platform, files }: { filter?: (release: R) => string | undefined; kind?: "msi" | "files"; platform?: Os; files?: string } = {},
): R | undefined {
  // The player's own release files filter (`wantedFiles`) first: a release without a file it keeps has none here.
  const runs = (r: R) => bestAssets(wantedFiles(r.assets, files), os, arch, filter?.(r), kind).length > 0;
  if (!platform) return releases.find(runs);
  const own = releases.find((r) => hasBuildFor(wantedFiles(r.assets, files), os, arch, platform, filter?.(r), kind));
  return own ?? (platform === os ? releases.find(runs) : undefined);
}

/**
 * The release files that suit this computer, narrowed to the best match.
 * One file means install it; several mean the player picks; none means the
 * release has nothing for this platform. `kind` keeps an update to the kind
 * installed: a Windows installer ("msi"), or files Quiver unpacks ("files").
 * `platform` is the system whose build the player chose, tried first.
 */
export function bestAssets(assets: Asset[], os: Os, arch: string, filter?: string, kind?: "msi" | "files", platform?: Os): Asset[] {
  const wanted = filter?.trim().toLowerCase();
  const usable = installable(assets, os)
    .filter((a) => !kind || isMsi(a.filename) === (kind === "msi"))
    // On Android, an archive is taken by itself only when it's marked for Android: one the site couldn't place may be
    // a Switch build, so the player picks it.
    .filter((a) => os !== "android" || isApk(a.filename) || a.os === "android");
  const forOs = osFallbacks(os, platform).map((o) => usable.filter((a) => a.os === o)).find((list) => list.length) ?? [];
  const ranked = forOs
    .filter((a) => !wanted || a.filename.toLowerCase().includes(wanted))
    .filter((a) => archRank(a, arch) >= 0)
    // On Android an APK comes before the same app zipped.
    .map((a) => ({ a, rank: archRank(a, arch) * (FORMATS.length + 1) + (os === "android" && isApk(a.filename) ? 0 : formatRank(a.filename) + 1) }))
    .sort((x, y) => x.rank - y.rank);
  return ranked.filter((r) => r.rank === ranked[0].rank).map((r) => r.a);
}

/** An AppImage, which runs as the one file it is, where an archive is unpacked into the app's folder. */
export const isAppImage = (name: string) => /\.appimage$/i.test(name);

/** The kinds of file a Linux build can come as, for the player to choose between: unpacked, an AppImage, a Flatpak bundle. */
export const LINUX_FORMATS = ["archive", "appimage", "flatpak"] as const;
export type LinuxFormat = (typeof LINUX_FORMATS)[number];
/**
 * The player's preferred kind for new Linux installs (Settings > Apps, Download format): `automatic`, or unset, asks
 * when a release has more than one. `preferFlatpak` is an earlier test build's checkbox, read until a format is chosen.
 */
export type InstallPreference = "automatic" | LinuxFormat;
export const installPreference = (settings: { preferredInstallFormat?: InstallPreference; preferFlatpak?: boolean }): InstallPreference =>
  settings.preferredInstallFormat ?? (settings.preferFlatpak ? "flatpak" : "automatic");

/** Which of the Linux kinds a file is: none for a bare program, a Windows installer or an APK. */
export const linuxFormat = (name: string): LinuxFormat | undefined => {
  const format = installFormat(name);
  return (LINUX_FORMATS as readonly string[]).includes(format) ? (format as LinuxFormat) : undefined;
};

/**
 * The files `bestAssets` takes, and on Linux the same build's other kinds beside it: an archive, an AppImage and a
 * Flatpak bundle, as Birdman 64 releases a tar.gz and an AppImage. They run differently, so the player picks the one
 * they want, rather than Quiver taking the archive unasked; with a `preference` (`installPreference`) other than
 * `automatic`, that kind, when the release has it. Of a Windows build through Wine, only `bestAssets`'.
 */
export function formatChoices(
  assets: Asset[],
  os: Os,
  arch: string,
  filter?: string,
  kind?: "msi" | "files",
  platform?: Os,
  preference: InstallPreference = "automatic",
): Asset[] {
  const best = bestAssets(assets, os, arch, filter, kind, platform);
  if (os !== "linux" || !best.length || best[0].os === "windows") return best;
  // As well suited to this computer as the best: the same system's build, for its architecture just as much.
  const same = (a: Asset) => a.os === best[0].os && archRank(a, arch) === archRank(best[0], arch);
  const all = [...best];
  for (const format of LINUX_FORMATS) {
    const ofFormat = bestAssets(assets.filter((a) => linuxFormat(a.filename) === format), os, arch, filter, kind, platform).filter(same);
    all.push(...ofFormat.filter((a) => !all.includes(a)));
  }
  const preferred = preference === "automatic" ? [] : all.filter((a) => linuxFormat(a.filename) === preference);
  return preferred.length ? preferred : all;
}

/**
 * The kind an installed app is, for its updates to keep to (`keepFormat`): what it was installed from, else what the
 * file the player picked before is, else an AppImage when it starts one, else unpacked.
 */
export function installedFormat(install: { format?: string; executables: string[]; program?: string }, picked?: Asset): LinuxFormat {
  if ((LINUX_FORMATS as readonly (string | undefined)[]).includes(install.format)) return install.format as LinuxFormat;
  const fromPick = picked && linuxFormat(picked.filename);
  if (fromPick) return fromPick;
  return [...install.executables, install.program ?? ""].some(isAppImage) ? "appimage" : "archive";
}

/** An update's files, kept to the kind the app is installed as (`installedFormat`), when the release has it. */
export function keepFormat(candidates: Asset[], format: LinuxFormat): Asset[] {
  const same = candidates.filter((a) => linuxFormat(a.filename) === format);
  return same.length ? same : candidates;
}

/**
 * A release's files for any system: its builds, without the checksums, signatures, debug symbols and source archives
 * beside them. What the download cache keeps of a release for every platform (cache.ts).
 */
export const releaseFiles = (assets: Asset[]): Asset[] => assets.filter((a) => !AUXILIARY.test(a.filename) && formatRank(a.filename) >= 0);

/**
 * Every release file this computer could install, whatever system the site
 * says it's for: the player's pick when none is marked for this computer.
 */
export function installable(assets: Asset[], os: Os): Asset[] {
  return assets.filter(
    (a) =>
      !AUXILIARY.test(a.filename) &&
      formatRank(a.filename) >= 0 &&
      // Windows Installer only runs on Windows, not through Wine.
      (!isMsi(a.filename) || os === "windows") &&
      (!isScript(a.filename) || os === "windows") &&
      // Android installs APKs, which only Android does, and an archive with one in it, as apps often ship it zipped.
      // Not a RAR there, which Android can't unpack yet.
      (os === "android" ? isApk(a.filename) || (isArchive(a.filename) && !/\.rar$/i.test(a.filename)) : !isApk(a.filename)),
  );
}

/**
 * The file among these that the player picked before, by the filter `assetFilterFor` made of their pick: none
 * unless exactly one fits, when they pick again.
 */
export function pickedBefore(assets: Asset[], pick?: string): Asset | undefined {
  if (!pick) return undefined;
  const fits = assets.filter((a) => a.filename.toLowerCase().includes(pick));
  return fits.length === 1 ? fits[0] : undefined;
}

/**
 * A filter that keeps picking the file the player chose among several, in
 * later releases too: the longest part of its name, without version numbers,
 * that no other file's name has. Else its format (".appimage"), when no other file has it, as for the same build
 * released as an AppImage and an archive. Its whole name when neither is its own.
 */
export function assetFilterFor(chosen: string, files: string[]): string {
  const name = chosen.toLowerCase();
  const others = files.map((f) => f.toLowerCase()).filter((f) => f !== name);
  // Platform and format words name the computer, not the app: a filter with one would miss on another computer.
  const PLATFORM = /(?:^|[\s._-])(?:windows|win(?:32|64)?|linux|macos|mac|osx|x64|x86(?:[_-]64)?|amd64|arm64|aarch64|universal|portable)(?=$|[\s._-])/g;
  const trim = (part: string) => part.replace(/^[\s._-]+|[\s._-]+$/g, "");
  const FORMAT = /\.(?:zip|7z|tar(?:\.(?:gz|xz|zst|bz2))?|tgz|txz|tzst|tbz2?|rar|appimage|flatpak|exe|apk|msi)$/;
  const format = FORMAT.exec(name)?.[0];
  const parts = name
    .replace(FORMAT, "")
    .replace(PLATFORM, " ")
    .split(/v?\d+(?:[._-]\d+)+/)
    .map(trim);
  const words = parts.flatMap((p) => p.split(/[\s._-]+/));
  return (
    [...parts, ...words]
      .filter((p) => p.length >= 2)
      .sort((a, b) => b.length - a.length)
      .find((p) => !others.some((o) => o.includes(p))) ??
    (format && !others.some((o) => o.endsWith(format)) ? format : name)
  );
}

/** One pattern of a player's release files filter: a file it fits, and whether it leaves files out (`!`). */
type FilePattern = { out: boolean; fits: (name: string) => boolean };

/**
 * A player's release files filter, as Quiver Launcher 3's release asset filter read it and more: patterns separated by
 * commas or new lines. Plain text is found anywhere in a file's name; with `*` (any text) or `?` (one character) it must
 * fit the whole name, so `*portable*x64*` fits `Game_portable_1.0_x64.zip`; `/…/` is a regular expression. One that
 * starts with `!` leaves the files it fits out. Never minds capitals. `bad` holds the patterns that aren't valid.
 */
export function parseFileFilter(filter: string | undefined): { patterns: FilePattern[]; bad: string[] } {
  const patterns: FilePattern[] = [];
  const bad: string[] = [];
  for (const part of (filter ?? "").split(/[,\n]/)) {
    const text = part.trim();
    const out = text.startsWith("!");
    const body = (out ? text.slice(1) : text).trim();
    if (!body) {
      if (out) bad.push(text);
      continue;
    }
    const regex = /^\/(.+)\/([a-z]*)$/i.exec(body);
    if (regex) {
      try {
        const re = new RegExp(regex[1], regex[2].replace(/[gyi]/gi, "") + "i");
        patterns.push({ out, fits: (name) => re.test(name) });
      } catch {
        bad.push(text);
      }
      continue;
    }
    if (/[*?]/.test(body)) {
      const re = new RegExp(`^${body.replace(/[.+^${}()|[\]\\/]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "is");
      patterns.push({ out, fits: (name) => re.test(name) });
      continue;
    }
    const lower = body.toLowerCase();
    patterns.push({ out, fits: (name) => name.toLowerCase().includes(lower) });
  }
  return { patterns, bad };
}

/** Whether a release file passes a player's release files filter (`parseFileFilter`): any file, without one. */
export function fileWanted(name: string, filter: string | undefined): boolean {
  const { patterns } = parseFileFilter(filter);
  const wanted = patterns.filter((p) => !p.out);
  return (!wanted.length || wanted.some((p) => p.fits(name))) && !patterns.some((p) => p.out && p.fits(name));
}

/** The release files a player's release files filter keeps: all of them, without one. */
export const wantedFiles = <A extends Pick<Asset, "filename">>(assets: A[], filter: string | undefined): A[] =>
  filter?.trim() ? assets.filter((a) => fileWanted(a.filename, filter)) : assets;
