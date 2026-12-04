/**
 * How the library shows its apps on this computer: a grid, or a list of
 * names beside the open app's page (the List layout, kept as "sidebar"); where the grid's playlists go; which picture each card has,
 * how big the cards are (a slider), and whether names show under them. Kept in
 * settings.json with the other preferences for this device.
 */
import { msg } from "@lingui/core/macro";
import type { MessageDescriptor } from "@lingui/core";
import type { Entry } from "@quiverlauncher/api";
import { CARD_DETAILS, coverOf, type CardDetail } from "@quiverlauncher/ui";

/**
 * Sidebar: the List layout, the library as a list down the left, the app picked in it open beside it (wide windows
 * only). Called Sidebar once; still saved as that, so older launchers read it.
 */
/** Row: the grid's cards all on one row, sliding sideways (group-row.tsx), where there are no groups. */
export type Layout = "grid" | "row" | "sidebar";
/** Where the grid's tabs and playlists go: in a row along the top, or down a panel on the left, as 3.x's tag filters were. */
export type PlaylistsPlace = "top" | "side" | "none";
/** Cover: the wide library art, as the catalog shows it. Box art: the portrait capsule. Icon: the app's icon on a plain tile. */
export type CardImage = "cover" | "box" | "icon";
/** The size the cards' finer points go by (app.css's size-*): the slider's scale, in three steps. */
export type CardSize = "small" | "medium" | "large";
/** Which name is the large one on a card: the game's, or the app's (the port's). */
export type NameOrder = "game" | "app";
/** What a mouse's click on a library card does (Clicking a card): open its page, press its Play or Install, or nothing. */
export type CardClick = "page" | "play" | "none";
export type LibraryView = {
  layout: Layout;
  /** The grid's playlists: along the top, or a side panel (wide windows only, not TV mode), or nowhere ("none"). */
  playlists: PlaylistsPlace;
  image: CardImage;
  /** How big the cards are, from the slider: their width over a Medium card's. */
  cardScale: number;
  /** The step of it the cards' finer points go by (sizeOf), and what older launchers read. */
  size: CardSize;
  names: boolean;
  nameOrder: NameOrder;
  /** The sidebar shows the other name, the app's or the game's, under each one. */
  bothNames: boolean;
  /** The grid shows the app played last at the top. */
  continuePlaying: boolean;
  /** The grid's cards show their copy's mark by the name (Get's symbol not installed, a cloud for an update). */
  marks: boolean;
  /** A small tick beside the name of an app installed on this computer (and the download mark on one that isn't). */
  installedMarks: boolean;
  /** Colour on hover, 0 to 3: at 0 every card in colour; higher, the cards but the one under the pointer or the focus greyer (3: grey). */
  hoverColour: number;
  /** The grid's cards for apps not installed here are see-through (names and all), but under the pointer or the focus. */
  fadeUninstalled: boolean;
  /** A card's main button (Play, Install): dark and frosted, or blue as before. */
  cardButton: "dark" | "blue";
  /** What a mouse's click on a library card does: open the app's page, press its main button (Play, Install), or nothing (only its buttons do). */
  cardClick: CardClick;
  /** The library's search bar: small, medium or large (0 to 2), with a little more room above and below it as it grows. */
  searchSize: number;
  /** The room between the banners, the search bar's row and the games: low (as before), medium or high (0 to 2). */
  padding: number;
  /** The search bar in the middle, or at the left with the playlists in the middle in its place. */
  searchAlign: "center" | "left";
  /** The font of the cards' names. */
  cardFont: CardFont;
  /** On hover, how much a card's picture darkens under its buttons: none, a little, some, a lot (0 to 3). */
  hoverDarken: number;
  /** On hover, how much a card's picture blurs under its buttons: none, a little, some, a lot (0 to 3). */
  hoverBlur: number;
  /** The grid has a card for each game, its ports picked from it (group.ts), not one for each app. */
  byGame: boolean;
  /** What the grid's cards show with their names, as Browse's can (browse-cards.ts): the line under the name, at first. */
  details: readonly LibraryDetail[];
  /** The grid's names (and the line under them) wrap onto more lines, rather than being cut short and scrolling on hover. */
  wrapNames: boolean;
  /** A card's name on one line (cut short with …), on two at most, or in full; Full is `wrapNames`. */
  nameLines: NameLines;
  /** Sorted by name: each first letter starts a row of its own, in each section (Group by's menu). */
  letterRows: boolean;
  /** With names: on the card's picture, in a band at its foot, rather than under it (Show names: Inside). */
  namesInside: boolean;
  /** Continue playing's banner at its taller height. */
  tallBanner: boolean;
  /** What the banners show: apps played, apps updated or with an update, or both. */
  bannerShows: BannerShows;
  /** How many banners slide by. */
  bannerSlides: BannerSlides;
  /** Where the banners go: at the top, over the search, or under it, as Browse has its featured apps. */
  bannerPlace: BannerPlace;
  /** What the mouse wheel does over the banners: scroll the page down, as before, or step through the slides. */
  bannerScroll: BannerScroll;
  /** Each section's name with an icon before it (Group by's menu); one for every section for now. */
  groupIcons: boolean;
  /** Each section on a box of its own, behind its name and its apps (Group by's menu). */
  groupBoxes: boolean;
  /** Consoles' groups under their short names: DS, 3DS, N64, PS2 (Group by's menu). */
  shortNames: boolean;
  /** How many apps each group has, in a circle after its name (Group by's menu). */
  groupCounts: boolean;
  /** Each group's apps on one row that slides sideways, with arrows at its ends (Group by's menu, group-row.tsx). */
  groupRow: boolean;
  /** A drop shadow behind each group's box (Group by's menu); none on a Transparent one, which has no box. */
  groupShadow: boolean;
  /** A group box's whole name row lights and folds it under the pointer; off, only its icon, name, count and chevron do (Group by's menu). */
  groupRowHover: boolean;
  /** The Single row layout while a controller's connected, the chosen one again once there's none (library-view.tsx). */
  rowOnPad: boolean;
  /** The search bar and its filters stay at the top of the window as the library scrolls. */
  stickySearch: boolean;
};

