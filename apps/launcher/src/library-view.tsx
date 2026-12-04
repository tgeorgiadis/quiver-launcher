/**
 * The library's view options (view.ts): the controls, in the library's View
 * menu and in Settings, and the picture a box art or icon card shows.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { GameTile, LibraryTile } from "./library-tile";
import { Popover } from "./library";
import { SettingsGroup } from "./settings-heading";
import { BackgroundOptions } from "./library-background-setting";
import { AlignLeft, Tag, ThumbsUp, CalendarClock, RefreshCw, Monitor, Bot, CircleCheck, CircleArrowUp, SlidersHorizontal, Image as ImageIcon, Blend, AppWindow, Play, CircleOff, Sparkles, Circle, Waves, Palette, MousePointer2, Droplets, SunDim, Hash, Search, Pin, ListChecks, Type, GalleryHorizontal, ListVideo, SquareStack, ArrowDownToLine, PanelBottom, SquareDashed, Folder, CaseSensitive, Check, Group, ChevronDown, EyeOff, Gamepad2, Ghost, Layers, Grid2x2, Grid3x3, LayoutGrid, List, PanelLeft, PanelTop, RectangleHorizontal, RectangleVertical, Square, MousePointerClick, PaintBucket, Layers2, Gauge, Repeat } from "lucide-react";
import { msg, plural, t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";
import { i18n } from "@quiverlauncher/i18n";
import type { Entry } from "@quiverlauncher/api";
import { CARD_DETAILS, EntryCardContent, OS_ICONS, OS_NAMES, blurSource, boxOf, cardSources, coverOf, imageLoading, type CardDetail, type CardLook } from "@quiverlauncher/ui";
import { LauncherOverride, catalogOs, tvModeOn, useLauncher, type CatalogEntry, type Install } from "./store";
import { PICTURE_OPACITY, backgroundLevel, backgroundMode, backgroundSpeed, backgroundTint, useBackgroundImage } from "./library-background";
import { CARD_LOOKS, DETAIL_NAMES, browseCardsOf, sampleEntry, savedBrowseCards, type BrowseCards } from "./browse-cards";
import { PLATFORMS, platformsOf, savedPlatforms, type Platform } from "./platforms";
import { SIDEBAR_SIZES } from "./sidebar";
import { GRID_GROUP_BYS, GROUP_BYS, GROUP_COLORS, gridGroupBy, isGroupBy, type GroupBy } from "./group";
import { libraryGridClass, libraryGridStyle, CARD_FONTS, cardFontFamily, CARD_IMAGES, CARD_SCALE, LAYOUTS, LIBRARY_DETAILS, NAME_ORDERS, NAME_LINES, PLAYLISTS_PLACES, BANNER_PLACES, BANNER_SCROLLS, BANNER_SHOWS, BANNER_SLIDES, SIDEBAR_MIN_WIDTH, TV_VIEW, artFor, savedView, viewOf, type CardClick, type CardImage, type CardSize, type LibraryDetail, type LibraryView, type PlaylistsPlace } from "./view";
import { usePads } from "./pad-hints";

/** The library page's own boxes, not its background (nor what holds it): what fades as its layout changes. */
function libraryBoxes(el: Element): HTMLElement[] {
  return [...el.children].flatMap((c) =>
    c.matches(".library-background, .svg-defs, [hidden]")
      ? []
      : c.querySelector(".library-background") || getComputedStyle(c).display === "contents"
        ? libraryBoxes(c)
        : [c as HTMLElement],
  );
}

/**
 * The library's contents fading out (and [data-library-swap] on the root, which keeps what the new layout brings
 * hidden, app.css), or back in once it's changed: each box's opacity, so the background behind them stays.
 */
function fadeLibrary(way: "out" | "in") {
  const root = document.documentElement;
  const main = document.querySelector(".shell > main");
  const boxes = main ? libraryBoxes(main) : [];
  for (const box of boxes) Object.assign(box.style, { transition: "opacity 0.25s ease", opacity: "0" });
  if (way === "out") return void (root.dataset.librarySwap = "");
  delete root.dataset.librarySwap;
  requestAnimationFrame(() => {
    for (const box of boxes) box.style.opacity = "";
    setTimeout(() => boxes.forEach((box) => box.style.opacity || (box.style.transition = "")), 300);
  });
}

