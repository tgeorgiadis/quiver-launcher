import { describe, expect, it, test } from "vitest";
import type { Asset, Os } from "@quiverlauncher/api";
import { assetFilterFor, bestAssets, fileWanted, formatChoices, hasBuildFor, installable, installedFormat, installFormat, installPreference, keepFormat, otherSystems, parseFileFilter, pickedBefore, releaseFor, runsHere, wantedFiles } from "./assets";

const asset = (filename: string, os: Asset["os"], architecture: Asset["architecture"] = "x64"): Asset => ({
  id: filename, url: `https://example.com/${filename}`, filename, os, architecture, format: "",
});

test("picks this platform's archive over installers, checksums and other systems", () => {
  const files = [
    asset("Game-linux.AppImage", "linux"),
    asset("Game-win64.exe", "windows"),
    asset("Game-win64.zip", "windows"),
    asset("Game-win64.zip.sha256", "windows"),
    asset("Game-win-arm64.zip", "windows", "arm64"),
  ];
  expect(bestAssets(files, "windows", "x64").map((a) => a.filename)).toEqual(["Game-win64.zip"]);
  expect(bestAssets(files, "windows", "arm64").map((a) => a.filename)).toEqual(["Game-win-arm64.zip"]);
});

test("installs tarballs however they're packed, and RAR archives, after zip and 7z", () => {
  const packed = ["Game-linux.tar.xz", "Game-linux.tar.bz2", "Game-linux.tar.zst", "Game-linux.tbz", "Game-linux.tar", "Game-linux.rar"];
  for (const name of packed) expect(bestAssets([asset(name, "linux")], "linux", "x64").map((a) => a.filename)).toEqual([name]);
  expect(bestAssets([asset("Game-linux.tar.xz", "linux"), asset("Game-linux.zip", "linux")], "linux", "x64").map((a) => a.filename)).toEqual(["Game-linux.zip"]);
  expect(assetFilterFor("GameB-Linux.tar.xz", ["GameA-Linux.tar.xz", "GameB-Linux.tar.xz"])).toBe("gameb");
});

test("applies the catalog's file filter and leaves real ties to the player", () => {
  const files = [asset("Game-vulkan.zip", "windows"), asset("Game-dx12.zip", "windows")];
  expect(bestAssets(files, "windows", "x64")).toHaveLength(2);
  expect(bestAssets(files, "windows", "x64", "DX12").map((a) => a.filename)).toEqual(["Game-dx12.zip"]);
});

test("falls back to unplaced files, and to Windows builds on Linux", () => {
  const files = [asset("Game.zip", "unknown", "unknown"), asset("Game-mac.zip", "macos")];
  expect(bestAssets(files, "windows", "x64").map((a) => a.filename)).toEqual(["Game.zip"]);
  expect(bestAssets([asset("Game-win64.zip", "windows")], "linux", "x64")).toHaveLength(1);
});

test("never offers a release's source archives, so Linux falls back to the Windows build", () => {
  // openjade's release: its libraries' sources name no system, which put them ahead of the Windows build on Linux.
  const files = [
    asset("ffmpeg-sources.zip", "unknown", "unknown"),
    asset("openal-sources.zip", "unknown", "unknown"),
    asset("ffmpeg-android-sources.zip", "android", "unknown"),
    asset("openjade-arm64.apk", "android", "arm64"),
    asset("openjade-windows-x64.zip", "windows"),
  ];
  expect(bestAssets(files, "linux", "x64").map((a) => a.filename)).toEqual(["openjade-windows-x64.zip"]);
  expect(bestAssets(files, "macos", "arm64")).toEqual([]);
  expect(installable(files, "linux").map((a) => a.filename)).toEqual(["openjade-windows-x64.zip"]);
});

