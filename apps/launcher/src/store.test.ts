import { describe, expect, it } from "vitest";
import type { Entry } from "@quiverlauncher/api";
import { mergedInto, withNewer, sortPlan, systemFolder, appsRightIn, consoleFolderChoice, consoleFolderChoices, consoleHome, consoleHomePath, wholePath, withOwnConsoles, adoptedInstall, launchAcross, appRef, appsFolders, groupFolder, joinPath, rootOf, unsortedApps, folderClash, keptWhereTheyAre, ownedBy, bringsAlong, catalogMatch, declinedUpdate, earlyGet, earlyGetOffer, earlyKey, earlyOffer, earlyRelease, earlyUpdate, filesAddable, folderNameOf, renamable, folderGone, forHereKey, hasUpdate, importedPlaylists, importedTags, removedTags, withAllTags, withReplaced, markedInApps, retagged, withOldPictures, installFiles, keptInstall, locatable, looseInstalls, mayUpdate, movableApps, movedInside, noProgram, notOfferedYet, oncePerFolder, twinsOf, withCopiesIn, withTwins, playedRef, relocatedInstall, skipped, uniqueFiles, updateFor, mainRelease, onlyPrereleases, updatesOf, usableCatalog, wantsPrereleases, withEarlyFor, withMainRelease, withPrereleases, installedAs, setupAsked, versionKnown, type ImportedApp, type LibraryItem } from "./store";
import type { OldApp, OldFilter } from "./native";

const entry = {
  id: "port",
  slug: "test-port",
  launcher: { folderName: "TestPort", preferredExecutables: { linux: ["port.sh"] } },
  verified: { version: "v1.2.0", releasedAt: 20 },
} as unknown as Entry;

describe("locating an install", () => {
  const found = { dir: "/new/TestPort", version: "v2.0.0", folder: "TestPort", executables: ["port.sh"] };
  const gone = { error: "This app's folder isn't there any more." };

  it("is offered with no install here, or one that lost its folder", () => {
    expect(locatable("port", undefined, undefined)).toBe(true);
    expect(locatable("port", found, undefined)).toBe(false);
    expect(locatable("port", found, { error: "The download failed." })).toBe(false);
    expect(folderGone(gone)).toBe(true);
    expect(locatable("port", found, gone)).toBe(true);
  });

  it("knows when no program was found, which lets the player choose one", () => {
    expect(noProgram({ error: "Couldn't find a program to start in this app's folder." })).toBe(true);
    expect(noProgram(gone)).toBe(false);
    expect(noProgram(undefined)).toBe(false);
  });

  it("isn't offered during a download, or for the player's own files", () => {
    expect(locatable("port", undefined, { id: "port", phase: "downloading", received: 0 } as never)).toBe(false);
    expect(locatable("port", { ...found, local: true }, gone)).toBe(false);
  });

  it("keeps what the player chose, and nothing about the copy that's gone", () => {
    const launch = { command: "--fullscreen" };
    const now = { version: "v1.0.0", folder: "Old", executables: [], wine: true as const, checksum: "sha256:a", unverified: true as const, installer: "msi" as const, program: "/old/port", playTime: 60, updates: "pinned" as const, launch };
    expect(relocatedInstall(now, found)).toEqual({ ...found, playTime: 60, updates: "pinned", launch });
    expect(relocatedInstall(undefined, found)).toEqual(found);
  });
});

describe("adoptedInstall", () => {
  it("keeps a Quiver Launcher 3 install where it is", () => {
    expect(adoptedInstall({ name: "Test Port", provider: "github", dir: "/old/Apps/TestPort", version: "v1.2.0" }, entry, "linux")).toEqual({
      dir: "/old/Apps/TestPort",
      version: "v1.2.0",
      folder: "TestPort",
      executables: ["port.sh"],
    });
  });

  it("keeps running it in the prefix 3.x ran it in, on Linux", () => {
    const old = { name: "Test Port", provider: "github", dir: "/old/Apps/TestPort", version: "v1.2.0" };
    expect(adoptedInstall({ ...old, prefix: ".steam-compat-data" }, entry, "linux")?.launch).toEqual({ prefix: ".steam-compat-data" });
    expect(adoptedInstall({ ...old, prefix: "/prefixes/port", runner: "wine" }, entry, "linux")?.launch).toEqual({ prefix: "/prefixes/port", runner: { kind: "wine" } });
    expect(adoptedInstall({ ...old, prefix: ".steam-compat-data", runner: "/protons/GE" }, entry, "linux")?.launch).toEqual({ prefix: ".steam-compat-data", runner: { kind: "proton", path: "/protons/GE" } });
    expect(adoptedInstall({ ...old, prefix: ".wine-prefix" }, entry, "windows")?.launch).toBeUndefined();
  });

  it("keeps the prefix when an update makes it a Windows build, and only the flags otherwise", () => {
    const old = { executable: "port.exe", runner: { kind: "wine" as const }, prefix: ".wine-prefix", command: "--fullscreen" };
    expect(launchAcross(old, true)).toEqual({ command: "--fullscreen", prefix: ".wine-prefix" });
    expect(launchAcross(old, false)).toEqual({ command: "--fullscreen" });
    expect(launchAcross({ executable: "port.exe" }, true)).toBeUndefined();
  });

  it("brings one 3.x didn't know the version of up to date", () => {
    const install = adoptedInstall({ name: "Test Port", provider: "github", dir: "/old/Apps/TestPort", version: "0.0.0" }, entry, "linux");
    expect(install?.version).toBe("0.0.0");
    expect(mayUpdate(entry, install)).toBe(true);
  });

  it("is offered only newer releases, by version number, as it has no release date", () => {
    const at = (version: string) => adoptedInstall({ name: "Test Port", provider: "github", dir: "/old/Apps/TestPort", version }, entry, "linux");
    expect(mayUpdate(entry, at("v1.1.9"))).toBe(true);
    expect(mayUpdate(entry, at("v1.10.0"))).toBe(false);
    // Unverified in 3.x, newer than the verified one: never an update back to it.
    expect(mayUpdate({ ...entry, verified: { version: "v0.1.6", releasedAt: 20 } } as unknown as Entry, at("v0.1.7"))).toBe(false);
  });

  it("starts the program a Windows installer put on the computer", () => {
    const old = { name: "Test Port", provider: "github", dir: "C:\\Old\\Apps\\TestPort", version: "v1.0", program: "C:\\Program Files\\Port\\port.exe" };
    expect(adoptedInstall(old, entry, "windows")).toMatchObject({ installer: "msi", program: old.program, executables: [] });
  });

  it("has nothing to keep for an app 3.x hadn't installed", () => {
    expect(adoptedInstall({ name: "Test Port", provider: "github" }, entry, "linux")).toBeUndefined();
  });
});

describe("catalogMatch", () => {
  // One repository's two games: the catalog's list keeps the last for the repository.
  const ids = new Map([
    ["github:mstan/rubysapphire", { id: "sapphire" }],
    ["id:ruby", { id: "ruby" }],
    ["id:sapphire", { id: "sapphire" }],
  ]);
  const old = { name: "Pokemon Ruby", provider: "github", repository: "MStan/RubySapphire" };

  it("tells apart the apps of one repository by the entry 3.x knew", () => {
    expect(catalogMatch({ ...old, catalogId: "ruby" }, ids)?.id).toBe("ruby");
    expect(catalogMatch({ ...old, catalogId: "sapphire" }, ids)?.id).toBe("sapphire");
  });

  it("goes by the repository when 3.x's entry isn't known or isn't in the catalog now", () => {
    expect(catalogMatch(old, ids)?.id).toBe("sapphire");
    expect(catalogMatch({ ...old, catalogId: "gone" }, ids)?.id).toBe("sapphire");
    expect(catalogMatch({ name: "Other", provider: "github", repository: "someone/other" }, ids)).toBeUndefined();
  });

  it("finds the catalog's app under the repository's name now, when it moved since 3.x knew it", () => {
    const listed = new Map([["github:2ship2harkinian/2ship2harkinian", { id: "2ship" }]]);
    const moved = { name: "The Legend of Zelda: Majora's Mask", provider: "github", repository: "harbourmasters/2ship2harkinian" };
    expect(catalogMatch(moved, listed)).toBeUndefined();
    expect(catalogMatch(moved, listed, "2Ship2Harkinian/2ship2harkinian")?.id).toBe("2ship");
    // Its old name, when the catalog still lists it so, wins.
    expect(catalogMatch(old, ids, "someone/else")?.id).toBe("sapphire");
  });
});

describe("keptInstall", () => {
  const adopted = { dir: "/old/Apps/Ruby", version: "v1.0", folder: "Ruby", executables: [] };

  it("takes 3.x's install for an app with none", () => {
    expect(keptInstall(undefined, adopted)).toBe(adopted);
  });

  it("leaves one downloaded here since, or updated from 3.x's where it is", () => {
    const downloaded = { version: "v2.0", folder: "ruby", executables: [] };
    expect(keptInstall(downloaded, adopted)).toBe(downloaded);
    const updated = { ...adopted, version: "v2.0" };
    expect(keptInstall(updated, adopted)).toBe(updated);
  });

  it("corrects another of 3.x's folders, keeping what the player did here", () => {
    const wrong = { dir: "/old/Apps/Sapphire", version: "v1.1", folder: "Ruby", executables: [], playTime: 60 };
    expect(keptInstall(wrong, adopted)).toEqual({ ...adopted, playTime: 60 });
  });
});