/** A detail a library card can show: Browse's, and the version installed here and the update to it, which only the library knows. */
export type LibraryDetail = CardDetail | "version" | "update";
/**
 * The details a library card can show: Browse's, but New and Easy setup, which are about getting an app; and the
 * version installed, under when it was last updated, which then isn't said again over the card.
 */
export const LIBRARY_DETAILS: readonly LibraryDetail[] = CARD_DETAILS.filter((d) => d !== "new" && d !== "setup").flatMap((d): LibraryDetail[] => (d === "updated" ? [d, "version", "update"] : [d]));
/**
 * The same choice of details as one list each time it's read, so the cards (memo) aren't all drawn again with each
 * change to the launcher for a list that's equal but new.
 */
const detailLists = new Map<string, readonly LibraryDetail[]>();
function detailsOf(saved: unknown): readonly LibraryDetail[] {
  if (!Array.isArray(saved)) return DEFAULT_VIEW.details;
  const details = LIBRARY_DETAILS.filter((d) => saved.includes(d));
  const key = details.join(" ");
  if (!detailLists.has(key)) detailLists.set(key, details);
  return detailLists.get(key)!;
}
const sameDetails = (a: readonly LibraryDetail[], b: readonly LibraryDetail[]) => a.length === b.length && a.every((d) => b.includes(d));

/**
 * A shelf of box art, medium, with names: unlike Browse's wide catalog cards.
 * A card for each app, as a new player added them; one for each game is the View menu's.
 */