test("takes files a host names without an extension, after ones that have one", () => {
  // GitLab names a release's files as their links are titled.
  const gitlab = asset("Game-v0.9.2-Windows-RelWithDebInfo", "windows", "unknown");
  expect(bestAssets([gitlab, asset("Game-v0.9.2-macOS-Release", "macos", "unknown")], "windows", "x64")).toEqual([gitlab]);
  expect(bestAssets([gitlab, asset("Game-v0.9.2-win.zip", "windows", "unknown")], "windows", "x64").map((a) => a.filename)).toEqual(["Game-v0.9.2-win.zip"]);
  expect(bestAssets([asset("game.x86_64", "linux")], "linux", "x64")).toHaveLength(1);
  // A file with an extension Quiver can't install is still left out.
  expect(bestAssets([asset("Game-1.0.pkg", "macos"), asset("Game-1.0.deb", "linux")], "macos", "x64")).toEqual([]);
});

test("a Mac disk image installs on a Mac, and nowhere else", () => {
  const dmg = asset("Game-macOS-arm64.dmg", "macos", "arm64");
  expect(bestAssets([dmg], "macos", "arm64")).toEqual([dmg]);
  expect(installable([dmg], "macos")).toEqual([dmg]);
  // An archive of the same build comes first, as before.
  const zip = asset("Game-macOS-arm64.zip", "macos", "arm64");
  expect(bestAssets([dmg, zip], "macos", "arm64")).toEqual([zip]);
  // One the site couldn't place is still a Mac's alone: never offered to pick on another system.
  const unplaced = asset("Game.dmg", "unknown", "unknown");
  for (const os of ["windows", "linux", "android"] as const) expect(installable([dmg, unplaced], os)).toEqual([]);
  expect(bestAssets([dmg], "macos", "x64")).toEqual([]);
  expect(installFormat("Game.dmg")).toBe("archive");
});

test("every file this computer could install, for the player to pick when none is marked for it", () => {
  const files = [asset("Game-mac.zip", "macos", "arm64"), asset("Game.zip.sha256", "macos"), asset("Game-1.0.msi", "linux"), asset("Game.apk", "android")];
  expect(bestAssets(files, "windows", "x64")).toEqual([]);
  expect(installable(files, "windows").map((a) => a.filename)).toEqual(["Game-mac.zip", "Game-1.0.msi"]);
  expect(installable(files, "linux").map((a) => a.filename)).toEqual(["Game-mac.zip"]);
});

test("a file picked among several is found again in later releases", () => {
  const files = ["GameA-v1.2.0-windows-x64.zip", "GameB-v1.2.0-windows-x64.zip", "Collection-Extras-1.2-windows.zip"];
  expect(assetFilterFor(files[1], files)).toBe("gameb");
  expect(assetFilterFor(files[2], files)).toBe("collection-extras");
  // It still matches the next release's file.
  expect("GameB-v1.3.0-windows-x64.zip".toLowerCase()).toContain(assetFilterFor(files[1], files));
  // Platform words name the computer, not the app, so the pick holds on another computer too.
  expect(assetFilterFor("GameB-Linux.zip", ["GameA-Linux.zip", "GameB-Linux.zip"])).toBe("gameb");
  // No part of its own: the whole name.
  expect(assetFilterFor("Game-1.0.zip", ["Game-1.0.zip", "GameDeluxe-1.0.zip"])).toBe("game-1.0.zip");
});

test("an update takes the file picked before, and asks again when it can't tell which that is", () => {
  const picked = ["Game-vulkan-1.2.zip", "Game-dx12-1.2.zip"];
  const pick = assetFilterFor(picked[1], picked);
  const next = [asset("Game-vulkan-1.3.zip", "windows"), asset("Game-dx12-1.3.zip", "windows")];
  expect(pickedBefore(next, pick)?.filename).toBe("Game-dx12-1.3.zip");
  // Renamed since, or now in more than one file: the player picks again.
  expect(pickedBefore([asset("Game-d3d-1.3.zip", "windows"), next[0]], pick)).toBeUndefined();
  expect(pickedBefore([...next, asset("Game-dx12-debug-1.3.zip", "windows")], pick)).toBeUndefined();
  expect(pickedBefore(next, undefined)).toBeUndefined();
});