describe("looseInstalls", () => {
  const item = (id: string, more: Partial<LibraryItem> = {}) => ({ id, slug: id, addedAt: 1, ...more }) as LibraryItem;
  const ids = new Map([["id:port", { id: "port" }]]);
  const old = { name: "Test Port", provider: "github", repository: "quiver/test-port", catalogId: "port", dir: "/old/Apps/TestPort", version: "v1.0" };
  const catalog = { port: entry };

  it("finds 3.x's install of an app in the library that has none here", () => {
    expect(looseInstalls([old], ids, [item("port")], {}, catalog, "linux")).toEqual({ port: { dir: old.dir, version: "v1.0", folder: "TestPort", executables: ["port.sh"] } });
  });

  it("finds one of an app that came over as a custom app", () => {
    const custom = "github:quiver/test-port";
    expect(Object.keys(looseInstalls([old], ids, [item(custom)], {}, { [custom]: entry }, "linux"))).toEqual([custom]);
  });

  it("leaves apps installed here, out of the library or removed from it, and those 3.x hadn't installed", () => {
    const here = { port: { version: "v2.0", folder: "port", executables: [] } };
    expect(looseInstalls([old], ids, [item("port")], here, catalog, "linux")).toEqual({});
    expect(looseInstalls([old], ids, [], {}, catalog, "linux")).toEqual({});
    expect(looseInstalls([old], ids, [item("port", { removed: true })], {}, catalog, "linux")).toEqual({});
    expect(looseInstalls([{ ...old, dir: undefined, version: undefined }], ids, [item("port")], {}, catalog, "linux")).toEqual({});
  });
});

describe("importedTags", () => {
  const listed = { ...entry, tags: ["recreation", "Mod Support"], consoles: ["n64"] } as unknown as Entry;
  const old = (tags: string[], catalogTags?: string[]) => ({ name: "Test Port", provider: "github", tags, catalogTags });

  it("brings over the player's tags, not the catalog's", () => {
    expect(importedTags(old(["n64", "recreation", "favourite", "co-op"], ["co-op"]), listed)).toEqual(["favourite"]);
  });

  it("knows the catalog's from the entry when 3.x didn't keep them", () => {
    expect(importedTags(old(["mod support", "N64", "favourite"]), listed)).toEqual(["favourite"]);
  });

  it("keeps them as the tag field does: once each, at most 20, each up to 50 letters", () => {
    expect(importedTags(old(["Mine", "mine", " spaced "]), listed)).toEqual(["Mine", "spaced"]);
    expect(importedTags(old(Array.from({ length: 25 }, (_, i) => `tag ${i}`)), listed)).toHaveLength(20);
    expect(importedTags(old(["x".repeat(60)]), listed)).toEqual(["x".repeat(50)]);
  });

  it("has none for an app without tags", () => {
    expect(importedTags({ name: "Test Port", provider: "github" }, listed)).toEqual([]);
  });
});

describe("importedPlaylists", () => {
  const filter = (name: string, tags: string[], more: Partial<OldFilter> = {}): OldFilter => ({ name, tags, all: false, exclude: [], excludeAll: false, ...more });
  // As 3.x tagged them, and as they're tagged here: the "n64" tag is a console here, so it isn't one of their tags.
  const apps: ImportedApp[] = [
    { id: "a", old: ["recomp", "n64"], tags: ["recomp"] },
    { id: "b", old: ["n64", "done"], tags: ["done"] },
    { id: "c", old: ["port", "done", "broken"], tags: ["port", "done", "broken"] },
  ];

  it("keeps a filter for any of its tags following them", () => {
    expect(importedPlaylists([filter("Finished", ["Done"])], apps)).toEqual([{ name: "Finished", tags: ["Done"] }]);
    // Showing nothing yet, it still finds them as they're tagged.
    expect(importedPlaylists([filter("Later", ["wishlist"])], apps)).toEqual([{ name: "Later", tags: ["wishlist"] }]);
  });

  it("picks the apps it showed that its tags don't find here", () => {
    expect(importedPlaylists([filter("N64", ["n64", "recomp"])], apps)).toEqual([{ name: "N64", tags: ["n64", "recomp"], apps: ["b"] }]);
  });

  it("picks the apps any other filter showed", () => {
    expect(importedPlaylists([filter("Both", ["n64", "done"], { all: true })], apps)).toEqual([{ name: "Both", tags: [], apps: ["b"] }]);
    expect(importedPlaylists([filter("Working", ["done"], { exclude: ["broken"] })], apps)).toEqual([{ name: "Working", tags: [], apps: ["b"] }]);
    expect(importedPlaylists([filter("Not ports", [], { exclude: ["port", "broken"], excludeAll: true })], apps)).toEqual([{ name: "Not ports", tags: [], apps: ["a", "b"] }]);
    // An app tagged here with a tag it had in 3.x no longer: the filter's tags would find more than it showed.
    const retagged = [...apps, { id: "d", old: [], tags: ["done"] }];
    expect(importedPlaylists([filter("Finished", ["done"])], retagged)).toEqual([{ name: "Finished", tags: [], apps: ["b", "c"] }]);
  });

  it("leaves out one that showed nothing it can keep", () => {
    expect(importedPlaylists([filter("Nothing", ["n64", "port"], { all: true })], apps)).toEqual([]);
  });

  it("filters by platform for 3.x's platform tags", () => {
    const onPlatforms: ImportedApp[] = [
      { id: "a", old: ["android", "recomp"], tags: ["recomp"], platforms: ["windows", "android"] },
      { id: "b", old: ["Linux"], tags: [], platforms: ["linux"] },
      { id: "c", old: ["recomp"], tags: ["recomp"], platforms: ["windows"] },
    ];
    expect(importedPlaylists([filter("Phone", ["android"])], onPlatforms)).toEqual([{ name: "Phone", tags: [], platforms: ["android"] }]);
    expect(importedPlaylists([filter("Not Windows", ["android", "linux", "mac"])], onPlatforms)).toEqual([
      { name: "Not Windows", tags: [], platforms: ["android", "linux", "macos"] },
    ]);
    // All of a platform's tag and another: both filters.
    expect(importedPlaylists([filter("Phone recomps", ["android", "recomp"], { all: true })], onPlatforms)).toEqual([
      { name: "Phone recomps", tags: ["recomp"], platforms: ["android"] },
    ]);
    // Any of them is either, which a platform and a tag can't say: by its tags, as here, or picked.
    expect(importedPlaylists([filter("Either", ["android", "recomp"])], onPlatforms)).toEqual([{ name: "Either", tags: ["android", "recomp"] }]);
    expect(importedPlaylists([filter("Either", ["linux", "recomp"])], onPlatforms)).toEqual([{ name: "Either", tags: ["linux", "recomp"], apps: ["b"] }]);
  });

  it("filters by the tag when the platform would find apps the tag didn't", () => {
    const tagged: ImportedApp[] = [
      { id: "a", old: ["windows"], tags: ["windows"], platforms: ["windows"] },
      { id: "b", old: [], tags: [], platforms: ["windows"] },
    ];
    expect(importedPlaylists([filter("PC", ["windows"])], tagged)).toEqual([{ name: "PC", tags: ["windows"] }]);
  });

  it("names it as 3.x did, as long as a playlist's name can be", () => {
    expect(importedPlaylists([filter("x".repeat(70), ["done"])], apps)[0].name).toBe("x".repeat(60));
  });
});

describe("bringsAlong", () => {
  const app = (more: Partial<OldApp> = {}): OldApp => ({ name: "Test Port", provider: "github", repository: "quiver/test-port", ...more });

  it("counts the apps with the player's own tags, the tag filters and the hidden apps", () => {
    const apps = [
      app({ catalogId: "a", tags: ["n64", "favourite"], catalogTags: ["n64"] }),
      app({ catalogId: "b", tags: ["N64"], catalogTags: ["n64"], hidden: true }),
      // Not in the catalog: its tags are all the player's.
      app({ tags: ["mine"] }),
      // From a 3.x that didn't keep the catalog's tags: there's no telling.
      app({ catalogId: "c", tags: ["n64", "favourite"] }),
      // 3.x doesn't know where it comes from, so it doesn't come over.
      app({ repository: undefined, tags: ["mine"], hidden: true }),
    ];
    const filters = [{ name: "N64", tags: ["n64"], all: false, exclude: [], excludeAll: false }];
    expect(bringsAlong({ apps, filters })).toEqual({ tagged: 2, filters: 1, hidden: 1, pictures: 0, left: 1 });
    expect(bringsAlong({ apps: [app()] })).toEqual({ tagged: 0, filters: 0, hidden: 0, pictures: 0, left: 0 });
  });

  it("counts the pictures the player chose, not an entry's address, and only for apps that come over", () => {
    const apps = [
      app({ icon: "C:\\QL3\\Cache\\CustomIcons\\TestPort_custom.png" }),
      app({ icon: "https://example.com/port.png" }),
      app({ repository: undefined, icon: "/ql3/Cache/CustomIcons/Other_custom.png" }),
    ];
    expect(bringsAlong({ apps })).toMatchObject({ pictures: 1, left: 1 });
  });
});