/** This computer's library view, and a way to change it. */
export function useLibraryView() {
  const { settings, setSettings, config } = useLauncher();
  const saved = viewOf(settings.library);
  const tv = tvModeOn(settings, config);
  // Single row with a controller: the Single row layout while one's connected. Going into or out of Single row, by that
  // or by Layout, the page's contents fade out, change, and fade back in, its background staying as it is (fadeLibrary);
  // at once with Reduce motion.
  const pads = usePads();
  const target: LibraryView["layout"] = saved.rowOnPad && !tv && pads.length > 0 ? "row" : saved.layout;
  const [layoutNow, setLayoutNow] = useState(target);
  useEffect(() => {
    if (target === layoutNow) return;
    if ((target !== "row" && layoutNow !== "row") || matchMedia("(prefers-reduced-motion: reduce)").matches) return setLayoutNow(target);
    // One fade for the page, however many of this hook change their layout with it.
    const lead = !document.documentElement.hasAttribute("data-library-swap");
    if (lead) fadeLibrary("out");
    let done = false;
    const timer = setTimeout(() => {
      done = true;
      setLayoutNow(target);
      if (lead) requestAnimationFrame(() => requestAnimationFrame(() => fadeLibrary("in")));
    }, 250);
    return () => {
      clearTimeout(timer);
      if (lead && !done) fadeLibrary("in");
    };
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = layoutNow === saved.layout ? saved : { ...saved, layout: layoutNow };
  // TV mode keeps the player's None for the playlists: it shows none there either.
  const view = tv ? { ...saved, ...TV_VIEW, ...(saved.playlists === "none" ? { playlists: "none" as const } : {}) } : shown;
  return {
    view,
    // Sections by console were a switch before there were other sections.
    groupBy: isGroupBy(settings.groupBy) ? settings.groupBy : settings.byConsole ? ("console" as const) : undefined,
    /** `groupBy: null` puts the library in one piece again. */
    set: (next: Partial<LibraryView> & { groupBy?: GroupBy | null }) => {
      const { groupBy, ...rest } = next;
      const { byConsole: _, groupBy: __, ...others } = settings;
      // The grouping it had, kept for a right-click on Group by's icon to bring back.
      const was = isGroupBy(settings.groupBy) ? settings.groupBy : settings.byConsole ? "console" : undefined;
      setSettings({
        ...(groupBy === undefined ? settings : { ...others, ...(groupBy ? { groupBy } : {}), ...(was ? { lastGroupBy: was } : {}) }),
        library: savedView({ ...saved, ...rest }),
      });
    },
  };
}

/**
 * The library's sections, a menu of their own beside Sort; the grid's without sections by game (group.ts). In a grid,
 * under a line, a switch for a row of its own for each first letter, in each section (when it's sorted by name).
 */
/** How the library is grouped, in a word, beside Group by's icon in the search bar. */
const GROUP_WORDS: Record<GroupBy, MessageDescriptor> = {
  console: msg({ message: "Console", comment: "Beside the library's Group by icon, one word: grouped by console" }),
  maker: msg({ message: "Maker", comment: "Beside the library's Group by icon, one word: grouped by console maker" }),
  game: msg({ message: "Game", comment: "Beside the library's Group by icon, one word: grouped by game" }),
  developer: msg({ message: "Dev", comment: "Beside the library's Group by icon, one word: grouped by developer (short for developer)" }),
  letter: msg({ message: "Letter", comment: "Beside the library's Group by icon, one word: grouped by first letter" }),
  status: msg({ message: "Status", comment: "Beside the library's Group by icon, one word: grouped by installed status" }),
};

export function GroupBySelect({ grid, inSearch }: { grid?: boolean; inSearch?: boolean }) {
  const { view, groupBy: picked, set } = useLibraryView();
  const { settings, setSettings } = useLauncher();
  const groupBy = grid ? gridGroupBy(picked) : picked;
  const options = grid ? GRID_GROUP_BYS : GROUP_BYS;
  // A row for each letter needs the library sorted by a name: turned on, it's sorted by the game's, unless it is by a name already.
  const letterRows = (on: boolean) => {
    const byName = settings.librarySort === "name" || settings.librarySort === "game";
    setSettings({ ...settings, ...(on && !byName ? { librarySort: "game" } : {}), library: savedView({ ...viewOf(settings.library), letterRows: on }) });
  };
  const name = options.find(([value]) => value === (groupBy ?? ""))?.[1];
  // A mouse's click on the button: groups off, or back to the last way they were grouped (by console at first). Keys
  // and a controller (a click with a count of 0) still open its options, as a right-click does.
  const toggle = (e: ReactMouseEvent) => {
    if (e.detail === 0 || !(e.target instanceof Element) || !e.target.closest("button[aria-haspopup]") || e.currentTarget.querySelector("button[aria-expanded='true']")) return;
    e.preventDefault();
    e.stopPropagation();
    const last = isGroupBy(settings.lastGroupBy) && (!grid || gridGroupBy(settings.lastGroupBy)) ? settings.lastGroupBy : "console";
    set({ groupBy: groupBy ? null : last });
  };
  return (
    <span
      className="group-by-toggle"
      onClickCapture={toggle}
      // A right-click: its options, as the button's own click (with a count of 0) opens them.
      onContextMenu={(e) => {
        e.preventDefault();
        e.currentTarget.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.click();
      }}
    >
    <Popover
      label={t`Group by`}
      tipKey={t({ message: "Click", comment: "In Group by's tooltip, beside a mouse: clicking the button…" })}
      tipHint={t({ message: "On / off", comment: "In Group by's tooltip, after Click: turns the groups off, or back on as they were" })}
      tipMouse="left"
      tipKey2={t({ message: "Right-click", comment: "In Group by's tooltip, beside a mouse: right-clicking the button…" })}
      tipHint2={t({ message: "Options", comment: "In Group by's tooltip, after Right-click: opens Group by's options" })}
      role="group"
      className={inSearch ? `search-filters search-groups${groupBy ? " on filled with-word" : ""}` : `group-by-button${groupBy ? " on" : ""}`}
      panel="view-panel group-by-panel"
      icon={
        inSearch ? (
          <>
            {/* How they're grouped, in a word, after the icon (app.css): part of the same button, so a right-click on it opens the options too. */}
            {groupBy && <span className="group-word">{i18n._(GROUP_WORDS[groupBy])}</span>}
            <Folder size={16} aria-hidden="true" />
          </>
        ) : (
        <>
          <Group size={15} aria-hidden="true" />
          <span>{name ? i18n._(name) : t`Group by`}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </>
        )
      }
    >
      {(close) => (
        <div className="view-options">
          {/* A title with an icon, as the other menus have. */}
          <div className="menu-title" aria-hidden="true">
            <Folder size={13} aria-hidden="true" />
            {t({ message: "Group options", comment: "Title at the top of the library's Group by menu" })}
          </div>
          <hr className="menu-divider" />
          {options.map(([value, label], i) => {
            const on = (groupBy ?? "") === value;
            return [
              // No groups, then a line, then the ways to group.
              value === "" ? null : i === 1 ? <hr key="no-groups-divider" className="view-divider" /> : null,
              <button key={value} type="button" className={`group-choice${on ? " on" : ""}`} aria-pressed={on} onClick={() => (set({ groupBy: isGroupBy(value) ? value : null }), close())}>
                {on ? <Check size={15} aria-hidden="true" /> : <span className="menu-check-space" aria-hidden="true" />}
                {i18n._(label)}
              </button>,
            ];
          })}
          {grid && <hr className="view-divider" />}
          {grid && (
            <label className="toggle" data-tip={t({ message: "Each first letter starts a row of its own, in each group. It needs the library sorted by a name, so turning it on sorts it by the game's name.", comment: "Tooltip in the library's View options: A new row for each letter, in Group by" })}>
              <input type="checkbox" checked={view.letterRows} onChange={(e) => letterRows(e.target.checked)} />
              <span className="toggle-text">
                <CaseSensitive size={15} aria-hidden="true" />
                <Trans comment="Library Group by menu: sorted by name, each first letter starts a row of its own">A new row for each letter</Trans>
              </span>
            </label>
          )}
          {/* Each group on one row that slides sideways, with arrows (group-row.tsx). On at first. */}
          {grid && (
            <label className="toggle" data-tip={t({ message: "Each group's apps on one row, cut at the edges where there are more: the arrows at its ends slide it along.", comment: "Tooltip in the library's Group by menu: Single row groups" })}>
              <input type="checkbox" checked={view.groupRow} onChange={(e) => set({ groupRow: e.target.checked })} />
              <span className="toggle-text">
                <GalleryHorizontal size={15} aria-hidden="true" />
                <Trans comment="Library Group by menu: each group's apps on one row that slides sideways">Single row groups</Trans>
              </span>
            </label>
          )}
          {/* How each group looks: an icon before its name, a box behind it and its apps. Optional, off at first. */}
          {grid && (
            <label className="toggle" data-tip={t({ message: "An icon before each group's name. For now every group has the same one.", comment: "Tooltip in the library's Group by menu: Show group icons" })}>
              <input type="checkbox" checked={view.groupIcons} onChange={(e) => set({ groupIcons: e.target.checked })} />
              <span className="toggle-text">
                <Folder size={15} aria-hidden="true" />
                <Trans comment="Library Group by menu: an icon before each group's name">Show group icons</Trans>
              </span>
            </label>
          )}
          {grid && (
            <label className="toggle" data-tip={t({ message: "A rounded box behind each group, its name and all its apps, so the groups stand apart.", comment: "Tooltip in the library's Group by menu: Group backgrounds" })}>
              <input type="checkbox" checked={view.groupBoxes} onChange={(e) => set({ groupBoxes: e.target.checked })} />
              <span className="toggle-text">
                <SquareDashed size={15} aria-hidden="true" />
                <Trans comment="Library Group by menu: a box behind each group, its name and its apps">Group backgrounds</Trans>
              </span>
            </label>
          )}
          {grid && (
            <label className="toggle" data-tip={t({ message: "A drop shadow behind each group's box. Not on Transparent groups, which have none.", comment: "Tooltip in the library's Group by menu: Group shadows" })}>
              <input type="checkbox" checked={view.groupShadow} onChange={(e) => set({ groupShadow: e.target.checked })} />
              <span className="toggle-text">
                <Layers2 size={15} aria-hidden="true" />
                <Trans comment="Library Group by menu: a drop shadow behind each group's box">Group shadows</Trans>
              </span>
            </label>
          )}
          {grid && (
            <label className="toggle" data-tip={t({ message: "Pointing anywhere on a group's name row lights the group. Off, only its icon, name, number and arrow do.", comment: "Tooltip in the library's Group by menu: Name row hover" })}>
              <input type="checkbox" checked={view.groupRowHover} onChange={(e) => set({ groupRowHover: e.target.checked })} />
              <span className="toggle-text">
                <MousePointer2 size={15} aria-hidden="true" />
                <Trans comment="Library Group by menu: the whole of a group's name row reacts to the pointer, not only its name">Name row hover</Trans>
              </span>
            </label>
          )}
          {grid && (
            <label className="toggle" data-tip={t({ message: "Consoles' groups under their short names: Nintendo DS is DS, Nintendo 64 is N64, PlayStation 2 is PS2.", comment: "Tooltip in the library's Group by menu: Shorten names" })}>
              <input type="checkbox" checked={view.shortNames} onChange={(e) => set({ shortNames: e.target.checked })} />
              <span className="toggle-text">
                <Type size={15} aria-hidden="true" />
                <Trans comment="Library Group by menu: consoles' groups under their short names (DS, N64, PS2)">Shorten names</Trans>
              </span>
            </label>
          )}
          {grid && (
            <label className="toggle" data-tip={t({ message: "How many apps each group has, in a circle after its name.", comment: "Tooltip in the library's Group by menu: Show number of titles" })}>
              <input type="checkbox" checked={view.groupCounts} onChange={(e) => set({ groupCounts: e.target.checked })} />
              <span className="toggle-text">
                <Hash size={15} aria-hidden="true" />
                <Trans comment="Library Group by menu: how many apps each group has, in a circle after its name">Show number of titles</Trans>
              </span>
            </label>
          )}
        </div>
      )}
    </Popover>
    </span>
  );
}

/**
 * Whether the List layout fits: a window wide enough, at the interface
 * size, for the list beside an app's page, and not a phone or tablet. The
 * grid's playlists panel goes by the same.
 */
export function useSidebarFits() {
  const { config, settings } = useLauncher();
  // The interface size zooms the page by its scale.
  const scale = settings.scale ?? 1;
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const wide = width / scale >= SIDEBAR_MIN_WIDTH;
  return wide && config.os !== "android" && config.os !== "ios";
}

/**
 * Layout, card image, card size, names and what the cards show with them; in Settings and on a phone, the library's
 * sections too (elsewhere the library has them beside Sort).
 */
export function ViewOptions({ groups, inSettings, part }: { groups?: boolean; inSettings?: boolean; part?: "library" | "cards" }) {
  const { view, set } = useLibraryView();
  const { settings, setSettings, config } = useLauncher();
  const fits = useSidebarFits();
  // In the menu, one section open at a time: opening another folds the one that was open.
  // In Settings the same, all folded at first and not remembered.
  const [openSection, setOpenSection] = useState<string | null>(() => (inSettings ? null : (openSections()[0] ?? null)));
  // In Settings, Library look (banners, search bar, playlists) and Library cards look are apart, each with its preview.
  // In Settings, the section under the pointer, for the preview while none is open.
  const [hoverSection, setHoverSection] = useState<string | null>(null);
  // While Settings' Card hover is open, the preview's cards look as under the pointer, so its options show on all of them.
  useEffect(() => {
    if (!inSettings || openSection !== "card-hover") return;
    const mark = () => document.querySelectorAll(".library-card-sample .library-tile:not([data-focus])").forEach((tile) => tile.setAttribute("data-focus", "show"));
    mark();
    const cards = new MutationObserver(mark);
    cards.observe(document.body, { childList: true, subtree: true });
    return () => {
      cards.disconnect();
      document.querySelectorAll('.library-card-sample .library-tile[data-focus="show"]').forEach((tile) => tile.removeAttribute("data-focus"));
    };
  }, [openSection, inSettings]);
  const showLibrary = !inSettings || part !== "cards";
  const showCards = !inSettings || part !== "library";
  // TV mode's look decides these (TV_VIEW); the player's choices are kept for when it's left.
  const tv = tvModeOn(settings, config);
  // Where the sidebar doesn't fit, the library is a grid; the choice is kept for a wider window.
  const layout = view.layout === "sidebar" && !fits ? "grid" : view.layout;
  const cards = layout !== "sidebar";
  // What goes with a card's names: always there, so it's found, but faded and not to be changed while names are off
  // (a card without them has the art alone). Large name too while each game has one card, which has the game's name.
  const namesOff = !view.names;
  const marks = cards && (
    <>
      <label className="toggle" data-tip={t({ message: "A small tick beside the name of an app installed on this computer.", comment: "Tooltip in the library's View options: Show installed" })}>
        <input type="checkbox" checked={view.installedMarks} onChange={(e) => set({ installedMarks: e.target.checked })} />
        <span className="toggle-text">
          <CircleCheck size={14} aria-hidden="true" />
          <Trans comment="Library view option: a small tick beside the name of an app installed on this computer">Show installed</Trans>
        </span>
      </label>
      <label className="toggle" data-tip={t({ message: "A small mark beside the name of an app with an update waiting.", comment: "Tooltip in the library's View options: Show updates" })}>
        <input type="checkbox" checked={view.marks} onChange={(e) => set({ marks: e.target.checked })} />
        <span className="toggle-text">
          <CircleArrowUp size={14} aria-hidden="true" />
          <Trans comment="Library view option: a small mark beside the name of an app with an update waiting">Show updates</Trans>
        </span>
      </label>
    </>
  );
  const details = cards && (
    // Show installed and Show updates last in the same list, as rows like the rest (they don't need Names).
    <fieldset className="view-fieldset" data-tip={t({ message: "What shows with a card's name, such as its icon, subtitle or rating. It needs Names.", comment: "Tooltip in the library's View options: Show on cards" })}>
      <DetailChoice options={LIBRARY_DETAILS} value={view.details} onChange={(details) => set({ details })} names={LIBRARY_DETAIL_NAMES} icons={LIBRARY_DETAIL_ICONS} titleIcon={<ListChecks size={13} aria-hidden="true" />} noTitle off={namesOff}>
        {marks}
      </DetailChoice>
    </fieldset>
  );
  // Off, on the card's picture, or under it: as the card's picture is picked, three side by side.
  const namesPlace = !view.names ? "off" : view.namesInside ? "inside" : "below";
  const showNames = cards && (
    <Choice
      bare
      label={t({ message: "Names", comment: "Library view option: where cards show their names: Off, Inside (on the picture) or Below (under it)" })}
      labelIcon={<Type size={13} aria-hidden="true" />}
      options={NAME_PLACES}
      icons={NAME_PLACE_ICONS}
      value={namesPlace}
      onChange={(place) => set({ names: place !== "off", namesInside: place === "inside" })}
      tip={t({ message: "Where each card shows its name: not at all, in a band on its picture, or under it. While it's off, cards show the picture alone, so the options under it and Details can't be changed.", comment: "Tooltip in the library's View options: Show names" })}
    />
  );
  // Under Names: how many lines a name takes.
  const nameOptions = cards && (
    <fieldset className="view-fieldset" disabled={namesOff}>
      <Choice
        bare
        label={t({ message: "Name lines", comment: "Library view option: a card's name on one line, two, or in full" })}
        options={NAME_LINES}
        value={view.nameLines}
        onChange={(nameLines) => set({ nameLines, wrapNames: nameLines === "full" })}
        tip={t({ message: "Single line cuts a long name short with …, Two lines after its second line, and Full shows it all, on as many lines as it takes. It needs Names.", comment: "Tooltip in the library's View options: Name lines" })}
      />
    </fieldset>
  );
  // First under Names, and there with names off too: the name the library sorts by name with, the game's or the app's.
  const largeName = cards && (
    <Choice
      bare
      label={t`Large name`}
      options={NAME_ORDERS}
      value={view.nameOrder}
      onChange={(nameOrder) => set({ nameOrder })}
      tip={t({ message: "Which name is the large one on a card, and the one sorting by name goes by: the game's or the app's. Cards that combine a game's apps show the selected app's name, else the game's.", comment: "Tooltip in the library's View options: Large name" })}
    />
  );
  // The font of the cards' names, in a dropdown: each choice written in its own font.
  const fontChoice = cards && (
    <div className="view-choice inline-choice">
      <span className="view-label with-icon">
        <CaseSensitive size={15} aria-hidden="true" />
        <Trans comment="Library view option: the font of the cards' names">Font</Trans>
      </span>
      <select className="view-select card-fonts" aria-label={t({ message: "Font", comment: "Library view option: the font of the cards' names" })} value={view.cardFont} style={{ fontFamily: cardFontFamily(view.cardFont) }} onChange={(e) => set({ cardFont: e.target.value as LibraryView["cardFont"] })}>
        {CARD_FONTS.map(([font, name]) => (
          <option key={font} value={font} style={{ fontFamily: cardFontFamily(font) }}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
  const sectionsPicker = groups && (
    <div className="view-choice">
      <span className="view-label">
        <Trans comment="Library view option: how the library is split into sections">Sections</Trans>
      </span>
      <GroupBySelect grid={cards} />
    </div>
  );
  // The menu's: its sections' buttons in a grid at the top, the one picked's options under them (app.css's
  // .sectioned), one always picked: the one kept from last time if it's here, else the first.
  const listBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (inSettings || !listBox.current) return;
    const ids = [...listBox.current.querySelectorAll<HTMLElement>(":scope > .view-section")].map((s) => s.dataset.section);
    if (!openSection || !ids.includes(openSection)) setOpenSection(ids[0] ?? null);
  });
  const list = (
    <div ref={listBox} className={inSettings ? "view-options" : "view-options sectioned"} style={inSettings ? undefined : { gridTemplateRows: `repeat(${showCards && cards ? 5 : 3}, auto) 1fr` }}>
      {/* The window's title, with its icon, over its sections' buttons (a sheet has its own title bar instead: app.css). */}
      {!inSettings && (
        <div className="view-options-title" aria-hidden="true">
          <SlidersHorizontal size={16} />
          {t({ message: "Library look", comment: "The library's button, and the window it opens, for how the library looks: as Settings' Library look" })}
        </div>
      )}
      {/* Settings' Library look: a small picture of the library's top, as these options have it. */}
      {inSettings && part === "library" && <LibraryLookPreview />}
      {/* Settings' Library cards look: a card from the library as these options have it. */}
      {inSettings && part === "cards" && cards && <LibraryCardSample />}
      {/* In the window, its buttons in two rows, each under a title as Settings' groups have: General, then Cards (app.css orders them). */}
      {!inSettings && (
        <div className="view-row-title" data-row="general">
          <SettingsGroup icon={<LayoutGrid size={16} aria-hidden="true" />} title={t({ message: "General", comment: "Library look window: title over the buttons for the library's layout, banners, search, playlists and background" })} />
        </div>
      )}
      {!inSettings && showCards && cards && (
        <div className="view-row-title" data-row="cards">
          <SettingsGroup icon={<SquareStack size={16} aria-hidden="true" />} title={t({ message: "Cards", comment: "Library look window: title over the buttons for how the library's cards look" })} />
        </div>
      )}
      {/* First of all: Layout, Grid or List (where the sidebar doesn't fit, the grid is the only layout, and there's no choice to show). */}
      {showLibrary && !tv && fits && (
        <ViewSection id="layout" icon={<LayoutGrid size={15} aria-hidden="true" />} title={t({ message: "Layout", comment: "Library View options: heading over Grid or List" })}>
          <div className="view-choice layout-group" data-tip={t({ message: "Grid shows your apps as cards, List as names down the side with the app picked open beside them.", comment: "Tooltip in the library's View options: Layout" })}>
            <Choice bare label={t({ message: "Layout", comment: "Library view option" })} options={LAYOUTS} icons={LAYOUT_ICONS} value={layout} onChange={(layout) => (inSettings || keepViewOpen(), set({ layout }))} />
          </div>
          <label className="toggle" data-tip={t({ message: "Switches to the Single row layout while a controller is connected, and back once it isn't.", comment: "Tooltip in the library's View options: Single row with a controller" })}>
            <input type="checkbox" checked={view.rowOnPad} onChange={(e) => set({ rowOnPad: e.target.checked })} />
            <span className="toggle-text">
              <Gamepad2 size={15} aria-hidden="true" />
              <Trans comment="Library view option: the Single row layout while a controller is connected">Controller input activates single row mode</Trans>
            </span>
          </label>
          {/* Not for the Single row layout, whose page fits the window its own way (group-row.tsx). */}
          <fieldset className="view-fieldset" disabled={view.layout === "row"}>
          <Choice bare label={t({ message: "Padding", comment: "Library view option: the room between the banners, the search bar's row and the games (Compact, Normal or Comfortable)" })} options={PADDINGS} value={String(view.padding) as "0" | "1" | "2"} onChange={(padding) => set({ padding: Number(padding) })} tip={t({ message: "The room between the banners, the search bar's row and the games below.", comment: "Tooltip in the library's View options: Padding" })} />
          </fieldset>
        </ViewSection>
      )}
      {/* Then the banners, off, on or tall, what they show and how many. The sidebar has none. */}
      {showLibrary && cards && (
        <ViewSection id="banners" icon={<GalleryHorizontal size={15} aria-hidden="true" />} title={t({ message: "Banners", comment: "Library view option: Continue playing's banner above the library (Off, On or Tall)" })}>
          <Choice
            bare
            label={t({ message: "Banners", comment: "Library view option: Continue playing's banner above the library (Off, On or Tall)" })}
            options={BANNER_SIZES}
            icons={BANNER_ICONS}
            value={!view.continuePlaying ? "off" : view.tallBanner ? "tall" : "on"}
            onChange={(size) => set({ continuePlaying: size !== "off", tallBanner: size === "tall" })}
            tip={t({ message: "Banners above the library, sliding from one app to the next, to start it again in one press. Tall makes them taller.", comment: "Tooltip in the library's View options: Banners" })}
          />
          <fieldset className="view-fieldset" disabled={!view.continuePlaying}>
            <Choice
              bare
              label={t({ message: "Place", comment: "Library view option: where the banners go (Top or Middle)" })}
              options={BANNER_PLACES}
              value={view.bannerPlace}
              onChange={(bannerPlace) => set({ bannerPlace })}
              tip={t({ message: "Top: the banners over the search. Middle: under the search, over the library, as Discover has its featured apps. It needs Banners.", comment: "Tooltip in the library's View options: where the banners go" })}
            />
            <Choice
              bare
              label={t({ message: "Shows", comment: "Library view option: which apps the banners show (Playing, Updates or All)" })}
              options={BANNER_SHOWS}
              value={view.bannerShows}
              onChange={(bannerShows) => set({ bannerShows })}
              tip={t({ message: "Playing: the apps you played last. Updates: apps updated lately or with an update waiting. All: both. It needs Banners.", comment: "Tooltip in the library's View options: Banners show" })}
            />
            <Choice
              bare
              label={t({ message: "Slides", comment: "Library view option: how many banners slide by (3, 5 or 10)" })}
              options={BANNER_SLIDES}
              value={view.bannerSlides}
              onChange={(bannerSlides) => set({ bannerSlides })}
              tip={t({ message: "How many banners slide by. With the pointer on them, the mouse wheel goes to the next or previous one. It needs Banners.", comment: "Tooltip in the library's View options: Slides" })}
            />
            <Choice
              bare
              label={t({ message: "Scroll", comment: "Library view option: what the mouse wheel does over the banners (Scroll down or Scroll tabs)" })}
              options={BANNER_SCROLLS}
              value={view.bannerScroll}
              onChange={(bannerScroll) => set({ bannerScroll })}
              tip={t({ message: "Scroll down: the mouse wheel over the banners scrolls the page down, as anywhere else. Scroll tabs: it goes to the next or previous banner. It needs Banners.", comment: "Tooltip in the library's View options: Banners scroll" })}
            />
          </fieldset>
        </ViewSection>
      )}
      {/* The search bar: whether it stays on screen as the library scrolls. The List layout has its own, in its list. */}
      {showLibrary && cards && (
      <ViewSection id="search-bar" icon={<Search size={15} aria-hidden="true" />} title={t({ message: "Search bar", comment: "Library View options: heading over the options for the library's search bar" })} short={t({ message: "Search", comment: "Library look window: the short name of its Search bar section's button, under Cards or General" })}>
        <label className="toggle" data-tip={t({ message: "The search bar and its filters stay at the top as you scroll down the library, over a dark shade.", comment: "Tooltip in the library's View options: Sticky search bar" })}>
          <input type="checkbox" checked={view.stickySearch} onChange={(e) => set({ stickySearch: e.target.checked })} />
          <span className="toggle-text">
            <Pin size={15} aria-hidden="true" />
            <Trans comment="Library View options: the search bar and filters stay at the top while scrolling">Sticky search bar</Trans>
          </span>
        </label>
        <Choice bare label={t({ message: "Search bar place", comment: "Library view option: the search bar in the middle or at the left" })} options={SEARCH_ALIGNS} value={view.searchAlign} onChange={(searchAlign) => set({ searchAlign })} tip={t({ message: "Middle: the search bar in the middle. Left: at the left, with the playlists in the middle beside it.", comment: "Tooltip in the library's View options: Search bar place" })} />
        <Choice bare label={t({ message: "Search bar size", comment: "Library view option: the search bar small, medium or large" })} options={SEARCH_SIZES} value={String(view.searchSize) as "0" | "1" | "2"} onChange={(size) => set({ searchSize: Number(size) })} tip={t({ message: "The search bar small, medium or large, with a little less or more room above and below it.", comment: "Tooltip in the library's View options: Search bar size" })} />
      </ViewSection>
      )}
      {/* Then where the playlists go, along the top, down a panel beside the grid, or nowhere. The List layout has them in its Show menu. */}
      {showLibrary && !tv && cards && (
        <ViewSection id="playlists" icon={<ListVideo size={15} aria-hidden="true" />} title={t({ message: "Playlists", comment: "Library view option: where the library's playlists go (Top, Side or None)" })}>
          <Choice
            bare
            label={t({ message: "Playlists", comment: "Library view option: where the library's playlists go (Top, Side or None)" })}
            options={PLAYLISTS_PLACES}
            icons={PLAYLISTS_ICONS}
            value={view.playlists}
            onChange={(playlists) => set({ playlists })}
            tip={t({ message: "Where your playlists show: as tabs along the top, in a panel at the side, or nowhere. Hide hides the tabs, All included, and the library shows all your apps.", comment: "Tooltip in the library's View options: Playlists" })}
          />
        </ViewSection>
      )}
      {/* Card shape: the cards' picture and their size, for the grid (the sidebar has no cards). */}
      {showCards && cards && (
        <ViewSection id="card-shape" icon={<RectangleVertical size={15} aria-hidden="true" />} title={t({ message: "Card shape", comment: "Library View options: heading over the card picture (Cover, Box art, Icon) and the card size" })} short={t({ message: "Shape", comment: "Library look window: the short name of its Card shape section's button, under Cards or General" })}>
          {!tv && (
            <div className="view-choice layout-group" data-tip={t({ message: "The picture the cards show, and how big they are.", comment: "Tooltip in the library's View options: the Card shape box" })}>
              <Choice bare label={t`Card image`} options={CARD_IMAGES} icons={IMAGE_ICONS} value={view.image} onChange={(image) => set({ image })} />
              <CardSizeSlider value={view.cardScale} onChange={(cardScale) => set({ cardScale })} />
            </div>
          )}
          <label className="toggle" data-tip={t({ message: "Apps that play the same game share one card, which lists them.", comment: "Tooltip in the library's View options: Combine same game" })}>
            <input type="checkbox" checked={view.byGame} onChange={(e) => set({ byGame: e.target.checked })} />
            <span className="toggle-text">
              <Layers size={15} aria-hidden="true" />
              <Trans comment="Library view option: a game's ports (apps that play it) share one card, which lists them">Combine same game</Trans>
            </span>
          </label>
          <label className="toggle" data-tip={t({ message: "Apps in your library that aren't installed on this computer are see-through, names and all, until you point at or select them, so the ones ready to play stand out.", comment: "Tooltip in the library's View options: Uninstalled transparency" })}>
            <input type="checkbox" checked={view.fadeUninstalled} onChange={(e) => set({ fadeUninstalled: e.target.checked })} />
            <span className="toggle-text">
              <Ghost size={15} aria-hidden="true" />
              <Trans comment="Library view option: the cards of apps not installed on this computer are see-through until pointed at">Uninstalled transparency</Trans>
            </span>
          </label>
          {!inSettings && sectionsPicker}
        </ViewSection>
      )}
      {showCards && cards && (
        <ViewSection id="card-names" icon={<Type size={15} aria-hidden="true" />} title={t({ message: "Card names", comment: "Library View options: heading over where cards show their names and how" })} short={t({ message: "Names", comment: "Library look window: the short name of its Card names section's button, under Cards or General" })}>
          {largeName}
          {showNames}
          {nameOptions}
          {fontChoice}
        </ViewSection>
      )}
      {showCards && cards && (
        <ViewSection id="card-details" icon={<ListChecks size={15} aria-hidden="true" />} title={t({ message: "Card details", comment: "Library View options: heading over what cards show with their names, and their marks" })} short={t({ message: "Details", comment: "Library look window: the short name of its Card details section's button, under Cards or General" })}>
          {details}
        </ViewSection>
      )}
      {showCards && cards && (
        <ViewSection id="card-hover" icon={<MousePointer2 size={15} aria-hidden="true" />} title={t({ message: "Card hover", comment: "Library View options: heading over how a card looks while the pointer is over it" })} short={t({ message: "Hover", comment: "Library look window: the short name of its Card hover section's button, under Cards or General" })}>
          <Choice
            label={t({ message: "Click card", comment: "Library view option: what a mouse click on a library card does (open the app's page, or Play / Install)" })}
            labelIcon={<MousePointerClick size={15} aria-hidden="true" />}
            options={CARD_CLICKS}
            icons={CARD_CLICK_ICONS}
            value={view.cardClick}
            onChange={(cardClick) => set({ cardClick })}
            tip={t({ message: "What a click on a card does: open its app page, press its Play or Install button, or nothing. The buttons that show on hover work whichever you pick.", comment: "Tooltip in the library's View options: Clicking a card" })}
          />
          <Choice
            label={t({ message: "Button colour", comment: "Library view option: the colour of a card's Play or Install button (dark or blue)" })}
            labelIcon={<PaintBucket size={15} aria-hidden="true" />}
            options={CARD_BUTTONS}
            value={view.cardButton}
            onChange={(cardButton) => set({ cardButton })}
            tip={t({ message: "The colour of a card's buttons: Neutral is frosted dark, or frosted white with Darken on hover; or blue.", comment: "Tooltip in the library's View options: Main button" })}
          />
          <LevelSlider label={t({ message: "Darken on hover", comment: "Library view option: how much a card's picture darkens when the pointer is over it (4 steps)" })} icon={<SunDim size={14} aria-hidden="true" />} value={view.hoverDarken} onChange={(hoverDarken) => set({ hoverDarken })} />
          <LevelSlider label={t({ message: "Blur on hover", comment: "Library view option: how much a card's picture blurs when the pointer is over it (4 steps)" })} icon={<Droplets size={14} aria-hidden="true" />} value={view.hoverBlur} onChange={(hoverBlur) => set({ hoverBlur })} />
          <LevelSlider label={t({ message: "Colour on hover", comment: "Library view option: how grey the cards but the one under the pointer are (4 steps; at 0 all in colour)" })} icon={<Palette size={14} aria-hidden="true" />} value={view.hoverColour} onChange={(hoverColour) => set({ hoverColour })} />
        </ViewSection>
      )}
      {/* The same choice as a card's Large name, for the sidebar's names: the one shown, or the one on top of both. */}
      {showCards && layout === "sidebar" && <Choice label={view.bothNames ? t`Name on top` : t({ message: "Name", comment: "Library view option: which name the sidebar shows, the game's or the app's" })} options={NAME_ORDERS} value={view.nameOrder} onChange={(nameOrder) => set({ nameOrder })} />}
      {showCards && layout === "sidebar" && (
        <label className="toggle">
          <input type="checkbox" checked={view.bothNames} onChange={(e) => set({ bothNames: e.target.checked })} />
          <Trans>Show both names</Trans>
        </label>
      )}
      {showCards && layout === "sidebar" && <SidebarWidth />}
      {showCards && !cards && sectionsPicker}
      {/* What's behind the grid: a picture of the player's own, or something moving. Not on a phone, whose picker gives no path to read a picture by. */}
      {showLibrary && config.os !== "android" && config.os !== "ios" && (
        <ViewSection id="background" icon={<ImageIcon size={15} aria-hidden="true" />} title={t({ message: "Background", comment: "Settings → Library look: heading over the picture shown behind the library's grid" })}>
          <Choice
            label={t({ message: "Style", comment: "Settings → Library look → Background: what's behind the library's grid, a picture or something moving" })}
            labelIcon={<Sparkles size={15} aria-hidden="true" />}
            options={BACKGROUND_EFFECTS}
            icons={BACKGROUND_EFFECT_ICONS}
            value={backgroundMode(settings)}
            onChange={(effect) => setSettings({ ...settings, libraryBackgroundEffect: effect })}
            tip={t({ message: "What's behind the library: a picture of your own, bubbles rising, waves, or the colours of the game you're pointing at, blurred over the whole window.", comment: "Tooltip in Settings → Library look → Background" })}
          />
          <fieldset className="view-fieldset" disabled={backgroundMode(settings) === "off"}>
            <LevelSlider
              label={t({ message: "Opacity", comment: "Library view option: how strongly the background shows, its picture, bubbles, waves or game colours (4 steps, 0 to 100%)" })}
              icon={<Blend size={14} aria-hidden="true" />}
              value={backgroundLevel(settings)}
              onChange={(level) => setSettings({ ...settings, libraryBackgroundLevel: level })}
            />
          </fieldset>
          {/* Game colours: the game under the pointer's, or every game's in turn by themselves. */}
          <fieldset className="view-fieldset" disabled={backgroundMode(settings) !== "game"}>
            <Choice
              label={t({ message: "Games", comment: "Library view option, Game colours: whose colours show, the pointed-at game's or every game's in turn" })}
              labelIcon={<Repeat size={15} aria-hidden="true" />}
              options={GAME_COLOUR_MODES}
              value={settings.libraryBackgroundGames ?? "hover"}
              onChange={(mode) => setSettings({ ...settings, libraryBackgroundGames: mode === "hover" ? undefined : mode })}
              tip={t({ message: "Card: the colours of the game you point at. Banner: the colours of the banner showing at the top of your library. Auto: every game in your library in turn, by themselves, as if the pointer moved to another card every few seconds: every 5 seconds at the slowest Speed, every second at the fastest.", comment: "Tooltip in the library's Background options: Games" })}
            />
          </fieldset>
          {/* How fast the bubbles, the waves and the game colours' changes go: not a picture's, which stays still. */}
          <fieldset className="view-fieldset" disabled={!["bubbles", "waves", "game"].includes(backgroundMode(settings)) || (backgroundMode(settings) === "game" && settings.libraryBackgroundGames === "banner")}>
            <LevelSlider
              label={t({ message: "Speed", comment: "Library view option: how fast the background moves, its bubbles, waves or game colours' changes (4 steps)" })}
              icon={<Gauge size={14} aria-hidden="true" />}
              always
              value={backgroundSpeed(settings).step}
              onChange={(step) => setSettings({ ...settings, libraryBackgroundSpeed: step })}
            />
          </fieldset>
          {/* The bubbles' and waves' colour: greyed out for the others, as the picture's part is but for Picture. */}
          <fieldset className="view-fieldset" disabled={!["bubbles", "waves"].includes(backgroundMode(settings))}>
            <div className="view-choice inline-choice" data-tip={t({ message: "The colour the bubbles and waves are drawn in: your accent colour, or one of the groups' colours.", comment: "Tooltip in the library's Background options: Colour" })}>
              <span className="view-label with-icon">
                <Palette size={15} aria-hidden="true" />
                {t({ message: "Colour", comment: "Library view option: the colour of the background's bubbles or waves" })}
              </span>
              <span className="view-select-wrap">
                <select className="view-select" aria-label={t({ message: "Colour", comment: "Library view option: the colour of the background's bubbles or waves" })} value={backgroundTint(settings) ? settings.libraryBackgroundColor : ""} onChange={(e) => setSettings({ ...settings, libraryBackgroundColor: e.target.value || undefined })}>
                  <option value="">{t({ message: "Accent", comment: "The background's colour: the accent colour, as the rest of Quiver" })}</option>
                  {GROUP_COLORS.filter(([value]) => value !== "transparent").map(([value, , label]) => (
                    <option key={value} value={value}>
                      {i18n._(label)}
                    </option>
                  ))}
                </select>
                {/* Each colour's circle, for its row in the list (select-picker.ts). */}
                <span hidden data-option-icons="">
                  <span data-for="">
                    <span className="group-color-dot" style={{ background: "var(--accent)" }} aria-hidden="true" />
                  </span>
                  {GROUP_COLORS.filter(([value]) => value !== "transparent").map(([value, hex]) => (
                    <span key={value} data-for={value}>
                      <span className="group-color-dot" style={{ background: hex }} aria-hidden="true" />
                    </span>
                  ))}
                </span>
              </span>
            </div>
          </fieldset>
          <BackgroundOptions disabled={backgroundMode(settings) !== "picture"} />
        </ViewSection>
      )}
    </div>
  );
  return <OneOpen.Provider value={{ open: openSection, setOpen: setOpenSection, remember: !inSettings, ...(inSettings ? { hover: hoverSection, setHover: setHoverSection } : {}) }}>{list}</OneOpen.Provider>;
}

/** The platforms whose apps the library shows on this device (platforms.ts), and a way to change them. */
export function usePlatforms() {
  const { config, settings, setSettings } = useLauncher();
  return {
    platforms: platformsOf(settings.platforms, config.os),
    /** The player picked other platforms than this device's own. */
    picked: settings.platforms !== undefined,
    set: (picked: Platform[]) => setSettings({ ...settings, platforms: savedPlatforms(picked, config.os) }),
  };
}

/**
 * A box for each platform, at least one ticked; in the library's platform menu and in Settings. In the library's, by
 * each platform not ticked, how many of its apps ticking it would show (`hidden`), rather than a line under its filters.
 */
export function PlatformChoice({ onChange, hidden }: { onChange?: () => void; hidden?: Partial<Record<Platform, number>> }) {
  const { platforms, picked, set } = usePlatforms();
  const change = (next: Platform[]) => (set(next), onChange?.());
  return (
    <div className="view-choice platform-choice">
      <span className="view-label">
        <Trans comment="Above a box for each platform (Windows, macOS, Linux, Android): the library lists apps for the ones ticked">Show apps for</Trans>
      </span>
      {PLATFORMS.map((os) => {
        const on = platforms.includes(os);
        const Icon = OS_ICONS[os];
        const count = on ? 0 : (hidden?.[os] ?? 0);
        return (
          <label key={os} className="toggle">
            {/* The last one ticked stays: a library of no platform's apps would be empty. */}
            <input type="checkbox" checked={on} disabled={on && platforms.length === 1} onChange={() => change(on ? platforms.filter((p) => p !== os) : [...platforms, os])} />
            <Icon aria-hidden />
            {OS_NAMES[os]}
            {count > 0 && (
              <span className="platform-count">
                <span aria-hidden="true">{count}</span>
                <span className="sr-only">{plural(count, { one: "# app hidden", other: "# apps hidden" })}</span>
              </span>
            )}
          </label>
        );
      })}
      <p className="muted platform-hint">
        <Trans>Apps installed here always show.</Trans>
      </p>
      {picked && (
        <button type="button" className="text-button" onClick={() => change([])}>
          <Trans comment="Puts the library's platforms back to this device's own">Just this device's</Trans>
        </button>
      )}
    </div>
  );
}

/** A picture of each layout and card image, for players who don't know the words yet. */
const SEARCH_ALIGNS: ["center" | "left", MessageDescriptor][] = [
  ["left", msg({ message: "Left", comment: "Library view option, Search bar place: at the left, the playlists in the middle" })],
  ["center", msg({ message: "Middle", comment: "Library view option, Search bar place: in the middle" })],
];
const PADDINGS: ["0" | "1" | "2", MessageDescriptor][] = [
  ["0", msg({ message: "Compact", comment: "Library view option, Padding: as little room as before" })],
  ["1", msg({ message: "Normal", comment: "Library view option, Padding" })],
  ["2", msg({ message: "Comfortable", comment: "Library view option, Padding: the most room" })],
];
const SEARCH_SIZES: ["0" | "1" | "2", MessageDescriptor][] = [
  ["0", msg({ message: "Small", comment: "Library view option, Search bar size" })],
  ["1", msg({ message: "Medium", comment: "Library view option, Search bar size" })],
  ["2", msg({ message: "Large", comment: "Library view option, Search bar size" })],
];
const CARD_BUTTONS: ["dark" | "blue", MessageDescriptor][] = [
  ["dark", msg({ message: "Neutral", comment: "Library view option, Button colour: frosted dark, or frosted white with Darken on hover" })],
  ["blue", msg({ message: "Blue", comment: "Library view option, Button colour: blue, as before" })],
];
const CARD_CLICKS: [CardClick, MessageDescriptor][] = [
  ["page", msg({ message: "App page", comment: "Library view option, Clicking a card: opens the app's page" })],
  ["play", msg({ message: "Play / Install", comment: "Library view option, Clicking a card: plays the app, or installs it when it isn't installed" })],
  ["none", msg({ message: "Nothing", comment: "Library view option, Clicking a card: a click on the card does nothing, only the buttons on it do" })],
];
const CARD_CLICK_ICONS: Record<CardClick, ReactNode> = {
  page: <AppWindow size={15} aria-hidden="true" />,
  play: <Play size={15} aria-hidden="true" />,
  none: <CircleOff size={15} aria-hidden="true" />,
};
const LAYOUT_ICONS: Record<LibraryView["layout"], ReactNode> = { grid: <LayoutGrid size={15} aria-hidden="true" />, row: <GalleryHorizontal size={15} aria-hidden="true" />, sidebar: <List size={15} aria-hidden="true" /> };
const PLAYLISTS_ICONS: Record<PlaylistsPlace, ReactNode> = { top: <PanelTop size={15} aria-hidden="true" />, side: <PanelLeft size={15} aria-hidden="true" />, none: <EyeOff size={15} aria-hidden="true" /> };
const IMAGE_ICONS: Record<CardImage, ReactNode> = {
  cover: <RectangleHorizontal size={15} aria-hidden="true" />,
  box: <RectangleVertical size={15} aria-hidden="true" />,
  icon: <Square size={13} aria-hidden="true" />,
};

/** The sidebar's width, from a few; one dragged to with the mouse is none of them. */
function SidebarWidth() {
  const { settings, setSettings } = useLauncher();
  const picked = SIDEBAR_SIZES.find(([, , width]) => width === settings.sidebarWidth)?.[0] ?? null;
  return (
    <Choice
      label={t({ message: "List width", comment: "Library view option: how wide the List layout's list of names is" })}
      options={SIDEBAR_SIZES.map(([size, text]) => [size, text])}
      value={picked}
      onChange={(size) => setSettings({ ...settings, sidebarWidth: SIDEBAR_SIZES.find(([s]) => s === size)?.[2] })}
    />
  );
}

/** The library grids' card size (app.css's --card-scale), on the page itself, so a change shows without drawing them again. */
export const showCardScale = (scale: number) => document.documentElement.style.setProperty("--card-scale", String(scale));

/** A slider of four steps (none, a little, some, a lot), a tick under each: the cards' hover look. */
/** `always`: its first step is a setting like the others (Speed's Slow), not off, so it isn't greyed. */
function LevelSlider({ label, icon, value, onChange, always }: { label: string; icon: ReactNode; value: number; onChange: (level: number) => void; always?: boolean }) {
  const steps = 4;
  const max = steps - 1;
  return (
    <div className="view-choice slider-choice">
      <span className="view-label">{label}</span>
      <div className="card-size level-slider" data-arrows="x" data-off={(!always && value === 0) || undefined}>
        {icon}
        <span className="level-track">
          <input type="range" aria-label={label} min={0} max={max} step={1} value={value} style={{ "--fill": `${(value / max) * 100}%` } as CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
          <span className="level-ticks" aria-hidden="true">
            {Array.from({ length: steps }, (_, n) => (
              <span key={n} data-on={n <= value || undefined} />
            ))}
          </span>
        </span>
      </div>
    </div>
  );
}

/**
 * The cards' size, on a slider between a 3x3 grid (more, smaller cards) and a 2x2 one (fewer, larger). A controller's
 * left and right move it (data-arrows), as the arrow keys do; up and down leave it. While it moves, only the grids'
 * size changes; it's saved once it stops, as saving draws the whole launcher again, every card with it.
 */
function CardSizeSlider({ value, onChange }: { value: number; onChange: (scale: number) => void }) {
  const label = t`Card size`;
  const [moving, setMoving] = useState<number | null>(null);
  const shown = moving ?? value;
  const pending = useRef<{ timer: number; scale: number } | null>(null);
  const save = useRef(onChange);
  save.current = onChange;
  const settle = () => {
    if (!pending.current) return;
    clearTimeout(pending.current.timer);
    save.current(pending.current.scale);
    pending.current = null;
    setMoving(null);
  };
  // Closing the menu mid-move keeps the size it had come to.
  useEffect(() => settle, []); // eslint-disable-line react-hooks/exhaustive-deps
  const move = (scale: number) => {
    setMoving(scale);
    showCardScale(scale);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { scale, timer: window.setTimeout(settle, 250) };
  };
  const step = (by: number) => move(Math.min(CARD_SCALE.max, Math.max(CARD_SCALE.min, Number((shown + by * CARD_SCALE.step).toFixed(2)))));
  return (
    <div className="view-choice slider-choice">
      <span className="view-label">{label}</span>
      <div className="card-size" data-arrows="x">
        <Grid3x3 size={14} aria-hidden="true" />
        <input
          type="range"
          aria-label={label}
          aria-valuetext={`${Math.round(shown * 100)}%`}
          min={CARD_SCALE.min}
          max={CARD_SCALE.max}
          step={CARD_SCALE.step}
          value={shown}
          // How far along it is, for its filled part (app.css).
          style={{ "--fill": `${((shown - CARD_SCALE.min) / (CARD_SCALE.max - CARD_SCALE.min)) * 100}%` } as CSSProperties}
          onChange={(e) => move(Number(e.target.value))}
          onKeyDown={(e) => {
            // The arrow keys, and a controller's left and right (sent as them): a step each, the same either way.
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            step(e.key === "ArrowRight" ? 1 : -1);
          }}
        />
        <Grid2x2 size={18} aria-hidden="true" />
      </div>
    </div>
  );
}

/** A few choices side by side, one picked, each with its picture when it has one. */
/** `bare`: its buttons alone, its label for a screen reader only, in a group of choices that has its own (View options' Layout). */
/**
 * A View options section: its title with an icon, the whole row a button that folds it and what's under it (the
 * chevron). In the View menu, each opens folded; in Settings, open.
 */
const SectionsOpen = createContext(false);

/**
 * Layout's Grid or List puts the library in another page, View options' button with it, so its menu would close: the
 * button that comes opens it again (library.tsx's Popover `reopen`), focus in it if a key or a controller picked.
 */
export const viewReopen = { at: -Infinity, keys: false };
const keepViewOpen = () => {
  const now = document.activeElement;
  viewReopen.at = performance.now();
  viewReopen.keys = Boolean(now?.closest(".view-panel") && now.matches(":focus-visible"));
};

/** Which of View options' sections the player left open, kept on this computer, so the menu opens as they left it. */
const OPEN_SECTIONS_KEY = "quiver.viewSectionsOpen";
/** The next time View options opens, this section is the one open (a banner's right-click menu: Customise banners). */
/** A card's menu asks the library to open Library look at its Cards (card-menu.tsx's Customise cards; library.tsx opens it). */
export const CUSTOMISE_CARDS = "quiver-customise-cards";

export const openViewSection = (id: string) => {
  try {
    localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify([id]));
  } catch {
    // Not kept: it opens as it was.
  }
};
const openSections = (): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(OPEN_SECTIONS_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
};

/** The menu's one open section, which opening another replaces. */
const OneOpen = createContext<{ open: string | null; setOpen: (id: string | null) => void; remember: boolean; hover?: string | null; setHover?: (id: string | null) => void } | null>(null);

/** `short`: its button's name in the window, under its row's title (Cards' Names for Card names). */
function ViewSection({ id, icon, title, short, children }: { id: string; icon: ReactNode; title: string; short?: string; children: ReactNode }) {
  const inSettings = useContext(SectionsOpen);
  const one = useContext(OneOpen);
  const [ownOpen, setOwnOpen] = useState(inSettings);
  const open = one ? one.open === id : ownOpen;
  const toggle = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (!one) {
      setOwnOpen(!open);
      return;
    }
    // In the menu, its sections are tabs: the one picked stays picked.
    if (one.remember && open) return;
    // In the window, the open tab's options fade out first, then this one's fade in (app.css).
    const shown = one.remember && e.currentTarget.closest(".view-options")?.querySelector(":scope > .view-section[data-open] > .view-section-body");
    if (shown && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const fading = [...shown.children].map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: "ease-in", fill: "forwards" }));
      void Promise.all(fading.map((a) => a.finished.catch(() => undefined))).then(() => {
        one.setOpen(id);
        // Hidden by then: back to full for the next time it opens.
        requestAnimationFrame(() => fading.forEach((a) => a.cancel()));
      });
    } else one.setOpen(open ? null : id);
    // In the menu, remembered: it opens that way next time.
    if (!one.remember) return;
    try {
      localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(open ? [] : [id]));
    } catch {
      // Not kept: it still opens and folds.
    }
  };
  return (
    <div className="view-section" data-section={id} data-open={open || undefined}>
      <button type="button" className="view-section-head" aria-expanded={open} onClick={toggle} onPointerEnter={one?.setHover && (() => one.setHover?.(id))} onPointerLeave={one?.setHover && (() => one.setHover?.(null))}>
        {icon}
        <span className="view-section-title">{!inSettings && short ? short : title}</span>
        <ChevronDown size={16} className="view-section-chevron" aria-hidden="true" />
      </button>
      {/* Folded, it's still there, hidden, so the menu keeps its width. */}
      <div className="view-section-body" data-hidden={!open || undefined} inert={!open}>
        {children}
      </div>
    </div>
  );
}