test("a Flatpak bundle installs on Linux, after an AppImage", () => {
  expect(bestAssets([asset("Game-x86_64.flatpak", "linux"), asset("Game-win64.zip", "windows")], "linux", "x64").map((a) => a.filename)).toEqual(["Game-x86_64.flatpak"]);
  expect(bestAssets([asset("Game.flatpak", "linux"), asset("Game.AppImage", "linux")], "linux", "x64").map((a) => a.filename)).toEqual(["Game.AppImage"]);
  expect(assetFilterFor("GameB-1.0.flatpak", ["GameA-1.0.flatpak", "GameB-1.0.flatpak"])).toBe("gameb");
});

test("a Windows installer (MSI) installs on Windows when there's nothing to unpack, and never elsewhere", () => {
  const msi = asset("Game-1.0-x64.msi", "windows");
  const zip = asset("Game-1.0-win64.zip", "windows");
  expect(bestAssets([msi, zip], "windows", "x64").map((a) => a.filename)).toEqual(["Game-1.0-win64.zip"]);
  expect(bestAssets([msi, asset("Game-1.0-x64.exe", "windows")], "windows", "x64").map((a) => a.filename)).toEqual(["Game-1.0-x64.exe"]);
  expect(bestAssets([msi], "windows", "x64").map((a) => a.filename)).toEqual(["Game-1.0-x64.msi"]);
  // Linux runs Windows builds through Wine, but not Windows Installer.
  expect(bestAssets([msi], "linux", "x64")).toEqual([]);
  expect(bestAssets([msi, zip], "linux", "x64").map((a) => a.filename)).toEqual(["Game-1.0-win64.zip"]);
  expect(assetFilterFor("GameB-1.0.msi", ["GameA-1.0.msi", "GameB-1.0.msi"])).toBe("gameb");
});

test("a release whose only file is a Windows script (an installer that builds the app) installs on Windows only", () => {
  const script = asset("GT5-Installer.bat", "windows", "unknown");
  expect(bestAssets([script], "windows", "x64").map((a) => a.filename)).toEqual(["GT5-Installer.bat"]);
  expect(bestAssets([asset("Start.cmd", "windows", "unknown")], "windows", "x64").map((a) => a.filename)).toEqual(["Start.cmd"]);
  // A program or an archive comes first.
  expect(bestAssets([script, asset("Game-win64.zip", "windows")], "windows", "x64").map((a) => a.filename)).toEqual(["Game-win64.zip"]);
  expect(bestAssets([script, asset("Game.exe", "windows")], "windows", "x64").map((a) => a.filename)).toEqual(["Game.exe"]);
  // Wine has no PowerShell, which these scripts mostly use.
  expect(bestAssets([script], "linux", "x64")).toEqual([]);
  expect(runsHere(script, "linux", "x64")).toBe(false);
  expect(installFormat("GT5-Installer.bat")).toBe("executable");
});

test("an update installs the kind it installed before", () => {
  const files = [asset("Game-2.0-x64.msi", "windows"), asset("Game-2.0-win64.zip", "windows")];
  expect(bestAssets(files, "windows", "x64", undefined, "msi").map((a) => a.filename)).toEqual(["Game-2.0-x64.msi"]);
  expect(bestAssets(files, "windows", "x64", undefined, "files").map((a) => a.filename)).toEqual(["Game-2.0-win64.zip"]);
  expect(bestAssets([files[0]], "windows", "x64", undefined, "files")).toEqual([]);
  expect(bestAssets([files[1]], "windows", "x64", undefined, "msi")).toEqual([]);
});

test("usage data names the kind of file installed", () => {
  expect(["Game.msi", "Game.flatpak", "Game-Flatpak.zip", "Game.AppImage", "Game.tar.xz", "Game.zip", "Game.exe", "game"].map(installFormat)).toEqual([
    "msi", "flatpak", "flatpak", "appimage", "archive", "archive", "executable", "executable",
  ]);
});