describe("the files in an app's folder", () => {
  const install = { version: "1", folder: "x", executables: [] };

  it("follows the catalog until the player or Settings chooses", () => {
    expect(installFiles(undefined, ["portable.txt"], false)).toBeUndefined();
    expect(installFiles(install, ["portable.txt"], false)).toBeUndefined();
  });

  it("adds Settings' default to a new install, not one already here, whose saves it would seem to lose", () => {
    expect(installFiles(undefined, ["config.ini"], true)).toEqual(["config.ini", "portable.txt"]);
    expect(installFiles(undefined, ["Portable.txt"], true)).toEqual(["Portable.txt"]);
    expect(installFiles(install, ["config.ini"], true)).toBeUndefined();
  });

  it("keeps to what the player chose through updates, over the catalog and Settings", () => {
    expect(installFiles({ ...install, files: [] }, ["portable.txt"], true)).toEqual([]);
    expect(installFiles({ ...install, files: ["a.txt"] }, ["portable.txt"], false)).toEqual(["a.txt"]);
  });

  it("keeps them when the app is pointed at a new folder", () => {
    expect(relocatedInstall({ ...install, files: ["a.txt"] }, install).files).toEqual(["a.txt"]);
  });

  it("takes names without blanks or repeats", () => {
    expect(uniqueFiles([" a.txt ", "", "A.TXT", "b.txt"])).toEqual(["a.txt", "b.txt"]);
  });

  it("isn't for a program added from where it is, or one a Windows installer put elsewhere", () => {
    expect(filesAddable(undefined)).toBe(false);
    expect(filesAddable(install)).toBe(true);
    expect(filesAddable({ ...install, program: "/games/a.exe" })).toBe(false);
    expect(filesAddable({ ...install, installer: "msi" })).toBe(false);
    expect(filesAddable({ ...install, installer: "setup" })).toBe(false);
    expect(filesAddable({ ...install, setup: true })).toBe(true);
  });
});

describe("an update for this computer", () => {
  const linuxOnly = { version: "linux-v0.1.0-beta", releasedAt: 30 };
  const listed = { verified: linuxOnly } as unknown as Entry;
  const install = { version: "v0.3.1-beta", releasedAt: 10, folder: "Port", executables: [] };
  const found = (release?: { version: string; releasedAt: number }, on: Parameters<typeof forHereKey>[1] = install) => ({ ...listed, forHere: { of: forHereKey(linuxOnly, on), ...(release ? { release } : {}) } });
  const windows = { version: "v0.3.2-beta", releasedAt: 20 };

  it("isn't offered until the app's releases say there's one", () => {
    expect(mayUpdate(listed, install)).toBe(true);
    expect(hasUpdate(listed, install)).toBe(false);
  });

  it("is the newest release with a build for it, not the verified one", () => {
    expect(updateFor(found(windows), install)).toEqual(windows);
    expect(hasUpdate(found(windows), install)).toBe(true);
  });

  it("isn't offered when the verified release has the only newer files, for another system", () => {
    expect(hasUpdate(found(), install)).toBe(false);
    expect(hasUpdate(found(windows), { ...install, version: "v0.3.2-beta", releasedAt: 20 })).toBe(false);
  });

  it("is looked up again for a newer verified release, or another build", () => {
    const stale = found(windows);
    expect(hasUpdate({ ...stale, verified: { version: "v0.4.0", releasedAt: 40 } } as unknown as Entry, install)).toBe(false);
    expect(hasUpdate(stale, { ...install, wine: true })).toBe(false);
  });

  it("isn't offered once skipped, until a newer one comes", () => {
    const declined = { ...install, declined: "0.3.2-beta" };
    expect(hasUpdate(found(windows), declined)).toBe(false);
    expect(declinedUpdate(found(windows), declined)).toEqual(windows);
    const newer = { version: "v0.3.3-beta", releasedAt: 25 };
    expect(hasUpdate(found(newer), declined)).toBe(true);
    expect(declinedUpdate(found(newer), declined)).toBeUndefined();
  });

  it("is what Auto Update leaves alone after going back from it", () => {
    expect(skipped(found(windows), { ...install, skip: "v0.3.2-beta" })).toBe(true);
    expect(skipped(found(windows), { ...install, skip: "linux-v0.1.0-beta" })).toBe(false);
  });

  it("stays quiet under a pin, while the app's page can still say there's one", () => {
    const pinned = { ...install, updates: "pinned" as const };
    expect(hasUpdate(found(windows), pinned)).toBe(false);
    expect(updateFor(found(windows), pinned)).toEqual(windows);
  });

  it("is what the player says they have, once they say so, and the next one is offered as usual", () => {
    // A copy unzipped by hand and located: 3.x's 0.0.0, with no release date, a release it skipped before.
    const unknown = { version: "0.0.0", folder: "Port", dir: "/games/Port", executables: [], declined: "v0.3.1-beta" };
    expect(versionKnown(unknown)).toBe(false);
    expect(hasUpdate(found(windows, unknown), unknown)).toBe(true);
    const have = installedAs(unknown, windows);
    expect(have).toEqual({ version: "v0.3.2-beta", releasedAt: 20, folder: "Port", dir: "/games/Port", executables: [] });
    expect(versionKnown(have)).toBe(true);
    expect(updatesOf({ autoUpdates: true }, have)).toBe("auto");
    expect(hasUpdate(found(windows, have), have)).toBe(false);
    const newer = { version: "v0.3.3-beta", releasedAt: 25 };
    expect(hasUpdate(found(newer, have), have)).toBe(true);
  });

  it("drops what Quiver knew of the files it installed, when the app updated itself past them", () => {
    const installed = { ...install, releaseId: "r1", checksum: "sha256:ab", differs: true as const, unverified: true as const, blocked: "why", skip: "v0.3.2-beta", updates: "ask" as const, launch: { executable: "port.exe" } };
    expect(installedAs(installed, windows)).toEqual({ version: "v0.3.2-beta", releasedAt: 20, folder: "Port", executables: [], updates: "ask", launch: { executable: "port.exe" } });
  });
});

describe("pre-releases", () => {
  const main = { version: "v1.2.0", releasedAt: 20, prerelease: false, pinned: true };
  const beta = { version: "v1.3.0-beta.1", releasedAt: 30, prerelease: true, pinned: true };
  const listed = { verified: main, verifiedPrerelease: beta } as unknown as Entry;
  const install = { version: "v1.2.0", releasedAt: 20, folder: "Port", executables: [] };

  it("are each app's own choice, else the player's default, which is main releases", () => {
    expect(wantsPrereleases({}, {})).toBe(false);
    expect(wantsPrereleases({ prereleases: true }, undefined)).toBe(true);
    expect(wantsPrereleases({ prereleases: true }, { prereleases: "main" })).toBe(false);
    expect(wantsPrereleases({}, { prereleases: "include" })).toBe(true);
  });

  it("update as each app chose, else as the player's default, which is to offer them; an installer's, or a copy of a version Quiver doesn't know, never by itself", () => {
    expect(updatesOf({}, {})).toBeUndefined();
    expect(updatesOf({ autoUpdates: true }, {})).toBe("auto");
    expect(updatesOf({ autoUpdates: true }, undefined)).toBe("auto");
    expect(updatesOf({ autoUpdates: true }, { updates: "ask" })).toBeUndefined();
    expect(updatesOf({ autoUpdates: true }, { updates: "pinned" })).toBe("pinned");
    expect(updatesOf({}, { updates: "auto" })).toBe("auto");
    expect(updatesOf({ autoUpdates: true }, { installer: "msi" })).toBeUndefined();
    expect(updatesOf({}, { updates: "auto", installer: "msi" })).toBeUndefined();
    // A setup program's window waits for the player too, wherever it installed.
    expect(updatesOf({ autoUpdates: true }, { installer: "setup" })).toBeUndefined();
    expect(updatesOf({ autoUpdates: true }, { setup: true })).toBeUndefined();
    expect(updatesOf({}, { updates: "pinned", setup: true })).toBe("pinned");
    // A copy whose version Quiver doesn't know may already be the newest, or newer than the verified release.
    expect(updatesOf({ autoUpdates: true }, { version: "0.0.0" })).toBeUndefined();
    expect(updatesOf({}, { updates: "auto", version: "v0.0.0" })).toBeUndefined();
    expect(updatesOf({}, { updates: "pinned", version: "0.0.0" })).toBe("pinned");
    // Known: one 3.x knew the version of, and a release that really is 0.0.0, which has its date.
    expect(updatesOf({ autoUpdates: true }, { version: "v0.2.0" })).toBe("auto");
    expect(updatesOf({ autoUpdates: true }, { version: "0.0.0", releasedAt: 10 })).toBe("auto");
  });

  it("make the newest pre-release the app's update for a player who chose them", () => {
    const chosen = withPrereleases(listed, true);
    expect(chosen.verified).toEqual(beta);
    expect(mayUpdate(chosen, install)).toBe(true);
    expect(mainRelease(chosen)).toEqual(main);
    // Without the choice, there's nothing newer than what's installed.
    expect(mayUpdate(withPrereleases(listed, false), install)).toBe(false);
  });

  it("come off again as the entry is kept, and aren't applied twice", () => {
    const chosen = withPrereleases(listed, true);
    expect(withMainRelease(chosen)).toEqual(listed);
    expect(withPrereleases(chosen, true)).toEqual(chosen);
    expect(withPrereleases(chosen, false)).toEqual(listed);
  });

  it("are every player's for a project that only publishes them", () => {
    const nightly = { verified: beta } as unknown as Entry;
    expect(onlyPrereleases(nightly)).toBe(true);
    expect(onlyPrereleases(listed)).toBe(false);
    expect(onlyPrereleases(withPrereleases(listed, true))).toBe(false);
    expect(withPrereleases(nightly, true)).toEqual(nightly);
  });
});