function Choice<T extends string>({ label, labelIcon, options, icons, value, onChange, bare, tip, className }: { className?: string; label: string; labelIcon?: ReactNode; options: [T, MessageDescriptor][]; icons?: Record<T, ReactNode>; value: T | null; onChange: (value: T) => void; bare?: boolean; tip?: string }) {
  const buttons = (
    <div className="segmented" role="group" aria-label={label} data-tip={bare ? tip : undefined}>
      {options.map(([option, text]) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
          {icons?.[option]}
          {i18n._(text)}
        </button>
      ))}
    </div>
  );
  if (bare) return buttons;
  return (
    <div className={`view-choice inline-choice${className ? ` ${className}` : ""}`} data-tip={tip}>
      <span className={`view-label${labelIcon ? " with-icon" : ""}`}>
        {labelIcon}
        {label}
      </span>
      {buttons}
    </div>
  );
}

const GAME_COLOUR_MODES: ["hover" | "auto" | "banner", MessageDescriptor][] = [
  ["hover", msg({ message: "Card", comment: "Library view option, Game colours: the colours of the card the pointer is on" })],
  ["auto", msg({ message: "Auto", comment: "Library view option, Game colours: every game's colours in turn, by themselves" })],
  ["banner", msg({ message: "Banner", comment: "Library view option, Game colours: the colours of the banner showing at the top of the library" })],
];