test("Android installs its APKs, and only Android does", () => {
  const files = [
    asset("Game-arm64-v8a.apk", "android", "arm64"),
    asset("Game-armeabi-v7a.apk", "android", "arm"),
    asset("Game-win64.zip", "windows"),
    asset("Game.zip", "unknown", "unknown"),
  ];
  expect(bestAssets(files, "android", "arm64").map((a) => a.filename)).toEqual(["Game-arm64-v8a.apk"]);
  expect(bestAssets([asset("Game.apk", "android", "unknown")], "android", "arm64")).toHaveLength(1);
  expect(bestAssets([asset("Game.zip", "unknown", "unknown")], "android", "arm64")).toEqual([]);
  expect(bestAssets(files, "windows", "x64").map((a) => a.filename)).toEqual(["Game-win64.zip"]);
  expect(installFormat("Game.apk")).toBe("apk");
  // The player can still pick a zip nobody marked for Android, as it may have an APK in it.
  expect(installable([asset("Game.zip", "unknown", "unknown")], "android")).toHaveLength(1);
  expect(installable([asset("Game.exe", "windows"), asset("Game.AppImage", "linux")], "android")).toEqual([]);
});

test("a file the player can install from the Releases tab is one this computer runs", () => {
  expect(runsHere(asset("Game-win64.zip", "windows"), "windows", "x64")).toBe(true);
  expect(runsHere(asset("Game-win32.zip", "windows", "x86"), "windows", "x64")).toBe(true);
  expect(runsHere(asset("Game.zip", "unknown", "unknown"), "windows", "x64")).toBe(true);
  // Linux runs Windows builds through Wine; Windows doesn't run Linux ones.
  expect(runsHere(asset("Game-win64.zip", "windows"), "linux", "x64")).toBe(true);
  expect(runsHere(asset("Game-linux-x64.tar.gz", "linux"), "windows", "x64")).toBe(false);
  expect(runsHere(asset("Game-win-arm64.zip", "windows", "arm64"), "windows", "x64")).toBe(false);
  expect(runsHere(asset("Game-win64.zip.sha256", "windows"), "windows", "x64")).toBe(false);
  expect(runsHere(asset("Game-1.0-x64.msi", "windows"), "linux", "x64")).toBe(false);
});

test("the Windows build the player chose on Linux comes first, and its updates keep to it", () => {
  const files = [asset("Game-linux.AppImage", "linux"), asset("Game-win64.zip", "windows"), asset("Game-1.0-x64.msi", "windows")];
  const names = (list: Asset[]) => list.map((a) => a.filename);
  expect(names(bestAssets(files, "linux", "x64"))).toEqual(["Game-linux.AppImage"]);
  expect(names(bestAssets(files, "linux", "x64", undefined, "files", "windows"))).toEqual(["Game-win64.zip"]);
  // Back to Linux's, and a release with no Windows build: Linux's.
  expect(names(bestAssets(files, "linux", "x64", undefined, "files", "linux"))).toEqual(["Game-linux.AppImage"]);
  expect(names(bestAssets([files[0]], "linux", "x64", undefined, "files", "windows"))).toEqual(["Game-linux.AppImage"]);
  // A system this computer can't run isn't one to prefer.
  expect(names(bestAssets(files, "windows", "x64", undefined, undefined, "linux"))).toEqual(["Game-win64.zip"]);
});

test("a release has the build the player chose to get when that's what installing it would take", () => {
  const linux = asset("Game-linux.AppImage", "linux");
  const windows = asset("Game-win64.zip", "windows");
  const unplaced = asset("Game.zip", "unknown");
  expect(hasBuildFor([linux, windows], "linux", "x64", "windows")).toBe(true);
  expect(hasBuildFor([linux, windows], "linux", "x64", "linux")).toBe(true);
  // Linux's alone: choosing Windows' would install Linux's.
  expect(hasBuildFor([linux], "linux", "x64", "windows")).toBe(false);
  expect(hasBuildFor([windows], "linux", "x64", "linux")).toBe(false);
  // A file the site couldn't place could be either, as Get takes it for either.
  expect(hasBuildFor([unplaced], "linux", "x64", "windows")).toBe(true);
  expect(hasBuildFor([linux, unplaced], "linux", "x64", "windows")).toBe(false);
  // Windows Installer doesn't run through Wine.
  expect(hasBuildFor([linux, asset("Game-1.0-x64.msi", "windows")], "linux", "x64", "windows")).toBe(false);
});