describe("Newest right away: an update Quiver hasn't verified yet", () => {
  const verified = { version: "v1.2.0", releasedAt: 20 };
  const newest = { version: "v1.3.0", releasedAt: 30 };
  const listed = { verified, lastReleaseVersion: "v1.3.0", lastReleaseAt: 30 } as unknown as Entry;
  const install = { version: "v1.2.0", releasedAt: 20, folder: "Port", executables: [] };
  const waiting = (release?: { version: string; releasedAt: number }, on = install) => ({ ...listed, early: { of: earlyKey(listed, on)!, ...(release ? { release } : {}) } });
  const found = (release?: { version: string; releasedAt: number }, on = install) => ({ ...listed, early: { ...waiting(release, on).early, now: true as const } });

  it("isn't looked up when the newest release is the one installed, or the verified one", () => {
    expect(earlyKey(listed, install)).toBe("1.3.0:own:files");
    expect(earlyKey(listed, { ...install, version: "1.3.0" })).toBeUndefined();
    expect(earlyKey({ ...listed, lastReleaseVersion: "1.2.0" }, { ...install, version: "v1.1.0" })).toBeUndefined();
    expect(earlyKey({ ...listed, lastReleaseVersion: undefined }, install)).toBeUndefined();
    expect(earlyKey(listed, { ...install, local: true } as typeof install)).toBeUndefined();
  });

  it("isn't offered until the site's history says there's one, which only happens with the setting on", () => {
    expect(updateFor(listed, install)).toBeUndefined();
    expect(hasUpdate(listed, install)).toBe(false);
    expect(hasUpdate(found(), install)).toBe(false);
  });

  it("is offered ahead of the verified release, with none verified to update to, too", () => {
    expect(updateFor(found(newest), install)).toEqual(newest);
    expect(hasUpdate(found(newest), install)).toBe(true);
    const older = { ...install, version: "v1.1.0", releasedAt: 10 };
    const both = { ...found(newest, older), forHere: { of: forHereKey(verified, older), release: verified } };
    expect(updateFor(both, older)).toEqual(newest);
    const none = { ...found(newest), verified: undefined } as unknown as Entry;
    expect(updateFor(none, install)).toEqual(newest);
  });

  it("shows on a card as not offered yet, until the history has nothing of it for this computer", () => {
    expect(notOfferedYet(listed, undefined)).toBe("v1.3.0");
    expect(notOfferedYet(listed, install)).toBe("v1.3.0");
    expect(notOfferedYet(waiting(newest), install)).toBe("v1.3.0");
    // Only a macOS build, say: looked up, and nothing found.
    expect(notOfferedYet(waiting(), install)).toBeUndefined();
    expect(notOfferedYet(found(), install)).toBeUndefined();
    // A newer release upstream since hasn't been looked up.
    expect(notOfferedYet({ ...waiting(), lastReleaseVersion: "v1.4.0" }, install)).toBe("v1.4.0");
    expect(notOfferedYet({ ...listed, lastReleaseVersion: "1.2.0" }, install)).toBeUndefined();
    expect(notOfferedYet({ ...listed, lastReleaseAt: 10 }, install)).toBeUndefined();
  });

  it("is what Install takes for an app not installed yet, with the setting on", () => {
    const of = earlyKey(listed, undefined)!;
    expect(of).toBe("1.3.0:own:files");
    expect(earlyGet({ ...listed, early: { of, release: newest, now: true } })).toEqual(newest);
    // Waiting 48 hours, not looked up yet, or nothing for this computer: the verified one.
    expect(earlyGet({ ...listed, early: { of, release: newest } })).toBeUndefined();
    expect(earlyGet(listed)).toBeUndefined();
    expect(earlyGet({ ...listed, early: { of, now: true } })).toBeUndefined();
    expect(earlyGet({ ...listed, early: { of, release: newest, now: true }, withdrawn: [{ version: "1.3.0", reason: "" }] } as unknown as Entry)).toBeUndefined();
    // Never an update, or an early one to ask for, of an app that isn't installed.
    expect(hasUpdate({ ...listed, early: { of, release: newest, now: true } }, undefined)).toBe(false);
    expect(earlyOffer({ ...listed, early: { of, release: newest } }, undefined)).toBeUndefined();
    // Waiting 48 hours, it's what Install latest offers; never with the setting on, or once it's installed.
    expect(earlyGetOffer({ ...listed, early: { of, release: newest } }, undefined)).toEqual(newest);
    expect(earlyGetOffer({ ...listed, early: { of, release: newest, now: true } }, undefined)).toBeUndefined();
    expect(earlyGetOffer({ ...listed, early: { of, release: newest } }, install)).toBeUndefined();
    expect(earlyGetOffer({ ...listed, early: { of } }, undefined)).toBeUndefined();
  });

  it("is looked up again for a newer release upstream, or another build", () => {
    const stale = found(newest);
    expect(earlyUpdate({ ...stale, lastReleaseVersion: "v1.4.0" }, install)).toBeUndefined();
    expect(earlyUpdate(stale, { ...install, wine: true } as typeof install)).toBeUndefined();
  });

  it("is never one that was withdrawn, or older than what's installed", () => {
    const pulled = { ...found(newest), withdrawn: [{ version: "1.3.0", reason: "Broken saves" }] } as unknown as Entry;
    expect(updateFor(pulled, install)).toBeUndefined();
    expect(earlyUpdate(found(newest), { ...install, version: "v1.3.1", releasedAt: 31 })).toBeUndefined();
  });

  it("waiting 48 hours, is never the update, only what the player can ask for early; not for a pinned app", () => {
    expect(updateFor(waiting(newest), install)).toBeUndefined();
    expect(hasUpdate(waiting(newest), install)).toBe(false);
    expect(earlyRelease(waiting(newest), install)).toEqual(newest);
    expect(earlyOffer(waiting(newest), install)).toEqual(newest);
    expect(earlyOffer(waiting(newest), { ...install, updates: "pinned" as const })).toBeUndefined();
    expect(earlyOffer(waiting(newest), { ...install, updates: "auto" as const })).toEqual(newest);
    // Right away it's the update itself, so there's nothing more to offer.
    expect(earlyOffer(found(newest), install)).toBeUndefined();
    const pulled = { ...waiting(newest), withdrawn: [{ version: "1.3.0", reason: "Broken saves" }] } as unknown as Entry;
    expect(earlyOffer(pulled, install)).toBeUndefined();
  });

  it("keeps to what the player said of the app: pinned, skipped or gone back from", () => {
    expect(hasUpdate(found(newest), { ...install, updates: "pinned" as const })).toBe(false);
    expect(hasUpdate(found(newest), { ...install, declined: "1.3.0" })).toBe(false);
    expect(skipped(found(newest), { ...install, skip: "v1.3.0" })).toBe(true);
  });

  it("isn't one any more once Quiver verified it, as a main release or a pre-release", () => {
    // 1.3.0 verified as a pre-release since it was looked up: an app on main releases has no update.
    const pre = { ...found(newest), verifiedPrerelease: { ...newest, prerelease: true } } as unknown as Entry;
    expect(updateFor(pre, install)).toBeUndefined();
    expect(hasUpdate(pre, install)).toBe(false);
    expect(earlyOffer({ ...waiting(newest), verifiedPrerelease: newest } as unknown as Entry, install)).toBeUndefined();
    expect(earlyGet({ ...listed, early: { of: earlyKey(listed, undefined)!, release: newest, now: true }, verifiedPrerelease: newest } as unknown as Entry)).toBeUndefined();
    // Verified as its newest main release: the verified update, as any.
    expect(earlyRelease({ ...found(newest), verified: { ...newest, prerelease: false, pinned: true } }, install)).toBeUndefined();
  });

  it("is looked up again once the app's choice of pre-releases changes", () => {
    const main = found(newest);
    expect(withEarlyFor(main, false)).toBe(main);
    expect(withEarlyFor(main, true).early).toBeUndefined();
    const withPre = { ...main, early: { ...main.early, pre: true as const } };
    expect(withEarlyFor(withPre, true)).toBe(withPre);
    expect(withEarlyFor(withPre, false).early).toBeUndefined();
    expect(withEarlyFor(listed, true)).toBe(listed);
  });
});