/** The fonts a card's names can have: the name shown, and the font itself (bundled, main.tsx). */
export type CardFont = "inter" | "manrope" | "outfit" | "space-grotesk" | "dm-sans";
export const CARD_FONTS: [CardFont, string, string][] = [
  ["inter", "Inter", '"Inter Variable", Inter, sans-serif'],
  ["manrope", "Manrope", '"Manrope Variable", sans-serif'],
  ["outfit", "Outfit", '"Outfit Variable", sans-serif'],
  ["space-grotesk", "Space Grotesk", '"Space Grotesk Variable", sans-serif'],
  ["dm-sans", "DM Sans", '"DM Sans Variable", sans-serif'],
];
export const cardFontFamily = (font: CardFont) => CARD_FONTS.find(([f]) => f === font)?.[2] ?? CARD_FONTS[0][2];

/** A hover slider's step, 0 to 3; a switch from before the sliders, off or on (the middle step). */
const hoverLevel = (saved: unknown, fallback: number) => (typeof saved === "number" && [0, 1, 2, 3].includes(saved) ? saved : typeof saved === "boolean" ? (saved ? 2 : 0) : fallback);
/** How dark and how blurred each step is (app.css's --hover-shade and --hover-blur). */
export const HOVER_SHADE = [0, 0.16, 0.32, 0.48];
export const HOVER_BLUR = [0, 1.4, 2.8, 4.2];
/** With Darken on hover, the cards' buttons are frosted white instead of dark: less white the darker the step (app.css's --light-alpha). */
export const LIGHT_BUTTONS = [0, 0.82, 0.64, 0.46];
/** A library grid's hover look, as its style. */
export const hoverStyle = (view: { hoverDarken: number; hoverBlur: number; cardFont: CardFont }) => ({ "--hover-shade": HOVER_SHADE[view.hoverDarken], "--light-alpha": LIGHT_BUTTONS[view.hoverDarken], "--hover-blur": `${HOVER_BLUR[view.hoverBlur]}px`, "--card-font": cardFontFamily(view.cardFont) });

/**
 * The class of a grid of library cards with this view: the library's own grids and Settings' preview of them, the same,
 * so the preview's cards are the library's.
 */
export const libraryGridClass = (view: LibraryView) =>
  `catalog-grid library-grid layout-grid image-${view.image} size-${view.size}${view.names ? "" : " no-names"}${view.names && view.namesInside ? " names-inside" : ""}${view.hoverColour ? ` colour-hover-${view.hoverColour}` : ""}${view.fadeUninstalled ? " fade-uninstalled" : ""}${view.hoverBlur ? " hover-blur" : ""}${view.cardButton === "blue" ? " blue-buttons" : view.hoverDarken ? " light-buttons" : ""}${view.cardClick === "page" ? "" : ` click-${view.cardClick}`}${view.names && view.nameLines !== "one" ? " wrap-names" : ""}${view.names && view.nameLines === "two" ? " two-lines" : ""}`;
/** And its style: the lines under the name, and the tags' over it, the names keep room for (app.css's --tile-names), and the hover's look. */
export const libraryGridStyle = (view: LibraryView) => ({
  "--tile-lines": view.details.filter((d) => d === "subtitle" || d === "rating" || d === "updated" || d === "version" || d === "update").length + (view.details.some((d) => d === "kinds" || d === "ai" || d === "platforms") ? 1 : 0),
  ...hoverStyle(view),
});

export const DEFAULT_VIEW: LibraryView = { layout: "grid", playlists: "top", image: "box", cardScale: 0.8, size: "small", names: true, nameOrder: "app", bothNames: true, continuePlaying: true, marks: false, installedMarks: false, hoverColour: 0, fadeUninstalled: true, searchSize: 2, padding: 1, searchAlign: "center", cardButton: "dark", cardClick: "page", cardFont: "dm-sans", hoverDarken: 2, hoverBlur: 1, byGame: true, details: ["icon"], wrapNames: false, nameLines: "one", letterRows: false, namesInside: false, tallBanner: false, bannerShows: "all", bannerSlides: "5", bannerPlace: "top", bannerScroll: "slides", groupIcons: true, groupBoxes: false, shortNames: true, groupCounts: true, groupRow: true, groupShadow: false, groupRowHover: true, rowOnPad: false, stickySearch: true };
/** TV mode's look (tvModeOn), over the player's own view, which stays saved for when it's left. */
export const TV_VIEW: Pick<LibraryView, "layout" | "playlists" | "image" | "cardScale" | "size"> = { layout: "grid", playlists: "top", image: "box", cardScale: 1.3, size: "large" };