/** Something moving behind the library's grid (Settings' Library look > Background, library-background.tsx). */
type Effect = "off" | "picture" | "bubbles" | "waves" | "game";
const BACKGROUND_EFFECTS: [Effect, MessageDescriptor][] = [
  ["off", msg({ message: "Off", comment: "Background animation: none" })],
  ["picture", msg({ message: "Picture", comment: "Background: a picture of the player's own" })],
  ["bubbles", msg({ message: "Bubbles", comment: "Background animation: circles rising and swaying" })],
  ["waves", msg({ message: "Waves", comment: "Background animation: slow waves along the bottom" })],
  ["game", msg({ message: "Game colours", comment: "Background animation: the pointed-at game's colours, blurred over the window" })],
];
const BACKGROUND_EFFECT_ICONS: Record<Effect, ReactNode> = {
  off: <EyeOff size={15} aria-hidden="true" />,
  picture: <ImageIcon size={15} aria-hidden="true" />,
  bubbles: <Circle size={15} aria-hidden="true" />,
  waves: <Waves size={15} aria-hidden="true" />,
  game: <Palette size={15} aria-hidden="true" />,
};

/** Continue playing's banner (View options' Banners). */
const BANNER_SIZES: ["off" | "on" | "tall", MessageDescriptor][] = [
  ["off", msg({ message: "Off", comment: "Banners: no Continue playing banner" })],
  ["on", msg({ message: "Short", comment: "Banners: the banners at their usual height" })],
  ["tall", msg({ message: "Tall", comment: "Banners: the Continue playing banner, taller" })],
];
const BANNER_ICONS: Record<"off" | "on" | "tall", ReactNode> = {
  off: <EyeOff size={15} aria-hidden="true" />,
  on: <RectangleHorizontal size={15} aria-hidden="true" />,
  tall: <Square size={15} aria-hidden="true" />,
};

