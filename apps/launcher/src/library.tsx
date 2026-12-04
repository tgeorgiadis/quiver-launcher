/**
 * The library: tabs (All, Updates, Hidden and the player's playlists) over a search, a sort, the catalog's filters and optional
 * sections by the original console. A playlist holds apps picked by hand,
 * saved filters, or both; one can be shared on quiverlauncher.com, and a
 * playlist someone shared can be followed. The grid's tabs and playlists can
 * go down a panel on its left instead, as 3.x's tag filters did. The List
 * layout (saved as "sidebar") shows the same library as a list down the left,
 * with the app picked in it open beside it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent as KeyEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ListVideo, Folder, Pin, CalendarPlus, RefreshCw, ArrowDownAZ, Gamepad2, Star, History, ArrowUpDown, Filter, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clock, CloudDownload, Compass, Eye, EyeOff, HardDrive, LayoutGrid, Library, List, ListPlus, MoreHorizontal, PanelLeft, PanelTop, Play, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { msg, plural, t } from "@lingui/core/macro";
import { Plural, Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";
import { i18n } from "@quiverlauncher/i18n";
import { listSlug, listUrl, type Entry, type SharedList } from "@quiverlauncher/api";
import { Artwork, OS_NAMES, PlatformIcons, SourcedImage, heroSources, tagLabel } from "@quiverlauncher/ui";
import { hasUpdate, tvModeOn, updateFor, updatesWithSetup, useLauncher, type LibraryItem } from "./store";
import { leftOutOfUpdateAll, updateAllLabel } from "./downloads";
import { haloMoved, pageArea, readyFocus } from "./spatial";
import { usePads } from "./pad-hints";
import { jumpLetters, letterOf } from "./letters";
import { LetterIndex } from "./letter-index";
import { versionLabel } from "./versions";
import { useAccount } from "./account";
import { hasFilters, inCollection, matches, movedKey, newKey, type AppFacts, type Collection } from "./sync";
import { isLocal, isOwn } from "./custom";
import { withPictures, type Pictures } from "./custom-art";
import { LIBRARY_SORTS, SORT_TIPS, compareApps, isLibrarySort, type LibrarySort } from "./sort";
import { keepsTab, libraryGridClass, libraryGridStyle, keptFilters, type LibraryFilters } from "./view";
import { track } from "./telemetry";
import { native } from "./native";
import { CUSTOMISE_CARDS, CardArt, GroupBySelect, PlatformChoice, ViewOptions, openViewSection, viewReopen, showCardScale, useLibraryView, usePlatforms, useSidebarFits } from "./library-view";
import { PLATFORMS, forPlatforms, type Platform } from "./platforms";
import { GroupRow } from "./group-row";
import { GROUP_COLORS, gridGroupBy, groupColor, isStack, sections, shortName, stacks, type Stack } from "./group";
import { FiltersPanel, SidebarLayout, SidebarList } from "./library-sidebar";
import { byWhen } from "./sidebar";
import { GameTile, LibraryTile } from "./library-tile";
import { closesOutside } from "./overlay";
import { boxZoom, windowBox, zoom } from "./zoom";
import { LibraryBackground } from "./library-background";
import { TickArea } from "./library-ticking";

type Tab = "all" | "updates" | "hidden" | string;
/** The library's filters, as the catalog's: one choice of each. */
type Filters = LibraryFilters;

type Overrides = { name?: string; cover?: string; pictures?: Pictures; consoles?: string[] };
// Made once for an entry and its overrides, so a card given it keeps it till either changes (LibraryTile's memo).
const overridden = new WeakMap<Entry, WeakMap<Overrides, Entry>>();
/** The catalog entry as this player named and pictured it. */
export function withOverrides(entry: Entry, o?: Overrides): Entry {
  if (!o) return entry;
  let mine = overridden.get(entry);
  if (!mine) overridden.set(entry, (mine = new WeakMap()));
  let made = mine.get(o);
  if (!made)
    mine.set(
      o,
      (made = {
        ...entry,
        ...(o.name ? { projectName: o.name } : {}),
        ...(o.consoles ? { consoles: o.consoles } : {}),
        ...withPictures(entry, o),
      }),
    );
  return made;
}

export { newKey } from "./sync";
/** A playlist's filters from the library's, and back. */
const toPlaylist = (f: Filters) => ({
  tags: f.tag ? [f.tag] : [],
  consoles: f.consoles ?? [],
  projectTypes: f.projectTypes?.length ? f.projectTypes : undefined,
  ai: f.ai,
  installed: f.installed,
  managed: f.managed,
});
const fromPlaylist = (c: Collection): Filters => ({
  tag: c.tags[0],
  consoles: c.consoles.length ? c.consoles : undefined,
  projectTypes: c.projectTypes?.length ? c.projectTypes : undefined,
  ai: c.ai,
  installed: c.installed,
  managed: c.managed,
});
const PROJECT_TYPES: Record<string, MessageDescriptor> = {
  port: msg({ message: "Port", comment: "Project type: a game ported to another platform" }),
  tool: msg({ message: "Tool", comment: "Project type" }),
  emulator: msg({ message: "Emulator", comment: "Project type" }),
  game: msg({ message: "Standalone game", comment: "Project type" }),
};
const AI: Record<string, MessageDescriptor> = { "no-generated": msg`Hide mostly AI-generated`, "no-ai": msg`Hide any AI use` };

