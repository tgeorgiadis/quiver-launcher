/**
 * The library's view options (view.ts): the controls, in the library's View
 * menu and in Settings, and the picture a box art or icon card shows.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { LibraryTile } from "./library-tile";
import { ChevronDown, Gamepad2, Grid2x2, Grid3x3, LayoutGrid, List, PanelLeft, PanelTop, RectangleHorizontal, RectangleVertical, Square } from "lucide-react";
import { msg, plural, t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";
import { i18n } from "@quiverlauncher/i18n";
import type { Entry } from "@quiverlauncher/api";
import { CARD_DETAILS, EntryCardContent, OS_ICONS, OS_NAMES, blurSource, boxOf, cardSources, coverOf, imageLoading, type CardDetail, type CardLook } from "@quiverlauncher/ui";
import { catalogOs, tvModeOn, useLauncher } from "./store";
import { CARD_LOOKS, DETAIL_NAMES, browseCardsOf, sampleEntry, savedBrowseCards, type BrowseCards } from "./browse-cards";
import { PLATFORMS, platformsOf, savedPlatforms, type Platform } from "./platforms";
import { SIDEBAR_SIZES } from "./sidebar";
import { GRID_GROUP_BYS, GROUP_BYS, gridGroupBy, isGroupBy, type GroupBy } from "./group";
import { CARD_IMAGES, CARD_SCALE, LAYOUTS, LIBRARY_DETAILS, NAME_ORDERS, PLAYLISTS_PLACES, SIDEBAR_MIN_WIDTH, TV_VIEW, artFor, savedView, viewOf, type CardImage, type CardSize, type LibraryDetail, type LibraryView, type PlaylistsPlace } from "./view";

/** This computer's library view, and a way to change it. */
export function useLibraryView() {
  const { settings, setSettings, config } = useLauncher();
  const saved = viewOf(settings.library);
  const view = tvModeOn(settings, config) ? { ...saved, ...TV_VIEW } : saved;
  return {
    view,
    // Sections by console were a switch before there were other sections.
    groupBy: isGroupBy(settings.groupBy) ? settings.groupBy : settings.byConsole ? ("console" as const) : undefined,
    /** `groupBy: null` puts the library in one piece again. */
    set: (next: Partial<LibraryView> & { groupBy?: GroupBy | null }) => {
      const { groupBy, ...rest } = next;
      const { byConsole: _, groupBy: __, ...others } = settings;
      setSettings({
        ...(groupBy === undefined ? settings : { ...others, ...(groupBy ? { groupBy } : {}) }),
        library: savedView({ ...saved, ...rest }),
      });
    },
  };
}