/** Where cards show their names (View options' Show names). */
const NAME_PLACES: ["off" | "inside" | "below", MessageDescriptor][] = [
  ["off", msg({ message: "Off", comment: "Show names: cards show no name" })],
  ["inside", msg({ message: "Inside", comment: "Show names: in a band on the card's picture" })],
  ["below", msg({ message: "Below", comment: "Show names: under the card's picture" })],
];
const NAME_PLACE_ICONS: Record<"off" | "inside" | "below", ReactNode> = {
  off: <EyeOff size={15} aria-hidden="true" />,
  inside: <PanelBottom size={15} aria-hidden="true" />,
  below: <ArrowDownToLine size={15} aria-hidden="true" />,
};

/** About how wide a card's picture shows (app.css's grids), for the size of copy to load: a catalog card's cover is a medium cover's. */
const ART_WIDTHS: Record<CardImage, Record<CardSize, number>> = {
  box: { small: 160, medium: 200, large: 260 },
  icon: { small: 100, medium: 120, large: 160 },
  cover: { small: 240, medium: 300, large: 380 },
};
export const artSizes = (image: CardImage, size: CardSize) => `${ART_WIDTHS[image][size]}px`;
/** About how wide the catalog's box art shows (Browse, a game's ways to play), for the size of copy to load. */
const CATALOG_BOX = artSizes("box", "medium");
/** And its wide cards' art. */
const CATALOG_COVER = artSizes("cover", "medium");

