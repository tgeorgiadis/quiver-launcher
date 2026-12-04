import { expect, test } from "vitest";
import { artFor, cardScaleOf, keepsTab, keptFilters, savedView, sizeOf, viewOf, DEFAULT_VIEW } from "./view";

test("a library view keeps only what differs from today's look, and ignores what it doesn't know", () => {
  expect(viewOf(undefined)).toEqual(DEFAULT_VIEW);
  expect(viewOf({ image: "icon", size: "huge" as never, names: false })).toEqual({ ...DEFAULT_VIEW, image: "icon", names: false });
  expect(savedView(DEFAULT_VIEW)).toBeUndefined();
  expect(savedView({ ...DEFAULT_VIEW, layout: "sidebar" })).toEqual({ layout: "sidebar" });
  expect(viewOf({ bothNames: false, nameOrder: "app" })).toEqual({ ...DEFAULT_VIEW, bothNames: false, nameOrder: "app" });
  expect(savedView({ ...DEFAULT_VIEW, continuePlaying: false })).toEqual({ continuePlaying: false });
  expect(viewOf({ byGame: false })).toEqual({ ...DEFAULT_VIEW, byGame: false });
  expect(savedView({ ...DEFAULT_VIEW, byGame: false })).toEqual({ byGame: false });
  // Cards for apps not installed are greyed unless turned off; anything but a boolean is the default.
  expect(viewOf({}).fadeUninstalled).toBe(true);
  expect(viewOf({ fadeUninstalled: false })).toEqual({ ...DEFAULT_VIEW, fadeUninstalled: false });
  expect(viewOf({ fadeUninstalled: "no" as never }).fadeUninstalled).toBe(true);
  expect(savedView({ ...DEFAULT_VIEW, fadeUninstalled: false })).toEqual({ fadeUninstalled: false });
  expect(viewOf({}).hoverColour).toBe(0);
  expect(viewOf({ colourSelection: true } as never).hoverColour).toBe(2);
  expect(viewOf({ hoverColour: 3 }).hoverColour).toBe(3);
  // Long names are cut short unless wrapping them was picked.
  expect(viewOf({}).wrapNames).toBe(false);
  expect(viewOf({ wrapNames: true })).toEqual({ ...DEFAULT_VIEW, wrapNames: true, nameLines: "full" });
  expect(viewOf({ wrapNames: "yes" as never }).wrapNames).toBe(false);
  expect(savedView({ ...DEFAULT_VIEW, wrapNames: true })).toEqual({ wrapNames: true });
});

test("the grid's playlists go along the top unless the side panel was picked; the List layout is still saved as sidebar", () => {
  expect(viewOf({}).playlists).toBe("top");
  expect(viewOf({ playlists: "side" })).toEqual({ ...DEFAULT_VIEW, playlists: "side" });
  expect(viewOf({ playlists: "left" as never }).playlists).toBe("top");
  expect(savedView({ ...DEFAULT_VIEW, playlists: "side" })).toEqual({ playlists: "side" });
  expect(savedView({ ...DEFAULT_VIEW, playlists: "top" })).toBeUndefined();
  // Called Sidebar once: a library saved in it opens in the List layout, and older launchers still read it.
  expect(viewOf({ layout: "sidebar" }).layout).toBe("sidebar");
});

test("the details a library card shows are kept in order, the same list each time, without New or anything unknown", () => {
  expect(viewOf({}).details).toEqual(["icon"]);
  const view = viewOf({ details: ["updated", "new", "rating", "sparkles"] as never });
  expect(view.details).toEqual(["rating", "updated"]);
  expect(viewOf({ details: ["rating", "updated"] }).details).toBe(view.details);
  expect(viewOf({ details: "rating" as never }).details).toBe(DEFAULT_VIEW.details);
  expect(savedView({ ...DEFAULT_VIEW, details: ["icon"] })).toBeUndefined();
  expect(savedView({ ...DEFAULT_VIEW, details: ["subtitle"] })).toEqual({ details: ["subtitle"] });
  expect(savedView({ ...DEFAULT_VIEW, details: ["updated", "kinds"] })).toEqual({ details: ["kinds", "updated"] });
  expect(savedView({ ...DEFAULT_VIEW, details: [] })).toEqual({ details: [] });
});

test("a library saved as a list, a layout there is no more, is a grid with names", () => {
  const view = viewOf({ layout: "list" as never, image: "icon", names: false });
  expect(view).toEqual({ ...DEFAULT_VIEW, image: "icon" });
  expect(savedView(view)).toEqual({ image: "icon" });
});