// The choices' names put in the language when shown (i18n._), not here, where the module loads before any is picked.
export const LAYOUTS: [Layout, MessageDescriptor][] = [
  ["grid", msg({ message: "Grid", comment: "Library layout" })],
  ["row", msg({ message: "Single row", comment: "Library layout: all the cards on one row that slides sideways" })],
  ["sidebar", msg({ message: "List", comment: "Library layout, inspired by Steam's: a list of names down the left, the app picked in it open beside it" })],
];
export type BannerShows = "playing" | "updates" | "all";
export const BANNER_SHOWS: [BannerShows, MessageDescriptor][] = [
  ["playing", msg({ message: "Playing", comment: "Library view option, Banners: show the apps the player played" })],
  ["updates", msg({ message: "Updates", comment: "Library view option, Banners: show the apps updated lately or with an update" })],
  ["all", msg({ message: "All", comment: "Library view option, Banners: show both apps played and apps updated" })],
];
export type NameLines = "one" | "two" | "full";
export const NAME_LINES: [NameLines, MessageDescriptor][] = [
  ["one", msg({ message: "Single line", comment: "Library view option: a card's name on one line, cut short with …" })],
  ["two", msg({ message: "Two lines", comment: "Library view option: a card's name on two lines at most, cut short with …" })],
  ["full", msg({ message: "Full", comment: "Library view option: a card's name in full, on as many lines as it takes" })],
];
export type BannerPlace = "top" | "middle";
export const BANNER_PLACES: [BannerPlace, MessageDescriptor][] = [
  ["top", msg({ message: "Top", comment: "Library view option, Banners: at the top, over the search" })],
  ["middle", msg({ message: "Middle", comment: "Library view option, Banners: under the search, over the library" })],
];
export type BannerScroll = "page" | "slides";
export const BANNER_SCROLLS: [BannerScroll, MessageDescriptor][] = [
  ["page", msg({ message: "Scroll down", comment: "Library view option, Banners: the mouse wheel over them scrolls the page, as anywhere else" })],
  ["slides", msg({ message: "Scroll tabs", comment: "Library view option, Banners: the mouse wheel over them goes to the next or previous slide" })],
];
export type BannerSlides = "3" | "5" | "10";
export const BANNER_SLIDES: [BannerSlides, MessageDescriptor][] = [
  ["3", msg({ message: "3", comment: "Library view option, Banners: how many slides" })],
  ["5", msg({ message: "5", comment: "Library view option, Banners: how many slides" })],
  ["10", msg({ message: "10", comment: "Library view option, Banners: how many slides" })],
];
export const PLAYLISTS_PLACES: [PlaylistsPlace, MessageDescriptor][] = [
  ["top", msg({ message: "Top", comment: "Where the library grid's playlists go: tabs along the top" })],
  ["side", msg({ message: "Side", comment: "Where the library grid's playlists go: a panel down the left" })],
  ["none", msg({ message: "Hide", comment: "Where the library's playlists go: hidden, the library shows none" })],
];
/** The narrowest window, in CSS pixels at the interface size, the sidebar fits beside an app's page in. */
export const SIDEBAR_MIN_WIDTH = 900;
export const CARD_IMAGES: [CardImage, MessageDescriptor][] = [
  ["cover", msg({ message: "Cover", comment: "Library card image: the wide library art" })],
  ["box", msg({ message: "Box art", comment: "Library card image: the portrait capsule" })],
  ["icon", msg({ message: "Icon", comment: "Library card image" })],
];
export const NAME_ORDERS: [NameOrder, MessageDescriptor][] = [
  ["game", msg({ message: "Game", comment: "Which name is the large one on a library card: the game's" })],
  ["app", msg({ message: "App", comment: "Which name is the large one on a library card: the app's (the port's)" })],
];
export const CARD_SIZES: [CardSize, MessageDescriptor][] = [
  ["small", msg({ message: "Small", comment: "Library card size" })],
  ["medium", msg({ message: "Medium", comment: "Library card size" })],
  ["large", msg({ message: "Large", comment: "Library card size" })],
];

