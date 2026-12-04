import { describe, expect, test } from "vitest";
import { topBarHidden, topBarShows } from "./top-bar-buttons";

describe("top bar buttons hidden by default", () => {
  test("until the player chooses, Change layout, TV mode, Announcements, the account and Community are hidden", () => {
    for (const os of ["windows", "linux", "android"]) {
      for (const b of ["layout", "tv", "announcements", "account", "community"] as const) expect(topBarShows(topBarHidden(undefined, os), b)).toBe(false);
      for (const b of ["theme", "downloads", "settings"] as const) expect(topBarShows(topBarHidden(undefined, os), b)).toBe(true);
    }
    // All shown again in Settings → Top Bar: saved as an empty list, which keeps them shown.
    expect(topBarShows(topBarHidden([], "windows"), "tv")).toBe(true);
  });
  test("what the player hid is kept on every system", () => {
    expect(topBarHidden(["theme"], "android")).toEqual(["theme"]);
    expect(topBarHidden(["tv"], "macos")).toEqual(["tv"]);
  });
});