/** The library's sections, a menu of their own beside Sort; the grid's without sections by game (group.ts). */
export function GroupBySelect({ grid }: { grid?: boolean }) {
  const { groupBy: picked, set } = useLibraryView();
  const groupBy = grid ? gridGroupBy(picked) : picked;
  return (
    <span className={`quiet-select group-by${groupBy ? " on" : ""}`}>
      <select aria-label={t`Group by`} value={groupBy ?? ""} onChange={(e) => set({ groupBy: isGroupBy(e.target.value) ? e.target.value : null })}>
        {(grid ? GRID_GROUP_BYS : GROUP_BYS).map(([value, label]) => (
          <option key={value} value={value}>
            {i18n._(label)}
          </option>
        ))}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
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
export function ViewOptions({ groups, inSettings }: { groups?: boolean; inSettings?: boolean }) {
  const { view, set } = useLibraryView();
  const { settings, config } = useLauncher();
  const fits = useSidebarFits();
  // TV mode's look decides these (TV_VIEW); the player's choices are kept for when it's left.
  const tv = tvModeOn(settings, config);
  // Where the sidebar doesn't fit, the library is a grid; the choice is kept for a wider window.
  const layout = view.layout === "sidebar" && !fits ? "grid" : view.layout;
  const cards = layout !== "sidebar";
  // The card's look, its long names and what shows with them: what Discover's cards have too (BrowseCardOptions), so in
  // Settings, where the two are one under the other, first and in the same order.
  const cardImage = cards && !tv && <Choice label={t`Card image`} options={CARD_IMAGES} icons={IMAGE_ICONS} value={view.image} onChange={(image) => set({ image })} />;
  const wrapNames = cards && view.names && <WrapNamesToggle value={view.wrapNames} onChange={(wrapNames) => set({ wrapNames })} />;
  // With the names: a card without them has the art alone.
  const details = cards && view.names && <DetailChoice options={LIBRARY_DETAILS} value={view.details} onChange={(details) => set({ details })} names={LIBRARY_DETAIL_NAMES} />;
  return (
    <div className="view-options">
      {inSettings && (
        <>
          {cardImage}
          {wrapNames}
          {/* A card from the library as these options have it, beside what the cards show: as Discover cards has. */}
          {cards && (
            <div className="card-preview">
              <LibraryCardSample />
              {details}
            </div>
          )}
        </>
      )}
      {/* Where the sidebar doesn't fit, the grid is the only layout. */}
      {fits && !tv && <Choice label={t({ message: "Layout", comment: "Library view option" })} options={LAYOUTS} icons={LAYOUT_ICONS} value={layout} onChange={(layout) => set({ layout })} />}
      {/* The grid's playlists: along the top, or down a panel beside it, where one fits. */}
      {cards && fits && !tv && (
        <Choice label={t({ message: "Playlists position", comment: "Library view option: where the grid's playlists go" })} options={PLAYLISTS_PLACES} icons={PLAYLISTS_ICONS} value={view.playlists} onChange={(playlists) => set({ playlists })} />
      )}
      {/* The sidebar has no cards. */}
      {!inSettings && cardImage}
      {cards && !tv && <CardSizeSlider value={view.cardScale} onChange={(cardScale) => set({ cardScale })} />}
      {cards && (
        <label className="toggle">
          <input type="checkbox" checked={view.names} onChange={(e) => set({ names: e.target.checked })} />
          <Trans>Show names on cards</Trans>
        </label>
      )}
      {cards && (
        <label className="toggle">
          <input type="checkbox" checked={view.byGame} onChange={(e) => set({ byGame: e.target.checked })} />
          <Trans comment="Library view option: a game's ports (apps that play it) share one card, which lists them">One card for each game</Trans>
        </label>
      )}
      {/* A game's card has the game's name; an app's, the one picked. */}
      {cards && view.names && !view.byGame && <Choice label={t`Large name`} options={NAME_ORDERS} value={view.nameOrder} onChange={(nameOrder) => set({ nameOrder })} />}
      {/* The same choice, for the sidebar's names: the one shown, or the one on top of both. */}
      {layout === "sidebar" && <Choice label={view.bothNames ? t`Name on top` : t({ message: "Name", comment: "Library view option: which name the sidebar shows, the game's or the app's" })} options={NAME_ORDERS} value={view.nameOrder} onChange={(nameOrder) => set({ nameOrder })} />}
      {layout === "sidebar" && (
        <label className="toggle">
          <input type="checkbox" checked={view.bothNames} onChange={(e) => set({ bothNames: e.target.checked })} />
          <Trans>Show both names</Trans>
        </label>
      )}
      {layout === "sidebar" && <SidebarWidth />}
      {/* The sidebar has none. */}
      {cards && (
        <label className="toggle">
          <input type="checkbox" checked={view.continuePlaying} onChange={(e) => set({ continuePlaying: e.target.checked })} />
          <Trans>Show Continue playing</Trans>
        </label>
      )}
      {cards && (
        <label className="toggle">
          <input type="checkbox" checked={view.marks} onChange={(e) => set({ marks: e.target.checked })} />
          <Trans>Show installed and update icons</Trans>
        </label>
      )}
      {cards && (
        <label className="toggle">
          <input type="checkbox" checked={view.greyUninstalled} onChange={(e) => set({ greyUninstalled: e.target.checked })} />
          <Trans comment="Library view option: the cards of apps in the library but not installed on this computer have a greyed picture">Grey out apps that aren't installed</Trans>
        </label>
      )}
      {!inSettings && (
        <>
          {wrapNames}
          {details}
        </>
      )}
      {groups && (
        <div className="view-choice">
          <span className="view-label">
            <Trans comment="Library view option: how the library is split into sections">Sections</Trans>
          </span>
          <GroupBySelect grid={cards} />
        </div>
      )}
    </div>
  );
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
const LAYOUT_ICONS: Record<LibraryView["layout"], ReactNode> = { grid: <LayoutGrid size={15} aria-hidden="true" />, sidebar: <List size={15} aria-hidden="true" /> };
const PLAYLISTS_ICONS: Record<PlaylistsPlace, ReactNode> = { top: <PanelTop size={15} aria-hidden="true" />, side: <PanelLeft size={15} aria-hidden="true" /> };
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
    <div className="view-choice">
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
function Choice<T extends string>({ label, options, icons, value, onChange }: { label: string; options: [T, MessageDescriptor][]; icons?: Record<T, ReactNode>; value: T | null; onChange: (value: T) => void }) {
  return (
    <div className="view-choice">
      <span className="view-label">{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map(([option, text]) => (
          <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
            {icons?.[option]}
            {i18n._(text)}
          </button>
        ))}
      </div>
    </div>
  );
}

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
 * A library card as the View options have it (Settings → Library cards), as CardSample is Discover's, and of the same
 * app (useSampleEntry), in a grid of one with the library grid's look. Only to look at, with nothing to focus or press.
 */
function LibraryCardSample() {
  const { view } = useLibraryView();
  const entry = useSampleEntry();
  if (!entry) return null;
  const grid = `catalog-grid library-grid layout-grid image-${view.image} size-${view.size}${view.names ? "" : " no-names"}${view.greyUninstalled ? " grey-uninstalled" : ""}${view.names && view.wrapNames ? " wrap-names" : ""}`;
  const lines = view.details.filter((d) => d === "subtitle" || d === "rating" || d === "updated" || d === "version" || d === "update").length + (view.details.some((d) => d === "kinds" || d === "ai" || d === "platforms") ? 1 : 0);
  return (
    <div className="view-choice card-sample library-card-sample" aria-hidden="true">
      <span className="view-label">
        <Trans comment="Above a sample card, showing how the options picked look">Preview</Trans>
      </span>
      <div className={grid} style={{ "--tile-lines": lines } as CSSProperties} inert>
        <LibraryTile entry={entry} image={view.image} size={view.size} names={view.names} nameOrder={view.nameOrder} marks={view.marks} details={view.details} inLibrary action={() => null} onOpen={() => {}} />
      </div>
    </div>
  );
}

/** The catalog's app for the sample card, kept while the launcher runs so it stays the same one each time the menu opens. */
let sampled: Entry | undefined;

/**
 * The app the sample cards show, Discover's and the library's the same one: the catalog's best rated, or offline, one
 * the launcher has. Undefined while it's asked for; null with none.
 */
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
function DetailChoice<D extends string>({ options, value, onChange, names }: { options: readonly D[]; value: readonly D[]; onChange: (details: D[]) => void; names?: Partial<Record<D, MessageDescriptor>> }) {
  return (
    <div className="view-choice">
      <span className="view-label">
        <Trans comment="Above a box for each detail the cards can show">Show on cards</Trans>
      </span>
      {options.map((detail) => (
        <label key={detail} className="toggle">
          <input type="checkbox" checked={value.includes(detail)} onChange={(e) => onChange(e.target.checked ? [...value, detail] : value.filter((d) => d !== detail))} />
          {i18n._(names?.[detail] ?? DETAIL_NAMES[detail as unknown as CardDetail])}
        </label>
      ))}
    </div>
  );
}
/** A library card's line under its name is the other name, the app's or its game's, not always the game and console. */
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
