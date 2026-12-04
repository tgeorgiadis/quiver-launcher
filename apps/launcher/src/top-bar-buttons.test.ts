import { describe, expect, test } from "vitest";
import { topBarHidden, topBarShows } from "./top-bar-buttons";

describe("top bar buttons hidden by default", () => {
  test("a computer shows every button until the player hides one", () => {
    expect(topBarHidden(undefined, "windows")).toEqual([]);
    expect(topBarShows(topBarHidden(undefined, "linux"), "tv")).toBe(true);
  });
  test("Android hides TV mode until the player shows it", () => {
    expect(topBarShows(topBarHidden(undefined, "android"), "tv")).toBe(false);
    expect(topBarShows(topBarHidden(undefined, "android"), "account")).toBe(true);
    // Shown again in Settings → Top Bar: saved as an empty list, which keeps it shown.
    expect(topBarShows(topBarHidden([], "android"), "tv")).toBe(true);
  });
  test("what the player hid is kept on every system", () => {
    expect(topBarHidden(["theme"], "android")).toEqual(["theme"]);
    expect(topBarHidden(["tv"], "macos")).toEqual(["tv"]);
  });
});