export function LibraryPage({
  onOpen,
  onBrowse,
  onAdd,
  onSignIn,
  downloads,
  action,
  page,
}: {
  onOpen: (e: Entry) => void;
  onBrowse: () => void;
  /** Adds an app the catalog doesn't have. */
  onAdd: () => void;
  onSignIn: () => void;
  /** The way to Downloads at the foot of the Sidebar layout. */
  downloads?: ReactNode;
  action: (entry: Entry) => ReactNode;
  /** An app's page, beside the sidebar in the Sidebar layout. */
  page?: (entry: Entry) => ReactNode;
}) {
  const { client, config, library: all, catalog, installs, jobs, get, add, settings, setSettings, collections, saveCollection, reorderCollections, consoles, consoleNames, cache } = useLauncher();
  const { view, groupBy, set: setView } = useLibraryView();
  // The cards' size, on the page (showCardScale), where View options' slider changes it as it moves. Up here, before
  // the sidebar's page returns early, so it's the same hooks either way.
  useEffect(() => showCardScale(view.cardScale), [view.cardScale]);
  // Ctrl+F (⌘F) goes to the library's search, from anywhere in the library, as on Settings: with the sticky search
  // bar, without scrolling back up to it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f") return;
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], .menu.floating')) return;
      const field = [...document.querySelectorAll<HTMLInputElement>(".library-search input")].find((el) => el.checkVisibility());
      if (!field) return;
      e.preventDefault();
      field.focus();
      field.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // TV mode's look: the cards as TV mode's own screen has them, and fewer stops on the way to them.
  const tv = tvModeOn(settings, config);
  // The cards' Get or Play and opening, the same functions every render, so a card is drawn again only as its app changes.
  const latest = useRef({ action, onOpen });
  latest.current = { action, onOpen };
  const cardAction = useCallback((entry: Entry) => latest.current.action(entry), []);
  const cardOpen = useCallback((entry: Entry) => latest.current.onOpen(entry), []);
  // Sections folded away while the library is open: those named, or (`all`) every one but those named, sections
  // that show later included. Grouped another way, the library starts with every section folded, so the player opens
  // the one they want rather than scrolling past the rest.
  const [folds, setFolds] = useState({ by: groupBy, all: false, names: new Set<string>() });
  if (folds.by !== groupBy) setFolds({ by: groupBy, all: Boolean(groupBy), names: new Set() });
  // Not the list without a heading, which would have no way to open again.
  const folded = { has: (name: string) => name !== "" && folds.all !== folds.names.has(name) };
  const fold = (name: string) => setFolds((f) => ({ ...f, names: new Set(f.names.has(name) ? [...f.names].filter((n) => n !== name) : [...f.names, name]) }));
  // One button folds every section away, or opens them all once they're all folded.
  const foldAll = (names: string[], inSearch?: boolean) => {
    const all = names.length > 0 && names.every((n) => folded.has(n));
    return (
      <button
        type="button"
        className={inSearch ? "search-filters fold-all" : "tool icon-only fold-all"}
        aria-label={all ? t`Expand all groups` : t`Collapse all groups`}
        title={all ? t`Expand all groups` : t`Collapse all groups`}
        disabled={!names.length}
        onClick={() => setFolds({ by: groupBy, all: !all, names: new Set() })}
      >
        {all ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />}
      </button>
    );
  };
  // The Sidebar layout, where the window is wide enough for it; a grid where it isn't.
  const fits = useSidebarFits();
  const sidebar = view.layout === "sidebar" && fits && Boolean(page);
  // The grid's tabs and playlists down a panel on its left, where it fits; along the top where it doesn't, or in TV mode.
  const panel = !sidebar && view.playlists === "side" && fits && !tv;
  // Playlists shown nowhere (View options' Playlists: None): no tabs, panel or way to add one, and a playlist open goes back to All.
  const noPlaylists = view.playlists === "none";
  // A right-click on the tabs, or the panel: a way to move them to the other place.
  const placeMenu = useRef<((x: number, y: number) => void) | null>(null);
  // A right-click on a group: its colour, from a menu at the pointer. Which group, by how they're grouped and its name.
  const colorMenu = useRef<((x: number, y: number) => void) | null>(null);
  // A right-click on the banners: Customise banners, which opens View options at its Banners section.
  const bannerMenu = useRef<((x: number, y: number) => void) | null>(null);
  const viewOpener = useRef<((x: number, y: number) => void) | null>(null);
  const customiseBanners = () => (openViewSection("banners"), viewOpener.current?.(0, 0));
  // The same on the search bar: Customise search bar.
  const searchMenu = useRef<((x: number, y: number) => void) | null>(null);
  const customiseSearch = () => (openViewSection("search-bar"), viewOpener.current?.(0, 0));
  // A card's menu: Customise cards, Library look at its first Cards section.
  useEffect(() => {
    const cards = () => (openViewSection("card-shape"), viewOpener.current?.(0, 0));
    window.addEventListener(CUSTOMISE_CARDS, cards);
    return () => window.removeEventListener(CUSTOMISE_CARDS, cards);
  }, []);
  // A right-click anywhere else on the library's page (what has a menu of its own keeps it): Library look, which opens it.
  const libraryMenu = useRef<((x: number, y: number) => void) | null>(null);
  const libraryBox = useRef<HTMLDivElement>(null);
  const stickyBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // On the window, so it comes after the page's own menus, which have taken the right-click if it was theirs.
    const on = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (e.defaultPrevented || !el?.closest || !libraryBox.current) return;
      // In the page's area that has the library in it (its box takes no room of its own, so the area is what's clicked).
      if (!el.closest(".shell > main")?.contains(libraryBox.current) || el.closest("input, textarea, [contenteditable], [role=menu], [role=dialog]")) return;
      e.preventDefault();
      libraryMenu.current?.(e.clientX, e.clientY);
    };
    addEventListener("contextmenu", on);
    return () => removeEventListener("contextmenu", on);
  }, []);
  const menuAt = (open: { current: ((x: number, y: number) => void) | null }) => (e: React.MouseEvent) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    open.current?.(e.clientX, e.clientY);
  };
  const [colorOf, setColorOf] = useState<string | null>(null);
  const setGroupColor = (key: string, color?: string) => {
    const { [key]: _, ...rest } = settings.groupColors ?? {};
    setSettings({ ...settings, groupColors: color ? { ...rest, [key]: color } : Object.keys(rest).length ? rest : undefined });
  };
  // A group pinned to the top (its heading's pin), kept by how they're grouped and its name, as its colour is.
  const pinGroup = (key: string) => {
    const pinned = settings.pinnedGroups ?? [];
    const next = pinned.includes(key) ? pinned.filter((k) => k !== key) : [...pinned, key];
    setSettings({ ...settings, pinnedGroups: next.length ? next : undefined });
  };
  // The playlist it was opened on, which it can move up or down too.
  const [menuOn, setMenuOn] = useState<string>();
  const playlistKeys = collections.map((c) => c.key);
  /** The playlist a tab or panel row is for, if it's one of the player's. */
  const rowOf = (el: EventTarget | null) => {
    const row = el instanceof Element ? el.closest<HTMLElement>("[data-playlist]") : null;
    return row && collections.some((c) => c.key === row.dataset.tab) ? row : null;
  };
  const openPlaceMenu = (e: { preventDefault: () => void; clientX: number; clientY: number; currentTarget: Element; target: EventTarget | null }) => {
    e.preventDefault();
    const row = rowOf(e.target);
    setMenuOn(row?.dataset.tab);
    // The keyboard's Menu key fires it at no point: by the playlist, or the tabs, instead.
    if (e.clientX === 0 && e.clientY === 0) {
      const r = (row ?? e.currentTarget).getBoundingClientRect();
      const s = zoom() / boxZoom();
      return placeMenu.current?.((r.left + 12) * s, (r.top + 12) * s);
    }
    placeMenu.current?.(e.clientX, e.clientY);
  };
  // The keyboard's Menu key or Shift+F10 on a playlist, or a controller's Options button (spatial.ts sends that key).
  const placeMenuKey = (e: KeyEvent) => {
    if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
    const row = rowOf(e.target);
    if (!row) return;
    openPlaceMenu({ preventDefault: () => e.preventDefault(), clientX: 0, clientY: 0, currentTarget: row, target: row });
  };
  /** Moves a playlist one place up (-1) or down (1), as a menu's Move up and Move down do. */
  const movePlaylist = (key: string, by: -1 | 1) => {
    const i = playlistKeys.indexOf(key);
    if (i < 0 || !playlistKeys[i + by]) return;
    reorderCollections(movedKey(playlistKeys, key, playlistKeys[by < 0 ? i - 1 : i + 2]));
    track("playlist_moved", { how: "menu" });
  };
  /** Move up and Move down (left and right along the top) for a playlist, leaving out the one it can't go. */
  const moveItems = (key: string): [string, () => void, ReactNode][] => {
    const i = playlistKeys.indexOf(key);
    if (i < 0) return [];
    return [
      ...(i > 0
        ? [[panel ? t({ message: "Move up", comment: "Moves a playlist one place up the library's side panel" }) : t({ message: "Move left", comment: "Moves a playlist tab one place left along the top of the library" }), () => movePlaylist(key, -1), panel ? <ArrowUp size={15} aria-hidden="true" /> : <ArrowLeft size={15} aria-hidden="true" />] as [string, () => void, ReactNode]]
        : []),
      ...(i < playlistKeys.length - 1
        ? [[panel ? t({ message: "Move down", comment: "Moves a playlist one place down the library's side panel" }) : t({ message: "Move right", comment: "Moves a playlist tab one place right along the top of the library" }), () => movePlaylist(key, 1), panel ? <ArrowDown size={15} aria-hidden="true" /> : <ArrowRight size={15} aria-hidden="true" />] as [string, () => void, ReactNode]]
        : []),
    ];
  };
  // Dragging a playlist with the mouse, as in Quiver Launcher 3: the row it's over, and whether it goes after that one.
  const [drag, setDrag] = useState<{ key: string; mark?: string; after: boolean }>();
  const keysNow = useRef(playlistKeys);
  keysNow.current = playlistKeys;
  const startDrag = (e: ReactPointerEvent<HTMLElement>, key: string, axis: "x" | "y") => {
    if (e.button !== 0 || e.pointerType === "touch") return;
    const list = e.currentTarget.parentElement;
    if (!list) return;
    const [x0, y0] = [e.clientX, e.clientY];
    let live = false;
    let at: { mark?: string; after: boolean } = { after: false };
    // The row the pointer is before, by the middle of each; past them all, after the last one.
    const over = (ev: PointerEvent) => {
      const s = zoom() / boxZoom();
      const rows = [...list.querySelectorAll<HTMLElement>(":scope > [data-playlist]")];
      for (const row of rows) {
        const b = row.getBoundingClientRect();
        const mid = axis === "y" ? (b.top + b.height / 2) * s : (b.left + b.width / 2) * s;
        if ((axis === "y" ? ev.clientY : ev.clientX) < mid) return { mark: row.dataset.tab, after: false };
      }
      return { mark: rows.at(-1)?.dataset.tab, after: true };
    };
    const stop = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", key_, true);
      document.documentElement.removeAttribute("data-dragging");
      setDrag(undefined);
    };
    const move = (ev: PointerEvent) => {
      if (!live && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!live) document.documentElement.setAttribute("data-dragging", "");
      live = true;
      at = over(ev);
      setDrag({ key, ...at });
    };
    const up = () => {
      stop();
      if (!live || !at.mark) return;
      // The click that ends the drag doesn't open the playlist too.
      const swallow = (c: MouseEvent) => (c.preventDefault(), c.stopPropagation());
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));
      const keys = keysNow.current;
      // After the last tab shown: before the playlist after it, which may be among More's.
      const before = at.after ? keys[keys.indexOf(at.mark) + 1] : at.mark;
      const next = movedKey(keys, key, before);
      if (next.join("\n") === keys.join("\n")) return;
      reorderCollections(next);
      track("playlist_moved", { how: "drag" });
    };
    const cancel = () => stop();
    const key_ = (k: KeyboardEvent) => {
      if (k.key !== "Escape" || !live) return;
      k.preventDefault();
      k.stopPropagation();
      live = false;
      stop();
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", key_, true);
  };
  /** What a playlist's tab or panel row takes: dragging, its menu, and where a dragged one would land. */
  const rowProps = (key: Tab, axis: "x" | "y") => {
    if (!collections.some((c) => c.key === key)) return {};
    const k = key as string;
    const mark = drag && drag.key !== k && drag.mark === k ? (drag.after ? " drop-after" : " drop-before") : "";
    return {
      "data-playlist": "",
      "data-menu": "",
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startDrag(e, k, axis),
      onDragStart: (e: ReactDragEvent) => e.preventDefault(),
      extra: `${drag?.key === k ? " dragged" : ""}${mark}`,
    };
  };
  // The app open beside the sidebar; the first one until the player picks one.
  const [selected, setSelected] = useState<string>();
  const { user, unshareList } = useAccount();
  // The tab and filters as the player left them, across Browse and restarts (kept below).
  const [tab, setTab] = useState<Tab>(() => (keepsTab(settings.libraryTab, collections) ? settings.libraryTab! : "all"));
  // A controller there as the library comes, or TV mode: ready to play.
  const pads = usePads();
  useEffect(() => {
    if ((pads.length && !settings.padOff) || tv) readyFocus();
  });
  const [editing, setEditing] = useState<Collection | null>(null);
  const [sharing, setSharing] = useState<Collection | null>(null);
  const [following, setFollowing] = useState(false);
  const [search, setSearch] = useState("");
  // Kept with this computer's other preferences.
  const sort: LibrarySort = isLibrarySort(settings.librarySort) ? settings.librarySort : "recent";
  const setSort = (librarySort: LibrarySort) => setSettings({ ...settings, librarySort: librarySort === "recent" ? undefined : librarySort });
  const [filters, setFilters] = useState<Filters>(() => keptFilters(settings.libraryFilters, settings.libraryTab));
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Kept with this computer's other preferences once they settle: two changes at once (a playlist's filters cleared as it opens) save together.
  useEffect(() => {
    const libraryTab = keepsTab(tab, collections) ? tab : undefined;
    // Not hidden apps shown for now (view.ts).
    const set = Object.fromEntries(Object.entries(filters).filter(([key, value]) => value && key !== "hidden" && key !== "playlists"));
    const libraryFilters = Object.keys(set).length ? set : undefined;
    if (libraryTab === settings.libraryTab && JSON.stringify(libraryFilters) === JSON.stringify(settings.libraryFilters)) return;
    setSettings({ ...settings, libraryTab, libraryFilters });
  }, [tab, filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const { platforms, picked: pickedPlatforms } = usePlatforms();
  // Every platform's apps, until the library is left.
  const [everywhere, setEverywhere] = useState(false);
  // A mouse wheel scrolls the tab row sideways when it has more tabs than fit.
  const tabRow = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = tabRow.current;
    if (!row) return;
    const wheel = (e: WheelEvent) => {
      if (row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      row.scrollLeft += e.deltaY;
    };
    row.addEventListener("wheel", wheel, { passive: false });
    return () => row.removeEventListener("wheel", wheel);
  });
  // The tabs share the tools' row only while every tab fits beside them; otherwise they fold into a menu at the
  // tools' start, rather than take a row of their own from a short screen (a Steam Deck's).
  const bar = useRef<HTMLDivElement>(null);
  // The grid, when it's one by name: the letters beside it go to its apps.
  const letterGrid = useRef<HTMLDivElement>(null);
  // The group just opened, for a moment: its box fades in and its cards one by one from the left (app.css).
  // Folding, its cards all fade out together first, then it folds.
  // Here with the other hooks, before the List layout returns its own page: after it, they'd only run for a grid.
  const [opening, setOpening] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const [stacked, setStacked] = useState(false);
  const [narrow, setNarrow] = useState(false);
  // How many of the tabs show as tabs, in order; the rest are in a More menu after them.
  const [shownTabs, setShownTabs] = useState(Infinity);
  // Each tab's width, measured while it shows, for whether it would fit once it's in More. The tabs' keys, this render's.
  const tabWidths = useRef(new Map<string, number>());
  const tabKeys = useRef<string[]>([]);
  const fitTabs = () => {
    const row = tabRow.current;
    const tools = bar.current?.querySelector<HTMLElement>(".library-tools");
    // Not while the library is out of the page (another tab's showing, kept-screen.tsx): it measures nothing there,
    // and it'd come back as a phone's, Group by and the tabs popping in a moment after.
    if (!bar.current || !tools || !bar.current.isConnected || !bar.current.clientWidth) return;
    const across = (el: HTMLElement) => {
      const items = ([...el.children] as HTMLElement[]).filter((item) => !item.matches(".library-show"));
      return items.length ? items[items.length - 1].offsetLeft + items[items.length - 1].offsetWidth - items[0].offsetLeft : 0;
    };
    // TV mode's tabs are larger (app.css), so each is measured for the look it's in, with the gap between them.
    const big = Boolean(bar.current.closest(".tv-mode"));
    const [look, gap] = [big ? "tv:" : "", big ? 10 : 6];
    for (const el of row?.querySelectorAll<HTMLElement>(".playlist-tab") ?? []) tabWidths.current.set(look + el.dataset.tab!, el.offsetWidth);
    const room = bar.current.clientWidth;
    // The row less the tools, the gap between them (.library-bar's), and Add a playlist after the tabs. The search
    // has a row of its own.
    // The tabs have their row to themselves (the tools are on the search's, app.css), less Add a playlist after them.
    // On the search's row (app.css): in the middle, the room at the search's left; at the left, between the search
    // (and Sort) and the tools. Less Add a playlist after them.
    const add = big ? 58 : 40;
    const searchLeft = bar.current.classList.contains("search-left");
    const searchWidth = Math.min(720, Math.max(210, room * 0.6 - 120));
    const sortWidth = bar.current.querySelector<HTMLElement>(".search-sort")?.offsetWidth ?? 0;
    const left = big
      ? room - add
      : searchLeft
        ? room - Math.min(360, searchWidth) - sortWidth - across(tools) - 3 * 20 - add
        : (room - searchWidth) / 2 - 20 - add;
    // A tab and the gap after it (.playlists'); one not yet seen, about a playlist's.
    const widths = tabKeys.current.map((key) => (tabWidths.current.get(look + key) ?? (big ? 180 : 140)) + gap);
    let fit = widths.length;
    if (widths.reduce((sum, w) => sum + w, 0) > left) {
      // As many as fit with More beside them.
      let used = (row?.querySelector<HTMLElement>(".more-tabs")?.offsetWidth ?? (big ? 140 : 110)) + gap;
      fit = 0;
      while (fit < widths.length && used + widths[fit] <= left) used += widths[fit++];
    }
    setShownTabs(fit);
    // All of them fold into a menu at the tools' start when not even one fits, rather than take a row of their own
    // from a short screen (a Steam Deck's). At 1040 or less the tools have a row of their own anyway.
    setStacked(room <= 1040 || fit < 1);
    // As app.css's @container library-bar (max-width: 520px): a phone, where Group by goes into View options.
    setNarrow(room <= 520);
  };
  useLayoutEffect(fitTabs);
  useEffect(() => {
    if (!bar.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => fitTabs());
    observer.observe(bar.current);
    return () => observer.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const hidden = new Set(settings.hidden);
  const collection = collections.find((c) => c.key === tab);
  // Playlists put away (Playlists: None), and the tabs with them, while another was open: the library goes back to All.
  useEffect(() => {
    if (noPlaylists && tab !== "all") setTab("all");
  }, [noPlaylists, tab]);
  const makers = Object.fromEntries(consoles.map((c) => [c.id, c.brand]));
  // Group by status: an update waiting, installed, or not on this computer.
  const statusOf = (e: Entry) => (!installs[e.id] ? "missing" : hasUpdate(catalog[e.id], installs[e.id]) ? "update" : "installed") as "update" | "installed" | "missing";
  // A followed playlist's apps come from the shared playlist on the site: undefined while loading, null once it's not shared, "failed" offline.
  const [list, setList] = useState<SharedList | null | undefined | "failed">();
  useEffect(() => {
    setList(undefined);
    if (!collection?.follows) return;
    let live = true;
    client.sharedList(collection.follows).then(
      (l) => live && setList(l),
      () => live && setList("failed"),
    );
    return () => void (live = false);
  }, [client, collection?.follows]);
  const loaded = list && list !== "failed" ? list : undefined;
  // Hidden apps show on their own tab, or with the filter for them; a followed playlist has them anyway.
  // As Browse's: once some are hidden. Not on the Hidden tab, all hidden already, nor a followed playlist's.
  const hiddenChoice = tab !== "hidden" && !collection?.follows && (hidden.size > 0 || Boolean(filters.hidden));
  const hiddenToo = tab === "hidden" ? "only" : hiddenChoice ? filters.hidden : undefined;
  // The player's own playlists, for whether an app is on one: not on a playlist's tab, whose apps all are.
  const ownPlaylists = collections.filter((c) => !c.follows);
  const playlistChoice = !noPlaylists && !collection && (ownPlaylists.length > 0 || Boolean(filters.playlists));
  /** The filters that are this tab's, not a playlist's own: shown and counted only where they apply. */
  const applies = (key: string) => (key === "hidden" ? hiddenChoice : key === "playlists" ? playlistChoice : true);
  const shown = all.filter((i) => (hiddenToo === "show" ? true : hidden.has(i.id) === (hiddenToo === "only")));
  const updates = shown.filter((i) => !jobs[i.id] && hasUpdate(catalog[i.id], installs[i.id]));
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const inLibrary = new Map(all.map((i) => [i.id, i]));
  const facts = (entry: Entry, item?: LibraryItem): AppFacts => ({
    id: entry.id,
    tags: [...entry.tags, ...(item?.overrides?.tags ?? [])],
    consoles: entry.consoles ?? [],
    installed: Boolean(installs[entry.id]),
    manual: isLocal(entry.id) || Boolean(installs[entry.id]?.local),
    // Apps the player added match only the filters there's data for.
    projectType: isOwn(entry.id) ? undefined : entry.projectType,
    aiLevel: entry.aiLevel,
    platforms: entry.supportedOS,
    names: [entry.projectName, ...entry.games.map((g) => g.title)],
  });
  const sortFacts = (e: Entry) => ({ lastPlayed: installs[e.id]?.lastPlayed, installedAt: installs[e.id]?.installedAt, updatedAt: installs[e.id]?.updatedAt, addedAt: inLibrary.get(e.id)?.addedAt, installed: Boolean(installs[e.id]) });
  // What the tab holds before the search and filters: library apps, or a followed playlist's apps.
  const candidates: { entry: Entry; item?: LibraryItem }[] = collection?.follows
    ? (loaded?.items ?? []).flatMap((i) => {
        if (i.kind !== "entry") return [];
        const item = inLibrary.get(i.entry.id);
        return [{ entry: item && catalog[item.id] ? withOverrides(catalog[item.id], item.overrides) : i.entry, item }];
      })
    : // A playlist of the player's shows only library apps: one it still names that has left the library (as removing an
      // app left it before issues 555 and 559) would be a card nothing can be done with.
      shown.flatMap((i) => (catalog[i.id] ? [{ entry: withOverrides(catalog[i.id], i.overrides), item: i }] : []));
  // What the filters choose from: every app in the library, hidden ones too, and any the tab adds; the player's own
  // tags as well as the catalog's.
  const choosable = [...all.flatMap((i) => (catalog[i.id] ? [withOverrides(catalog[i.id], i.overrides)] : [])), ...candidates.flatMap((c) => (c.item ? [] : [c.entry]))];
  const ownTags = [...new Set(all.flatMap((i) => i.overrides?.tags ?? []))];
  const inTab = (entry: Entry, item?: LibraryItem) => {
    if (collection?.follows) return true;
    if (tab === "updates") return Boolean(item && updates.includes(item));
    if (!collection) return Boolean(item);
    return inCollection(collection, facts(entry, item), makers);
  };
  const filtering = Object.entries(filters).some(([key, value]) => value && applies(key));
  // What a playlist saved from them would hold: not the hidden apps' choice, nor whether they're on a playlist.
  const toSave = Object.entries(filters).some(([key, value]) => value && key !== "hidden" && key !== "playlists");
  const onPlaylist = (entry: Entry, item?: LibraryItem) => ownPlaylists.some((c) => inCollection(c, facts(entry, item), makers));
  const passes = (entry: Entry, item?: LibraryItem) => {
    const text = [entry.projectName, ...entry.games.map((g) => g.title), ...entry.tags, ...(item?.overrides?.tags ?? [])].join(" ").toLowerCase();
    return (
      words.every((w) => text.includes(w)) &&
      inTab(entry, item) &&
      (!filtering || matches(toPlaylist(filters), facts(entry, item), makers)) &&
      (!playlistChoice || !filters.playlists || onPlaylist(entry, item) === (filters.playlists === "some"))
    );
  };
  const matching = candidates.filter(({ entry, item }) => passes(entry, item));
  // The hidden apps the tab, search and filters would show but for the Hidden apps filter: said, with a way to show them,
  // so a playlist of hidden apps doesn't look empty.
  const hiddenHere = hiddenChoice && !hiddenToo ? all.filter((i) => hidden.has(i.id) && catalog[i.id] && passes(withOverrides(catalog[i.id], i.overrides), i)).length : 0;
  // Apps for other platforms than the ones picked here, unless installed here; shown for now when the player asks.
  const elsewhere = new Set(matching.flatMap(({ entry }) => (!installs[entry.id] && !forPlatforms(entry, platforms) ? [entry.id] : [])));
  // How many of them each platform not picked would show, by it in the platforms' menu.
  const hiddenFor = Object.fromEntries(
    PLATFORMS.filter((p) => !platforms.includes(p)).map((p) => [p, matching.filter(({ entry }) => elsewhere.has(entry.id) && forPlatforms(entry, [p])).length]),
  );
  // A grid of games is by the games' names, where it would be by the apps'; its letters too.
  const order: LibrarySort = !sidebar && view.byGame && sort === "name" ? "game" : sort;
  const items = matching
    .filter(({ entry }) => everywhere || !elsewhere.has(entry.id))
    .sort((a, b) => compareApps(order, a.entry, b.entry, sortFacts))
    .map(({ entry }) => entry);
  // The platforms say so while they hide apps, or are the player's own pick, or are set aside for now.
  const platformMenu = (elsewhere.size > 0 || everywhere || pickedPlatforms) && (
    <Popover
      label={everywhere || !elsewhere.size ? t`Platforms` : plural(elsewhere.size, { one: "Platforms: # app hidden", other: "Platforms: # apps hidden" })}
      icon={
        <>
          <PlatformIcons os={platforms} />
          {everywhere ? <Trans comment="The library's platform menu while it shows every platform's apps">All</Trans> : elsewhere.size > 0 && <span className="tool-count">{elsewhere.size}</span>}
        </>
      }
      role="group"
      className={`tool platform-filter${!everywhere && elsewhere.size ? " on" : ""}`}
      panel="view-panel platform-panel"
      align="end"
    >
      {() => <PlatformChoice onChange={() => setEverywhere(false)} hidden={everywhere ? undefined : hiddenFor} />}
    </Popover>
  );
  const platformNote = elsewhere.size > 0 && (
    <p className="library-note platform-note muted">
      {everywhere ? (
        <Plural value={elsewhere.size} one="Showing # app for other platforms." other="Showing # apps for other platforms." />
      ) : (
        <Plural value={elsewhere.size} one="# app for other platforms isn't shown." other="# apps for other platforms aren't shown." />
      )}
      <button type="button" className="text-button" onClick={() => setEverywhere(!everywhere)}>
        {everywhere ? <Trans comment="Hides the library's apps for other platforms again">Hide them</Trans> : <Trans comment="Shows the library's apps for other platforms, until the library is left">Show them</Trans>}
      </button>
    </p>
  );
  // Removed from the library (here, elsewhere or by signing out) but its files are still here.
  const loose = Object.keys(installs).flatMap((id) => (catalog[id] && !all.some((i) => i.id === id) ? [catalog[id]] : []));
  // Their section's heading, also its key among the sidebar's groups.
  const LOOSE = t`Installed, not in your library`;
  // Apps installed here but not in the library (another account's, say), added at once.
  const addAll = (className?: string, text = t`Add all`) => (
    <button type="button" className={className} onClick={() => loose.forEach((entry) => add(entry))}>
      <Plus size={14} /> {text}
    </button>
  );
  const dialogs = (
    <>
      {editing && (
        <PlaylistEditor
          collection={editing}
          picked={(editing.apps ?? []).filter((id) => inLibrary.has(id)).length}
          library={choosable}
          ownTags={ownTags}
          on={sharedEntries}
          onClose={(saved) => {
            setEditing(null);
            if (!saved) return;
            setTab(saved.removed ? "all" : saved.key);
            // Its filters are the playlist now.
            setFilters({});
            setFiltersOpen(false);
          }}
        />
      )}
      {sharing && <ShareDialog collection={sharing} entries={sharedEntries(sharing)} onSignIn={onSignIn} onClose={() => setSharing(null)} />}
      {following && (
        <FollowDialog
          onClose={(key) => {
            setFollowing(false);
            if (key) setTab(key);
          }}
        />
      )}
    </>
  );
  /** The app whose icon a playlist's tab shows: the one chosen while it's still on it, else its first. */
  function iconOf(key: Tab) {
    const c = collections.find((c) => c.key === key);
    if (!c || c.follows) return undefined;
    const on = sharedEntries(c);
    return on.find((e) => e.id === c.icon) ?? on[0];
  }
  /** The catalog apps on a playlist now, as it shows them (not hidden ones), which sharing it puts on the shared playlist. */
  function sharedEntries(c: Collection) {
    const ids = new Set(c.apps ?? []);
    return all.flatMap((i) =>
      catalog[i.id] && !hidden.has(i.id) && (ids.has(i.id) || (hasFilters(c) && matches(c, facts(catalog[i.id], i), makers))) ? [catalog[i.id]] : [],
    );
  }
  // Before the empty library's return below: a hook runs on every draw, or none of them.
  // Always the same box, so switching Sticky search bar keeps the bar (and an open View options) mounted; off, the box lays out as if it weren't there.
  const sticky = view.stickySearch && !tv;
  // With the top bar Transparent, the stuck bar has no shade: what scrolls under it fades out instead (app.css), up to its bottom.
  const fadeUnder = sticky && (settings.topBarColor ?? "match") === "match";
  useLayoutEffect(() => {
    const box = stickyBox.current;
    const root = libraryBox.current;
    if (!fadeUnder || !box || !root) return;
    // Stuck, its top is 28px above the page's (app.css's .library-sticky): its bottom is that much less than its height down.
    const measure = new ResizeObserver(() => root.style.setProperty("--under-bar", `${Math.max(0, box.offsetHeight - 28)}px`));
    measure.observe(box);
    return () => {
      measure.disconnect();
      root.style.removeProperty("--under-bar");
    };
  }, [fadeUnder]);
  if (!all.length && !loose.length && !collections.length)
    return (
      <div className="empty">
        <Library size={40} strokeWidth={1.2} />
        <h2>
          <Trans>Your library is empty</Trans>
        </h2>
        <p>
          <Trans comment="Discover is the tab the Discover apps button under it opens">Get started by adding some apps. Discover is the easiest place to find them.</Trans>
        </p>
        {/* Two ways in, on one line: Discover's catalog, or an app it doesn't have. A shared playlist is in the library's + menu. */}
        <div className="row empty-actions">
          <button className="primary" onClick={onBrowse}>
            <Compass size={15} aria-hidden="true" /> <Trans comment="Button: opens the Discover tab, where the catalog is">Discover apps</Trans>
          </button>
          <button onClick={onAdd}>
            <Plus size={15} aria-hidden="true" /> <Trans comment="Button: add an app the catalog doesn't have">Add your own app</Trans>
          </button>
        </div>
        {dialogs}
      </div>
    );
  const updateCount = updates.length;
  // Update all leaves out apps whose update opens a setup window, which waits for the player.
  const updateAll = updates.filter((i) => !updatesWithSetup(installs[i.id]));
  const hiddenCount = hidden.size;
  const tabs: [Tab, string][] = [
    ["all", t({ message: "All", comment: "Library tab: every app in the library" })],
    ...(updates.length || tab === "updates" ? [["updates", t({ message: `Updates (${updateCount})`, comment: "Library tab: apps with an update" })] as [Tab, string]] : []),
    ...(hidden.size || tab === "hidden" ? [["hidden", t({ message: `Hidden (${hiddenCount})`, comment: "Library tab: apps the player hid" })] as [Tab, string]] : []),
    // No playlists where the player chose None (View options' Position): the library's own tabs alone.
    ...(noPlaylists ? [] : collections.map((c): [Tab, string] => [c.key, c.name])),
  ];
  // None in the row while they're in the panel: the tools have it to themselves.
  tabKeys.current = panel ? [] : tabs.map(([key]) => key);
  const [inRow, inMore] = [tabs.slice(0, shownTabs), tabs.slice(shownTabs)];
  const playlistName = collection?.name ?? "";
  const playlistMenu = collection && (
    <Menu
      label={t`${playlistName} options`}
      icon={<MoreHorizontal size={15} />}
      items={collection.follows
        ? [
            [
              t`Make a copy`,
              () => {
                if (!loaded) return;
                // Its apps join the library (nothing downloads), so the copy shows them on every computer.
                const entries = loaded.items.flatMap((i) => (i.kind === "entry" ? [i.entry] : []));
                cache(entries);
                entries.filter((e) => !inLibrary.has(e.id)).forEach((e) => add(e));
                const copy: Collection = { key: newKey(), name: t`${playlistName} (copy)`.slice(0, 60), tags: [], consoles: [], apps: entries.map((e) => e.id), order: collections.length };
                saveCollection(copy);
                setTab(copy.key);
              },
            ],
            ...moveItems(collection.key).map(([text, act]): [string, () => void] => [text, act]),
            [t({ message: "Remove", comment: "Removes a followed playlist from the library" }), () => (saveCollection({ ...collection, removed: true }), setTab("all"))],
          ]
        : [
            [t({ message: "Edit", comment: "Edits a playlist" }), () => setEditing(collection)],
            [collection.shared ? t`Shared playlist` : t({ message: "Share", comment: "Shares a playlist" }), () => setSharing(collection)],
            ...moveItems(collection.key).map(([text, act]): [string, () => void] => [text, act]),
            [
              collection.shared ? t`Delete (stops sharing it)` : t({ message: "Delete", comment: "Deletes a playlist" }),
              () => {
                // Deleting a shared playlist stops sharing it.
                if (collection.shared && user) void unshareList(collection.shared.slug).catch(() => {});
                saveCollection({ ...collection, removed: true });
                setTab("all");
              },
            ],
          ]}
    />
  );
  const addPlaylist = !noPlaylists && (
    <Menu
      label={t`Add a playlist`}
      icon={<Plus size={15} />}
      items={[
        [t`New playlist`, () => setEditing({ key: newKey(), name: "", tags: [], consoles: [], order: collections.length })],
        [t`Add a shared playlist`, () => setFollowing(true)],
      ]}
    />
  );
  const set = (key: keyof Filters) => (e: { target: { value: string } }) => setFilters({ ...filters, [key]: e.target.value || undefined });
  const clearFilter = (key: keyof Filters) => setFilters({ ...filters, [key]: undefined });
  const many = (key: "consoles" | "projectTypes", picked: string[]) => setFilters({ ...filters, [key]: picked.length ? picked : undefined });
  const savePlaylist = () => setEditing({ key: newKey(), name: "", order: collections.length, ...toPlaylist(filters), ...(search.trim() ? { search: search.trim() } : {}) });
  const owner = loaded?.owner.name;
  const unavailable = loaded?.unavailable ?? 0;
  const notes = (
    <>
      {tab === "updates" && updates.length > 0 && (
        <div className="library-note">
          <p className="muted">
            <Plural value={updateCount} one="# app has an update." other="# apps have updates." />
            {updateAll.length < updateCount && <> {leftOutOfUpdateAll(updateCount - updateAll.length)}</>}
          </p>
          {updateAll.length > 0 && (
            <button className="primary" onClick={() => updateAll.forEach((i) => get(catalog[i.id]))}>
              {updateAllLabel(updateAll.length)}
            </button>
          )}
        </div>
      )}
      {collection?.follows && loaded && (
        <p className="muted playlist-note">
          <Trans>A playlist by {owner}, kept up to date with theirs.</Trans>
          {unavailable ? <> <Plural value={unavailable} one="# of its apps left the catalog." other="# of its apps left the catalog." /></> : ""}
        </p>
      )}
      {collection?.follows && list === null && (
        <p className="muted playlist-note">
          <Trans>This playlist isn't shared any more.</Trans>
        </p>
      )}
      {collection?.follows && list === "failed" && (
        <p className="muted playlist-note">
          <Trans>Couldn't reach quiverlauncher.com to show this playlist. Check your connection.</Trans>
        </p>
      )}
    </>
  );
  // The player's own playlist open, whose apps picked by hand the selected ones can come off.
  const ownPlaylist = collection && !collection.follows ? collection.key : undefined;
  const showHidden = (
    <button type="button" className="show-hidden" onClick={() => setFilters({ ...filters, hidden: "show" })}>
      <Eye size={15} aria-hidden="true" /> <Trans>Show hidden apps</Trans>
    </button>
  );
  // In place of "nothing here" when hidden apps are all there is: how many, and a way to show them.
  const hiddenNote = hiddenHere > 0 && (
    <span className="hidden-note">
      {collection
        ? plural(hiddenHere, { one: "# app in this playlist is hidden.", other: "# apps in this playlist are hidden." })
        : search || filtering
          ? plural(hiddenHere, { one: "# hidden app matches.", other: "# hidden apps match." })
          : plural(hiddenHere, { one: "# app here is hidden.", other: "# apps here are hidden." })}
      {showHidden}
    </span>
  );
  const empty = hiddenNote ? hiddenNote : collection && !search && !filtering ? (collection.follows ? t`Nothing in this playlist.` : t`No apps in this playlist yet. Add some from each app's menu, or edit its filters.`) : t`Nothing here.`;
  if (sidebar && page) {
    // Under headings by console, or by when they were played or added; else one list.
    const groups: [string, Entry[]][] = groupBy
      ? sections(items, groupBy, { names: consoleNames, makers, status: statusOf })
      : sort === "played"
        ? byWhen(items, (e) => installs[e.id]?.lastPlayed)
        : sort === "added"
          ? byWhen(items, (e) => inLibrary.get(e.id)?.addedAt, undefined, t`Not in your library`)
          : items.length
            ? [["", items]]
            : [];
    if (loose.length && tab === "all" && !search && !filtering) groups.push([LOOSE, loose]);
    const listed = groups.flatMap(([, entries]) => entries);
    const open = listed.find((e) => e.id === selected) ?? listed[0];
    const installedOnly = filters.installed === "yes";
    return (
      <TickArea shown={listed.flatMap((e) => (inLibrary.has(e.id) ? [e.id] : []))} playlist={ownPlaylist}>
      <SidebarLayout
        side={
          <>
            <div className="sidebar-top">
              <div className="sidebar-row-tools">
                <span className="quiet-select sidebar-show">
                  <select aria-label={t({ message: "Show", comment: "Picks which library tab or playlist the sidebar lists" })} value={collection || tabs.some(([key]) => key === tab) ? tab : "all"} onChange={(e) => setTab(e.target.value)}>
                    {tabs.map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} aria-hidden="true" />
                </span>
                {playlistMenu}
                {addPlaylist}
                {/* The way back to a grid or a list. */}
                <Popover label={t({ message: "Library look", comment: "The library's button, and the window it opens, for how the library looks: as Settings' Library look" })} icon={<SlidersHorizontal size={17} />} role="group" panel="view-panel" sheet={t({ message: "Library look", comment: "The library's button, and the window it opens, for how the library looks: as Settings' Library look" })} sheetBeside=".library-sidebar" sheetIcon={<SlidersHorizontal size={16} aria-hidden="true" />} opener={viewOpener} reopen={viewReopen}>
                  {() => <ViewOptions />}
                </Popover>
              </div>
              <div className="sidebar-row-tools page-tools">
                <label className="search library-search sidebar-search">
                  <Search size={15} />
                  <input aria-label={t`Search your library`} placeholder={t({ message: "Search", comment: "Placeholder of the library's search field" })} value={search} onChange={(e) => setSearch(e.target.value)} />
                  {search && (
                    <button type="button" className="search-clear" aria-label={t`Clear search`} onClick={() => setSearch("")}>
                      <X size={13} />
                    </button>
                  )}
                </label>
                <button
                  className={`tool icon-only${sort === "played" ? " on" : ""}`}
                  aria-pressed={sort === "played"}
                  aria-label={t`Recently played first`}
                  title={sort === "played" ? t`Recently played first (press for A to Z)` : t`Recently played first`}
                  // A to Z by the name the sidebar shows.
                  onClick={() => setSort(sort === "played" ? (view.nameOrder === "game" ? "game" : "name") : "played")}
                >
                  <Clock size={16} />
                </button>
                <button
                  className={`tool icon-only${installedOnly ? " on" : ""}`}
                  aria-pressed={installedOnly}
                  aria-label={t`Installed only`}
                  title={t`Installed only`}
                  onClick={() => setFilters({ ...filters, installed: installedOnly ? undefined : "yes" })}
                >
                  <HardDrive size={16} />
                </button>
                {platformMenu}
                <button
                  className={`tool icon-only${filtersOpen || filtering ? " on" : ""}`}
                  aria-label={t`Filters`}
                  title={t`Filters`}
                  aria-expanded={filtersOpen}
                  aria-controls="library-filters"
                  onClick={() => setFiltersOpen(!filtersOpen)}
                >
                  <SlidersHorizontal size={16} />
                </button>
              </div>
              {/* The filters on, each removable, while the panel is away. */}
              {filtering && !filtersOpen && (
                <div className="filter-bar sidebar-pills" role="group" aria-label={t`Filters on`}>
                  <FilterFields value={filters} set={set} many={many} entries={choosable} ownTags={ownTags} hiddenChoice={hiddenChoice} playlistChoice={playlistChoice} pills={{ all: false, clear: clearFilter }} />
                </div>
              )}
              {filtersOpen && (
                <FiltersPanel onClose={() => setFiltersOpen(false)}>
                  <div className="filter-bar">
                    <FilterFields value={filters} set={set} many={many} entries={choosable} ownTags={ownTags} hiddenChoice={hiddenChoice} playlistChoice={playlistChoice} pills={{ all: true, clear: clearFilter }} />
                  </div>
                  <div className="filter-bar sidebar-filters-foot">
                    <span className="view-label">
                      <Trans comment="Label of the library's sort order">Sort</Trans>
                    </span>
                    <span className="quiet-select">
                      <select aria-label={t({ message: "Sort", comment: "Label of the library's sort order" })} value={sort} onChange={(e) => setSort(e.target.value as LibrarySort)}>
                        {LIBRARY_SORTS.map(([value, label]) => (
                          <option key={value} value={value}>
                            {i18n._(label)}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} aria-hidden="true" />
                    </span>
                  </div>
                  <div className="filter-bar sidebar-filters-foot sidebar-sections">
                    {/* Expand/Collapse groups beside the heading, where it fits beside any grouping's name however narrow the list. */}
                    <span className="sidebar-sections-head">
                      <span className="view-label">
                        <Trans comment="Label of how the library is split into sections (by console, say)">Sections</Trans>
                      </span>
                      {foldAll(groups.map(([heading]) => heading).filter(Boolean))}
                    </span>
                    <GroupBySelect />
                  </div>
                  <div className="filter-bar sidebar-filters-foot">
                    {/* A playlist of whatever matches these filters, now and later. */}
                    <button type="button" className="save-playlist" disabled={!toSave && !search.trim()} onClick={savePlaylist}>
                      <ListPlus size={14} /> <Trans>Save as playlist</Trans>
                    </button>
                    {filtering && (
                      <button type="button" className="text-button" onClick={() => setFilters({})}>
                        <Trans>Clear all</Trans>
                      </button>
                    )}
                  </div>
                </FiltersPanel>
              )}
              {/* No line for the apps for other platforms: the platforms' menu says how many, by each. */}
              {notes}
            </div>
            {listed.length ? <SidebarList groups={groups} folded={folded} onFold={fold} selected={open?.id} onSelect={(e) => (setSelected(e.id), pageArea().scrollTo(0, 0))} actions={{ [LOOSE]: addAll("sidebar-group-action", t`Add all to library`) }} withMenu={(e) => inLibrary.has(e.id)} /> : <p className="sidebar-empty muted">{empty}</p>}
            <div className="sidebar-foot">
              <button type="button" className="sidebar-add" onClick={onAdd}>
                <Plus size={15} /> <Trans>Add an app</Trans>
              </button>
              {downloads}
            </div>
          </>
        }
      >
        {open ? <div key={open.id}>{page(open)}</div> : <p className="empty">{empty}</p>}
        {dialogs}
      </SidebarLayout>
      </TickArea>
    );
  }
  // The grid's sections, when it has them: by game only in the sidebar.
  // None in the Single row layout, which takes the grid's place, its groups with it: one row of every card.
  const shelvesBy = view.layout === "row" ? undefined : gridGroupBy(groupBy);
  // Pinned groups first, in the order they'd be in otherwise.
  const pinnedNow = new Set(settings.pinnedGroups ?? []);
  const isPinned = (name: string) => pinnedNow.has(`${shelvesBy}:${name}`);
  const shelves = shelvesBy ? sections(items, shelvesBy, { names: consoleNames, makers, status: statusOf }) : [];
  if (shelvesBy && pinnedNow.size) shelves.sort((a, b) => Number(isPinned(b[0])) - Number(isPinned(a[0])));
  // The app played last, whatever the tab, search or filters, so the page doesn't jump as they change; unless turned off.
  // The banners: apps played last, apps updated lately or with an update, or both, taking turns; whatever the tab,
  // search or filters, so the page doesn't jump as they change. None when turned off.
  const bannerPool = all.filter((i) => !hidden.has(i.id) && catalog[i.id]);
  const playedApps = bannerPool.filter((i) => installs[i.id]?.lastPlayed).sort((a, b) => installs[b.id].lastPlayed! - installs[a.id].lastPlayed!);
  const updateWaiting = (i: LibraryItem) => !!installs[i.id] && hasUpdate(catalog[i.id], installs[i.id]);
  const updatedApps = bannerPool
    .filter((i) => installs[i.id] && (updateWaiting(i) || Date.now() - (catalog[i.id].lastReleaseAt ?? 0) < RECENT_UPDATE))
    .sort((a, b) => Number(updateWaiting(b)) - Number(updateWaiting(a)) || (catalog[b.id].lastReleaseAt ?? 0) - (catalog[a.id].lastReleaseAt ?? 0));
  const playedBanners: Banner[] = playedApps.map((i) => ({ entry: withOverrides(catalog[i.id], i.overrides), played: installs[i.id].lastPlayed }));
  const updateBanners: Banner[] = updatedApps.map((i) => ({ entry: withOverrides(catalog[i.id], i.overrides) }));
  const bannerList = view.bannerShows === "playing" ? playedBanners : view.bannerShows === "updates" ? updateBanners : alternate(playedBanners, updateBanners);
  const banners = view.continuePlaying ? bannerList.slice(0, Number(view.bannerSlides)) : [];
  // By name or by game, and not in sections: the letters the apps file under, for the triggers and the index.
  const byLetter = !shelvesBy && (order === "name" || order === "game");
  const letterFor = (e: Entry) => letterOf(order === "game" ? (e.games[0]?.title ?? e.projectName) : e.projectName);
  const letters = byLetter ? jumpLetters(items, order).map((l) => l.letter) : [];
  const card = (entry: Entry | Stack) =>
    isStack(entry) ? (
      <GameTile
        key={`game:${entry.game.id}`}
        stack={entry}
        nameOrder={view.nameOrder}
        letter={byLetter ? letterOf(entry.game.title) : undefined}
        image={view.image}
        size={view.size}
        names={view.names}
        marks={view.marks}
        installedMarks={view.installedMarks}
        details={view.details}
        inLibrary={(id) => inLibrary.has(id)}
        action={cardAction}
        onOpen={cardOpen}
        tv={tv}
      />
    ) : (
      <LibraryTile
        key={entry.id}
        entry={entry}
        tv={tv}
        letter={byLetter ? letterFor(entry) : undefined}
        image={view.image}
        size={view.size}
        names={view.names}
        nameOrder={view.nameOrder}
        marks={view.marks}
        installedMarks={view.installedMarks}
        details={view.details}
        inLibrary={inLibrary.has(entry.id)}
        action={cardAction}
        onOpen={cardOpen}
      />
    );
  // The player's view: the cards' picture and size, names or not. A sidebar that doesn't fit is a grid.
  const gridClass = libraryGridClass(view);
  const gridStyle = libraryGridStyle(view) as CSSProperties;
  // The triggers jump through a grid: a letter at a time by name, else a screen. A card for each game, or each app.
  // Sorted by name, with Group by's A new row for each letter: each first letter starts a row of its own (a break the
  // grid's whole width before it), in each section.
  const letterRows = view.letterRows && (order === "name" || order === "game");
  const letterOfCard = (entry: Entry | Stack) => (isStack(entry) ? letterOf(entry.game.title) : letterFor(entry));
  const foldGroup = (name: string) => {
    window.clearTimeout(openTimer.current);
    if (folded.has(name)) {
      setClosing(null);
      setOpening(name);
      openTimer.current = window.setTimeout(() => setOpening(null), 1200);
      fold(name);
      return;
    }
    if (closing === name) return;
    setOpening(null);
    setClosing(name);
    openTimer.current = window.setTimeout(() => {
      setClosing(null);
      fold(name);
    }, 180);
  };
  const grid = (entries: Entry[]) => {
    const cards = view.byGame ? stacks(entries, sortFacts) : entries;
    return (
      <div className={gridClass} style={gridStyle} data-jump={byLetter ? "letters" : "pages"} ref={byLetter ? letterGrid : undefined}>
        {letterRows
          ? cards.flatMap((entry, i) => {
              const letter = letterOfCard(entry);
              const starts = i > 0 && letter !== letterOfCard(cards[i - 1]);
              return starts ? [<div key={`row:${letter}:${i}`} className="letter-row-break" aria-hidden="true" />, card(entry)] : [card(entry)];
            })
          : cards.map(card)}
      </div>
    );
  };
  const on = Object.entries(filters).filter(([key, value]) => value && applies(key)).length;
  // An empty library over apps still installed here: their section says it all.
  const nothing = items.length === 0 && !(loose.length && tab === "all" && !search && !filtering);
  const stickyWrap = (children: ReactNode) => (
    <div ref={stickyBox} className={sticky ? "library-sticky" : "library-unstuck"}>
      {sticky && !fadeUnder && <div className="library-sticky-shade" aria-hidden="true" />}
      {children}
    </div>
  );
  // The library under the tabs, or beside the panel.
  const body = (
    <>
      <PlaylistsTip panel={panel} fits={fits && !tv && !sidebar} onPanel={() => setView({ playlists: "side" })} />
        {banners.length > 0 && view.bannerPlace === "top" && <BannerSlides banners={banners} tall={view.tallBanner} wheelSlides={view.bannerScroll === "slides"} onOpen={onOpen} action={action} onMenu={(x, y) => bannerMenu.current?.(x, y)} />}
        {/* Sticky search bar (View options): the bar and its filters in a box that stays at the top as the library scrolls. */}
        {stickyWrap(
        <>
        <div ref={bar} className={`library-bar search-size-${view.searchSize}${view.searchAlign === "left" ? " search-left" : ""}${stacked ? " stacked" : ""}${panel ? " with-panel" : ""}`}>
          {!stacked && !panel && !noPlaylists && (
            <nav ref={tabRow} className="playlists" aria-label={t`Playlists`} onContextMenu={openPlaceMenu} onKeyDown={placeMenuKey}>
              {inRow.map(([key, name]) => {
                const { extra = "", ...row } = rowProps(key, "x");
                return (
                  <span key={key} className={`playlist-tab${extra}`} data-tab={key} {...row}>
                    <button className={tab === key ? "active" : ""} aria-pressed={tab === key} onClick={() => setTab(key)}>
                      <PlaylistIcon entry={iconOf(key)} />
                      {name}
                    </button>
                    {/* The open playlist's menu: edit, share or delete it; a followed one is copied or removed. */}
                    {tab === key && collection && playlistMenu}
                  </span>
                );
              })}
              {/* The tabs that don't fit beside the search and the tools; the open one named on it, its menu beside it. */}
              {inMore.length > 0 && (
                <span className="playlist-tab more-tabs">
                  <span className="more-select">
                    <select
                      aria-label={t`More playlists`}
                      className={inMore.some(([key]) => key === tab) ? "active" : ""}
                      value={inMore.some(([key]) => key === tab) ? tab : ""}
                      onChange={(e) => e.target.value && setTab(e.target.value)}
                    >
                      <option value="">{t({ message: "More…", comment: "Picks a playlist that isn't among the tabs" })}</option>
                      {inMore.map(([key, name]) => (
                        <option key={key} value={key}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </span>
                  {inMore.some(([key]) => key === tab) && collection && playlistMenu}
                </span>
              )}
              {addPlaylist}
            </nav>
          )}
          <div className="library-tools page-tools">
            {/* The tabs, folded: every tab and playlist in one menu, the open playlist's menu and Add a playlist beside it. */}
            {stacked && !panel && !noPlaylists && (
              <span className="library-show" onContextMenu={openPlaceMenu}>
                <span className="quiet-select">
                  <select aria-label={t({ message: "Show", comment: "Picks which library tab or playlist the library shows, where the tabs don't fit" })} value={collection || tabs.some(([key]) => key === tab) ? tab : "all"} onChange={(e) => setTab(e.target.value)}>
                    {tabs.map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} aria-hidden="true" />
                </span>
                {playlistMenu}
                {addPlaylist}
              </span>
            )}
            {platformMenu}
            <Popover label={t({ message: "Library look", comment: "The library's button, and the window it opens, for how the library looks: as Settings' Library look" })} icon={<><SlidersHorizontal size={17} /><span className="tool-label">{t({ message: "Library look", comment: "The library's button, and the window it opens, for how the library looks: as Settings' Library look" })}</span></>} role="group" className="tool icon-only view-options-button" panel="view-panel" sheet={t({ message: "Library look", comment: "The library's button, and the window it opens, for how the library looks: as Settings' Library look" })} sheetIcon={<SlidersHorizontal size={16} aria-hidden="true" />} opener={viewOpener} reopen={viewReopen} align="end" alignWith=".library-tools">
              {() => <ViewOptions groups={narrow} />}
            </Popover>
            {!tv && (
              // Named for a screen reader too: its name is put away until the pointer or the focus is on it (app.css).
              <button className="primary add-app" aria-label={t`Add an app`} onClick={onAdd}>
                <Plus size={15} />{" "}
                <span className="tool-label">
                  <Trans>Add an app</Trans>
                </span>
              </button>
            )}
          </div>
          {/* The search under the tabs, centred and larger, so it's seen first; the tools on its row, at its right (app.css). */}
          <div className="search-row">
            {/* A click on one of its buttons (Groups, Filters…) leaves the focus where it was: the search tinted only while you type in it (app.css). */}
            <label className="search library-search" onPointerDown={(e) => void ((e.target as Element).closest("button") && e.preventDefault())} onContextMenu={menuAt(searchMenu)}>
              <Search size={17} />
              <input aria-label={t`Search your library`} placeholder={t`Search your library`} value={search} onChange={(e) => setSearch(e.target.value)} />
              {search && (
                <button type="button" className="search-clear" aria-label={t`Clear search`} onClick={() => setSearch("")}>
                  <X size={14} />
                </button>
              )}
              {/* Group by, then Filters, their icons alone, at the search's end: each filled in blue while on. */}
              {/* Before it, only while there are groups: fold them all, or open them all. */}
              {/* With groups on: fold them all, then how they're grouped, in a word, by Group by's icon, all on one faint blue box (app.css). */}
              {view.layout === "row" ? null : shelvesBy ? (
                <span className="group-cluster">
                  {foldAll(shelves.map(([name]) => name), true)}
                  <GroupBySelect grid inSearch />
                </span>
              ) : (
                <GroupBySelect grid inSearch />
              )}
              <button type="button" className={`search-filters${filtersOpen || filtering ? " on" : ""}${filtersOpen || filtering ? " filled" : ""}`} aria-label={t`Filters`} title={t`Filters`} aria-expanded={filtersOpen} aria-controls="library-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
                <Filter size={16} />
                {filtering && <span className="tool-count">{on}</span>}
              </button>
            </label>
            {/* Sort beside the search, on its right. */}
            <span className="page-tools search-sort">
              <span className="quiet-select library-sort">
                {/* The sort picked, by its icon (a star for Top rated…), as its row in the list has it. */}
                {(() => {
                  const Icon = SORT_ICONS[sort] ?? ArrowUpDown;
                  return <Icon size={15} className="quiet-select-icon" aria-hidden="true" />;
                })()}
                {/* Its tooltip says what the sort chosen does; each line in its list, what that one does (select-picker.ts). */}
                <select aria-label={t({ message: "Sort", comment: "Label of the library's sort order" })} data-tip={i18n._(SORT_TIPS[sort])} value={sort} onChange={(e) => setSort(e.target.value as LibrarySort)}>
                  {LIBRARY_SORTS.map(([value, label]) => (
                    <option key={value} value={value} title={i18n._(SORT_TIPS[value])}>
                      {i18n._(label)}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} aria-hidden="true" />
                {/* Each sort's icon, for its row in the dropdown's list (select-picker.ts). */}
                <span hidden data-option-icons="">
                  {LIBRARY_SORTS.map(([value]) => {
                    const Icon = SORT_ICONS[value];
                    return (
                      <span key={value} data-for={value}>
                        <Icon size={16} aria-hidden="true" />
                      </span>
                    );
                  })}
                </span>
              </span>
            </span>
          </div>
        </div>
        {/* Filters: pills to pick from while open; the ones on stay, each removable, while it's closed. */}
        {(filtersOpen || filtering) && (
          <div id="library-filters" className="filter-bar" role="group" aria-label={t`Library filters`}>
            <span className="filter-pills">
              <FilterFields
                value={filters}
                set={set}
                many={many}
                entries={choosable}
                ownTags={ownTags}
                hiddenChoice={hiddenChoice}
                playlistChoice={playlistChoice}
                pills={{ all: filtersOpen, clear: clearFilter }}
              />
            </span>
            {filtering && (
              <span className="filter-actions">
                <button type="button" className="text-button" onClick={() => setFilters({})}>
                  <Trans>Clear all</Trans>
                </button>
                {toSave && (
                  <button type="button" className="save-playlist" onClick={savePlaylist}>
                    <ListPlus size={14} /> <Trans>Save as playlist</Trans>
                  </button>
                )}
              </span>
            )}
          </div>
        )}
        </>,
        )}
        {/* Banners: Middle, under the search and its filters, over the library, as Browse has its featured apps. */}
        {banners.length > 0 && view.bannerPlace === "middle" && <BannerSlides banners={banners} tall={view.tallBanner} wheelSlides={view.bannerScroll === "slides"} onOpen={onOpen} action={action} onMenu={(x, y) => bannerMenu.current?.(x, y)} />}
        {notes}
        {/* Empty but for other platforms' apps: the way to them under it. */}
        {nothing && (
          <div className="empty">
            <p>{empty}</p>
            {platformNote}
          </div>
        )}
        {shelvesBy
          ? shelves.map(([name, entries]) => {
              const key = `${shelvesBy}:${name}`;
              const picked = groupColor(settings.groupColors?.[key]);
              // Transparent: no box, nor tint.
              const clear = picked === "transparent";
              const color = clear ? undefined : picked;
              return (
              <section
                key={name}
                // Transparent: a box with nothing behind it, its whole name row still folding it and lighting under the pointer.
                className={`console-section${view.groupRowHover ? "" : " tight-head"}${clear ? " boxed clear" : view.groupBoxes || color ? ` boxed${view.groupShadow ? " shadowed" : ""}` : ""}${color ? " colored" : ""}`}
                style={color ? ({ "--group-color": color } as CSSProperties) : undefined}
                aria-label={name}
                data-opening={opening === name || undefined}
                data-closing={closing === name || undefined}
                // Not on a card, which has its own menu.
                onContextMenu={(e) => {
                  if (e.defaultPrevented) return;
                  e.preventDefault();
                  setColorOf(key);
                  colorMenu.current?.(e.clientX, e.clientY);
                }}
              >
                {/* Its heading folds its apps away, and back; with Group by's icons, one before its name (the same for each, for now). */}
                <h2>
                  <button
                    type="button"
                    className="section-fold"
                    aria-expanded={!folded.has(name)}
                    onClick={() => foldGroup(name)}
                    // Its whole box lights while the pointer or the keys' focus is on its name row (app.css): set here, not by :has(:hover).
                    onPointerEnter={(e) => e.currentTarget.closest("section")?.setAttribute("data-lit", "")}
                    onPointerLeave={(e) => e.currentTarget.closest("section")?.removeAttribute("data-lit")}
                    onFocus={(e) => e.currentTarget.matches(":focus-visible") && e.currentTarget.closest("section")?.setAttribute("data-lit", "")}
                    onBlur={(e) => e.currentTarget.closest("section")?.removeAttribute("data-lit")}
                  >
                    {view.groupIcons && <Folder size={17} className="section-icon" aria-hidden="true" />}
                    {view.shortNames ? shortName(name) : name}
                    {view.groupCounts && <span className="section-count">{entries.length}</span>}
                    <ChevronDown size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`section-pin${isPinned(name) ? " on" : ""}`}
                    aria-pressed={isPinned(name)}
                    aria-label={isPinned(name) ? t({ message: `Unpin ${name}`, comment: "A library group's pin: no longer keep it at the top" }) : t({ message: `Pin ${name} to the top`, comment: "A library group's pin: keep it at the top" })}
                    title={isPinned(name) ? t`Unpin` : t`Pin to the top`}
                    onClick={() => pinGroup(key)}
                  >
                    <Pin size={16} fill={isPinned(name) ? "currentColor" : "none"} aria-hidden="true" />
                  </button>
                </h2>
                {!folded.has(name) && (view.groupRow && view.layout !== "sidebar" ? <GroupRow>{grid(entries)}</GroupRow> : grid(entries))}
              </section>
              );
            })
          : view.layout === "row"
            ? <GroupRow bottom>{grid(items)}</GroupRow>
            : byLetter && letters.length > 1
            ? (
                <div className="letters-wrap">
                  {grid(items)}
                  <LetterIndex grid={letterGrid} letters={letters} />
                </div>
              )
            : grid(items)}
        {!nothing && platformNote}
        {loose.length > 0 && (
          <section className="loose">
            <header className="loose-heading">
              <h2>{LOOSE}</h2>
              {addAll()}
            </header>
            {/*
              The library's own cards, in its view, each one stop for the d-pad: Add in Play's place, which Y presses, and
              A its page. Uninstalling is on that page, as for any app.
            */}
            <div className={gridClass} style={gridStyle}>
              {loose.map((entry) => (
                <LibraryTile
                  key={entry.id}
                  entry={entry}
                  image={view.image}
                  size={view.size}
                  names={view.names}
                  nameOrder={view.nameOrder}
                  marks={view.marks}
        installedMarks={view.installedMarks}
                  details={view.details}
                  inLibrary={false}
                  onAdd={add}
                  action={cardAction}
                  onOpen={cardOpen}
                />
              ))}
            </div>
          </section>
        )}
    </>
  );
  /** The tabs and playlists down the left: All, Updates and Hidden, then the player's playlists under their heading. */
  const builtIn = (key: Tab) => (key === "all" ? <Library size={15} /> : key === "updates" ? <CloudDownload size={15} /> : key === "hidden" ? <EyeOff size={15} /> : null);
  const panelRow = ([key, name]: [Tab, string]) => {
    const { extra = "", ...row } = rowProps(key, "y");
    return (
      <span key={key} className={`panel-tab${tab === key ? " active" : ""}${extra}`} data-tab={key} {...row}>
        <button className={tab === key ? "active" : ""} aria-pressed={tab === key} onClick={() => setTab(key)} title={name}>
          {builtIn(key) ?? (iconOf(key) ? <PlaylistIcon entry={iconOf(key)} /> : <List size={15} />)}
          <span className="panel-tab-name">{name}</span>
        </button>
        {tab === key && collection && playlistMenu}
      </span>
    );
  };
  const playlistPanel = panel && (
    <nav
      className="playlist-panel"
      aria-label={t`Playlists`}
      onContextMenu={openPlaceMenu}
      onKeyDown={placeMenuKey}
      // A click on the panel itself, not on a playlist or a button: its menu, as a right-click.
      onClick={(e) => !(e.target as Element).closest("button, a, input, select, [role=menu]") && placeMenu.current?.(e.clientX, e.clientY)}
    >
      <div className="panel-tabs">{tabs.filter(([key]) => !collections.some((c) => c.key === key)).map(panelRow)}</div>
      <div className="panel-heading">
        <span>
          <Trans comment="Heading over the player's playlists in the library's side panel">Playlists</Trans>
        </span>
        {addPlaylist}
      </div>
      <div className="panel-tabs">
        {tabs.filter(([key]) => collections.some((c) => c.key === key)).map(panelRow)}
        {!collections.length && (
          <p className="muted panel-empty">
            <Trans>No playlists yet. Add one with +, or save your filters as one.</Trans>
          </p>
        )}
      </div>
    </nav>
  );
  return (
    <TickArea shown={items.flatMap((e) => (inLibrary.has(e.id) ? [e.id] : []))} playlist={ownPlaylist}>
      <LibraryBackground />
      {/* Colour on hover's steps of grey (app.css), worked out in linear light so colours keep their brightness, as CSS's saturate() doesn't. */}
      <svg className="svg-defs" aria-hidden="true">
        {[0.67, 0.33, 0].map((amount, i) => (
          <filter key={i} id={`desaturate-${i + 1}`} colorInterpolationFilters="linearRGB">
            <feColorMatrix type="saturate" values={String(amount)} />
          </filter>
        ))}
      </svg>
      {/* The same boxes either way, so moving the playlists keeps the library (and an open View options) mounted; without the panel they lay out as if they weren't there. */}
      <div ref={libraryBox} className={panel ? "library-panelled" : "library-unpanelled"} data-padding={view.padding || undefined} data-fade-under={fadeUnder || undefined}>
        {playlistPanel}
        <div className={panel ? "library-main" : "library-unpanelled"}>{body}</div>
      </div>
      {/* A right-click on the tabs or the panel: move them to the other place. */}
      <Popover label={t`Playlists position`} icon={null} role="menu" opener={placeMenu} panel="group-color-menu" bare>
        {(close) => (
          <>
            <div className="menu-title" aria-hidden="true">
              <ListVideo size={13} aria-hidden="true" />
              {t({ message: "Playlist options", comment: "Title at the top of the library playlists' right-click menu" })}
            </div>
            <hr className="menu-divider" />
            {/* On a playlist: Move up and Move down, the way it can go. */}
            {menuOn &&
              moveItems(menuOn).map(([text, act, icon]) => (
                <button key={text} role="menuitem" onClick={() => (close(), act())}>
                  {icon} {text}
                </button>
              ))}
            {/* Where they go: all three, the one they're in ticked. */}
            {(
              [
                ["top", <PanelTop size={15} aria-hidden="true" />, t({ message: "Show at top of library", comment: "Moves the library's playlists from the side panel to tabs along the top" })],
                ["side", <PanelLeft size={15} aria-hidden="true" />, t({ message: "Show as side panel", comment: "Moves the library's playlist tabs to a panel down the left" })],
                ["none", <EyeOff size={15} aria-hidden="true" />, t({ message: "Hide", comment: "Right-click menu on the library's playlists: hides them (View options, Playlists: Hide)" })],
              ] as const
            ).map(([place, icon, text]) => (
              <button key={place} role="menuitemradio" aria-checked={view.playlists === place} onClick={() => (close(), setView({ playlists: place }), track("playlists_moved", { to: place, how: "menu" }))}>
                {icon}
                {text}
                {view.playlists === place && <Check size={15} className="group-color-on" aria-hidden="true" />}
              </button>
            ))}
          </>
        )}
      </Popover>
      {/* A right-click anywhere else on the page: Customise library. */}
      <Popover label={t({ message: "Library", comment: "Menu from a right-click on the library's page" })} icon={null} role="menu" opener={libraryMenu} panel="group-color-menu banner-menu" bare>
        {(close) => (
          <>
            <div className="menu-title" aria-hidden="true">{t({ message: "Library options", comment: "Title at the top of the library page's right-click menu" })}</div>
            <hr className="menu-divider" />
            <button role="menuitem" onClick={() => (close(), viewOpener.current?.(0, 0))}>
              <SlidersHorizontal size={15} aria-hidden="true" />
              {t({ message: "Library look", comment: "Menu from a right-click on the library's page: opens the Library look window" })}
            </button>
          </>
        )}
      </Popover>
      {/* A right-click on the banners: Customise banners. */}
      <Popover label={t({ message: "Banners", comment: "Menu from a right-click on the library's banners" })} icon={null} role="menu" opener={bannerMenu} panel="group-color-menu banner-menu" bare>
        {(close) => (
          <>
            <div className="menu-title" aria-hidden="true">{t({ message: "Banner options", comment: "Title at the top of the banners' right-click menu" })}</div>
            <hr className="menu-divider" />
          <button role="menuitem" onClick={() => (close(), customiseBanners())}>
            <SlidersHorizontal size={15} aria-hidden="true" />
            {t({ message: "Customise banners", comment: "Menu from a right-click on the library's banners: opens View options at Banners" })}
          </button>
          </>
        )}
      </Popover>
      <Popover label={t({ message: "Search bar", comment: "Menu from a right-click on the library's search bar" })} icon={null} role="menu" opener={searchMenu} panel="group-color-menu banner-menu" bare>
        {(close) => (
          <>
            <div className="menu-title" aria-hidden="true">{t({ message: "Search bar options", comment: "Title at the top of the search bar's right-click menu" })}</div>
            <hr className="menu-divider" />
          <button role="menuitem" onClick={() => (close(), customiseSearch())}>
            <SlidersHorizontal size={15} aria-hidden="true" />
            {t({ message: "Customise search bar", comment: "Menu from a right-click on the library's search bar: opens View options at Search bar" })}
          </button>
          </>
        )}
      </Popover>
      {/* A right-click on a group: a colour for its background, each with its circle; the one it has ticked, again to take it off. */}
      <Popover label={t({ message: "Group colour", comment: "Menu from a right-click on a library group: a colour for its background" })} icon={null} role="menu" opener={colorMenu} panel="group-color-menu" bare>
        {(close) => {
          const colorItem = ([value, hex, label]: (typeof GROUP_COLORS)[number]) => {
            const on = colorOf !== null && settings.groupColors?.[colorOf] === value;
            return (
              <button key={value} role="menuitemradio" aria-checked={on} onClick={() => (close(), colorOf && setGroupColor(colorOf, on ? undefined : value))}>
                <span className={value === "transparent" ? "group-color-dot see-through" : "group-color-dot"} style={value === "transparent" ? undefined : { background: hex }} aria-hidden="true" />
                {i18n._(label)}
                {on && <Check size={15} className="group-color-on" aria-hidden="true" />}
              </button>
            );
          };
          return [
            <div key="title" className="menu-title" aria-hidden="true">{t({ message: "Group options", comment: "Title at the top of a library group's right-click menu" })}</div>,
            <hr key="title-divider" className="menu-divider" />,
            // Transparent first, then Neutral (the group's own background, ticked while it has no colour), then the colours.
            ...GROUP_COLORS.filter(([value]) => value === "transparent").map(colorItem),
            (() => {
              const on = colorOf !== null && !groupColor(settings.groupColors?.[colorOf]);
              return (
                <button key="none" role="menuitemradio" aria-checked={on} onClick={() => (close(), colorOf && setGroupColor(colorOf, undefined))}>
                  <span className="group-color-dot no-color" aria-hidden="true" />
                  {t({ message: "Neutral", comment: "One of the colours for a library group's background: its own, no colour" })}
                  {on && <Check size={15} className="group-color-on" aria-hidden="true" />}
                </button>
              );
            })(),
          ].concat(GROUP_COLORS.filter(([value]) => value !== "transparent").map(colorItem)).concat([
            <hr key="divider" className="menu-divider" />,
            // Group by's menu, the one in the search bar, opened at its button.
            <button key="group-options" role="menuitem" onClick={() => (close(), document.querySelector<HTMLElement>(".library-search .search-groups")?.click())}>
              <Folder size={15} aria-hidden="true" />
              {t({ message: "Show group options", comment: "Menu from a right-click on a library group: opens the Group by menu" })}
            </button>,
          ]);
        }}
      </Popover>
      {dialogs}
    </TickArea>
  );
}

/**
 * Once, for a player who came from Quiver Launcher 3, whose tag filters ran down the left: try the side panel that
 * holds the playlists. Only while they're along the top of a grid wide enough for the panel, until it's answered.
 */
function PlaylistsTip({ panel, fits, onPanel }: { panel: boolean; fits: boolean; onPanel: () => void }) {
  const { settings, setSettings, config } = useLauncher();
  const { view } = useLibraryView();
  // Not while 3.x's library is still being offered (old-library.tsx), one notice at a time.
  const due = !settings.playlistsTipSeen && Boolean(settings.oldLibraryNoticeSeen) && !panel && fits && view.layout !== "sidebar" && view.playlists !== "none" && config.os !== "android" && config.os !== "ios";
  // A library brought over from 3.x says so; else whether 3.x's is still on this computer, asked once.
  const [old, setOld] = useState<boolean | undefined>(settings.cameFromV3 || undefined);
  useEffect(() => {
    if (!due || old !== undefined) return;
    let live = true;
    native.findV3Library().then((l) => live && setOld(Boolean(l)), () => live && setOld(false));
    return () => void (live = false);
  }, [due, old]);
  if (!due || !old) return null;
  const seen = () => setSettings((s) => ({ ...s, playlistsTipSeen: true }));
  return (
    <div className="banner playlists-tip" role="status">
      <PanelLeft size={18} aria-hidden="true" />
      <p>
        <Trans>Miss the tag filters from Quiver Launcher 3? Try the side panel view that holds your playlists.</Trans>
      </p>
      <button
        className="primary"
        onClick={() => {
          // The view first: it saves over the settings it was drawn with, which seen() then adds to.
          onPanel();
          seen();
          track("playlists_moved", { to: "side", how: "tip" });
        }}
      >
        <Trans>Show as side panel</Trans>
      </button>
      <button type="button" className="icon-only tool" aria-label={t`Dismiss`} title={t`Dismiss`} onClick={seen}>
        <X size={15} />
      </button>
    </div>
  );
}

const DAY = 86_400_000;
/** "Played today", "Played yesterday", "Played 3 days ago": as the catalog's relative times, in whole sentences to translate. */
/** When a banner's app was last updated, roughly: within the two weeks a banner shows it for. */
const updatedAgo = (time: number, now = Date.now()) => {
  const days = Math.floor(Math.max(0, now - time) / DAY);
  if (days < 1) return t({ message: "Updated today", comment: "On a library banner: when the app had its last release" });
  if (days === 1) return t({ message: "Updated yesterday", comment: "On a library banner: when the app had its last release" });
  if (days < 7) return t({ message: plural(days, { one: "Updated # day ago", other: "Updated # days ago" }), comment: "On a library banner: when the app had its last release" });
  const weeks = Math.floor(days / 7);
  return t({ message: plural(weeks, { one: "Updated # wk ago", other: "Updated # wk ago" }), comment: "On a library banner: when the app had its last release. wk: weeks, short" });
};

const playedAgo = (time: number, now = Date.now()) => {
  const days = Math.floor(Math.max(0, now - time) / DAY);
  if (days < 1) return t`Played today`;
  if (days === 1) return t`Played yesterday`;
  if (days < 7) return t`${plural(days, { one: "Played # day ago", other: "Played # days ago" })}`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return t({ message: plural(weeks, { one: "Played # wk ago", other: "Played # wk ago" }), comment: "wk: weeks, short" });
  }
  if (days < 365) {
    const months = Math.floor(days / 30);
    return t({ message: plural(months, { one: "Played # mo ago", other: "Played # mo ago" }), comment: "mo: months, short" });
  }
  const years = Math.floor(days / 365);
  return t({ message: plural(years, { one: "Played # yr ago", other: "Played # yrs ago" }), comment: "yr: years, short" });
};

/**
 * What this computer has of an app, for the line under its card: its state (app.css colours some) and its words. A
 * download's progress is in the card's button; this only says one is under way.
 */
export function copyOf(c: { busy?: "waiting" | "downloading" | "installing"; update: boolean; installed: boolean; lastPlayed?: number; inLibrary: boolean }) {
  if (c.busy) return { state: "busy", text: c.busy === "installing" ? t`Installing` : c.busy === "waiting" ? t`Waiting to download` : t`Downloading` };
  if (c.update) return { state: "update", text: t`Update available` };
  if (c.lastPlayed) return { state: "played", text: playedAgo(c.lastPlayed) };
  if (c.installed) return { state: "ready", text: t`Installed, not played yet` };
  return { state: "missing", text: c.inLibrary ? t`Not installed` : t`Not in your library` };
}

/** The line under a library card's name: what this computer has of the app. */
export function CopyStatus({ entry, inLibrary }: { entry: Entry; inLibrary: boolean }) {
  const { installs, jobs, catalog } = useLauncher();
  const install = installs[entry.id];
  const job = jobs[entry.id];
  const { state, text } = copyOf({
    busy: job && !("error" in job) ? job.phase : undefined,
    update: Boolean(install && hasUpdate(catalog[entry.id] ?? entry, install)),
    installed: Boolean(install),
    lastPlayed: install?.lastPlayed,
    inLibrary,
  });
  return <span data-state={state}>{text}</span>;
}

/** The app played last, large on its art, with its Play button: the top of the library. */
/**
 * The app played last, large on its art: when, its name and version, and its buttons. Play; Update beside it when
 * there's one; and its page in the catalog. A download under way, or one that went wrong, has the card's usual button.
 */
/** How lately an app's release came for it to show in the banners as updated. */
const RECENT_UPDATE = 14 * DAY;

/** Two lists of banners taking turns, each app once. */
function alternate(a: Banner[], b: Banner[]) {
  const out: Banner[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) for (const x of [a[i], b[i]]) if (x && !out.some((o) => o.entry.id === x.entry.id)) out.push(x);
  return out;
}

/** A banner: its app, and when it was played, for one that's there for that; else it's there for its update. */
type Banner = { entry: Entry; played?: number };

/**
 * The banners above the library, one at a time, as Browse's featured slides: moving on by themselves, except under the
 * pointer or with the focus in them; the arrows and dots under them, and the mouse wheel over them, step to the next or
 * previous one.
 */
function BannerSlides({ banners, tall, wheelSlides, onOpen, action, onMenu }: { banners: Banner[]; tall: boolean; wheelSlides: boolean; onOpen: (entry: Entry) => void; action: (entry: Entry) => ReactNode; onMenu?: (x: number, y: number) => void }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = banners.length;
  const current = index % count;
  const go = (step: number) => setIndex((current + step + count) % count);
  useEffect(() => {
    if (paused || count < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % count), 8000);
    return () => clearTimeout(timer);
  }, [paused, count, current]);
  // With Scroll tabs (View options), the wheel over them steps instead of scrolling the page: once a turn of it, not
  // once each of its notches. With Scroll down, it scrolls the page as anywhere else.
  const box = useRef<HTMLDivElement>(null);
  const step = useRef(go);
  step.current = go;
  useEffect(() => {
    const el = box.current;
    if (!el || count < 2 || !wheelSlides) return;
    let last = 0;
    const wheel = (e: WheelEvent) => {
      const by = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!by) return;
      e.preventDefault();
      if (performance.now() - last < 350) return;
      last = performance.now();
      step.current(by > 0 ? 1 : -1);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [count, wheelSlides]);
  return (
    <div
      ref={box}
      className={`banner-slides${tall ? " tall" : ""}`}
      onContextMenu={(e) => {
        if (!onMenu || e.defaultPrevented) return;
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setPaused(false)}
    >
      {banners.map(({ entry, played }, i) => (
        <div key={entry.id} className="banner-slide" data-current={i === current || undefined} aria-hidden={i !== current} inert={i !== current}>
          <ContinuePlaying entry={entry} played={played} onOpen={() => onOpen(entry)} action={action(entry)} tall={tall} />
        </div>
      ))}
      {count > 1 && (
        <div className="featured-controls">
          {/* Centred on the one showing: it and one either side in full, the next fainter, the rest faded away. */}
          {banners.map(({ entry }, i) => {
            const off = i - current;
            const far = Math.min(3, Math.abs(off));
            return (
              <button
                key={entry.id}
                type="button"
                className="featured-dot"
                aria-label={entry.projectName}
                aria-current={i === current || undefined}
                data-far={far}
                tabIndex={far === 3 ? -1 : undefined}
                style={{ "--y": `${off * 16 + Math.sign(off) * 7}px` } as CSSProperties}
                onClick={() => setIndex(i)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

/** A banner's app icon. Rounded only when it's a filled square (its corners aren't see-through); an icon with its own shape is left as it is. */
function BannerIcon({ src, name }: { src?: string | null; name: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [square, setSquare] = useState(false);
  useEffect(() => {
    setSquare(false);
    const img = box.current?.querySelector("img");
    if (!img) return;
    let gone = false;
    const check = () => {
      const probe = new Image();
      probe.crossOrigin = "anonymous";
      probe.onload = () => {
        if (gone || !probe.naturalWidth || !probe.naturalHeight) return;
        const ratio = probe.naturalWidth / probe.naturalHeight;
        if (ratio < 0.95 || ratio > 1.05) return;
        try {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 32;
          const g = canvas.getContext("2d", { willReadFrequently: true });
          if (!g) return;
          g.drawImage(probe, 0, 0, 32, 32);
          const data = g.getImageData(0, 0, 32, 32).data;
          const alpha = (x: number, y: number) => data[(y * 32 + x) * 4 + 3];
          setSquare([[1, 1], [30, 1], [1, 30], [30, 30]].every(([x, y]) => alpha(x, y) > 220));
        } catch {
          // An image the launcher may not read stays unrounded.
        }
      };
      probe.src = img.currentSrc || img.src;
    };
    if (img.complete && img.naturalWidth) check();
    img.addEventListener("load", check);
    return () => {
      gone = true;
      img.removeEventListener("load", check);
    };
  }, [src]);
  return (
    <span ref={box} className="continue-icon" data-square={square || undefined}>
      <Artwork src={src} name={name} />
    </span>
  );
}

function ContinuePlaying({ entry, played, onOpen, action, tall }: { entry: Entry; played?: number; onOpen: () => void; action: ReactNode; tall?: boolean }) {
  const { installs, jobs, catalog, play, get } = useLauncher();
  const art = entry.libraryArt?.hero || entry.libraryArt?.header;
  const install = installs[entry.id];
  const latest = catalog[entry.id] ?? entry;
  const update = install && !jobs[entry.id] && hasUpdate(latest, install);
  const name = entry.projectName;
  const newer = versionLabel(updateFor(latest, install)?.version);
  return (
    <section className={`continue app-backdrop${art ? " has-art" : ""}${tall ? " tall" : ""}`} aria-label={t`Continue playing`}>
      {art && <SourcedImage key={art} className="backdrop-art" sources={heroSources(art)} alt="" priority onFail={() => {}} />}
      <div className="continue-inner">
        <h2 className="continue-title">
          {/* Its icon before its name. */}
          <BannerIcon src={entry.artwork ?? entry.libraryArt?.logo} name={name} />
          {name}
          {install && !install.local && <span className="continue-version">{versionLabel(install.version)}</span>}
        </h2>
        {/* Under the name, not a label over it: what this is, and when it was last played. */}
        <p className="continue-label">
          {played !== undefined ? (
            <>
              <Play size={12} fill="currentColor" aria-hidden="true" />
              <Trans>Continue playing</Trans>
              <span className="continue-meta">{playedAgo(played)}</span>
            </>
          ) : update ? (
            <>
              <CloudDownload size={12} aria-hidden="true" />
              <Trans comment="On a library banner: this app has an update waiting">Update available</Trans>
            </>
          ) : (
            <>
              <CloudDownload size={12} aria-hidden="true" />
              <Trans comment="On a library banner: this app had a release lately">Just updated</Trans>
              {latest.lastReleaseAt !== undefined && <span className="continue-meta">{updatedAgo(latest.lastReleaseAt)}</span>}
            </>
          )}
        </p>
        <div className="continue-action">
          {install && !jobs[entry.id] ? (
            <>
              <button type="button" className="primary continue-play" onClick={() => void play(entry.id)}>
                <Play size={16} fill="currentColor" aria-hidden="true" /> <Trans comment="Button: start the app">Play</Trans>
              </button>
              {update && (
                <button type="button" className="continue-update" onClick={() => void get(latest)}>
                  <CloudDownload size={16} aria-hidden="true" /> <Trans>Update to {newer}</Trans>
                </button>
              )}
            </>
          ) : (
            action
          )}
          <button type="button" className="continue-page" title={t`See it in the catalog`} aria-label={t`See ${name} in the catalog`} onClick={onOpen}>
            <Compass size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}

/** Each of the library's sorts' icons, in its dropdown's list. */
const SORT_ICONS: Record<LibrarySort, typeof Clock> = {
  recent: History,
  played: Clock,
  added: CalendarPlus,
  updated: RefreshCw,
  name: ArrowDownAZ,
  game: Gamepad2,
  rating: Star,
  installed: HardDrive,
};

/** How a filter reads on its chip, here and in the catalog's. */
export function filterLabel(key: "console" | "projectType" | OneFilter, value: string, consoleNames: Record<string, string>) {
  if (key === "console") {
    if (!value.startsWith("maker:")) return consoleNames[value] ?? value.toUpperCase();
    const brand = value.slice(6);
    return brand === "OtherPlatforms" ? t`All other platforms` : t`All ${brand}`;
  }
  if (key === "projectType") return PROJECT_TYPES[value] ? i18n._(PROJECT_TYPES[value]) : value;
  if (key === "ai") return AI[value] && i18n._(AI[value]);
  if (key === "installed") return value === "yes" ? t`Installed` : t`Not installed`;
  if (key === "managed") return value === "manual" ? t`Manually managed` : t`Managed by Quiver`;
  if (key === "hidden") return value === "only" ? t`Hidden apps only` : t`Hidden apps shown`;
  if (key === "playlists") return value === "none" ? t`Not in a playlist` : t`In a playlist`;
  return tagLabel(value);
}

/**
 * The catalog's filters, over the apps at hand: their consoles, kinds and
 * tags. As `pills` (the library's filter row), each is a compact dropdown,
 * removable once it's on; `all: false` shows only the ones on.
 */
/** The library's filters with one choice each, a dropdown's. */
type OneFilter = "ai" | "tag" | "installed" | "managed" | "hidden" | "playlists";
/** The library's filters with several choices, a list to tick. */
type ManyFilter = "consoles" | "projectTypes";

/** The consoles to pick from, each maker's under its name, its "All Nintendo" first, as Browse's and the website's are. */
export function consoleOptions(consoles: { id: string; name: string; brand: string }[], consoleNames: Record<string, string>): MultiOption[] {
  const brands = [...new Set(consoles.map((c) => c.brand))];
  return brands.flatMap((brand) => {
    const group = brand === "OtherPlatforms" ? t`Other platforms` : brand;
    return [
      { value: `maker:${brand}`, label: brand === "OtherPlatforms" ? t`All other platforms` : t({ message: `All ${brand}`, comment: "Every console a maker made, as in All Nintendo" }), group },
      ...consoles.filter((c) => c.brand === brand).map((c) => ({ value: c.id, label: consoleNames[c.id] ?? c.name, group })),
    ];
  });
}

/** The project types to pick from. */
export const projectTypeOptions = (): MultiOption[] => Object.entries(PROJECT_TYPES).map(([value, name]) => ({ value, label: i18n._(name) }));

/** Several picks on a pill: each one's name, as its chip reads. */
export const pickedLabel = (key: "console" | "projectType", picked: readonly string[] | undefined, consoleNames: Record<string, string>) =>
  picked?.length ? picked.map((v) => filterLabel(key, v, consoleNames)).join(", ") : undefined;

function FilterFields({
  value,
  set,
  many,
  entries,
  ownTags = [],
  hiddenChoice = false,
  playlistChoice = false,
  pills,
}: {
  value: Filters;
  set: (key: OneFilter) => (e: { target: { value: string } }) => void;
  /** Sets a filter of several choices; none picked is off. */
  many: (key: ManyFilter, picked: string[]) => void;
  entries: Entry[];
  ownTags?: string[];
  /** The library's, where hidden apps can show with the rest: not a playlist's. */
  hiddenChoice?: boolean;
  /** The library's All, Updates and Hidden, with playlists to be on or not: not a playlist's own tab. */
  playlistChoice?: boolean;
  pills?: { all: boolean; clear: (key: keyof Filters) => void };
}) {
  const { consoles, consoleNames } = useLauncher();
  const here = new Set(entries.flatMap((e) => e.consoles ?? []));
  const present = consoles.filter((c) => here.has(c.id) || value.consoles?.includes(c.id));
  const tags = [...new Set([...entries.flatMap((e) => e.tags), ...ownTags, ...(value.tag ? [value.tag] : [])])].sort();
  /** What a filter's empty choice says: in full in a dialog, short on a pill. */
  const none = (full: string, short: string) => (pills ? short : full);
  const pill = (key: OneFilter, select: ReactNode) => {
    if (!pills) return select;
    const chosen = value[key];
    if (!chosen && !pills.all) return null;
    return (
      <FilterPill key={key} split on={chosen ? filterLabel(key, chosen, consoleNames) : undefined} onClear={() => pills.clear(key)}>
        {select}
      </FilterPill>
    );
  };
  /** A filter of several choices: a pill in a dialog too, its list ticked. */
  const list = (key: ManyFilter, label: string, any: string, options: MultiOption[]) => {
    const picked = value[key] ?? [];
    if (pills && !picked.length && !pills.all) return null;
    const on = pickedLabel(key === "consoles" ? "console" : "projectType", picked, consoleNames);
    return <MultiPill key={key} split={Boolean(pills)} label={label} text={pills ? label : (on ?? any)} on={on} onClear={() => many(key, [])} options={options} picked={picked} onChange={(next) => many(key, next)} />;
  };
  return (
    <>
      {list("consoles", t({ message: "System", comment: "Filter by the console or system an app is for" }), none(t`All systems`, t`System`), consoleOptions(present, consoleNames))}
      {list("projectTypes", t`Project type`, none(t`All project types`, t`Project type`), projectTypeOptions())}
      {pill(
        "ai",
        <select aria-label={t`AI use`} value={pills ? "" : (value.ai ?? "")} onChange={set("ai")}>
          <option value="">{none(t`Show all apps`, t`AI use`)}</option>
          <option value="no-generated">{t`Hide mostly AI-generated apps`}</option>
          <option value="no-ai">{t`Hide apps with any AI use`}</option>
        </select>,
      )}
      {pill(
        "tag",
        <select aria-label={t({ message: "Tag", comment: "Filter by one of an app's tags" })} value={pills ? "" : (value.tag ?? "")} onChange={set("tag")}>
          <option value="">{none(t({ message: "All tags" }), t({ message: "Tag", comment: "Filter by one of an app's tags" }))}</option>
          {tags.map((tag) => (
            <option key={tag} value={tag}>
              {tagLabel(tag)}
            </option>
          ))}
        </select>,
      )}
      {pill(
        "installed",
        <select aria-label={t({ message: "Installed", comment: "Filter by whether an app is installed" })} value={pills ? "" : (value.installed ?? "")} onChange={set("installed")}>
          <option value="">{none(t`Installed or not`, t({ message: "Installed", comment: "Filter by whether an app is installed" }))}</option>
          <option value="yes">{t`Installed only`}</option>
          <option value="no">{t`Not installed only`}</option>
        </select>,
      )}
      {pill(
        "managed",
        <select aria-label={t({ message: "Managed by", comment: "Filter by whether Quiver downloads and updates an app, or the player looks after it" })} value={pills ? "" : (value.managed ?? "")} onChange={set("managed")}>
          <option value="">{none(t`Any source`, t({ message: "Managed by", comment: "Filter by whether Quiver downloads and updates an app, or the player looks after it" }))}</option>
          <option value="quiver" title={t`Apps Quiver downloads and updates, from the catalog or a repository`}>
            {t`Managed by Quiver`}
          </option>
          <option value="manual" title={t`Apps added from this computer, which Quiver doesn't download or update`}>
            {t`Manually managed`}
          </option>
        </select>,
      )}
      {playlistChoice &&
        pill(
          "playlists",
          <select aria-label={t({ message: "Playlists", comment: "Filter by whether an app is on any of the player's playlists" })} value={pills ? "" : (value.playlists ?? "")} onChange={set("playlists")}>
            <option value="">{none(t({ message: "In a playlist or not", comment: "Playlists filter: off" }), t({ message: "Playlists", comment: "Filter by whether an app is on any of the player's playlists" }))}</option>
            <option value="some">{t({ message: "In a playlist", comment: "Playlists filter: apps on at least one of the player's playlists" })}</option>
            <option value="none">{t({ message: "Not in a playlist", comment: "Playlists filter: apps on none of the player's playlists, still to sort" })}</option>
          </select>,
        )}
      {hiddenChoice &&
        pill(
          "hidden",
          <select aria-label={t({ message: "Hidden apps", comment: "Filter: whether the apps the player hid from the library show" })} value={pills ? "" : (value.hidden ?? "")} onChange={set("hidden")}>
            <option value="">{none(t`Hide hidden apps`, t({ message: "Hidden apps", comment: "Filter: whether the apps the player hid from the library show" }))}</option>
            <option value="show">{t`Show hidden apps`}</option>
            <option value="only">{t`Only hidden apps`}</option>
          </select>,
        )}
    </>
  );
}

/**
 * One filter as a compact dropdown: tinted, with its own remove button, while
 * it's on (`on` names it for the button), as in the library's and the
 * catalog's filter rows.
 */
export function FilterPill({ on, onClear, children, split }: { on?: string; onClear: () => void; children: ReactNode; split?: boolean }) {
  // Split: the dropdown stays plain, its name on it; what's chosen is a light blue pill after it, to remove.
  if (split)
    return (
      <>
        <span className="pill">
          {children}
          <ChevronDown size={13} aria-hidden="true" />
        </span>
        {on && (
          <span className="filter-chip">
            <span className="pill-text">{on}</span>
            <button type="button" className="pill-clear" aria-label={t`Remove filter ${on}`} onClick={onClear}>
              <X size={12} />
            </button>
          </span>
        )}
      </>
    );
  return (
    <span className={`pill${on ? " on" : ""}`}>
      {children}
      {on ? (
        <button type="button" className="pill-clear" aria-label={t`Remove filter ${on}`} onClick={onClear}>
          <X size={12} />
        </button>
      ) : (
        <ChevronDown size={13} aria-hidden="true" />
      )}
    </span>
  );
}

/** One choice of a filter that takes several; `group` puts it under a heading, as a dropdown's optgroup. */
export type MultiOption = { value: string; label: string; group?: string };

/**
 * A filter that takes several choices, as the website's do: a pill like the
 * others whose list stays open while the player ticks them, by mouse, keys or
 * controller. `text` is what the pill says; `on`, set while it differs from the
 * default, tints it and gives it its remove button. `max`: no more can be ticked
 * once that many are.
 */
export function MultiPill({
  label,
  text,
  on,
  onClear,
  options,
  picked,
  onChange,
  max,
  split,
}: {
  label: string;
  text: string;
  split?: boolean;
  on?: string;
  onClear: () => void;
  options: MultiOption[];
  picked: readonly string[];
  onChange: (picked: string[]) => void;
  max?: number;
}) {
  const full = max !== undefined && picked.length >= max;
  // In the options' order, whichever order they were ticked in; a pick the list no longer has (its apps left the
  // library) stays, after them.
  const toggle = (value: string) => {
    const listed = options.map((o) => o.value);
    onChange(picked.includes(value) ? picked.filter((v) => v !== value) : [...listed.filter((v) => v === value || picked.includes(v)), ...picked.filter((v) => !listed.includes(v))]);
  };
  // Up and down go through the choices, round again at the end; the headings between them are passed over.
  const keys = (e: KeyEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>(":scope > [data-item]:not(:disabled)")];
    const i = items.indexOf(e.target as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  };
  return (
    <FilterPill on={on} onClear={onClear} split={split}>
      <Popover label={`${label}: ${text}`} panelLabel={label} role="menu" className="pill-button" panel="pill-menu" icon={<span className="pill-text">{text}</span>}>
        {() => (
          <div className="game-menu" data-arrows="" onKeyDown={keys}>
            {options.map((o, i) => {
              const ticked = picked.includes(o.value);
              return [
                o.group && o.group !== options[i - 1]?.group && (
                  <div key={`group:${o.group}`} role="presentation" className="pill-menu-group">
                    {o.group}
                  </div>
                ),
                <button key={o.value} type="button" role="menuitemcheckbox" data-item aria-checked={ticked} disabled={full && !ticked} onClick={() => toggle(o.value)}>
                  <span className="game-menu-check">{ticked && <Check size={14} />}</span>
                  {o.label}
                </button>,
              ];
            })}
          </div>
        )}
      </Popover>
    </FilterPill>
  );
}

/**
 * A button with a panel that floats above the page (so a scrolling row or a
 * card can't clip it), under the button or above it, or at a point `opener`
 * is called with (a right-click). Closes on Escape or Back, a click outside,
 * or focus moving away. Closing it puts focus back on its button or, opened
 * at a point, on what had focus then. A `bare` one has no button, only `opener`.
 */
export function Popover({
  label,
  icon,
  role,
  up,
  align,
  alignWith,
  className = "menu-button",
  panel: panelClass,
  panelLabel,
  opener,
  escape,
  bare,
  sheet,
  sheetBeside,
  sheetIcon,
  reopen,
  tipKey,
  tipHint,
  tipMouse,
  tipKey2,
  tipHint2,
  children,
}: {
  label: string;
  icon: ReactNode;
  role: "menu" | "group";
  up?: boolean;
  /** "end": the panel lines up with the button's right edge, for a button at the right of the page; "center": centred on the card the button is on (or the button). */
  align?: "end" | "center";
  /** With align "end": the panel lines up with the right edge of what this selector finds around the button (a row of tools) instead. */
  alignWith?: string;
  className?: string;
  /** More classes on the panel. */
  panel?: string;
  /** The panel's name, when it isn't the button's. */
  panelLabel?: string;
  /** Shown whole at the window's right edge, centred top to bottom, under a title bar with this title and an X. */
  sheet?: string;
  /** With `sheet`: shown beside what this selector finds around the button (the Sidebar layout's list), from the button's top, not at the window's right edge. */
  sheetBeside?: string;
  /** With `sheet`: an icon before its title. */
  sheetIcon?: ReactNode;
  /** Opens as it comes, when `at` was set just before (performance.now()): it takes over from one that went with the page it was on. `keys`: as if by a key. */
  reopen?: { at: number; keys: boolean };
  /** A second line in its tooltip (tooltips.ts): a mouse, what to press (Right-click) and what it does. */
  tipKey?: string;
  tipHint?: string;
  /** That line's mouse with its left button filled in, not its right. */
  tipMouse?: "left";
  /** A third line, a right-click's (tooltips.ts). */
  tipKey2?: string;
  tipHint2?: string;
  /** Set to a function that opens the panel at a point on the page, its first control focused. */
  opener?: { current: ((x: number, y: number) => void) | null };
  /** Set to a function that handles Escape or Back inside the panel first (a submenu closing), true when it did. */
  escape?: { current: (() => boolean) | null };
  bare?: boolean;
  /** Its contents, with a way to close it that puts focus back where it was. */
  children: (close: () => void) => ReactNode;
}) {
  // Where it's open; `keys`, opened by a key or a controller's button (a click with no mouse), not the mouse; `above`,
  // above its button, as tall as the room there; `over`, from that far down the window, over its button, where it fits
  // neither under it nor above it (a game's ports, from a card as tall as a phone's screen).
  const [at, setAt] = useState<{ left: number; right: number; top: number; bottom: number; center: number; point?: true; keys?: true; above?: number; over?: number; beside?: { left: number; top: number } } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // What had focus when it opened at a point.
  const back = useRef<HTMLElement | null>(null);
  const close = () => setAt(null);
  const refocus = () => (at?.point ? (back.current ?? button.current) : (button.current ?? back.current))?.focus({ preventScroll: true });
  const done = () => {
    if (panel.current?.contains(document.activeElement)) refocus();
    close();
  };
  useEffect(() => {
    if (!at) return;
    // A dialog opened from it (Dialog's `over`) counts as in it: it stays open under that.
    const over = (n: EventTarget | null) => n instanceof Element && Boolean(n.closest("[data-over-menu]"));
    const inside = (n: EventTarget | null) => n instanceof Node && Boolean(button.current?.contains(n) || panel.current?.contains(n) || over(n) || (n instanceof Element && Boolean(panel.current?.matches(".port-choice-panel") && n.closest(".card-menu-panel"))));
    const away = (e: MouseEvent) => !inside(e.target) && close();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || over(e.target)) return;
      // Only this closes: a page under it doesn't go back too.
      e.stopPropagation();
      if (escape?.current?.()) return;
      close();
      refocus();
    };
    // Focus moving away closes it: once it has settled somewhere else, not just left (a click on its padding, or a
    // test driver's blur before it focuses a field in it, leaves focus on nothing for a moment).
    let later: ReturnType<typeof setTimeout> | undefined;
    const blur = (e: Event) => {
      if (inside((e as FocusEvent).relatedTarget)) return;
      clearTimeout(later);
      later = setTimeout(() => {
        const now = document.activeElement;
        if (now && now !== document.body && !inside(now)) close();
      });
    };
    const nodes = [button.current, panel.current];
    window.addEventListener("mousedown", away);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    nodes.forEach((n) => n?.addEventListener("focusout", blur));
    return () => {
      clearTimeout(later);
      window.removeEventListener("mousedown", away);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", close);
      nodes.forEach((n) => n?.removeEventListener("focusout", blur));
    };
  }, [at]);
  // Under its button, unless `place` says otherwise (the layout effect below, once it's seen how tall it is).
  const open = (keys: boolean, place: { above?: true; over?: number } = {}) => {
    const r = button.current!.getBoundingClientRect();
    // The interface size zooms the page; the panel's position is set in unzoomed pixels (zoom.ts).
    const [z, box] = [boxZoom(), windowBox()];
    const card = (button.current!.closest(".entry-card") ?? button.current!).getBoundingClientRect();
    const edge = ((alignWith && button.current!.closest(alignWith)) || button.current!).getBoundingClientRect();
    const side = sheet && sheetBeside ? button.current!.closest(sheetBeside)?.getBoundingClientRect() : undefined;
    setAt({
      // Where there's room beside it for the panel (300px wide at least); else at the window's edge as before.
      ...(side && (box.width - side.right) / z >= 300 + 24 ? { beside: { left: side.right / z + 12, top: Math.max(12, r.top / z) } } : {}),
      center: (card.left + card.width / 2) / z,
      left: r.left / z,
      right: (box.width - edge.right) / z,
      top: r.bottom / z + 6,
      bottom: (box.height - r.top) / z + 6,
      ...(keys ? { keys: true } : {}),
      ...(place.above ? { above: (r.top - 14) / z } : {}),
      ...(place.over !== undefined ? { over: place.over } : {}),
    });
  };
  // Its button moved while it's open (the page around it changed: a download's strip came, a card's list grew), so it
  // goes with it rather than staying where it was, apart from it; it closes once its button is gone.
  useEffect(() => {
    if (!at || at.point || bare) return;
    const z = boxZoom();
    let frame = requestAnimationFrame(function follow() {
      const b = button.current;
      if (!b?.isConnected || !b.getClientRects().length) return close();
      const r = b.getBoundingClientRect();
      // Under it again, and placed again before it's seen (the layout effect below).
      if (Math.abs(r.bottom / z + 6 - at.top) > 0.5 || Math.abs(r.left / z - at.left) > 0.5) return open(Boolean(at.keys));
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!reopen || performance.now() - reopen.at > 1000 || !button.current?.getClientRects().length) return;
    reopen.at = -Infinity;
    open(reopen.keys);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (opener)
    opener.current = (x, y) => {
      if (!at) back.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // A point on the screen, as the pointer's is.
      const z = zoom();
      setAt({ center: x / z, left: x / z, right: (window.innerWidth - x) / z, top: y / z, bottom: (window.innerHeight - y) / z, point: true });
    };
  // Opened at a point (a right-click, a long press, a key), or from its button by a key or a controller, the first item
  // that can be picked takes focus (not one disabled, which can't), so keys and controllers work in it at once.
  // Once as it opens: not again as it follows its button.
  const opened = Boolean(at);
  useEffect(() => {
    if (!at?.point && !at?.keys) return;
    const first = panel.current?.querySelector<HTMLElement>(":is(button, input, select, textarea):not(:disabled), a[href], [tabindex]:not([tabindex='-1'])");
    first?.focus({ focusVisible: Boolean(at.keys) } as FocusOptions);
  }, [opened, at?.point && at, at?.keys]); // eslint-disable-line react-hooks/exhaustive-deps
  // Placed again (under its button, above it, kept inside the window): a controller's focus box in it goes with it.
  useEffect(() => void (at && haloMoved()), [at]);
  // Kept inside the window, before it's seen: a panel wider than what's beside its button (View, on a phone) went off the edge.
  useLayoutEffect(() => {
    const p = panel.current;
    if (!at || !p || sheet) return;
    // In a box's pixels (zoom.ts).
    const [z, box] = [boxZoom(), windowBox()];
    const room = box.width - 16;
    if (p.getBoundingClientRect().width > room) p.style.width = `${room / z}px`;
    const r = p.getBoundingClientRect();
    const shift = r.left < 8 ? 8 - r.left : r.right > box.width - 8 ? box.width - 8 - r.right : 0;
    // Its left set outright: no centring on its button left over (align "center"), or that half its width put it out again.
    if (shift) Object.assign(p.style, { left: `${(r.left + shift) / z}px`, right: "auto", transform: "none" });
    // Cut short under its button (a game's ports under a card low in the window), with more room above it: above it.
    // With hardly room either way (a card as tall as a phone's screen): over the button, as much as fits in the window.
    const b = button.current?.getBoundingClientRect();
    if (at.point || up || at.above !== undefined || at.over !== undefined || !b || (p.scrollHeight <= p.clientHeight + 1 && r.bottom <= box.height - 8)) return;
    const [below, above, tall] = [box.height - b.bottom - 14, b.top - 14, p.scrollHeight * z];
    if (Math.max(below, above) < Math.min(tall, 240)) open(Boolean(at.keys), { over: Math.max(8, Math.min(b.top, box.height - tall - 8)) / z });
    else if (above > below) open(Boolean(at.keys), { above: true });
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {!bare && (
        <button
          ref={button}
          // Not a form's submit button: one in a form (a filter in the playlist editor) opens its panel, not saves.
          type="button"
          className={className}
          aria-label={label}
          title={label}
          data-tip-key={tipKey}
          data-tip-hint={tipHint}
          data-tip-mouse={tipMouse}
          data-tip-key2={tipKey2}
          data-tip-hint2={tipHint2}
          aria-haspopup={role === "menu" ? "menu" : "true"}
          aria-expanded={Boolean(at)}
          // No mouse's click has a count of 0: Enter, Space, or a controller's Confirm (spatial.ts) pressed it.
          onClick={(e) => (at ? close() : open(e.detail === 0))}
        >
          {icon}
        </button>
      )}
      {at &&
        createPortal(
          <div
            ref={panel}
            tabIndex={-1}
            className={`menu floating${sheet ? " sheet" : ""}${up ? " up" : ""}${panelClass ? ` ${panelClass}` : ""}`}
            role={role}
            aria-label={panelLabel ?? label}
            style={
              sheet && at.beside
                ? { left: at.beside.left, top: at.beside.top, maxWidth: `calc(${window.innerWidth / zoom()}px - ${at.beside.left + 12}px)`, maxHeight: `calc(${window.innerHeight / zoom()}px - ${at.beside.top + 12}px - max(env(safe-area-inset-bottom, 0px), var(--pad-hints, 0px)))`, overflowY: "auto" }
                : sheet
                ? { left: "auto", right: 12, top: "50%", transform: "translateY(-50%)", maxHeight: `calc(${window.innerHeight / zoom()}px - 24px)`, overflowY: "auto" }
                : at.point
                ? { left: Math.max(8, Math.min(at.left, at.left + at.right - 230)), top: Math.max(8, Math.min(at.top, at.top + at.bottom - 380)) }
                : up
                  ? { left: Math.max(8, at.left - 200), bottom: at.bottom }
                  : at.above !== undefined
                    ? { ...(align === "center" ? { left: at.center, transform: "translateX(-50%)" } : align ? { left: "auto", right: Math.max(8, at.right) } : { left: at.left }), bottom: at.bottom, maxHeight: at.above, overflowY: "auto" }
                    : at.over !== undefined
                      ? { ...(align === "center" ? { left: at.center, transform: "translateX(-50%)" } : align ? { left: "auto", right: Math.max(8, at.right) } : { left: at.left }), top: at.over, maxHeight: window.innerHeight / zoom() - at.over - 8, overflowY: "auto" }
                      : {
                          ...(align === "center" ? { left: at.center, transform: "translateX(-50%)" } : align ? { left: "auto", right: Math.max(8, at.right) } : { left: at.left }),
                          top: at.top,
                          // No taller than the window below its button: a long panel (View, in a short window) scrolls inside.
                          // Above a phone's navigation bar and the controller hints too, or its last option sat under them.
                          maxHeight: `calc(${Math.max(160, window.innerHeight / zoom() - at.top - 8)}px - max(env(safe-area-inset-bottom, 0px), var(--pad-hints, 0px)))`,
                          overflowY: "auto",
                        }
            }
          >
            {sheet && (
              <div className="sheet-bar">
                <span className="sheet-title">
                  {sheetIcon}
                  {sheet}
                </span>
                <button type="button" className="sheet-close" aria-label={t`Close`} title={t`Close`} onClick={done}>
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            )}
            {children(done)}
          </div>,
          document.body,
        )}
    </>
  );
}

/** A small menu of actions behind one button. */
function Menu({ label, icon, items }: { label: string; icon: ReactNode; items: [string, () => void][] }) {
  return (
    <Popover label={label} icon={icon} role="menu">
      {(close) =>
        items.map(([text, act]) => (
          <button key={text} role="menuitem" onClick={() => (close(), act())}>
            {text}
          </button>
        ))
      }
    </Popover>
  );
}

/** At the top of a library card: which of the player's playlists the app is on, and a new one. */
export function PlaylistPicker({ id }: { id: string }) {
  return (
    <Popover label={t`Add to playlist`} icon={<ListPlus size={15} />} role="group" panelLabel={t`Playlists for this app`} align="end">
      {() => <OwnPlaylistChoices id={id} />}
    </Popover>
  );
}

/** The player's own playlists to put an app on, not those they follow: read once it's opened, not with each card drawn. */
function OwnPlaylistChoices({ id }: { id: string }) {
  const { collections } = useLauncher();
  return <PlaylistChoices id={id} playlists={collections.filter((c) => !c.follows)} />;
}

/** Puts an app on the player's playlists, or takes it off; a new playlist starts with it. Also on the app's page. */
export function PlaylistChoices({ id, playlists }: { id: string; playlists: Collection[] }) {
  const { saveCollection, collections } = useLauncher();
  const [name, setName] = useState("");
  const on = (c: Collection) => Boolean(c.apps?.includes(id));
  return (
    <>
      {playlists.map((c) => (
        <button
          key={c.key}
          type="button"
          className={`chip${on(c) ? " on" : ""}`}
          aria-pressed={on(c)}
          onClick={() => saveCollection({ ...c, apps: on(c) ? c.apps!.filter((a) => a !== id) : [...(c.apps ?? []), id] })}
        >
          {c.name}
        </button>
      ))}
      <form
        className="new-playlist"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          saveCollection({ key: newKey(), name: name.trim().slice(0, 60), tags: [], consoles: [], apps: [id], order: collections.length });
          setName("");
        }}
      >
        <input aria-label={t`New playlist`} placeholder={t`New playlist…`} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </form>
    </>
  );
}

/**
 * A dialog: closes on Escape or outside. With `over`, opened from a floating panel (Popover) that stays open under it:
 * shown over the panel, which leaves its clicks, focus and Escape to it; closed, the focus goes back to what had it.
 */
export function Dialog({ label, className, onClose, over, children }: { label: string; className?: string; onClose: () => void; over?: boolean; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    if (!over) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      // Unless something else took it as it closed (a download started from it, which closes the panel).
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body)) opener.focus({ preventScroll: true });
    };
  }, [over]);
  return (
    <div className={over ? "overlay over-menu" : "overlay"} data-over-menu={over ? "" : undefined} {...closesOutside(onClose)}>
      <section className={className ? `detail choose ${className}` : "detail choose"} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {children}
      </section>
    </div>
  );
}

/** Names a playlist and sets its filters. Without filters it holds only the apps picked for it. */
function PlaylistEditor({
  collection,
  picked,
  library,
  ownTags,
  on,
  onClose,
}: {
  collection: Collection;
  /** How many of the apps picked for it it shows: not one the player added and has since removed. */
  picked: number;
  library: Entry[];
  ownTags: string[];
  /** The apps a playlist like this one holds. */
  on: (c: Collection) => Entry[];
  onClose: (saved?: Collection) => void;
}) {
  const { saveCollection } = useLauncher();
  const [name, setName] = useState(collection.name);
  const [filters, setFilters] = useState<Filters>(fromPlaylist(collection));
  const [search, setSearch] = useState(collection.search ?? "");
  const [platform, setPlatform] = useState<Platform | undefined>(collection.platforms?.[0]);
  const [icon, setIcon] = useState(collection.icon);
  const isNew = !collection.name;
  const platforms = platform === collection.platforms?.[0] ? collection.platforms : platform && [platform];
  const set = (key: keyof Filters) => (e: { target: { value: string } }) => setFilters({ ...filters, [key]: e.target.value || undefined });
  const many = (key: "consoles" | "projectTypes", picked: string[]) => setFilters({ ...filters, [key]: picked.length ? picked : undefined });
  return (
    <Dialog label={isNew ? t`New playlist` : t`Edit playlist`} onClose={() => onClose()}>
      <form
        className="detail-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          // One tag shows here; a playlist with more keeps them unless that choice changes. Consoles and kinds show all.
          const was = fromPlaylist(collection);
          const next = toPlaylist(filters);
          const saved: Collection = {
            ...collection,
            ...next,
            name: name.trim().slice(0, 60),
            search: search.trim() || undefined,
            platforms,
            icon,
            tags: filters.tag === was.tag ? collection.tags : next.tags,
          };
          saveCollection(saved);
          onClose(saved);
        }}
      >
        <h2>{isNew ? t`New playlist` : t`Edit playlist`}</h2>
        <input autoFocus aria-label={t`Playlist name`} placeholder={t`Name, like Favourites`} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <p className="muted">
          {picked ? (
            <>
              <Plural value={picked} one="# app picked for it." other="# apps picked for it." />{" "}
            </>
          ) : (
            ""
          )}
          <Trans>Add apps from each app's menu. It also shows apps that match these filters:</Trans>
        </p>
        {/* Its filters as the library's are: pills, a tinted one on with its own ×, so the dropdowns and lists read as one row. */}
        <input
          className="playlist-words"
          aria-label={t({ message: "Names with", comment: "Filter: words the apps' names have" })}
          placeholder={t`Names with, like Zelda`}
          maxLength={60}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="filter-bar playlist-filters">
          <FilterPill on={platform && OS_NAMES[platform]} onClear={() => setPlatform(undefined)}>
            <select aria-label={t`Platform`} value={platform ?? ""} onChange={(e) => setPlatform((e.target.value || undefined) as Platform | undefined)}>
              <option value="">{t`All platforms`}</option>
              {PLATFORMS.map((os) => (
                <option key={os} value={os}>
                  {OS_NAMES[os]}
                </option>
              ))}
            </select>
          </FilterPill>
          <FilterFields value={filters} set={set} many={many} entries={library} ownTags={ownTags} pills={{ all: true, clear: (key) => setFilters({ ...filters, [key]: undefined }) }} />
        </div>
        <IconChoice entries={on({ ...collection, ...toPlaylist(filters), search, platforms })} value={icon} onChange={setIcon} />
        <div className="row">
          {/* Not until it has a name: no browser's "fill in this field" bubble. */}
          <button className="primary" disabled={!name.trim()}>
            <Trans comment="Saves a playlist">Save</Trans>
          </button>
          <button type="button" onClick={() => onClose()}>
            <Trans>Cancel</Trans>
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** A playlist's icon on its tab: one of its apps' icons. */
function PlaylistIcon({ entry }: { entry?: Entry }) {
  if (!entry) return null;
  return (
    <span className="playlist-icon" aria-hidden="true">
      <CardArt entry={entry} image="icon" />
    </span>
  );
}

/** Which of a playlist's apps gives it its icon: the first one, or one picked. */
function IconChoice({ entries, value, onChange }: { entries: Entry[]; value?: string; onChange: (id?: string) => void }) {
  if (!entries.length) return null;
  const shown = entries.slice(0, 24);
  // A picked app that left the playlist: back to the first.
  const chosen = shown.some((e) => e.id === value) ? value : undefined;
  return (
    <fieldset className="icon-choice">
      <legend className="muted">
        <Trans>Icon on its tab</Trans>
      </legend>
      <div role="radiogroup" aria-label={t`Icon on its tab`}>
        {shown.map((e, i) => {
          const checked = chosen ? e.id === chosen : i === 0;
          return (
            <button
              key={e.id}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={e.projectName}
              title={e.projectName}
              onClick={() => onChange(i === 0 ? undefined : e.id)}
            >
              <CardArt entry={e} image="icon" />
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Shares a playlist so anyone with the link can see and follow it; sharing again updates it. */
function ShareDialog({ collection: opened, entries, onSignIn, onClose }: { collection: Collection; entries: Entry[]; onSignIn: () => void; onClose: () => void }) {
  const { saveCollection, collections } = useLauncher();
  const { user, shareList, unshareList } = useAccount();
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // The playlist as it is now (signing in or syncing changes it), and its shared slug once shared.
  const collection = collections.find((c) => c.key === opened.key) ?? opened;
  const [sharedAs, setSharedAs] = useState<string | undefined>();
  const slug = sharedAs ?? collection.shared?.slug;
  const { client } = useLauncher();
  // A shared playlist's description, to show and keep when it's updated.
  useEffect(() => {
    if (!collection.shared?.slug) return;
    let live = true;
    client.sharedList(collection.shared.slug).then((l) => live && l?.description && setDescription(l.description), () => {});
    return () => void (live = false);
  }, [client, collection.shared?.slug]);
  const describe = (
    <textarea aria-label={t`Description`} maxLength={500} placeholder={t`What's it for? (optional)`} value={description} onChange={(e) => setDescription(e.target.value)} />
  );
  // Only catalog apps: those the player added themselves aren't shared.
  const shareable = entries.filter((e) => !isOwn(e.id));
  const count = shareable.length;
  const left = entries.length - shareable.length;
  const name = collection.name;
  const share = () => {
    setBusy(true);
    setMessage(null);
    shareList({ collectionKey: collection.key, name: collection.name, ...(description.trim() ? { description: description.trim() } : {}), apps: shareable.map((e) => ({ entryId: e.id })) })
      .then(
        (next) => (
          track("playlist_shared", { apps: shareable.length, update: next === slug }),
          setSharedAs(next),
          saveCollection({ ...collection, shared: { slug: next } }),
          setMessage(next === slug ? t`The shared playlist is up to date.` : null)
        ),
        (e) => setMessage(e instanceof Error ? e.message : String(e)),
      )
      .finally(() => setBusy(false));
  };
  return (
    <Dialog label={t`Share a playlist`} onClose={onClose}>
      <div className="detail-body share">
        <h2>{slug ? t`${name} is shared` : t`Share ${name}`}</h2>
        {!user ? (
          <>
            <p className="muted">
              <Trans>Sign in to share a playlist others can add to their library.</Trans>
            </p>
            <button className="primary" onClick={() => (onClose(), onSignIn())}>
              <Trans>Sign in</Trans>
            </button>
          </>
        ) : slug ? (
          <>
            <p className="muted">
              <Trans>Anyone with the link can see it on quiverlauncher.com and add it to their library. Changes you make here reach them when you update it.</Trans>
            </p>
            <input readOnly aria-label={t`Shared playlist link`} value={listUrl(slug)} onFocus={(e) => e.target.select()} />
            {describe}
            <div className="row">
              <button className="primary" onClick={() => void navigator.clipboard?.writeText(listUrl(slug)).then(() => setMessage(t`Link copied.`))}>
                <Trans>Copy link</Trans>
              </button>
              <button disabled={busy} onClick={share}>
                <Trans>Update shared playlist</Trans>
              </button>
              <button
                className="danger"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  unshareList(slug).then(
                    () => (setSharedAs(undefined), saveCollection({ ...collection, shared: undefined }), onClose()),
                    () => (setMessage(t`Couldn't stop sharing it. Try again.`), setBusy(false)),
                  );
                }}
              >
                <Trans>Stop sharing</Trans>
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              <Plural
                value={count}
                one="Puts its # app on a page anyone with the link can see, and add to their library."
                other="Puts its # apps on a page anyone with the link can see, and add to their library."
              />
              {left ? (
                <>
                  {" "}
                  <Plural value={left} one="# you added yourself isn't shared." other="# you added yourself aren't shared." />
                </>
              ) : (
                ""
              )}
            </p>
            {describe}
            <button className="primary" disabled={busy || !shareable.length} onClick={share}>
              <Trans comment="Shares a playlist">Share</Trans>
            </button>
          </>
        )}
        {message && <p className="muted" role="status">{message}</p>}
        <button onClick={onClose}>
          <Trans comment="Closes a dialog">Done</Trans>
        </button>
      </div>
    </Dialog>
  );
}

/** Adds a playlist someone shared, from its link, as one that follows theirs. */
function FollowDialog({ onClose }: { onClose: (key?: string) => void }) {
  const { client, collections, saveCollection } = useLauncher();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<SharedList | null>(null);
  if (!list)
    return (
      <Dialog label={t`Add a shared playlist`} onClose={() => onClose()}>
        <form
          className="detail-body"
          onSubmit={(e) => {
            e.preventDefault();
            const slug = listSlug(input);
            if (!slug) return setError(t`Paste the playlist's link, like quiverlauncher.com/lists/…`);
            setBusy(true);
            setError(null);
            client.sharedList(slug).then(
              (l) => (setBusy(false), l ? setList(l) : setError(t`That playlist isn't shared any more, or the link is wrong.`)),
              () => (setBusy(false), setError(t`Couldn't reach quiverlauncher.com. Check your connection and try again.`)),
            );
          }}
        >
          <h2>
            <Trans>Add a shared playlist</Trans>
          </h2>
          <p className="muted">
            <Trans>Someone shared a playlist? Paste its link to add it to your library. It stays up to date with theirs.</Trans>
          </p>
          <input autoFocus aria-label={t`Shared playlist link`} placeholder="https://quiverlauncher.com/lists/…" value={input} onChange={(e) => setInput(e.target.value)} />
          {error && <p className="job-error">{error}</p>}
          <button className="primary" disabled={busy || !input.trim()}>
            {busy ? t`Looking it up…` : t`Look it up`}
          </button>
        </form>
      </Dialog>
    );
  const apps = list.items.flatMap((i) => (i.kind === "entry" ? [i.entry] : []));
  const existing = collections.find((c) => c.follows === list.slug);
  const owner = list.owner.name;
  const count = apps.length;
  const more = apps.length - 8;
  return (
    <Dialog label={t`Add a shared playlist`} onClose={() => onClose()}>
      <div className="detail-body">
        <h2>{list.name}</h2>
        <p className="muted">{t`A playlist by ${owner} · ${plural(count, { one: "# app", other: "# apps" })}`}</p>
        {list.description && <p>{list.description}</p>}
        <ul className="list-preview">
          {apps.slice(0, 8).map((e) => (
            <li key={e.id}>{e.projectName}</li>
          ))}
          {more > 0 && (
            <li className="muted">
              <Plural value={more} one="and # more" other="and # more" />
            </li>
          )}
        </ul>
        <p className="muted">
          <Trans comment="Get is the label of the button that installs an app">Apps you don't have yet show with Get; nothing downloads until you press it.</Trans>
        </p>
        <button
          className="primary"
          onClick={() => {
            if (existing) return onClose(existing.key);
            const playlist: Collection = { key: newKey(), name: list.name.slice(0, 60), tags: [], consoles: [], follows: list.slug, order: collections.length };
            saveCollection(playlist);
            onClose(playlist.key);
          }}
        >
          {existing ? t`Open it` : t`Add to my library`}
        </button>
      </div>
    </Dialog>
  );
}