describe("releaseFor", () => {
  const build = (version: string, ...systems: Os[]) => ({ version, assets: systems.map((os) => asset(os === "linux" ? `Game-${version}.AppImage` : `Game-${version}-${os}.zip`, os)) });
  // As Wario Land 4's: the newest release is Linux's alone.
  const releases = [build("linux-v0.1.0", "linux"), build("v0.3.2", "windows"), build("v0.3.1", "windows")];

  it("passes over another system's release", () => {
    expect(releaseFor(releases, "windows", "x64")?.version).toBe("v0.3.2");
    expect(releaseFor(releases, "windows", "x64", { platform: "windows", kind: "files" })?.version).toBe("v0.3.2");
  });

  it("finds nothing when no release has a build for it", () => {
    expect(releaseFor([build("linux-v0.1.0", "linux")], "windows", "x64", { platform: "windows" })).toBeUndefined();
  });

  it("keeps a Linux install to the build it has", () => {
    const windowsNewest = [build("v2", "windows"), build("v1", "linux")];
    expect(releaseFor(windowsNewest, "linux", "x64", { platform: "linux" })?.version).toBe("v1");
    expect(releaseFor(releases, "linux", "x64", { platform: "windows" })?.version).toBe("v0.3.2");
    expect(releaseFor([build("v1", "linux")], "linux", "x64", { platform: "windows" })).toBeUndefined();
  });

  it("lets Linux take Windows' build where no release has its own, or for a new install", () => {
    expect(releaseFor([build("v2", "windows")], "linux", "x64", { platform: "linux" })?.version).toBe("v2");
    expect(releaseFor([build("v2", "windows"), build("v1", "linux")], "linux", "x64")?.version).toBe("v2");
  });
});

test("otherSystems names the systems of a release with nothing for this computer", () => {
  const linux = asset("Game.AppImage", "linux");
  const windows = asset("Game-win.zip", "windows");
  expect(otherSystems([linux], "windows", "x64")).toEqual(["linux"]);
  expect(otherSystems([linux, asset("Game.apk", "android")], "windows", "x64")).toEqual(["linux", "android"]);
  // Nothing to say of one that runs here, through Wine, on another architecture, or with no files.
  expect(otherSystems([linux, windows], "windows", "x64")).toEqual([]);
  expect(otherSystems([windows], "linux", "x64")).toEqual([]);
  expect(otherSystems([windows], "windows", "arm64")).toEqual([]);
  expect(otherSystems([], "windows", "x64")).toEqual([]);
  // Nor do a checksum or a file with no platform count as a system.
  expect(otherSystems([linux, asset("Game.sha256", "windows"), asset("art.png", "unknown")], "windows", "x64")).toEqual(["linux"]);
});

test("Android takes an APK an app ships zipped, as Ghostship does", () => {
  const files = [
    asset("Nautilus-Alfa-Android.zip", "android", "unknown"),
    asset("Nautilus-Alfa-Linux.zip", "linux", "unknown"),
    asset("Nautilus-Alfa-Win64.zip", "windows", "unknown"),
    asset("Nautilus-Alfa-iOS.zip", "ios", "unknown"),
  ];
  expect(bestAssets(files, "android", "arm64").map((a) => a.filename)).toEqual(["Nautilus-Alfa-Android.zip"]);
  expect(bestAssets(files, "windows", "x64").map((a) => a.filename)).toEqual(["Nautilus-Alfa-Win64.zip"]);
  // A bare APK still comes first.
  expect(bestAssets([...files, asset("Ghostship.apk", "android", "unknown")], "android", "arm64").map((a) => a.filename)).toEqual(["Ghostship.apk"]);
  // A release with no Android build: every archive is offered for the player to pick.
  expect(installable(files.slice(1), "android")).toHaveLength(3);
});