describe("naming an app being played in usage data", () => {
  it("gives a catalog app's version", () => {
    expect(playedRef(appRef("port", "test-port"), "v1.2.0")).toEqual({ slug: "test-port", source: "catalog", version: "v1.2.0" });
  });

  it("keeps an app the player added to its kind", () => {
    expect(playedRef(appRef("github:someone/private-port", "private-port"), "my-tag")).toEqual({ slug: null, source: "custom", version: null });
    expect(playedRef(appRef("local:abc", "my-game"), "1")).toEqual({ slug: null, source: "local", version: null });
  });
});

describe("moving the apps folder", () => {
  const base = { version: "1.0.0", executables: [] };
  const installs = {
    here: { ...base, folder: "sm64" },
    v3: { ...base, folder: "zelda", dir: "C:/QuiverLauncher3/Apps/Zelda64Recomp", inApps: true as const },
    // Put on a drive of its own on purpose: in 3.x, or with Locate existing install.
    placed: { ...base, folder: "mario", dir: "E:/Fast SSD/Mario" },
    own:{ ...base, folder: "mine", dir: "D:/Games/Mine", local: true as const, program: "D:/Games/Mine/mine.exe" },
    msi: { ...base, folder: "msi", dir: "C:/Program Files/Thing", installer: "msi" as const, program: "C:/Program Files/Thing/thing.exe" },
  };

  it("takes the apps folder's apps, and offers to bring in Quiver 3's, never one placed on purpose, the player's own or an installer's", () => {
    expect(movableApps(installs)).toEqual({
      inside: [{ id: "here", folder: "sm64" }],
      elsewhere: [{ id: "v3", folder: "zelda", dir: "C:/QuiverLauncher3/Apps/Zelda64Recomp" }],
      placed: 1,
    });
  });

  it("drops the old folder once an app is in the apps folder under its own name, keeping the rest", () => {
    expect(movedInside({ ...installs.v3, lastPlayed: 5 })).toEqual({ ...base, folder: "zelda", lastPlayed: 5 });
  });

  it("knows a 3.x app in 3.x's apps folder can come along, and one 3.x kept in a folder of its own can't", () => {
    const entry = { slug: "zelda", launcher: { folderName: "zelda" } } as unknown as Parameters<typeof adoptedInstall>[1];
    const old = { name: "Zelda", provider: "github", dir: "C:/Q3/Apps/Zelda", version: "1.0.0" };
    expect(adoptedInstall({ ...old, inApps: true }, entry, "windows")?.inApps).toBe(true);
    expect(adoptedInstall(old, entry, "windows")?.inApps).toBeUndefined();
    // Brought over again by a launcher that knows, the same copy learns it.
    expect(keptInstall({ ...base, folder: "zelda", dir: old.dir }, { ...base, folder: "zelda", dir: old.dir, inApps: true }).inApps).toBe(true);
  });

  it("marks 3.x's apps-folder installs that came over before it knew, and no other", () => {
    const { v3: _, ...rest } = installs;
    const before = { ...rest, v3: { ...base, folder: "zelda", dir: "C:/QuiverLauncher3/Apps/Zelda64Recomp" } };
    const old = [
      { name: "Zelda", provider: "github", dir: "C:/QuiverLauncher3/Apps/Zelda64Recomp", version: "1.0.0", inApps: true },
      { name: "Mario", provider: "github", dir: "E:/Fast SSD/Mario", version: "1.0.0" },
    ];
    const after = markedInApps(before, old);
    expect(after.v3.inApps).toBe(true);
    expect(after.placed).toBe(before.placed);
    expect(markedInApps(after, old)).toBe(after);
  });

  it("marks an install in any of 3.x's apps folders, though the library brought over doesn't list it", () => {
    const { v3: _, ...rest } = installs;
    const before = { ...rest, v3: { ...base, folder: "Emerald", dir: "/home/deck/.local/share/QuiverLauncher/Apps/Emerald" } };
    const after = markedInApps(before, [], ["/home/deck/.local/share/QuiverLauncher/Apps"]);
    expect(after.v3.inApps).toBe(true);
    // One the player placed elsewhere stays theirs.
    expect(after.placed).toBe(before.placed);
    expect(markedInApps(before, [], ["/home/deck/Downloads/quiver current/Apps"])).toBe(before);
  });
});

describe("two library entries in one folder", () => {
  const base = { version: "1.0.0", executables: [] };
  const shared = "/home/deck/Downloads/quiver current/Apps/YuGiOh-Recompiled";
  const installs = {
    old: { ...base, folder: "YuGiOh-Recompiled", dir: shared, inApps: true as const },
    renamed: { ...base, folder: "YuGiOhRecomp", dir: shared, inApps: true as const },
    other: { ...base, folder: "Banjo", dir: "/home/deck/Downloads/quiver current/Apps/Banjo", inApps: true as const },
  };
  const appsDir = "/home/deck/apps";

  it("finds the others in an install's folder", () => {
    expect(twinsOf(installs, "old", appsDir)).toEqual(["renamed"]);
    expect(twinsOf(installs, "other", appsDir)).toEqual([]);
    // The default folder's own, by their folder there.
    expect(twinsOf({ a: { ...base, folder: "Game" }, b: { ...base, folder: "Game" }, c: { ...base, folder: "Other" } }, "a", appsDir)).toEqual(["b"]);
  });

  it("moves a shared folder once, and the others go where it went", () => {
    const { apps, twins } = oncePerFolder(
      Object.keys(installs).map((id) => ({ id })),
      installs,
      appsDir,
    );
    expect(apps.map((a) => a.id)).toEqual(["old", "other"]);
    expect(twins.get("old")).toEqual(["renamed"]);
    // Into the default under the first's own name: it's one of the folder's own, and the other has its path.
    const moved = withTwins({ ...installs, old: movedInside(installs.old) }, "old", ["renamed"], appsDir);
    expect(moved.renamed).toEqual({ ...base, folder: "YuGiOhRecomp", dir: "/home/deck/apps/YuGiOh-Recompiled", inApps: true });
    // Into a console folder: the other's there too, and in it.
    const grouped = withTwins({ ...installs, old: { ...installs.old, dir: "/home/deck/apps/Ports/PS1/YuGiOh-Recompiled", group: "Ports/PS1" } }, "old", ["renamed"], appsDir);
    expect(grouped.renamed).toEqual({ ...base, folder: "YuGiOhRecomp", dir: "/home/deck/apps/Ports/PS1/YuGiOh-Recompiled", inApps: true, group: "Ports/PS1" });
    // One with the same folder name is the default folder's own too.
    const same = withTwins({ a: { ...base, folder: "Game" }, b: { ...base, folder: "Game", dir: "/x/Game", inApps: true as const } }, "a", ["b"], appsDir);
    expect(same.b).toEqual({ ...base, folder: "Game" });
    // To a folder of the player's: no longer in an apps folder.
    expect(withTwins({ ...installs, old: { ...base, folder: "YuGiOh-Recompiled", dir: "/mnt/sd/YuGiOh-Recompiled" } }, "old", ["renamed"], appsDir).renamed).toEqual({
      ...base,
      folder: "YuGiOhRecomp",
      dir: "/mnt/sd/YuGiOh-Recompiled",
    });
  });

  it("knows a copy put in the app's folder where the folder went", () => {
    const install = { ...base, folder: "Game", copies: { rom: { path: "D:/Roms/game.z64", placed: "C:\\Apps\\Game\\data\\baserom.z64", at: 1 }, disc: { path: "D:/Roms/disc.iso", at: 1 } } };
    const moved = withCopiesIn(install, "c:/Apps/Game", "E:\\Ports\\N64\\Game");
    expect(moved.copies?.rom.placed).toBe("E:\\Ports\\N64\\Game\\data\\baserom.z64");
    expect(moved.copies?.disc).toBe(install.copies.disc);
    // One placed in the system's folders stays where it is.
    const outside = { ...base, folder: "Game", copies: { rom: { path: "/roms/a.z64", placed: "/home/deck/.local/share/game/a.z64", at: 1 } } };
    expect(withCopiesIn(outside, "/apps/Game", "/sd/Game").copies?.rom.placed).toBe("/home/deck/.local/share/game/a.z64");
  });

  it("sorts a shared folder into its console folder once", () => {
    const catalog = { a: { id: "a", projectType: "port", consoles: ["n64"] }, b: { id: "b", projectType: "port", consoles: ["n64"] } } as const;
    const sorted = unsortedApps({ a: { ...base, folder: "Game" }, b: { ...base, folder: "Game" } }, appsDir, catalog as never);
    expect(sorted.map((a) => a.id)).toEqual(["a"]);
  });
});