/** The picture a Browse card of `entry` loads first, with these Browse cards (settings.browseCards): to load it ahead. */
export function browseCardSource(saved: Parameters<typeof browseCardsOf>[0], entry: Entry) {
  const box = browseCardsOf(saved).look === "box";
  const art = box ? boxOf(entry) : coverOf(entry);
  return art ? cardSources(art, box ? CATALOG_BOX : CATALOG_COVER)[0] : undefined;
}

/**
 * This computer's Browse cards (browse-cards.ts), and a way to change them; with what an `EntryCard` takes of them for
 * an app (its look, details and the copy of its picture to load) and the class of the grid they sit in.
 */
export function useBrowseCards() {
  const { settings, setSettings } = useLauncher();
  const cards = browseCardsOf(settings.browseCards);
  const box = cards.look === "box";
  return {
    ...cards,
    set: (next: Partial<BrowseCards>) => setSettings({ ...settings, browseCards: savedBrowseCards({ ...cards, ...next }) }),
    card: (entry: Entry) => {
      const art = box ? boxOf(entry) : coverOf(entry);
      return { look: cards.look, details: cards.details, wrap: cards.wrap, coverSources: art ? cardSources(art, box ? CATALOG_BOX : CATALOG_COVER) : undefined };
    },
    grid: box ? "catalog-grid boxes" : "catalog-grid",
  };
}