describe("the player's release files filter", () => {
  const names = ["EXIT1-portable-1.0-x64.zip", "EXIT2-portable-1.0-x64.zip", "EXIT1-setup-1.0-x64.exe", "EXIT1-debug-1.0-x64.zip"];
  const kept = (filter: string) => names.filter((n) => fileWanted(n, filter));

  test("plain text matches anywhere in the name, whatever the capitals, as Quiver Launcher 3's did", () => {
    expect(kept("exit1")).toEqual([names[0], names[2], names[3]]);
    expect(kept("")).toEqual(names);
    expect(kept("  ")).toEqual(names);
  });

  test("* and ? match the whole name", () => {
    expect(kept("*portable*x64*")).toEqual([names[0], names[1]]);
    expect(kept("EXIT?-setup*")).toEqual([names[2]]);
    // Over the whole name: without a * at the end, a pattern must end where the name does.
    expect(kept("EXIT1*portable")).toEqual([]);
    // Dots and other regular expression characters are themselves.
    expect(fileWanted("Game.v1.zip", "Game.v1.*")).toBe(true);
    expect(fileWanted("GameXv1.zip", "Game.v1.*")).toBe(false);
  });

  test("several patterns, any of which keeps a file, and ! leaves files out", () => {
    expect(kept("EXIT2, setup")).toEqual([names[1], names[2]]);
    expect(kept("EXIT1, !debug")).toEqual([names[0], names[2]]);
    expect(kept("!debug")).toEqual([names[0], names[1], names[2]]);
    expect(kept("EXIT1\n!*.exe")).toEqual([names[0], names[3]]);
  });

  test("/…/ is a regular expression, and invalid ones are said", () => {
    expect(kept("/^exit1-(portable|setup)/")).toEqual([names[0], names[2]]);
    expect(kept("!/debug|setup/")).toEqual([names[0], names[1]]);
    expect(parseFileFilter("/(unclosed/, ok, !").bad).toEqual(["/(unclosed/", "!"]);
    expect(parseFileFilter("EXIT1, *x64*, /a+/").bad).toEqual([]);
  });

  test("it narrows what installs, before the catalog's own filter and the platform", () => {
    const files = [asset("EXIT1-win.zip", "windows"), asset("EXIT2-win.zip", "windows"), asset("EXIT1-linux.tar.gz", "linux")];
    expect(bestAssets(wantedFiles(files, "EXIT2"), "windows", "x64").map((a) => a.filename)).toEqual(["EXIT2-win.zip"]);
    expect(wantedFiles(files, undefined)).toBe(files);
    // A release with no file the filter keeps has nothing here: an update skips it for an older one that has.
    const releases = [
      { version: "2", assets: [asset("EXIT1-win-2.zip", "windows")] },
      { version: "1", assets: [asset("EXIT1-win-1.zip", "windows"), asset("EXIT2-win-1.zip", "windows")] },
    ];
    expect(releaseFor(releases, "windows", "x64", { files: "EXIT2" })?.version).toBe("1");
    expect(releaseFor(releases, "windows", "x64", { files: "EXIT2", platform: "windows" })?.version).toBe("1");
    expect(releaseFor(releases, "windows", "x64")?.version).toBe("2");
  });
});