describe("several apps folders", () => {
  const base = { version: "1.0.0", executables: [] };
  const installs = {
    here: { ...base, folder: "sm64" },
    zelda: { ...base, folder: "zelda", dir: "C:/QuiverLauncher3/Apps/Zelda64Recomp", inApps: true as const },
    // The same folder written the Windows way, as a move records it.
    mario: { ...base, folder: "mario", dir: "C:\\QuiverLauncher3\\Apps\\mario", inApps: true as const },
    placed: { ...base, folder: "kart", dir: "E:/Fast SSD/Kart" },
    msi: { ...base, folder: "msi", dir: "C:/Program Files/Thing", installer: "msi" as const, program: "C:/Program Files/Thing/thing.exe" },
  };

  it("lists the default first, then each folder apps are kept in, never one chosen for a single app", () => {
    const folders = appsFolders(installs, "D:\\Games");
    expect(folders.map((f) => [f.path, f.default, f.apps.map((a) => a.id)])).toEqual([
      ["D:\\Games", true, ["here"]],
      ["C:/QuiverLauncher3/Apps", false, ["zelda", "mario"]],
    ]);
  });

  it("keeps the default's apps where they are before another folder becomes the default", () => {
    const kept = keptWhereTheyAre(installs, "D:\\Games\\");
    expect(kept.here).toEqual({ ...installs.here, dir: "D:\\Games\\sm64", inApps: true });
    expect(kept.zelda).toBe(installs.zelda);
    expect(appsFolders(kept, "E:\\New").map((f) => f.path)).toEqual(["E:\\New", "C:/QuiverLauncher3/Apps", "D:\\Games"]);
  });

  it("gives the new default back the apps in it under their own name, and keeps one under another name where it is", () => {
    const within = {
      a: { ...base, folder: "zelda", dir: "E:\\New\\zelda", inApps: true as const },
      b: { ...base, folder: "kart", dir: "E:\\New\\kart 2", inApps: true as const },
    };
    const owned = ownedBy(within, "e:/new/");
    expect(owned.a).toEqual({ ...base, folder: "zelda" });
    expect(owned.b).toBe(within.b);
  });

  it("takes a new default inside another apps folder, or around one, but not inside an app's own folder", () => {
    const folders = appsFolders(installs, "D:\\Games");
    expect(folderClash("D:\\Games\\Quiver", folders)).toBeNull();
    expect(folderClash("C:/QuiverLauncher3/Apps/Quiver", folders)).toBeNull();
    expect(folderClash("C:/", folders)).toBeNull();
    expect(folderClash("E:/Games", folders)).toBeNull();
    // An apps folder already in the list can become the default.
    expect(folderClash("C:/QuiverLauncher3/Apps", folders)).toBeNull();
    // An app's own folder, or one inside it, in the default (however it's written) or kept in another.
    expect(folderClash("d:/games/sm64", folders)).toContain("sm64");
    expect(folderClash("D:\\Games\\sm64\\Mods", folders)).toContain("sm64");
    expect(folderClash("C:\\QuiverLauncher3\\Apps\\Zelda64Recomp\\New", folders)).toContain("Zelda64Recomp");
  });
});

describe("grouping new apps by console", () => {
  const app = (projectType: string, consoles: string[] = [], basedOn?: string) => ({ id: "k1", projectType, consoles, ...(basedOn ? { basedOn: { console: basedOn } } : {}) }) as unknown as Entry;

  it("puts each kind of app in its folder, a port in its console's by its short name", () => {
    expect(groupFolder(app("emulator", ["n64", "gcn"]))).toBe("Emulators");
    expect(groupFolder(app("tool", ["n64"]))).toBe("Tools");
    expect(groupFolder(app("game", ["pc"]))).toBe("Games");
    expect(groupFolder(app("port", ["n64"]))).toBe("Ports/N64");
    expect(groupFolder(app("port", ["og xbox"]))).toBe("Ports/Xbox");
    // The version it plays decides, over the consoles its games came out on.
    expect(groupFolder(app("port", ["ps1", "n64"], "ps1"))).toBe("Ports/PS1");
    expect(groupFolder(app("port", ["ps1", "n64"]))).toBe("Ports/Multi-system");
    expect(groupFolder(app("port"))).toBe("Ports/Other");
    // One the list doesn't know yet goes by the catalog's name for it, made a folder name.
    expect(groupFolder(app("port", ["neo"]), { neo: "Neo Geo: AES" })).toMatch(/^Ports\/[^:/]+$/);
    expect(groupFolder({ ...app("port", ["n64"]), id: "local:abc" })).toBeUndefined();
  });

  it("counts an app in a console folder in its apps folder, not as a folder of its own", () => {
    const base = { version: "1.0.0", executables: [] };
    const installs = {
      plain: { ...base, folder: "sm64" },
      grouped: { ...base, folder: "Zelda", dir: joinPath(joinPath("D:/Games", "Ports/N64"), "Zelda"), inApps: true as const, group: "Ports/N64" },
      other: { ...base, folder: "Kart", dir: "E:/More/Emulators/Kart", inApps: true as const, group: "Emulators" },
    };
    expect(installs.grouped.dir).toBe("D:/Games/Ports/N64/Zelda");
    expect(joinPath("D:\\Games", "Ports/N64")).toBe("D:\\Games\\Ports\\N64");
    expect(rootOf(installs.other)).toBe("E:/More");
    expect(rootOf(installs.grouped)).toBe("D:/Games");
    expect(appsFolders(installs, "D:/Games").map((f) => [f.path, f.apps.map((a) => a.id)])).toEqual([
      ["D:/Games", ["plain", "grouped"]],
      ["E:/More", ["other"]],
    ]);
    // A move takes it with its console folder.
    expect(movableApps(installs).elsewhere.find((a) => a.id === "grouped")?.group).toBe("Ports/N64");
  });

  it("takes a Windows installer's record in a system folder with the apps folder, but not one where its setup put it", () => {
    const base = { version: "1.0.0", executables: [] };
    const installs = {
      sorted: { ...base, folder: "Triforce", dir: "D:/Games/Ports/NS2/Triforce", inApps: true as const, group: "Ports/NS2", installer: "setup" as const },
      placed: { ...base, folder: "Thing", dir: "C:/Program Files/Thing", inApps: true as const, installer: "msi" as const },
    };
    expect(movableApps(installs).elsewhere.map((a) => a.id)).toEqual(["sorted"]);
  });

  it("lists the installed apps at the top of the default apps folder for sorting, none kept anywhere else", () => {
    const base = { version: "1.0.0", executables: [] };
    const port = (id: string) => ({ ...app("port", ["n64"]), id });
    const installs = {
      plain: { ...base, folder: "sm64" },
      kept: { ...base, folder: "Kart", dir: "E:/More/Kart", inApps: true as const },
      sorted: { ...base, folder: "Zelda", dir: "D:/Games/N64/Zelda", inApps: true as const, group: "N64" },
      chosen: { ...base, folder: "Own", dir: "F:/Mine/Own" },
      msi: { ...base, folder: "Setup", installer: "msi" as const },
      gone: { ...base, folder: "Gone" },
      "local:x": { ...base, folder: "Local", local: true as const },
    };
    const catalog = { plain: port("plain"), kept: port("kept"), sorted: port("sorted"), chosen: port("chosen"), msi: port("msi") };
    expect(unsortedApps(installs, "D:/Games", catalog)).toEqual([
      { id: "plain", folder: "sm64", to: "D:/Games" },
      { id: "msi", folder: "Setup", to: "D:/Games" },
    ]);
  });
});

describe("sortPlan", () => {
  const base = { version: "1.0.0", executables: [] };
  const port = (id: string, consoles?: string[]) => ({ id, projectType: "port" as const, consoles });

  it("moves an app the player added from a repository into the console they gave it, and says why the others stay", () => {
    const installs = {
      cat: { ...base, folder: "sm64" },
      "github:a/recomp": { ...base, folder: "recomp" },
      "github:a/bare": { ...base, folder: "bare" },
      "github:a/picked": { ...base, folder: "picked" },
      "local:x": { ...base, folder: "Mine", local: true as const },
      setup: { ...base, folder: "Setup", installer: "msi" as const },
      gone: { ...base, folder: "Gone" },
    };
    const catalog = {
      cat: port("cat", ["n64"]),
      "github:a/recomp": port("github:a/recomp", ["ps2"]),
      "github:a/bare": port("github:a/bare"),
      "github:a/picked": port("github:a/picked"),
      "local:x": port("local:x", ["pc"]),
      setup: port("setup", ["pc"]),
    };
    const plan = sortPlan(installs, "D:/Games", catalog as never, {}, { "github:a/picked": ["gcn"] });
    // A Windows installer's folder holds only Quiver's record of it: that goes in its system folder too.
    expect(plan.moves.map((a) => a.id)).toEqual(["cat", "github:a/recomp", "github:a/picked", "setup"]);
    expect(plan.stays).toEqual([
      { id: "github:a/bare", folder: "bare", why: "noConsole" },
      { id: "local:x", folder: "Mine", why: "own" },
      { id: "gone", folder: "Gone", why: "unknown" },
    ]);
  });

  it("doesn't list as staying an app whose folder moves with another", () => {
    const installs = { a: { ...base, folder: "Game" }, "github:b/c": { ...base, folder: "game" } };
    const plan = sortPlan(installs, "D:/Games", { a: port("a", ["n64"]), "github:b/c": port("github:b/c") } as never);
    expect(plan.moves.map((a) => a.id)).toEqual(["a"]);
    expect(plan.stays).toEqual([]);
  });

  it("goes by the consoles the player chose over the catalog's and its Based on", () => {
    const entry = { ...port("a", ["n64"]), basedOn: { console: "n64" } };
    expect(groupFolder(withOwnConsoles(entry as never, ["ps1"]))).toBe("Ports/PS1");
    expect(withOwnConsoles(entry, undefined)).toBe(entry);
  });
});