test("box art and icon cards fall back to the cover, then to nothing", () => {
  const all = { artwork: "icon", libraryArt: { capsule: "box", header: "cover" } };
  expect(artFor(all, "box")).toEqual([
    { src: "box", fit: "fill" },
    { src: "cover", fit: "letterbox" },
    { src: "icon", fit: "icon" },
  ]);
  expect(artFor(all, "icon")).toEqual([
    { src: "icon", fit: "icon" },
    { src: "cover", fit: "letterbox" },
  ]);
  expect(artFor({ libraryArt: { header: "cover" } }, "box")).toEqual([{ src: "cover", fit: "letterbox" }]);
  expect(artFor({}, "icon")).toEqual([]);
});

test("the library's filters and tab come back as the player left them, when the library still has them", () => {
  // One console or kind, as they were kept before several could be picked; several, as they're kept now.
  expect(keptFilters({ installed: "yes", console: "n64", ai: "no-ai" })).toEqual({ installed: "yes", consoles: ["n64"], ai: "no-ai" });
  expect(keptFilters({ projectType: "port" })).toEqual({ projectTypes: ["port"] });
  expect(keptFilters({ consoles: ["n64", "maker:Sony", "n64"], projectTypes: ["port", "tool"] })).toEqual({ consoles: ["n64", "maker:Sony"], projectTypes: ["port", "tool"] });
  expect(keptFilters({ consoles: [], projectTypes: [""] })).toEqual({});
  expect(keptFilters({ installed: "maybe", ai: "some", tag: "" })).toEqual({});
  expect(keptFilters({ managed: "manual" })).toEqual({ managed: "manual" });
  expect(keptFilters({ managed: "quiver" })).toEqual({ managed: "quiver" });
  expect(keptFilters({ managed: "someone" })).toEqual({});
  expect(keptFilters(undefined)).toEqual({});
  // Installed and Not installed were tabs too: left on one, the library opens with the filter on.
  expect(keptFilters({ console: "n64" }, "installed")).toEqual({ consoles: ["n64"], installed: "yes" });
  expect(keptFilters({ installed: "yes" }, "not-installed")).toEqual({ installed: "no" });
  expect(keptFilters({ installed: "yes" }, "racing")).toEqual({ installed: "yes" });
  const playlists = [{ key: "racing" }, { key: "gone", removed: true }];
  expect(keepsTab("installed", playlists)).toBe(false);
  expect(keepsTab("racing", playlists)).toBe(true);
  expect(keepsTab("gone", playlists)).toBe(false);
  expect(keepsTab("updates", playlists)).toBe(false);
  expect(keepsTab("hidden", playlists)).toBe(false);
  expect(keepsTab(undefined, playlists)).toBe(false);
});

test("the card size slider keeps a library saved before it at the size it had, and saves its step with it", () => {
  expect(viewOf({ size: "small" })).toMatchObject({ cardScale: 0.8, size: "small" });
  expect(viewOf({ size: "large" })).toMatchObject({ cardScale: 1.3, size: "large" });
  // The slider's own scale wins over an older size.
  expect(viewOf({ size: "small", cardScale: 1.45 })).toMatchObject({ cardScale: 1.45, size: "large" });
  expect(savedView({ ...DEFAULT_VIEW, cardScale: 0.7 })).toEqual({ cardScale: 0.7 });
  expect(savedView({ ...DEFAULT_VIEW, cardScale: 1.05 })).toEqual({ cardScale: 1.05, size: "medium" });
});

test("a card scale stays on the slider: its ends at most, on a step", () => {
  expect(cardScaleOf(0.1)).toBe(0.6);
  expect(cardScaleOf(9)).toBe(1.6);
  expect(cardScaleOf(0.6 + 0.05 * 3)).toBe(0.75);
  expect(cardScaleOf(1.12)).toBe(1.1);
  expect(cardScaleOf("big", 0.8)).toBe(0.8);
  expect(cardScaleOf(NaN)).toBe(1);
  expect([0.6, 0.85, 0.9, 1.1, 1.15, 1.6].map(sizeOf)).toEqual(["small", "small", "medium", "medium", "large", "large"]);
});

test("a library card can show the version installed, kept after when it was last updated", () => {
  expect(viewOf({ details: ["version", "updated", "subtitle"] }).details).toEqual(["subtitle", "updated", "version"]);
  expect(savedView({ ...DEFAULT_VIEW, details: ["version"] })).toEqual({ details: ["version"] });
});

test("the update there is to the installed version is a detail of its own, after the version", () => {
  expect(viewOf({ details: ["update", "version"] }).details).toEqual(["version", "update"]);
});