/** The card size slider's ends and step: from about half a Medium card's width to over half as wide again. */
export const CARD_SCALE = { min: 0.6, max: 1.6, step: 0.05 } as const;
/** Where each of the sizes before the slider sits on it. */
const SIZE_SCALES: Record<CardSize, number> = { small: 0.8, medium: 1, large: 1.3 };
/** A scale on the slider, its ends at most and on a step. */
export function cardScaleOf(value: unknown, fallback = 1): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(CARD_SCALE.max, Math.max(CARD_SCALE.min, value));
  return Number((Math.round(clamped / CARD_SCALE.step) * CARD_SCALE.step).toFixed(2));
}
/** The step a scale is in, for what goes by Small, Medium and Large: smaller titles, fewer facts on a tile. */
export const sizeOf = (scale: number): CardSize => (scale < 0.9 ? "small" : scale >= 1.15 ? "large" : "medium");

/**
 * The saved choices over the defaults; anything unknown (an older or newer
 * launcher's) is the default. The List layout is gone: a library saved as one
 * is a grid, with the names a list always showed.
 */
export function viewOf(saved?: Partial<LibraryView>): LibraryView {
  const list = (saved?.layout as string | undefined) === "list";
  const pick = <T,>(options: [T, MessageDescriptor][], value: unknown, fallback: T) => (options.some(([o]) => o === value) ? (value as T) : fallback);
  const scale = cardScaleOf(saved?.cardScale, SIZE_SCALES[pick(CARD_SIZES, saved?.size, DEFAULT_VIEW.size)]);
  return {
    layout: pick(LAYOUTS, saved?.layout, DEFAULT_VIEW.layout),
    playlists: pick(PLAYLISTS_PLACES, saved?.playlists, DEFAULT_VIEW.playlists),
    image: pick(CARD_IMAGES, saved?.image, DEFAULT_VIEW.image),
    // A library saved before the slider keeps the size it had.
    cardScale: scale,
    size: sizeOf(scale),
    names: !list && typeof saved?.names === "boolean" ? saved.names : DEFAULT_VIEW.names,
    nameOrder: pick(NAME_ORDERS, saved?.nameOrder, DEFAULT_VIEW.nameOrder),
    bothNames: typeof saved?.bothNames === "boolean" ? saved.bothNames : DEFAULT_VIEW.bothNames,
    continuePlaying: typeof saved?.continuePlaying === "boolean" ? saved.continuePlaying : DEFAULT_VIEW.continuePlaying,
    marks: typeof saved?.marks === "boolean" ? saved.marks : DEFAULT_VIEW.marks,
    installedMarks: typeof saved?.installedMarks === "boolean" ? saved.installedMarks : DEFAULT_VIEW.installedMarks,
    // Only colour selection, a switch before the slider: on, the middle of it.
    hoverColour: typeof saved?.hoverColour === "number" && [0, 1, 2, 3].includes(saved.hoverColour) ? saved.hoverColour : (saved as { colourSelection?: unknown } | undefined)?.colourSelection === true ? 2 : DEFAULT_VIEW.hoverColour,
    fadeUninstalled: typeof saved?.fadeUninstalled === "boolean" ? saved.fadeUninstalled : DEFAULT_VIEW.fadeUninstalled,
    searchSize: typeof saved?.searchSize === "number" && [0, 1, 2].includes(saved.searchSize) ? saved.searchSize : DEFAULT_VIEW.searchSize,
    padding: typeof saved?.padding === "number" && [0, 1, 2].includes(saved.padding) ? saved.padding : DEFAULT_VIEW.padding,
    searchAlign: saved?.searchAlign === "left" ? "left" : DEFAULT_VIEW.searchAlign,
    cardButton: saved?.cardButton === "blue" ? "blue" : DEFAULT_VIEW.cardButton,
    cardClick: saved?.cardClick === "play" || saved?.cardClick === "none" ? saved.cardClick : DEFAULT_VIEW.cardClick,
    cardFont: CARD_FONTS.some(([f]) => f === saved?.cardFont) ? (saved!.cardFont as CardFont) : DEFAULT_VIEW.cardFont,
    hoverDarken: hoverLevel(saved?.hoverDarken, DEFAULT_VIEW.hoverDarken),
    hoverBlur: hoverLevel(saved?.hoverBlur, DEFAULT_VIEW.hoverBlur),
    byGame: typeof saved?.byGame === "boolean" ? saved.byGame : DEFAULT_VIEW.byGame,
    details: detailsOf(saved?.details),
    wrapNames: typeof saved?.wrapNames === "boolean" ? saved.wrapNames : DEFAULT_VIEW.wrapNames,
    // Before Two lines, Wrap long names was Full.
    nameLines: pick(NAME_LINES, saved?.nameLines, saved?.wrapNames === true ? "full" : DEFAULT_VIEW.nameLines),
    letterRows: typeof saved?.letterRows === "boolean" ? saved.letterRows : DEFAULT_VIEW.letterRows,
    namesInside: typeof saved?.namesInside === "boolean" ? saved.namesInside : DEFAULT_VIEW.namesInside,
    tallBanner: typeof saved?.tallBanner === "boolean" ? saved.tallBanner : DEFAULT_VIEW.tallBanner,
    bannerShows: pick(BANNER_SHOWS, saved?.bannerShows, DEFAULT_VIEW.bannerShows),
    bannerPlace: pick(BANNER_PLACES, saved?.bannerPlace, DEFAULT_VIEW.bannerPlace),
    bannerScroll: pick(BANNER_SCROLLS, saved?.bannerScroll, DEFAULT_VIEW.bannerScroll),
    bannerSlides: BANNER_SLIDES.some(([n]) => n === saved?.bannerSlides) ? (saved!.bannerSlides as BannerSlides) : DEFAULT_VIEW.bannerSlides,
    groupIcons: typeof saved?.groupIcons === "boolean" ? saved.groupIcons : DEFAULT_VIEW.groupIcons,
    groupBoxes: typeof saved?.groupBoxes === "boolean" ? saved.groupBoxes : DEFAULT_VIEW.groupBoxes,
    shortNames: typeof saved?.shortNames === "boolean" ? saved.shortNames : DEFAULT_VIEW.shortNames,
    groupCounts: typeof saved?.groupCounts === "boolean" ? saved.groupCounts : DEFAULT_VIEW.groupCounts,
    groupRow: typeof saved?.groupRow === "boolean" ? saved.groupRow : DEFAULT_VIEW.groupRow,
    groupShadow: typeof saved?.groupShadow === "boolean" ? saved.groupShadow : DEFAULT_VIEW.groupShadow,
    groupRowHover: typeof saved?.groupRowHover === "boolean" ? saved.groupRowHover : DEFAULT_VIEW.groupRowHover,
    rowOnPad: typeof saved?.rowOnPad === "boolean" ? saved.rowOnPad : DEFAULT_VIEW.rowOnPad,
    stickySearch: typeof saved?.stickySearch === "boolean" ? saved.stickySearch : DEFAULT_VIEW.stickySearch,
  };
}