describe("usableCatalog", () => {
  const whole = { id: "a", games: [], tags: [] } as unknown as Entry;
  it("keeps the same object when every entry is whole", () => {
    const saved = { a: whole };
    expect(usableCatalog(saved)).toBe(saved);
  });
  it("drops an entry saved from an answer with no app in it, so it's asked for again", () => {
    // What beta.4 saved for an app with no slug: the page's withdrawn and what was looked up, and nothing else.
    const broken = { withdrawn: undefined, forHere: { of: "1.0:own:files" } } as unknown as Entry;
    expect(usableCatalog({ a: whole, b: broken, c: null as unknown as Entry })).toEqual({ a: whole });
  });
});

describe("retagged", () => {
  const item = (id: string, tags?: string[], account?: string): LibraryItem => ({ id, slug: id, addedAt: 0, overrides: tags ? { tags } : undefined, account });
  it("renames a tag on every app that has it, whatever its case, once on an app with the new name already", () => {
    const library = [item("a", ["PS3", "mine"], "u1"), item("b", ["ps3", "ps 3"]), item("c", ["other"])];
    const [a, b, c] = retagged(library, "ps3", " ps 3 ");
    expect(a.overrides?.tags).toEqual(["ps 3", "mine"]);
    expect(a.pending?.tags).toBe(true);
    expect(b.overrides?.tags).toEqual(["ps 3"]);
    expect(b.pending).toBeUndefined();
    expect(c).toBe(library[2]);
  });
  it("takes a tag off them all without a new name", () => {
    const [a, b] = retagged([item("a", ["gog"]), item("b", ["GOG", "mine"])], "gog");
    expect(a.overrides?.tags).toBeUndefined();
    expect(b.overrides?.tags).toEqual(["mine"]);
  });
});

describe("withOldPictures", () => {
  const item = (overrides?: LibraryItem["overrides"]): LibraryItem => ({ id: "a", slug: "a", addedAt: 0, overrides });
  it("fills each kind of picture the app has none of the player's for", () => {
    const old = { icon: "file:icon-1.png", box: "file:box-1.jpg", cover: "file:cover-1.jpg" };
    expect(withOldPictures(item(), old).overrides?.pictures).toEqual(old);
    expect(withOldPictures(item({ pictures: { icon: "file:mine.png" } }), old).overrides?.pictures).toEqual({ ...old, icon: "file:mine.png" });
    // A cover from the account's address counts as the player's.
    expect(withOldPictures(item({ cover: "https://x.test/c.png" }), { cover: "file:cover-1.jpg" }).overrides?.pictures).toBeUndefined();
  });
  it("leaves an app with all of them as it is", () => {
    const had = item({ pictures: { icon: "file:mine.png" } });
    expect(withOldPictures(had, { icon: "file:icon-1.png" })).toBe(had);
  });
});

describe("renamable", () => {
  const base = { version: "1.0", folder: "ArmyOfTwo", executables: [] };
  it("is an app at the top of the apps folder, or in its console's folder there", () => {
    expect(renamable(base)).toBe(true);
    expect(renamable({ ...base, dir: "C:\\Quiver\\apps\\Xbox 360\\ArmyOfTwo", inApps: true, group: "Xbox 360" })).toBe(true);
  });
  it("is a folder kept where it is, located or 3.x's, whatever it's called (#455)", () => {
    expect(renamable({ ...base, dir: "D:\\Games\\Army of Two" })).toBe(true);
    expect(renamable({ ...base, dir: "D:\\Old\\Apps\\ArmyOfTwo", inApps: true })).toBe(true);
    expect(renamable({ ...base, dir: "C:\\Quiver\\apps\\Xbox 360\\Other", inApps: true, group: "Xbox 360" })).toBe(true);
    expect(folderNameOf({ ...base, dir: "D:\\Games\\Army of Two" })).toBe("Army of Two");
    expect(folderNameOf(base)).toBe("ArmyOfTwo");
  });
  it("isn't a program, the player's own files where they keep them, or a Windows installer's", () => {
    expect(renamable(undefined)).toBe(false);
    expect(renamable({ ...base, dir: "D:\\Games\\ArmyOfTwo", program: "game.exe" })).toBe(false);
    expect(renamable({ ...base, dir: "D:\\Games\\Mine", local: true })).toBe(false);
    expect(renamable({ ...base, installer: "msi" })).toBe(false);
    expect(renamable({ ...base, installer: "setup" })).toBe(false);
  });
});

describe("removedTags", () => {
  const entry = { tags: ["recomp", "nintendo", "n64"] } as Parameters<typeof removedTags>[1];
  const old = (tags: string[], catalogTags?: string[]) => ({ name: "Test Port", tags, catalogTags }) as Parameters<typeof removedTags>[0];
  it("the catalog's tags a 3.x app no longer had, that the catalog still gives it", () => {
    expect(removedTags(old(["N64", "mine"], ["recomp", "n64", "gone"]), entry)).toEqual(["recomp"]);
  });
  it("none from a 3.x that didn't keep the catalog's tags, or an app with them all", () => {
    expect(removedTags(old(["mine"]), entry)).toEqual([]);
    expect(removedTags(old(["recomp", "nintendo", "n64"], ["recomp", "nintendo", "n64"]), entry)).toEqual([]);
  });
});

it("withAllTags gives an entry back the tags the player hid", () => {
  const sent = { id: "a", tags: ["recomp", "nintendo"] } as Parameters<typeof withAllTags>[0];
  expect(withAllTags(sent)).toBe(sent);
  expect(withAllTags({ ...sent, tags: ["nintendo"], allTags: ["recomp", "nintendo"] })).toEqual(sent);
});