/** Browse's card style, and a box for each detail its cards can show, beside a card showing them; in Browse's View menu and Settings. */
export function BrowseCardOptions() {
  const { look, details, wrap, set } = useBrowseCards();
  return (
    <div className="view-options card-options">
      <Choice label={t({ message: "Card style", comment: "Browse view option" })} options={CARD_LOOKS} icons={LOOK_ICONS} value={look} onChange={(look) => set({ look })} />
      <WrapNamesToggle value={wrap} onChange={(wrap) => set({ wrap })} />
      <div className="card-preview">
        <CardSample />
        <DetailChoice options={CARD_DETAILS} value={details} onChange={(details) => set({ details })} />
      </div>
    </div>
  );
}

/**
 * Settings' Library look: a small drawing of the library's top as its options have it: the banners (none, or short or
 * tall, at the top or under the search), the search bar (at the left or in the middle, small to large), the playlists'
 * tabs (along the top, or a panel at the side) and a row of cards.
 */
/** The Background section's choices in the preview, simply: the picture at its opacity, and a few bubbles, waves or blurred colours moving. */
function LookBackdrop() {
  const { settings } = useLauncher();
  const effect = backgroundMode(settings);
  const url = useBackgroundImage(effect === "picture" ? settings.libraryBackground : undefined);
  if (!url && effect === "off") return null;
  // The Opacity slider's, over all of it, as in the library (library-background.tsx).
  const strength = backgroundLevel(settings) / 3;
  return (
    <span className="look-backdrop" data-effect={effect} style={{ opacity: strength }}>
      {url && <img src={url} alt="" style={{ opacity: PICTURE_OPACITY }} />}
      {effect === "bubbles" && [0, 1, 2, 3, 4, 5, 6].map((n) => <span key={n} className="look-bubble" />)}
      {effect === "waves" && [0, 1, 2].map((n) => (
        <svg key={n} className="look-wave" viewBox="0 0 200 40" preserveAspectRatio="none">
          <path d="M0 14 C 25 10, 75 18, 100 14 C 125 10, 175 18, 200 14 L 200 26 C 175 30, 125 22, 100 26 C 75 30, 25 22, 0 26 Z" />
        </svg>
      ))}
      {effect === "game" && [0, 1, 2].map((n) => <span key={n} className="look-glow" />)}
    </span>
  );
}