/** Only what differs from the defaults is saved; the details in their own order. */
export function savedView(view: LibraryView): Partial<LibraryView> | undefined {
  // The step goes with the scale, so an older launcher shows about the same size.
  const { details, ...rest } = { ...view, cardScale: cardScaleOf(view.cardScale), size: sizeOf(cardScaleOf(view.cardScale)) };
  const changed: Partial<LibraryView> = Object.fromEntries(Object.entries(rest).filter(([k, v]) => DEFAULT_VIEW[k as keyof LibraryView] !== v));
  if (!sameDetails(details, DEFAULT_VIEW.details)) changed.details = LIBRARY_DETAILS.filter((d) => details.includes(d));
  return Object.keys(changed).length ? changed : undefined;
}

/**
 * How a picture sits on a card: `fill` covers the frame, `icon` sits on a
 * plain tile, `letterbox` shows a picture of another shape whole, over a
 * blurred copy of itself.
 */
export type Fit = "fill" | "icon" | "letterbox";
export type Art = { src: string; fit: Fit };

/**
 * The pictures to try for a card, best first; the next is shown when one
 * doesn't load. The catalog already gives an app its game's art for any slot
 * the app has none of (box art and icon included), and apps the player added
 * have their matched game's, so no game is looked up here.
 */
export function artFor(entry: Pick<Entry, "libraryArt" | "artwork">, image: Exclude<CardImage, "cover">): Art[] {
  const { header, capsule } = entry.libraryArt ?? {};
  const icon = entry.artwork;
  const tries: [string | undefined, Fit][] =
    image === "box"
      ? // Box art, else the cover whole, else the icon.
        [[capsule, "fill"], [header, "letterbox"], [icon, "icon"]]
      : // The icon, else the cover whole.
        [[icon, "icon"], [coverOf({ libraryArt: entry.libraryArt }), "letterbox"]];
  const list = tries.flatMap(([src, fit]) => (src ? [{ src, fit }] : []));
  // The same picture once.
  return list.filter((a, i) => list.findIndex((b) => b.src === a.src) === i);
}