describe("console folders the player names or places", () => {
  const apps = "C:\\Games\\Quiver";
  const at = (folder: string, dir?: string) => ({ folder, version: "1", executables: [], ...(dir ? { dir } : {}) });

  it("are where grouping puts them, by abbreviation or in full, renamed in the apps folder, or anywhere else", () => {
    expect(consoleHome("port:n64", {})).toEqual({ group: "Ports/N64" });
    expect(consoleHome("port:gbc", {})).toEqual({ group: "Ports/GBC" });
    expect(consoleHome("port:gbc", { systemFolderNames: "full" })).toEqual({ group: "Ports/Game Boy Color" });
    expect(consoleHome("port:n64", { systemFolderNames: "full" })).toEqual({ group: "Ports/Nintendo 64" });
    expect(consoleHome("port:multi", {})).toEqual({ group: "Ports/Multi-system" });
    expect(consoleHome("emulator", { systemFolderNames: "full" })).toEqual({ group: "Emulators" });
    // In full, the catalog's name, as the row shows it; a system the catalog added since goes by it either way.
    expect(consoleHome("port:gen", { systemFolderNames: "full" }, { gen: "Sega Genesis / Mega Drive" })).toEqual({ group: "Ports/Sega Genesis Mega Drive" });
    expect(consoleHome("port:gen", {}, { gen: "Sega Genesis / Mega Drive" })).toEqual({ group: "Ports/GEN" });
    expect(consoleHome("port:newcon", {}, { newcon: "New Console" })).toEqual({ group: "Ports/New Console" });
    expect(consoleHome("port:n64", { consoleFolders: { "port:n64": "My N64" } })).toEqual({ group: "My N64" });
    expect(consoleHome("port:n64", { consoleFolders: { "port:n64": "D:\\Games\\N64" } })).toEqual({ path: "D:\\Games\\N64" });
    expect(consoleHome("port:n64", { consoleFolders: { "port:snes": "D:\\SNES" } })).toEqual({ group: "Ports/N64" });
    expect(consoleHomePath({ group: "Ports/Nintendo 64" }, apps)).toBe("C:\\Games\\Quiver\\Ports\\Nintendo 64");
    expect(consoleHomePath({ path: "/mnt/card/N64" }, "/home/me/Quiver")).toBe("/mnt/card/N64");
    expect(["C:\\x", "c:/x", "/x", "\\\\server\\share"].every(wholePath)).toBe(true);
    expect(["x", "Ports/N64", "C:x", "~/x"].some(wholePath)).toBe(false);
  });

  it("are the same kind of name for every system: all abbreviations, or all in full", () => {
    const groups = (naming: "short" | "full") => ["n64", "gbc", "gcn", "nds", "x360", "gen", "vita"].map((id) => systemFolder(`port:${id}`, naming));
    expect(groups("short")).toEqual(["Ports/N64", "Ports/GBC", "Ports/GCN", "Ports/NDS", "Ports/X360", "Ports/GEN", "Ports/PSV"]);
    expect(groups("full")).toEqual(["Ports/Nintendo 64", "Ports/Game Boy Color", "Ports/GameCube", "Ports/Nintendo DS", "Ports/Xbox 360", "Ports/Sega Genesis", "Ports/PlayStation Vita"]);
  });

  it("name the Xbox Series X|S folder without the | a folder can't have", () => {
    expect(systemFolder("port:xsx")).toBe("Ports/XSX");
    expect(systemFolder("port:xsx", "full")).toBe("Ports/Xbox Series X-S");
    expect(systemFolder("port:xsx", "full", { xsx: "Xbox Series X|S" })).toBe("Ports/Xbox Series X-S");
  });

  it("move an app already in its system folder once that folder is named or placed otherwise", () => {
    const catalog = { a: { id: "a", projectType: "port", consoles: ["n64"] } as Entry, b: { id: "b", projectType: "port", consoles: ["gba"] } as Entry };
    const installs = {
      a: { folder: "a", version: "1", executables: [], dir: `${apps}\\Ports\\N64\\a`, inApps: true as const, group: "Ports/N64" },
      b: { folder: "b", version: "1", executables: [], dir: `${apps}\\Ports\\GBA\\b`, inApps: true as const, group: "Ports/GBA" },
    };
    expect(sortPlan(installs, apps, catalog, {}, {}, {}).moves).toEqual([]);
    expect(sortPlan(installs, apps, catalog, {}, {}, { systemFolderNames: "full" }).moves.map((m) => m.id)).toEqual(["a", "b"]);
    expect(sortPlan(installs, apps, catalog, {}, {}, { consoleFolders: { "port:gba": "D:\\GBA" } }).moves.map((m) => m.id)).toEqual(["b"]);
    // Without the player's folders to go by, as before: only those at the top.
    expect(sortPlan(installs, apps, catalog).moves).toEqual([]);
  });

  it("are saved in the apps folder as their place there, so they move with it, and elsewhere as a whole path", () => {
    expect(consoleFolderChoice("Ports/N64", "C:\\Games\\Quiver\\Nintendo 64\\", apps, {})).toEqual({ save: "Nintendo 64" });
    expect(consoleFolderChoice("Ports/N64", "c:/games/quiver/Ports/Nintendo 64", apps, {})).toEqual({ save: "Ports/Nintendo 64" });
    expect(consoleFolderChoice("Ports/N64", "D:\\N64", apps, {})).toEqual({ save: "D:\\N64" });
    // Its usual place, or nothing typed: none saved.
    expect(consoleFolderChoice("Ports/N64", "C:\\Games\\Quiver\\ports\\n64", apps, {})).toEqual({ save: undefined });
    expect(consoleFolderChoice("Ports/N64", "  ", apps, {})).toEqual({});
  });

  it("are never a name alone, the apps folder itself, or in an installed app's folder", () => {
    const installs = { a: at("Ship"), b: at("Zelda", "D:\\Mine\\Zelda") };
    expect(consoleFolderChoice("Ports/N64", "N64", apps, installs).problem).toBeTruthy();
    expect(consoleFolderChoice("Ports/N64", "C:\\Games\\Quiver\\", apps, installs).problem).toBeTruthy();
    expect(consoleFolderChoice("Ports/N64", "C:\\Games\\Quiver\\Ship\\N64", apps, installs).problem).toContain("Ship");
    expect(consoleFolderChoice("Ports/N64", "D:\\Mine\\Zelda", apps, installs).problem).toContain("Zelda");
    // Beside them is fine.
    expect(consoleFolderChoice("Ports/N64", "D:\\Mine\\N64", apps, installs)).toEqual({ save: "D:\\Mine\\N64" });
  });

  it("list every console's, apps for more than one console's and the other kinds'", () => {
    const groups = consoleFolderChoices({ n64: "Nintendo 64", newcon: "New Console" }).map((c) => c.group);
    expect(groups).toEqual(expect.arrayContaining(["emulator", "tool", "game", "port:n64", "port:newcon", "port:multi", "port:other"]));
    expect(new Set(groups).size).toBe(groups.length);
  });

  it("find the apps right in a folder once, never one of the player's own or in a folder further in", () => {
    const installs = {
      a: at("A", `${apps}\\Ports\\N64\\A`),
      twin: at("A", `${apps}\\Ports\\N64\\A`),
      deeper: at("B", `${apps}\\Ports\\N64\\x\\B`),
      own: { ...at("C", `${apps}\\Ports\\N64\\C`), local: true as const },
      top: at("D"),
    };
    expect(appsRightIn(installs, `${apps}\\Ports\\N64`)).toEqual([{ id: "a", folder: "A" }]);
  });
});

describe("withReplaced", () => {
  const replaced = { from: ["game-0.4.6.AppImage", "game-0.4.7.AppImage"], to: "game.AppImage" };
  it("points a program the update took away at the one in its place", () => {
    expect(withReplaced({ executable: "game-0.4.7.AppImage", command: "-fullscreen" }, replaced, "/apps/Game")).toEqual({ executable: "game.AppImage", command: "-fullscreen" });
    expect(withReplaced({ executable: "C:\\Apps\\Game\\game-0.4.6.AppImage" }, replaced, "C:\\Apps\\Game")).toEqual({ executable: "C:\\Apps\\Game\\game.AppImage" });
    expect(withReplaced({ programs: ["game-0.4.7.AppImage", "game.AppImage", "editor.AppImage"] }, replaced, "/apps/Game")).toEqual({ programs: ["game.AppImage", "editor.AppImage"] });
  });
  it("leaves any other choice as it was", () => {
    const launch = { executable: "editor.AppImage" };
    expect(withReplaced(launch, replaced, "/apps/Game")).toEqual(launch);
    expect(withReplaced({ executable: "/elsewhere/game-0.4.7.AppImage" }, replaced, "/apps/Game")).toEqual({ executable: "/elsewhere/game-0.4.7.AppImage" });
    expect(withReplaced(launch, null, "/apps/Game")).toBe(launch);
    expect(withReplaced(undefined, replaced, "/apps/Game")).toBeUndefined();
  });
});

describe("asking before a setup window opens with Run setup programs for me off", () => {
  it("asks for an app its setup installed, whose update runs its setup again", () => {
    expect(setupAsked({}, "windows", { setup: true }, "NicoLauncher-setup.exe")).toBe("setup");
    expect(setupAsked({}, "windows", { setup: true }, "Game.zip")).toBe("setup");
  });
  it("asks for a Windows Installer package, installed or updated", () => {
    expect(setupAsked({}, "windows", undefined, "ChonkCraft-0.1.1-beta22-windows-x64.msi")).toBe("msi");
    expect(setupAsked({}, "windows", {}, "Game.MSI")).toBe("msi");
  });
  it("doesn't ask for a setup program kept as a file, or any other download", () => {
    expect(setupAsked({}, "windows", undefined, "NicoLauncher-setup.exe")).toBeUndefined();
    expect(setupAsked({}, "windows", {}, "Game.zip")).toBeUndefined();
  });
  it("doesn't ask when the player turned running setup programs on, or off Windows", () => {
    expect(setupAsked({ runSetupPrograms: true }, "windows", { setup: true }, "Game.msi")).toBeUndefined();
    expect(setupAsked({}, "linux", { setup: true }, "Game.msi")).toBeUndefined();
  });
});

// Asked ahead as the focus rests on a card (its ways to play), apps came back as the catalog had them: a new catalog
// for each drew the whole library again, a stall of some 500 ms at a step of the d-pad in a large library.
describe("mergedInto", () => {
  const catalog = { [entry.id]: { ...entry, tags: ["n64"] } };
  it("keeps the catalog itself when what came changes nothing in it", () => {
    expect(mergedInto(catalog, [{ ...entry, tags: ["n64"] }])).toBe(catalog);
    expect(mergedInto(catalog, [])).toBe(catalog);
  });
  it("lays what's new over what's there", () => {
    const next = mergedInto(catalog, [{ ...entry, tags: ["n64", "recomp"] }]);
    expect(next).not.toBe(catalog);
    expect(next[entry.id].tags).toEqual(["n64", "recomp"]);
    expect(catalog[entry.id].tags).toEqual(["n64"]);
    const other = { ...entry, id: "entry_other", slug: "other" } as Entry;
    expect(mergedInto(catalog, [other])[other.id]).toEqual(other);
  });
  // A Discover shelf kept by the site from before an app got its disc image setup undid the setup its page brought.
  it("keeps a copy changed later over an older one from a kept page", () => {
    const setup = { ...entry, changedAt: 200, launcher: { ...entry.launcher, setupFiles: [{ id: "game", label: "Game", env: "GAME_ISO", extensions: ["iso"], accepted: [] }] } } as Entry;
    const stale = { ...entry, changedAt: 100 } as Entry;
    const known = { [entry.id]: setup };
    expect(mergedInto(known, [stale])).toBe(known);
    expect(withNewer(setup, stale)).toBe(setup);
    // Newer, or either without the stamp (from before the site sent it): laid over as before.
    const newer = { ...entry, changedAt: 300 } as Entry;
    expect(mergedInto(known, [newer])[entry.id].changedAt).toBe(300);
    expect(withNewer(setup, newer).launcher.setupFiles).toBeUndefined();
    expect(mergedInto(known, [entry])[entry.id].launcher.setupFiles).toBeUndefined();
    expect(withNewer(entry, stale).changedAt).toBe(100);
  });
});