function LibraryLookPreview() {
  const { view } = useLibraryView();
  // Blue: only what the open box changes (Banners, Search bar or Playlists); the rest grey.
  // While none is open, the one under the pointer.
  const one = useContext(OneOpen);
  const lit = one?.open ?? one?.hover;
  // Its slide dots down its right side, as the banners have them: the one showing in the middle, a tall one, and the
  // rest after it, the next fainter and the others faded away.
  const banner = view.continuePlaying && (
    <span className={`look-banner${view.tallBanner ? " tall" : ""}`}>
      <span className="look-dots">
        {Array.from({ length: Number(view.bannerSlides) }, (_, i) => (
          <span key={i} data-current={i === 0 || undefined} data-far={Math.min(3, i)} style={{ "--y": `${i * 5 + (i ? 2 : 0)}px` } as CSSProperties} />
        ))}
      </span>
    </span>
  );
  const tabs = view.playlists === "top" && (
    <span className="look-tabs">
      <span className="on" />
      <span />
      <span />
    </span>
  );
  const search = <span className="look-search" />;
  const tools = (
    <span className="look-tools">
      <span />
      <span />
    </span>
  );
  return (
    <div className="view-choice look-sample" aria-hidden="true">
      <span className="view-label">
        <Trans comment="Above a sample card, showing how the options picked look">Preview</Trans>
      </span>
      <div className="look-preview" data-lit={lit ?? undefined} data-size={view.searchSize} data-padding={view.padding} data-side={view.playlists === "side" || undefined}>
        <LookBackdrop />
        {view.playlists === "side" && <span className="look-panel" />}
        <span className="look-page">
          {view.bannerPlace === "top" && banner}
          {view.searchAlign === "left" ? (
            <span className="look-bar">
              {search}
              {tabs || <span className="look-gap" />}
              {tools}
            </span>
          ) : (
            <span className="look-bar centred">
              <span className="look-start">{tabs}</span>
              {search}
              {tools}
            </span>
          )}
          {view.bannerPlace === "middle" && banner}
          {/* The List layout: a narrow sidebar full of games (an icon and a name each), the app picked open beside it; the Grid, cards. */}
          {view.layout === "sidebar" ? (
            <span className="look-list">
              <span className="look-list-names">
                {Array.from({ length: 14 }, (_, n) => (
                  <span key={n} />
                ))}
              </span>
              <span className="look-list-page" />
            </span>
          ) : (
            <span className="look-cards">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <span key={n} />
              ))}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * Settings' Library cards look preview: the library's own cards (LibraryTile, GameTile) in a grid with the library's own
 * class and style (libraryGridClass), at the library's size. Only to look at, with nothing to focus or press.
 */
function LibraryCardSample() {
  const { view } = useLibraryView();
  const launcher = useLauncher();
  const entries = useSampleEntries();
  // The library's own cards at the library's own size: as many as fit across the preview, the rest left out.
  const box = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(4);
  useEffect(() => {
    const area = box.current;
    const grid = area?.querySelector<HTMLElement>(".library-grid");
    if (!area || !grid) return;
    const measure = () => {
      const style = getComputedStyle(grid);
      const card = parseFloat(style.getPropertyValue("--card-min")) * (parseFloat(style.getPropertyValue("--card-scale")) || 1);
      const gap = parseFloat(style.columnGap) || 0;
      if (card > 0) setFits(Math.max(1, Math.floor((area.clientWidth + gap) / (card + gap))));
    };
    measure();
    // The preview's width, and the cards' (Card size's slider sets --card-scale without drawing them again).
    const sizes = new ResizeObserver(measure);
    sizes.observe(area);
    sizes.observe(grid);
    return () => sizes.disconnect();
  }, [entries, view.image]);
  if (!entries?.length) return null;
  // Cards side by side: one installed (made up, for this card alone), one not installed, and a real game with two of its
  // real ports, installed or not as they are here: one card with Combine same game on, else each port's own.
  const [installed, updating, port, other] = entries;
  const now = Date.now();
  const installs: Record<string, Install> = { [installed.id]: { version: installed.verified?.version ?? "1.0.0", releasedAt: installed.verified?.releasedAt ?? now, folder: "", executables: [] } };
  const catalog: Record<string, CatalogEntry> = { ...launcher.catalog, [installed.id]: installed };
  const game = port?.games[0];
  // The second card shows as not installed, even where this computer has it; the game's ports, as they are here.
  const shown = { ...launcher.installs, ...installs };
  if (updating) delete shown[updating.id];
  const combined = !!(view.byGame && game && other && other.games[0]?.id === game.id);
  const card = { image: view.image, size: view.size, names: view.names, marks: view.marks, installedMarks: view.installedMarks, details: view.details, action: () => null, onOpen: () => {} };
  const tiles = [
    <LibraryTile key="installed" entry={installed} nameOrder={view.nameOrder} inLibrary {...card} />,
    updating && <LibraryTile key="updating" entry={updating} nameOrder={view.nameOrder} inLibrary {...card} />,
    ...(combined && port && other && game
      ? [<GameTile key="game" stack={{ game, ports: [port, other] }} nameOrder={view.nameOrder} inLibrary={() => true} {...card} />]
      : [port, other].map((e) => e && <LibraryTile key={e.id} entry={e} nameOrder={view.nameOrder} inLibrary {...card} />)),
  ].filter(Boolean);
  const count = Math.min(tiles.length, fits);
  return (
    <div ref={box} className="view-choice card-sample library-card-sample" aria-hidden="true">
      <span className="view-label">
        <Trans comment="Above a sample card, showing how the options picked look">Preview</Trans>
      </span>
      <LauncherOverride value={{ ...launcher, installs: shown, jobs: {}, catalog }}>
        <div className={libraryGridClass(view)} style={{ ...libraryGridStyle(view), "--sample-cards": count } as CSSProperties} inert>
          {tiles.slice(0, count)}
        </div>
      </LauncherOverride>
    </div>
  );
}

// Library cards an earlier copy of this file marked as under the pointer (for Card hover) go back to normal.
if (typeof document !== "undefined") document.querySelectorAll('.library-tile[data-focus="show"]').forEach((tile) => tile.removeAttribute("data-focus"));

/** The catalog's app for the sample card, kept while the launcher runs so it stays the same one each time the menu opens. */
let sampled: Entry | undefined;

/**
 * The app the sample cards show, Discover's and the library's the same one: the catalog's best rated, or offline, one
 * the launcher has. Undefined while it's asked for; null with none.
 */
/**
 * Four of the catalog's apps for Settings' sample cards: the one sampleEntry picks, one more with art, then two real ports
 * of one real game (the page's first game with two, else one asked for), or, with none found, one app with art.
 */
let sampledList: Entry[] | undefined;
function useSampleEntries() {
  const { client, config, catalog } = useLauncher();
  const [entries, setEntries] = useState<Entry[] | null | undefined>(sampledList);
  useEffect(() => {
    if (sampledList) return;
    let live = true;
    const hasArt = (e: Entry) => !!(e.libraryArt?.capsule || e.libraryArt?.header || e.artwork);
    const pick = (items: readonly Entry[], ports: Entry[]) => {
      const first = sampleEntry(items);
      if (!first) return [];
      const rest = items.filter((e) => e !== first && !ports.includes(e) && hasArt(e));
      return [first, ...rest.slice(0, 1), ...(ports.length >= 2 ? ports.slice(0, 2) : rest.slice(1, 2))];
    };
    // Two ports of one game: from the apps at hand, else asked for, game by game, of the first few games they play.
    const portsOf = (items: readonly Entry[]) => {
      const byGame = new Map<string, Entry[]>();
      for (const e of items) if (e.games[0] && hasArt(e)) byGame.set(e.games[0].id, [...(byGame.get(e.games[0].id) ?? []), e]);
      return [...byGame.values()].find((ports) => ports.length >= 2) ?? [];
    };
    const findPorts = async (items: readonly Entry[]) => {
      const found = portsOf(items);
      if (found.length) return found;
      const slugs = [...new Set(items.flatMap((e) => (e.games[0] ? [e.games[0].slug] : [])))].slice(0, 5);
      for (const slug of slugs) {
        const ports = await client.game(slug).then((d) => (d ? portsOf(d.entries) : []), () => []);
        if (ports.length) return ports;
      }
      return [];
    };
    const choose = async (items: readonly Entry[]) => pick(items, await findPorts(items));
    client.apps({ sort: "rating", os: catalogOs(config.os) }).then(
      async (page) => {
        sampledList = await choose(page.items);
        if (live) setEntries(sampledList);
      },
      async () => {
        const list = await choose(Object.values(catalog));
        if (live) setEntries(list);
      },
    );
    return () => {
      live = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return entries;
}

function useSampleEntry() {
  const { client, config, catalog } = useLauncher();
  const [entry, setEntry] = useState<Entry | null | undefined>(sampled);
  useEffect(() => {
    if (sampled) return;
    let live = true;
    client.apps({ sort: "rating", os: catalogOs(config.os) }).then(
      (page) => {
        sampled = sampleEntry(page.items);
        if (live) setEntry(sampled ?? null);
      },
      () => live && setEntry(sampleEntry(Object.values(catalog)) ?? null),
    );
    return () => {
      live = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return entry;
}

/**
 * A card as the options have it, since the page's own are out of sight: under Browse's banner, or not there at all in
 * Settings. Only to look at, with nothing to focus or press. Offline, one from the library; with none, no card.
 */
function CardSample() {
  const { consoleNames } = useLauncher();
  const { look, details, wrap, card } = useBrowseCards();
  const entry = useSampleEntry();
  if (entry === null) return null;
  return (
    <div className="view-choice card-sample" aria-hidden="true">
      <span className="view-label">
        <Trans comment="Above a sample card, showing how the options picked look">Preview</Trans>
      </span>
      <div className={`entry-card ${look}${wrap ? " wrap-names" : ""}`}>
        <div className="card-open">
          {/* Any app can be New here, or its box would seem to do nothing. */}
          {entry ? (
            <EntryCardContent entry={{ ...entry, addedAt: Date.now() }} look={look} details={details} coverSources={card(entry).coverSources} consoleName={(tag) => (Object.hasOwn(consoleNames, tag) ? consoleNames[tag] : undefined)} />
          ) : (
            <span className="card-cover" />
          )}
        </div>
      </div>
    </div>
  );
}

/** Whether the cards' long names wrap onto more lines (issue 507), in the library's View menu and Browse's. */
function WrapNamesToggle({ value, onChange }: { value: boolean; onChange: (wrap: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <Trans comment="Library and Browse view option: a card's long name (and the line under it) goes onto more lines, rather than being cut short with … and scrolling on hover">Show long names on more lines</Trans>
    </label>
  );
}

/** A box for each detail cards can show, in the library's View menu and Browse's; `names` in place of Browse's words for some. */
/** `off`: its own boxes greyed and not to be changed; `children` (more rows, after them) stay as they are. */
function DetailChoice<D extends string>({ options, value, onChange, names, icons, title, titleIcon, noTitle, off, children }: { options: readonly D[]; value: readonly D[]; onChange: (details: D[]) => void; names?: Partial<Record<D, MessageDescriptor>>; icons?: Partial<Record<D, ReactNode>>; title?: string; titleIcon?: ReactNode; noTitle?: boolean; off?: boolean; children?: ReactNode }) {
  return (
    <div className="view-choice detail-list">
      {!noTitle && (
        <span className={`view-label${titleIcon ? " with-icon" : ""}`}>
          {titleIcon}
          {title ?? <Trans comment="Above a box for each detail the cards can show">Show on cards</Trans>}
        </span>
      )}
      {/* Not a box of its own (app.css): only greys its rows out. */}
      <fieldset className="detail-options" disabled={off}>
      {options.map((detail) => (
        <label key={detail} className="toggle">
          <input type="checkbox" checked={value.includes(detail)} onChange={(e) => onChange(e.target.checked ? [...value, detail] : value.filter((d) => d !== detail))} />
          {icons?.[detail] ? (
            <span className="toggle-text">
              {icons[detail]}
              {i18n._(names?.[detail] ?? DETAIL_NAMES[detail as unknown as CardDetail])}
            </span>
          ) : (
            i18n._(names?.[detail] ?? DETAIL_NAMES[detail as unknown as CardDetail])
          )}
        </label>
      ))}
      </fieldset>
      {children}
    </div>
  );
}
/** A library card's line under its name is the other name, the app's or its game's, not always the game and console. */
/** An icon before each of Card details' names, a hint of what it shows. */
const LIBRARY_DETAIL_ICONS: Partial<Record<LibraryDetail, ReactNode>> = {
  icon: <AppWindow size={14} aria-hidden="true" />,
  subtitle: <AlignLeft size={14} aria-hidden="true" />,
  kinds: <Tag size={14} aria-hidden="true" />,
  rating: <ThumbsUp size={14} aria-hidden="true" />,
  updated: <CalendarClock size={14} aria-hidden="true" />,
  version: <Hash size={14} aria-hidden="true" />,
  update: <RefreshCw size={14} aria-hidden="true" />,
  platforms: <Monitor size={14} aria-hidden="true" />,
  ai: <Bot size={14} aria-hidden="true" />,
};
const LIBRARY_DETAIL_NAMES: Partial<Record<LibraryDetail, MessageDescriptor>> = {
  subtitle: msg({ message: "Name underneath", comment: "Library card detail: the other name (the app's or the game's) under the large one" }),
  version: msg({ message: "Installed version", comment: "Library card detail: the version installed on this computer, always shown under the name" }),
  update: msg({ message: "Update available", comment: "Library card detail: the newer version there is to update to, on a line under the name" }),
};
const LOOK_ICONS: Record<CardLook, ReactNode> = { box: <RectangleVertical size={15} aria-hidden="true" />, wide: <RectangleHorizontal size={15} aria-hidden="true" /> };

/**
 * A card's box art or icon, at about the size it shows (cardSources: a resized copy, else SteamGridDB's thumbnail,
 * else the picture itself); the next picture when one doesn't load, then the placeholder.
 */
export function CardArt({ entry, image, sizes = artSizes(image, "medium") }: { entry: Pick<Entry, "projectName" | "libraryArt" | "artwork">; image: Exclude<CardImage, "cover">; sizes?: string }) {
  const tries = artFor(entry, image).flatMap((art) => cardSources(art.src, sizes).map((source) => ({ ...source, fit: art.fit, art: art.src })));
  const key = tries.map((a) => a.src).join(" ");
  const [failed, setFailed] = useState({ key, count: 0 });
  const art = tries[failed.key === key ? failed.count : 0];
  const name = entry.projectName;
  if (!art)
    return (
      <div className="card-art placeholder" data-fit="none">
        <Gamepad2 size={44} strokeWidth={1} />
      </div>
    );
  return (
    <div className={`card-art ${art.fit}`} data-fit={art.fit}>
      {art.fit === "letterbox" && <img className="card-art-blur" src={blurSource(art.art)} alt="" aria-hidden="true" {...imageLoading({ src: blurSource(art.art) })} />}
      <img
        key={art.src}
        src={art.src}
        srcSet={art.srcSet}
        sizes={art.sizes}
        alt={image === "box" ? t`${name} box art` : t`${name} icon`}
        {...imageLoading(art)}
        onError={() => setFailed((f) => ({ key, count: (f.key === key ? f.count : 0) + 1 }))}
      />
    </div>
  );
}
