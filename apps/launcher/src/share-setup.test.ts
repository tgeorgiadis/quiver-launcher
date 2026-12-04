import { expect, test } from "vitest";
import type { SharedCopy } from "./native";
import { canShareSetup, destinationProblem, sharedFiles, sharedRow } from "./share-setup";

const file = (over: Partial<SharedCopy> = {}): SharedCopy => ({ name: "baserom.us.z64", folder: false, size: 33554432, sha1: "d6133ace5afaa0882cf214cf88daba39e266c078", inside: null, contains: [], ...over });

test("a file in the app's folder goes where it is, and any other is one the game asked for", () => {
  expect(sharedRow("/games/port/roms/baserom.us.z64", file({ inside: "roms/baserom.us.z64" }))).toMatchObject({ way: "folder", destination: "roms/baserom.us.z64" });
  expect(sharedRow("/roms/baserom.us.z64", file())).toMatchObject({ way: "asked", destination: "baserom.us.z64" });
});

test("a place in the app's folder can't be empty or lead out of it", () => {
  expect(destinationProblem("  ")).toBe("empty");
  for (const outside of ["/roms/a.z64", "C:\\roms\\a.z64", "../a.z64", "roms//a.z64", "roms/./a.z64"]) expect(destinationProblem(outside)).toBe("outside");
  expect(destinationProblem("roms\\a.z64")).toBeNull();
});

test("only a file's name, size and hash are sent, with where it went when the player put it there", () => {
  const put = { ...sharedRow("/games/port/roms/baserom.us.z64", file({ inside: "roms\\baserom.us.z64" })), label: " The US ROM " };
  const asked = sharedRow("/discs/assets", file({ name: "assets", folder: true, size: 0, sha1: null, contains: ["a.bin", "b.bin"] }));
  expect(sharedFiles([put, asked])).toEqual([
    { name: "baserom.us.z64", size: 33554432, sha1: "d6133ace5afaa0882cf214cf88daba39e266c078", label: "The US ROM", destination: "roms/baserom.us.z64" },
    { name: "assets", kind: "folder", contains: ["a.bin", "b.bin"] },
  ]);
});

test("a setup is shared from a computer, for an app from the catalog", () => {
  const entry = { id: "entry_a", slug: "a" };
  expect(canShareSetup(entry, {}, "windows")).toBe(true);
  expect(canShareSetup(entry, {}, "android")).toBe(false);
  expect(canShareSetup(entry, { local: true }, "linux")).toBe(false);
  expect(canShareSetup(entry, undefined, "linux")).toBe(false);
});