/**
 * What the library's filters ask of its apps; settings.json keeps them (`libraryFilters`). `managed`: Quiver's, which it
 * downloads and updates (from the catalog or a repository), or the player's, added from this computer, as 3.x's manually
 * managed apps were.
 */
export type LibraryFilters = {
  /** Apps for any of these consoles: ids, or "maker:Nintendo". */
  consoles?: string[];
  /** Apps of any of these kinds. */
  projectTypes?: string[];
  ai?: "no-generated" | "no-ai";
  tag?: string;
  installed?: "yes" | "no";
  managed?: "quiver" | "manual";
  /**
   * Apps the player hid, which only the Hidden tab shows otherwise: `show` them with the others, or `only` them, on any tab or
   * playlist. Not kept for next time, nor saved with a playlist.
   */
  hidden?: "show" | "only";
  /**
   * Apps on `some` of the player's own playlists (picked for one, or matching its filters), or on `none`: the ones still to
   * sort. On All, Updates and Hidden, not a playlist's tab. Not kept for next time, nor saved with a playlist.
   */
  playlists?: "some" | "none";
};

/**
 * The library's filters as they were saved, each only when it's one the library has. `tab` is the saved tab: Installed
 * and Not installed were tabs as well as a filter, and a library left on one opens with the filter on instead. Before
 * consoles and kinds could be picked several at a time, each was kept as one (`console`, `projectType`).
 */
export function keptFilters(saved: Record<string, string | string[]> = {}, tab?: string): LibraryFilters {
  const one = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const many = (now: unknown, was: unknown) => {
    const list = (Array.isArray(now) ? now : [was]).filter((v): v is string => typeof v === "string" && Boolean(v));
    return list.length ? [...new Set(list)] : undefined;
  };
  const { ai, tag, managed } = saved;
  const installed = tab === "installed" ? "yes" : tab === "not-installed" ? "no" : saved.installed;
  return Object.fromEntries(
    Object.entries({
      consoles: many(saved.consoles, saved.console),
      projectTypes: many(saved.projectTypes, saved.projectType),
      tag: one(tag),
      ai: ai === "no-generated" || ai === "no-ai" ? ai : undefined,
      installed: installed === "yes" || installed === "no" ? installed : undefined,
      managed: managed === "quiver" || managed === "manual" ? managed : undefined,
    }).filter(([, value]) => value),
  );
}

/** A tab the library opens at next time (`libraryTab`): not Updates or Hidden, which come and go, nor a playlist since removed. */
export const keepsTab = (tab: string | undefined, playlists: { key: string; removed?: boolean }[]) => playlists.some((p) => p.key === tab && !p.removed);