describe("an AppImage beside an archive, as Birdman 64 releases", () => {
  // Birdman 64 v1.5.1's files.
  const files = [
    asset("Birdman64-android-arm64.apk", "android", "arm64"),
    asset("birdman64-linux-x64.tar.gz", "linux"),
    asset("Birdman64-windows-x64-debug-symbols.pdb", "windows"),
    asset("Birdman64-windows-x64.zip", "windows"),
    asset("Birdman64-x86_64.AppImage", "linux"),
    asset("SHA256SUMS-linux.txt", "unknown", "unknown"),
  ];
  const names = (list: Asset[]) => list.map((a) => a.filename);

  it("offers both on Linux, the archive first", () => {
    expect(names(bestAssets(files, "linux", "x64"))).toEqual(["birdman64-linux-x64.tar.gz"]);
    expect(names(formatChoices(files, "linux", "x64"))).toEqual(["birdman64-linux-x64.tar.gz", "Birdman64-x86_64.AppImage"]);
    // Nothing more to offer elsewhere, nor where there's no archive, nor for Windows' build through Wine.
    expect(names(formatChoices(files, "windows", "x64"))).toEqual(["Birdman64-windows-x64.zip"]);
    expect(names(formatChoices([files[4]], "linux", "x64"))).toEqual(["Birdman64-x86_64.AppImage"]);
    expect(names(formatChoices(files, "linux", "x64", undefined, "files", "windows"))).toEqual(["Birdman64-windows-x64.zip"]);
  });

  it("leaves out an AppImage that suits this computer less, or that the catalog's filter does", () => {
    const arm = [asset("Game-linux-x64.tar.gz", "linux"), asset("Game-aarch64.AppImage", "linux", "arm64"), asset("Game.AppImage", "linux", "unknown")];
    expect(names(formatChoices(arm, "linux", "x64"))).toEqual(["Game-linux-x64.tar.gz"]);
    expect(names(formatChoices(files, "linux", "x64", "linux-x64"))).toEqual(["birdman64-linux-x64.tar.gz"]);
  });

  it("keeps the player's pick by its format in later releases", () => {
    const all = names(installable(files, "linux"));
    expect(assetFilterFor("Birdman64-x86_64.AppImage", all)).toBe(".appimage");
    expect(assetFilterFor("birdman64-linux-x64.tar.gz", all)).toBe(".tar.gz");
    const next = [asset("birdman64-1.6-linux-x64.tar.gz", "linux"), asset("Birdman64-1.6-x86_64.AppImage", "linux")];
    expect(pickedBefore(next, ".appimage")?.filename).toBe("Birdman64-1.6-x86_64.AppImage");
    expect(pickedBefore(next, ".tar.gz")?.filename).toBe("birdman64-1.6-linux-x64.tar.gz");
  });

  it("an update keeps to the kind installed: as saved, else as the file picked or the program it starts says", () => {
    const both = formatChoices(files, "linux", "x64");
    const app = (more: { format?: string; executables?: string[] }) => ({ executables: ["birdman64"], ...more });
    expect(installedFormat(app({ format: "appimage" }))).toBe("appimage");
    expect(installedFormat(app({}))).toBe("archive");
    expect(installedFormat(app({ executables: ["Birdman64-x86_64.AppImage"] }))).toBe("appimage");
    expect(installedFormat(app({}), both[1])).toBe("appimage");
    // A Windows build through Wine is no Linux kind: what it starts says.
    expect(installedFormat(app({ format: "executable" }))).toBe("archive");
    expect(names(keepFormat(both, "archive"))).toEqual(["birdman64-linux-x64.tar.gz"]);
    expect(names(keepFormat(both, "appimage"))).toEqual(["Birdman64-x86_64.AppImage"]);
    // Nothing of that kind: what there is.
    expect(names(keepFormat(both, "flatpak"))).toEqual(names(both));
  });

  it("offers a Flatpak bundle too, and takes the kind the player prefers without asking", () => {
    const three = [...files, asset("Birdman64-x86_64.flatpak", "linux")];
    expect(names(formatChoices(three, "linux", "x64"))).toEqual(["birdman64-linux-x64.tar.gz", "Birdman64-x86_64.AppImage", "Birdman64-x86_64.flatpak"]);
    expect(names(formatChoices(three, "linux", "x64", undefined, undefined, undefined, "flatpak"))).toEqual(["Birdman64-x86_64.flatpak"]);
    expect(names(formatChoices(three, "linux", "x64", undefined, undefined, undefined, "appimage"))).toEqual(["Birdman64-x86_64.AppImage"]);
    // Preferred, but not in this release: the player picks from what there is.
    expect(names(formatChoices(files, "linux", "x64", undefined, undefined, undefined, "flatpak"))).toHaveLength(2);
    expect(installPreference({})).toBe("automatic");
    expect(installPreference({ preferFlatpak: true })).toBe("flatpak");
    expect(installPreference({ preferFlatpak: true, preferredInstallFormat: "archive" })).toBe("archive");
  });
});
