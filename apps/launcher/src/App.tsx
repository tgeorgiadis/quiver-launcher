import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { enterLibrary } from "./library-entrance";
import { abbreviatedConsole } from "./group";
import { isDivider, isPageButton, TopBarMenu, topBarHidden, topBarLabel, topBarOrder, topBarShows, type TopBarButton } from "./top-bar-buttons";
import { GalleryHorizontal, ArrowUpDown, Filter, ArrowLeft, ArrowUp, BookOpen, Save, ChevronDown, Cloud, CircleArrowDown, CircleCheck, CirclePlay, CircleUser, Compass, Disc3, Download, Eye, EyeOff, FolderInput, FolderOpen, FolderPen, FolderSearch, FolderSync, History, Info, MessagesSquare, LayoutGrid, Palette, Library, LogOut, PanelLeft, Mail, MoreHorizontal, Flag, Package, PackagePlus, Pencil, Pin, Play, Plus, Search, Settings2, SettingsIcon, RefreshCw, RotateCcw, ShieldAlert, ShieldCheck, ShieldX, SlidersHorizontal, Smile, Trash2, TriangleAlert, Tv, Wrench, X, MonitorCog, Moon, Sun } from "lucide-react";
import { ApiError, type AppQuery, type Asset, type Entry, type GameMatch, type Os, type Page, type ProjectType } from "@quiverlauncher/api";
import { msg, plural, t } from "@lingui/core/macro";
import { Plural, Trans } from "@lingui/react/macro";
import { i18n } from "@quiverlauncher/i18n";
import type { MessageDescriptor } from "@lingui/core";
import { Artwork, OS_NAMES, PlatformIcons, ReleaseBadge, SourcedImage, cardSources, warmImage } from "@quiverlauncher/ui";
import { PORTABLE_FILE, availableOn, canGet, catalogOs, declinedUpdate, earlyGetOffer, earlyOffer, filesAddable, folderNameOf, hasUpdate, locatable, movable, noProgram, pulledVerified, renamable, rootOf, samePath, setupBatch, skipped, stillWaiting, tvModeOn, updateFor, updatesByItself, updatesOf, useJob, useLauncher, KeptLauncher, versionKnown, type AppMove, type Choice, type SetupAsking } from "./store";
import { TabPrompt } from "./pad-hints";
import { TabScroller } from "./tab-scroller";
import { Dialog, FilterPill, LibraryPage, MultiPill, Popover, consoleOptions, filterLabel, pickedLabel, projectTypeOptions, withOverrides, type MultiOption } from "./library";
import { BrowseCardOptions, browseCardSource, useBrowseCards, useLibraryView, useSidebarFits } from "./library-view";
import { DownloadsButton, DownloadsPage, DownloadsStrip, SidebarDownloads } from "./downloads-page";
import { VersionsDialog, PanelFormHead, ProjectDetails, Readme, ReleasesTab, RepositoryLink, Shortcuts, Consoles, Tags, Versions, checkingOf, foldersOn, hoursFrom, prefetchHistory, scanText, useAppDetail, useListed, useReleaseHistory, useReleases } from "./detail";
import { UpdateBanner, useUpdateCheck } from "./update";
import { useAnnouncementsCheck } from "./announcements";
import { AnnouncementBanner, AnnouncementsButton, AnnouncementsDialog, useTidyDismissals } from "./announcements-ui";
import { LaunchOptionsButton, outsideFolder } from "./launch-options";
import { AddFilesButton, AddFilesDialogBody } from "./app-files";
import { versionLabel, wayOffLabel } from "./versions";
import { FeedbackBox, FeedbackTab, HowItRuns, useOwnFeedback, type Intent } from "./feedback";
import { CommunityButton, CommunityPage, DiscussionNavProvider, DiscussionsTab, ThreadDetails, useDiscussionCount, useDiscussionsAhead, useThread } from "./discussions";
import { useWiderThan } from "./wide";
import { CorrectionStatusPanel, useReportProblem } from "./correction";
import { GamePage, GamesSection, type GameLink } from "./game";
import { WaysToPlay, prefetchWaysToPlay } from "./ways-to-play";
import { Discover, MoreLikeThis, launcherHero, prefetchBrowse, prefetchMoreLikeThis, type SeeAll } from "./discover";
import { prefetchApp, prefetchGame, prefetchReviews } from "./app-memory";
import { KeptScreen } from "./kept-screen";
import { keepGames, keepGrid, keptEntry, keptGames, keptGrid } from "./browse-memory";
import { ErrorBoundary } from "./boundary";
import { FORWARD, focusShownPage, pageArea, toTop } from "./spatial";
import { track, trackScreen } from "./telemetry";
import { useEnterOnChange } from "./motion";
import { TelemetryNotice, useTelemetrySetup } from "./telemetry-ui";
import { managesCatalog, useAccount, type CatalogDefaults } from "./account";
import { native } from "./native";
import { sizeLabel } from "./downloads";
import { correctionClient } from "./corrections";
import { GameFailedPrompt } from "./game-report-prompt";
import { PortPreparePrompt } from "./port-prepare";
import { isCustom, isLocal, isOwn } from "./custom";
import { ArtFields, artValues, artValuesOk, fromArtValues } from "./custom-art";
import { AddApp, ChangeGame, LinkToCatalog } from "./own";
import { ModsButton } from "./mods";
import { MediaTab } from "./media";
import { PlayStats } from "./library-sidebar";
import { useTopBarFit } from "./top-bar-fit";
import { ResizeEdges, WindowControls, moveWindow, movesByPage, resizeEdges, useWindowButtons } from "./window-bar";
import { SettingsPage, useDiscordPresence, useTray } from "./settings-page";
import { useDownloadCache } from "./cache-fetch";
import { CacheChoice } from "./cache-page";
import { MANAGE_TAGS } from "./tag-settings";
import { OPEN_APP } from "./cloud-saves-page";
import { OPEN_GAME } from "./ways-to-play";
import { OldLibrary } from "./old-library";
import { Setup, showsSetup } from "./setup";
import { savesChanged, savesOf, savesOn } from "./saves";
import type { CloudUsage } from "./cloud-saves";
import { SavesTab } from "./saves-tab";
import { PortSettingsTab, usePortSettings } from "./port-settings";
import { FilePicker } from "./file-picker";
import { BrowseMenu, fileName, menuArrows } from "./card-menu";
import { browseShown, hiddenMatches, toggleHidden, type HiddenView } from "./browse-hidden";
import { BrowseTickArea, TickableCard } from "./browse-ticking";
import { closesOutside } from "./overlay";
import { OwnCopyChips, OwnCopyPrompt } from "./own-copy-setup";
import { copiesNeeded } from "./own-copy";
import { GameCopiesNotice } from "./own-copy-settings";
import { AppUpdatesNotice } from "./app-updates";
import { ReleaseFiles } from "./release-files";
import { installedFormat, type LinuxFormat } from "./assets";

type Tab = "library" | "browse";
/** A page over the library or catalog: an app's, an original game's, Downloads or Settings. */
/** Where an app's page opens: its Releases, with a version's notes open (Downloads' See changelog), its Player feedback, or its Discussions (a discussion's app name). */
export type PageAt = { releases: string } | { feedback: true } | { readme: true } | { discussions: true };
type View =
  | { kind: "app"; entry: Entry; at?: PageAt }
  | { kind: "game"; game: GameLink }
  | { kind: "downloads" }
  | { kind: "settings"; section?: "general" | "library" | "copies" | "cloud" | "app-updates" | "updates"; anchor?: "v3" | "top-bar" }
  // ("copies" and "cloud": Apps, at its Game copies or App cloud saves.)
  // A discussion opens in Community, at it, from wherever there's a link to one (a followed one's, the site's).
  | { kind: "community"; thread?: string };
const viewKey = (v: View) => (v.kind === "app" ? `app:${v.entry.id}` : v.kind === "game" ? `game:${v.game.slug}` : v.kind);
const shorten = (text: string) => (text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text);
/** "v1.2" for "1.2" or "v1.2": releases are tagged either way. */
/** "v1.2" and "1.2" are the same release. */
/** The website, where accounts are created and passwords reset. */
const SITE = "https://quiverlauncher.com";
const bare = (version: string) => version.trim().replace(/^v/i, "");

export function App() {
  useTelemetrySetup();
  useUpdateCheck();
  useTray();
  useDiscordPresence();
  useDownloadCache();
  const { library, client, settings, setSettings, config, catalog, catalogTotal, consoles, remember, setNotice } = useLauncher();
  // TV mode, a larger look over the library and Browse: turned on, or by itself in Steam's Game Mode.
  const tv = tvModeOn(settings, config);
  const setTv = (on: boolean) => setSettings({ ...settings, tvMode: on ? "on" : "off" });
  useAnnouncementsCheck(client);
  useTidyDismissals();
  // A new player starts in the catalog; everyone else in their library.
  const [tab, setTab] = useState<Tab>(library.length ? "library" : "browse");
  // Pages opened from the list, each over the one before: Back goes down one.
  const [stack, setStack] = useState<View[]>([]);
  const [search, setSearch] = useState("");
  // Browse's filters as the player picked them, kept while they're in the library: Browse starts again from them.
  const [browseKept, setBrowseKept] = useState<KeptBrowse | null>(null);
  // Browse, once shown, is kept while the player is in the library, as the library is while they're in Browse (kept-screen.tsx).
  const [browseShown, setBrowseShown] = useState(tab === "browse");
  const [signingIn, setSigningIn] = useState(false);
  // Read before this start counts as one (useTelemetrySetup).
  const [settingUp, setSettingUp] = useState(() => showsSetup(settings));
  const [adding, setAdding] = useState(false);
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  // Where each covered page was scrolled to and what had focus, to put back on the way back.
  const covered = useRef<{ y: number; focus: Element | null }[]>([]);
  // The pages Back left, the last one left last: Forward opens them again, until another page is opened.
  const ahead = useRef<View[]>([]);
  const push = useCallback((view: View) => {
    const here = { y: pageArea().scrollTop, focus: document.activeElement };
    setStack((s) => {
      covered.current[s.length] = here;
      // A page already open further down is gone back to, so the stack stays short.
      // Community, gone back to for a discussion, opens at it.
      const i = s.findIndex((v) => viewKey(v) === viewKey(view));
      return i < 0 ? [...s, view] : view.kind === "community" && view.thread ? [...s.slice(0, i), view] : s.slice(0, i + 1);
    });
  }, []);
  const open = useCallback(
    (view: View) => {
      ahead.current = [];
      push(view);
    },
    [push],
  );
  const openApp = useCallback((entry: Entry, at?: PageAt) => open({ kind: "app", entry, at }), [open]);
  const openGame = useCallback((game: GameLink) => open({ kind: "game", game }), [open]);
  const openDownloads = useCallback(() => open({ kind: "downloads" }), [open]);
  const openSettings = useCallback(() => open({ kind: "settings" }), [open]);
  const openCommunity = useCallback(() => open({ kind: "community" }), [open]);
  const openDiscussion = useCallback((id: string) => open({ kind: "community", thread: id }), [open]);
  // A discussion's app name opens that app's Discussions; an app not in the catalog loaded here is asked for by its slug.
  const openAppDiscussions = useCallback(
    async (entryId: string, slug?: string) => {
      const entry = catalog[entryId] ?? (slug ? (await client.app(slug).catch(() => null))?.entry : undefined);
      if (entry) openApp(entry, { discussions: true });
    },
    [catalog, client, openApp],
  );
  // A quiverlauncher:// link, as Open in Quiver Launcher on an app's page on quiverlauncher.com makes (links.rs): that
  // app's page, over whatever is showing. Those that came while the page loaded are taken now.
  const catalogNow = useRef(catalog);
  catalogNow.current = catalog;
  useEffect(() => {
    const follow = async () => {
      for (const link of await native.takeLinks().catch(() => [])) {
        if (link.kind !== "app") continue;
        const { slug } = link;
        let failed: unknown;
        const entry =
          Object.values(catalogNow.current).find((e) => e.slug === slug) ??
          (await client.app(slug).then(
            (d) => d.entry,
            (e: unknown) => void (failed = e),
          ));
        if (entry) openApp(entry);
        else if (failed instanceof ApiError && failed.status === 404) setNotice(t`Quiver's catalog has no app at that address.`, { stays: true });
        else setNotice(t`Couldn't reach quiverlauncher.com. Check your connection and try again.`, { stays: true });
      }
    };
    void follow();
    const listening = native.onLinks(() => void follow());
    return () => void listening.then((stop) => stop());
  }, [client, openApp, setNotice]);
  const discussionNav = useMemo(
    () => ({ openDiscussion, openCommunity, openApp: openAppDiscussions, signIn: () => setSigningIn(true) }),
    [openDiscussion, openCommunity, openAppDiscussions],
  );
  // An app's Tags menu asks for the player's tags, in Settings' Library section (tag-settings.tsx).
  useEffect(() => {
    const manage = () => open({ kind: "settings", section: "library" });
    window.addEventListener(MANAGE_TAGS, manage);
    return () => window.removeEventListener(MANAGE_TAGS, manage);
  }, [open]);
  // Settings' Cloud saves lists apps, and each can ask for its page (cloud-saves-page.tsx).
  useEffect(() => {
    const page = (e: Event) => openApp((e as CustomEvent<Entry>).detail);
    window.addEventListener(OPEN_APP, page);
    return () => window.removeEventListener(OPEN_APP, page);
  }, [openApp]);
  // A library card's list of a game's ports asks for the game's page, with all its ways to play (ways-to-play.tsx).
  useEffect(() => {
    const page = (e: Event) => openGame((e as CustomEvent<GameLink>).detail);
    window.addEventListener(OPEN_GAME, page);
    return () => window.removeEventListener(OPEN_GAME, page);
  }, [openGame]);
  // Read from the stack as shown, not in setStack's updater, which React can run twice.
  const shown = useRef<View[]>([]);
  const goBack = useCallback(() => {
    const left = shown.current.at(-1);
    if (left) ahead.current.push(left);
    setStack((s) => s.slice(0, -1));
  }, []);
  const goForward = useCallback(() => {
    // An app the player added has no page once it's removed: there's no catalog to show it from.
    ahead.current = ahead.current.filter((view) => view.kind !== "app" || !isOwn(view.entry.id) || library.some((i) => i.id === view.entry.id));
    const next = ahead.current.pop();
    if (next) push(next);
  }, [push, library]);
  // Where each of Library and Browse was scrolled to when the player left it: switching back finds it there.
  const tabScroll = useRef<Partial<Record<Tab, number>>>({});
  const scrollTo = useRef<number | null>(null);
  const switchTab = (next: Tab) => {
    if (next !== tab) {
      // Under a page, the tab was where the first page opened from it.
      tabScroll.current[tab] = stack.length ? (covered.current[0]?.y ?? 0) : pageArea().scrollTop;
      scrollTo.current = tabScroll.current[next] ?? 0;
    }
    setTab(next);
    if (next === "browse") setBrowseShown(true);
    setStack([]);
    covered.current = [];
    ahead.current = [];
  };
  const depth = useRef(0);
  useLayoutEffect(() => {
    const back = stack.length < depth.current;
    depth.current = stack.length;
    const at = back ? covered.current[stack.length] : undefined;
    // Braces matter: scrollTo returns a Promise in newer WebView2, and an effect's return value is its cleanup.
    pageArea().scrollTo(0, at?.y ?? scrollTo.current ?? 0);
    scrollTo.current = null;
    if (at?.focus instanceof HTMLElement && at.focus.isConnected) at.focus.focus({ preventScroll: true });
  }, [stack]);
  // Escape, or a controller's Back, goes back a page; an open dialog takes it instead.
  // Listening from the start puts this ahead of any dialog's own listener, so a dialog closing on the same Escape still counts.
  const pages = useRef(0);
  useLayoutEffect(() => {
    pages.current = stack.length;
    shown.current = stack;
  }, [stack]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pages.current && !document.querySelector('[role="dialog"]')) goBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goBack]);
  // Forward (spatial.ts): not from under a dialog, a menu or a dropdown's list, which would stay open over the new page.
  useEffect(() => {
    const onForward = () => void (!document.querySelector('[role="dialog"], [role="menu"], [role="listbox"], .menu.floating') && goForward());
    window.addEventListener(FORWARD, onForward);
    return () => window.removeEventListener(FORWARD, onForward);
  }, [goForward]);
  const top = stack.at(-1);
  // Browse's front page brought ahead while the player is in the library, once the consoles (its shelves) are known
  // and the library has settled: Browse then shows whole at once (discover.tsx, browse-memory.ts).
  const prefetched = useRef(false);
  useEffect(() => {
    if (prefetched.current || tab !== "library" || !consoles.length || tvModeOn(settings, config)) return;
    const later = window.setTimeout(() => {
      prefetched.current = true;
      void prefetchBrowse({ client, os: config.os, consoles, remember, cardSource: (entry) => browseCardSource(settings.browseCards, entry) });
    }, 1500);
    return () => window.clearTimeout(later);
  }, [tab, consoles.length, client]); // eslint-disable-line react-hooks/exhaustive-deps
  // An app's page asked for ahead while the pointer or the focus rests on its card, row or Discover slide a moment, so
  // it opens whole (app-memory.ts): its art (the banner and the icon on it), its ways to play and the apps like it
  // too. Not one the player added, which has no page on the site. Its discussion count and its developer's badges
  // come with its details, so nothing is watched live for a card. The pointer rests 150 ms; the focus longer
  // (FOCUS_REST), so a controller or the keys going along a row ask for the card they stop on, not each one passed.
  const known = useRef({ catalog, library, remember, os: config.os });
  known.current = { catalog, library, remember, os: config.os };
  useEffect(() => {
    let slug: string | undefined;
    let later = 0;
    const rest = (e: Event) => {
      const wait = e.type === "focusin" ? FOCUS_REST : POINTER_REST;
      // A game's page too, from a link to it (an app's "Based on", its ways to play).
      const game = e.target instanceof Element ? e.target.closest("button[data-game]")?.getAttribute("data-game") : null;
      const at = e.target instanceof Element ? e.target.closest(".entry-card[data-slug], .sidebar-row[data-slug], .featured-slide[data-slug], .port-row[data-slug]")?.getAttribute("data-slug") : null;
      const key = game ? `game:${game}` : at ?? undefined;
      if (key === slug) return;
      slug = key;
      window.clearTimeout(later);
      if (game) later = window.setTimeout(() => prefetchGame(client, game), wait);
      if (!at || game) return;
      later = window.setTimeout(() => {
        const { catalog, library, remember, os } = known.current;
        // Browse's cards are all the catalog's; the library's may be the player's own.
        const item = library.find((i) => i.slug === at);
        if (item && isOwn(item.id)) return;
        prefetchApp(client, at);
        prefetchHistory(client, at);
        const listed = (item && catalog[item.id]) || keptEntry(at);
        if (!listed) return;
        // As the page shows it: with the player's own name and artwork.
        const entry = withOverrides(listed, item?.overrides);
        const hero = entry.libraryArt?.hero || entry.libraryArt?.header;
        if (hero) warmImage(launcherHero(hero)[0]);
        const icon = entry.artwork ?? entry.libraryArt?.logo;
        if (icon) warmImage({ src: icon });
        prefetchWaysToPlay({ client, remember }, entry);
        prefetchMoreLikeThis(client, entry, os);
      }, wait);
    };
    document.addEventListener("pointerover", rest);
    document.addEventListener("focusin", rest);
    return () => {
      window.clearTimeout(later);
      document.removeEventListener("pointerover", rest);
      document.removeEventListener("focusin", rest);
    };
  }, [client]);
  // The cards of the screen that shows come in (motion.ts): the top page's, or Library's or Browse's under it.
  const main = useRef<HTMLElement>(null);
  const tabLayer = useRef<HTMLDivElement>(null);
  useEnterOnChange(() => (top ? main.current?.querySelector(":scope > .page-layer:not([hidden])") : tabLayer.current), top ? viewKey(top) : `tab:${tab}`);
  // Its focus there as it's first drawn, the controller's hints with it, when what had the focus went with the screen
  // before (spatial.ts).
  useLayoutEffect(focusShownPage, [top ? viewKey(top) : `tab:${tab}`]); // eslint-disable-line react-hooks/exhaustive-deps
  // Usage data: the screen shown, a catalog app's or game's by its slug (never one the player added).
  const screen = !top ? tab : top.kind === "app" ? `app:${isOwn(top.entry.id) ? "" : top.entry.slug}` : top.kind === "game" ? `game:${top.game.slug}` : top.kind;
  useEffect(() => {
    const [name, slug] = screen.split(":");
    trackScreen({ screen: name, ...(slug !== undefined ? { slug: slug || null } : {}) });
  }, [screen]);
  useEffect(() => void (adding && trackScreen({ screen: "add_app" })), [adding]);
  useEffect(() => void (signingIn && trackScreen({ screen: "sign_in" })), [signingIn]);
  const query = search.trim();
  const searched = shorten(query);
  const listName = tab === "library" ? t`Library` : query ? t`Back to results for “${searched}”` : t({ message: "Discover", comment: "The tab with the catalog of apps" });
  /** What Back on the page at `i` returns to. */
  const backFrom = (i: number) => {
    const below = stack[i - 1];
    return !below
      ? listName
      : below.kind === "app"
        ? below.entry.projectName
        : below.kind === "game"
          ? (below.game.title ?? t`Back`)
          : below.kind === "downloads"
            ? t`Downloads`
            : below.kind === "community"
              ? t`Community`
              : t`Settings`;
  };
  // The Sidebar layout's foot says how downloads are going, in place of the strip.
  const { view: libraryView, set: setLibraryView } = useLibraryView();
  const sidebar = libraryView.layout === "sidebar";
  const sidebarFits = useSidebarFits();
  const strip = !(tab === "library" && libraryView.layout === "sidebar" && sidebarFits);
  const action = useCallback((entry: Entry) => <Action entry={entry} />, []);
  // Library and Browse, made again only when what's passed to them changes: not each time the window draws (a page
  // opened over them, the tab switched), which made every card of theirs again (kept-screen.tsx).
  const switchTabNow = useRef(switchTab);
  useLayoutEffect(() => void (switchTabNow.current = switchTab));
  const toBrowse = useCallback(() => switchTabNow.current("browse"), []);
  const addApp = useCallback(() => setAdding(true), []);
  const signIn = useCallback(() => setSigningIn(true), []);
  const sidebarDownloads = useMemo(() => <SidebarDownloads onOpen={openDownloads} />, [openDownloads]);
  const libraryPage = useCallback(
    (entry: Entry) => (
      <ErrorBoundary fallback={(error) => <PageProblem error={error} />}>
        <AppPage entry={entry} onOpenGame={openGame} onOpenApp={openApp} onSignIn={signIn} />
      </ErrorBoundary>
    ),
    [openGame, openApp, signIn],
  );
  const libraryScreen = useMemo(
    () => <LibraryPage onOpen={openApp} onBrowse={toBrowse} onAdd={addApp} onSignIn={signIn} downloads={sidebarDownloads} action={action} page={libraryPage} />,
    [openApp, toBrowse, addApp, signIn, sidebarDownloads, action, libraryPage],
  );
  const browseScreen = useMemo(
    () => <BrowsePage onOpen={openApp} onOpenGame={openGame} search={search} onSearch={setSearch} kept={browseKept} onKeep={setBrowseKept} />,
    [openApp, openGame, search, browseKept],
  );
  const downloadAction = (entry: Entry) => <Action entry={entry} reasonElsewhere />;
  // Without the system's title bar, the top bar's empty space moves the window.
  const { buttons, maximized } = useWindowButtons();
  const topBar = useRef<HTMLElement>(null);
  useTopBarFit(topBar);
  // Community, Downloads or Settings open: their button is the one lit, not the tab under them as well.
  const pageOpen = top?.kind === "community" || top?.kind === "downloads" || top?.kind === "settings";
  // A right-click on the top bar past its tabs: its buttons' pages and actions, shown or not (top-bar-buttons.tsx).
  const [topBarMenu, setTopBarMenu] = useState<{ x: number; y: number } | null>(null);
  const closeTopBarMenu = useCallback(() => setTopBarMenu(null), []);
  const signedIn = Boolean(useAccount().user);
  // The top bar's Theme button: the system's, then light, then dark, and round again.
  const nextTheme = () => setSettings({ ...settings, theme: settings.theme === undefined ? "light" : settings.theme === "light" ? "dark" : undefined });
  const themeName =
    settings.theme === "light"
      ? t({ message: "Theme: light", comment: "Top bar's Theme button, now light; pressed, it goes dark" })
      : settings.theme === "dark"
        ? t({ message: "Theme: dark", comment: "Top bar's Theme button, now dark; pressed, it follows the system" })
        : t({ message: "Theme: same as the system", comment: "Top bar's Theme button, now following the system; pressed, it goes light" });
  const topBarAct = (b: TopBarButton) => {
    if (b === "account") return signedIn ? void native.openUrl(`${SITE}/account`) : setSigningIn(true);
    if (b === "layout") return (switchTab("library"), setLibraryView({ layout: sidebar ? "grid" : "sidebar" }));
    if (b === "row") return (switchTab("library"), setLibraryView({ layout: libraryView.layout === "row" ? "grid" : "row" }));
    if (b === "tv") return setTv(true);
    if (b === "theme") return nextTheme();
    if (b === "community") return openCommunity();
    if (b === "announcements") return setAnnouncementsOpen(true);
    if (b === "downloads") return openDownloads();
  };
  // The library coming into view (at the start, back from a page or from Discover): its parts come in one after another
  // (library-entrance.ts), started before it's drawn, so nothing shows first.
  const libraryShown = tab === "library" && !top;
  useLayoutEffect(() => {
    const layer = tabLayer.current;
    if (!libraryShown || !layer) return;
    return enterLibrary(layer);
  }, [libraryShown]);
  return (
    <DiscussionNavProvider value={discussionNav}>
    <div className={tv ? "shell tv-mode" : "shell"}>
      {resizeEdges(config.os, buttons, maximized) && <ResizeEdges />}
      <header
        ref={topBar}
        className={buttons === "none" ? "topbar" : "topbar with-window-controls"}
        data-color={settings.topBarColor ?? "match"}
        onMouseDown={buttons === "window" ? (e) => moveWindow(e, movesByPage(config.x11, maximized)) : undefined}
        onContextMenu={(e) => {
          // Past the tabs, not in TV mode (its own look) nor on the window's buttons.
          const tabs = e.currentTarget.querySelector("nav");
          if (tv || !tabs || e.clientX <= tabs.getBoundingClientRect().right || (e.target as Element).closest(".window-controls")) return;
          e.preventDefault();
          setTopBarMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        {/* As on the website; it goes to the library. For a mouse: the Library tab beside it does the same for the d-pad and Tab. */}
        {/* Unless the player hid it, or kept just its icon (Settings → Top Bar's Home button). */}
        {(settings.topBarHome ?? "icon") !== "none" && <button className={(settings.topBarHome ?? "icon") === "icon" ? "brand icon-only" : "brand"} tabIndex={-1} aria-label={t`Quiver Launcher: go to your library`} onClick={() => switchTab("library")}>
          <img src="/quiver-icon-96.png" alt="" width="40" height="40" />
          <span>
            Quiver<span className="brand-label">LAUNCHER</span>
          </span>
        </button>}
        {/* data-tabs: a controller's shoulder buttons go between them, as between TV mode's tabs (spatial.ts). */}
        <nav data-tabs>
          {tv && <TabPrompt step="prevTab" />}
          <button className={tab === "library" && !pageOpen ? "active" : ""} aria-current={tab === "library" && !top ? "page" : undefined} onClick={() => switchTab("library")}>
            <Library size={16} aria-hidden="true" /> <Trans>Library</Trans> <span className="count">{library.length}</span>
          </button>
          <button className={tab === "browse" && !pageOpen ? "active" : ""} aria-current={tab === "browse" && !top ? "page" : undefined} onClick={() => switchTab("browse")}>
            <Compass size={16} aria-hidden="true" /> <Trans comment="The tab with the catalog of apps">Discover</Trans>
            {catalogTotal !== undefined && <span className="count">{catalogTotal}</span>}
          </button>
          {tv && <TabPrompt step="nextTab" />}
        </nav>
        {tv && <Clock />}
        {/* In the player's order, those they hid left out (Settings → General → Top Bar); Leave TV mode always shows. */}
        {topBarOrder(settings.topBarOrder).map((b) => {
          if (!topBarShows(topBarHidden(settings.topBarHidden, config.os), b) && !(b === "tv" && tv)) return null;
          // A line the player put between buttons.
          if (isDivider(b)) return <span key={b} className="topbar-divider" aria-hidden="true" />;
          // Its name beside its icon, where the player asked for names (not in TV mode, whose look is its own).
          const name = (isPageButton(b) ? (settings.topBarPageNames ?? true) : settings.topBarNames) && !tv ? topBarLabel(b) : undefined;
          const named = name ? " named" : "";
          const nameText = name && <span className="topbar-name">{name}</span>;
          switch (b) {
            case "account":
              return <AccountButton key={b} onSignIn={() => setSigningIn(true)} named={Boolean(name)} />;
            case "row": {
              // The library's Single row layout on or off, from wherever the library is; not in TV mode, whose look is its own.
              const row = libraryView.layout === "row";
              const says = row ? t({ message: "Leave the single row", comment: "Top bar's Single row button, while the library is on one row" }) : t({ message: "Show the library on a single row", comment: "Top bar's Single row button" });
              return (
                tab === "library" &&
                !tv && (
                  <button key={b} className={`icon row-button${named}`} aria-label={says} aria-pressed={row} title={says} onClick={() => setLibraryView({ layout: row ? "grid" : "row" })}>
                    <GalleryHorizontal size={19} />
                    {nameText}
                  </button>
                )
              );
            }
            case "layout":
              // The library as a grid or a list, from wherever the library is, as TV mode is beside it; none where the sidebar doesn't fit (a phone).
              return (
                tab === "library" &&
                sidebarFits &&
                !tv && (
                  <button
                    key={b}
                    className={`icon layout-button${named}`}
                    aria-label={sidebar ? t`Show the library as a grid` : t`Show the library as a list`}
                    title={sidebar ? t`Show the library as a grid` : t`Show the library as a list`}
                    onClick={() => setLibraryView({ layout: sidebar ? "grid" : "sidebar" })}
                  >
                    {sidebar ? <LayoutGrid size={19} /> : <PanelLeft size={19} />}
                    {nameText}
                  </button>
                )
              );
            case "theme":
              // Day, night or the system's, in turn: its icon the one in use (Settings → Interface's Theme is the same).
              return (
                <button key={b} type="button" className={`icon theme-button${named}`} aria-label={themeName} title={themeName} onClick={nextTheme}>
                  {settings.theme === "light" ? <Sun size={19} /> : settings.theme === "dark" ? <Moon size={19} /> : <MonitorCog size={19} />}
                  {nameText}
                </button>
              );
            case "tv":
              return tv ? (
                <button key={b} type="button" className="tv-leave" onClick={() => setTv(false)}>
                  <LogOut size={17} aria-hidden="true" />{" "}
                  <span className="tv-leave-label">
                    <Trans comment="Button: back from TV mode to the usual launcher">Leave TV mode</Trans>
                  </span>
                </button>
              ) : (
                <button key={b} className={`icon tv-button${named}`} aria-label={t`TV mode`} title={t`TV mode: for a controller, the couch and a Steam Deck`} onClick={() => setTv(true)}>
                  <Tv size={19} />
                  {nameText}
                </button>
              );
            case "community":
              return <CommunityButton key={b} open={top?.kind === "community"} onOpen={openCommunity} name={name} />;
            case "announcements":
              return <AnnouncementsButton key={b} onOpen={() => setAnnouncementsOpen(true)} name={name} />;
            case "downloads":
              return <DownloadsButton key={b} open={top?.kind === "downloads"} onOpen={openDownloads} name={name} />;
            case "settings":
              return (
                <button key={b} className={`icon page-button settings-button${top?.kind === "settings" ? " active" : ""}${named}`} aria-label={t`Settings`} title={t`Settings`} aria-current={top?.kind === "settings" ? "page" : undefined} onClick={openSettings}>
                  <SettingsIcon size={19} />
                  {nameText}
                </button>
              );
          }
        })}
        <WindowControls buttons={buttons} maximized={maximized} />
      </header>
      {topBarMenu && (
        <TopBarMenu x={topBarMenu.x} y={topBarMenu.y} active={top?.kind === "community" || top?.kind === "downloads" ? top.kind : undefined} onAct={topBarAct} onSettings={() => open({ kind: "settings", section: "general", anchor: "top-bar" })} onClose={closeTopBarMenu} />
      )}
      <main ref={main} className={top ? "app-main" : ""}>
        {/*
          Every page in the stack stays mounted, hidden under the top one, so
          Back finds it as it was left, with the launcher as it was until then
          (KeptLauncher). One that fails shows why and a way back;
          the boundary around them all catches a page failing as it closes, and
          OK brings back the pages still open.
        */}
        <ErrorBoundary
          resetKey={stack.map(viewKey).join(" ")}
          fallback={(error, reset) => {
            const why = error.message;
            return (
              <div className="banner" role="alert">
                <p>
                  <Trans>That page hit a problem as it closed: {why}</Trans>
                </p>
                <button onClick={reset}>
                  <Trans>OK</Trans>
                </button>
              </div>
            );
          }}
        >
          {stack.map((view, i) => (
            <div key={viewKey(view)} className="page-layer" hidden={i !== stack.length - 1}>
              <KeptLauncher shown={i === stack.length - 1}>
                <ErrorBoundary fallback={(error) => <PageProblem error={error} back={backFrom(i)} onBack={goBack} />}>
                  {view.kind === "app" ? (
                    <AppPage entry={view.entry} at={view.at} tv={tv} back={backFrom(i)} toLibrary={!stack[i - 1] && tab === "library"} toDiscover={!stack[i - 1] && tab === "browse" && !query} onClose={goBack} onOpenGame={openGame} onOpenApp={openApp} onSignIn={() => setSigningIn(true)} />
                  ) : view.kind === "downloads" ? (
                    <DownloadsPage back={backFrom(i)} onBack={goBack} onOpen={openApp} action={downloadAction} />
                  ) : view.kind === "settings" ? (
                    <SettingsPage back={backFrom(i)} onBack={goBack} onRunSetup={() => setSettingUp(true)} onOpen={openApp} start={view.section} anchor={view.anchor} />
                  ) : view.kind === "community" ? (
                    <CommunityPage asked={view} back={backFrom(i)} onBack={goBack} />
                  ) : (
                    <GamePage game={view.game} back={backFrom(i)} onBack={goBack} onOpenApp={openApp} action={action} />
                  )}
                </ErrorBoundary>
              </KeptLauncher>
            </div>
          ))}
        </ErrorBoundary>
        {/* Kept mounted under the pages too, so going back keeps the search, filters and scroll. */}
        <div ref={tabLayer} hidden={Boolean(top)}>
          {/* The screen's name for screen readers and heading lists; the top bar's tab shows it to everyone else. */}
          <h1 className="sr-only">{tab === "library" ? <Trans>Library</Trans> : <Trans comment="The tab with the catalog of apps">Discover</Trans>}</h1>
          {/* A download under way always shows how it's going, over whichever banner has its turn. */}
          {strip && <DownloadsStrip onOpen={openDownloads} active offerUpdates={tab === "library" && !tv} />}
          {/*
            One banner at a time, the most pressing first (app.css shows only the first that has something to say):
            the usage-data notice, the launcher's update, updates for apps, bringing over Quiver Launcher 3, then the
            newest announcement. Dealing with one shows the next.
          */}
          <div className="banner-stack">
            <TelemetryNotice />
            <UpdateBanner />
            {/* The updates waiting: the library's to offer, not Browse's; in TV mode, the Downloads button's count says so. */}
            {strip && tab === "library" && !tv && <DownloadsStrip onOpen={openDownloads} active={false} />}
            {/* Bringing over Quiver Launcher 3: Settings has what comes and the choices it takes. */}
            <OldLibrary onOpen={() => open({ kind: "settings", section: "updates", anchor: "v3" })} />
            {/* Once, for a player set up before Game copies: where their ROMs and disc images are. */}
            <GameCopiesNotice onOpen={() => open({ kind: "settings", section: "copies" })} />
            {/* Once, for a player set up before there was a choice: how apps update. */}
            <AppUpdatesNotice onOpen={() => open({ kind: "settings", section: "app-updates" })} />
            {/* Across the window under the top bar in the Sidebar layout, edge to edge. */}
            <AnnouncementBanner edge={!strip} onOpen={() => setAnnouncementsOpen(true)} onOpenApp={openApp} />
          </div>
          {/* Under a page, as the pages under the top one are (above). */}
          <KeptLauncher shown={!top}>
            <KeptScreen shown={tab === "library"}>{libraryScreen}</KeptScreen>
            {(browseShown || tab === "browse") && <KeptScreen shown={tab === "browse"}>{browseScreen}</KeptScreen>}
          </KeptLauncher>
        </div>
      </main>
      <BackToTop />
      {/* Under signing in, which its last step opens. */}
      {settingUp && (
        <Setup
          onClose={(brought) => {
            setSettingUp(false);
            if (brought) switchTab("library");
          }}
          onSignIn={() => setSigningIn(true)}
        />
      )}
      {signingIn && <SignIn onClose={() => setSigningIn(false)} />}
      {announcementsOpen && <AnnouncementsDialog onClose={() => setAnnouncementsOpen(false)} />}
      {adding && <AddApp onClose={() => setAdding(false)} onOpen={openApp} />}
      <ChooseFile />
      <UnverifiedPrompt />
      <SetupPrompt />
      <UninstallPrompt />
      <RenameFolderPrompt />
      <GameFailedPrompt />
      <RenamePrompt />
      <PlaceAppPrompt />
      <AddFilesPrompt />
      <ChangeVersion />
      <ProgramPrompt />
      <SavesConflictPrompt />
      <PortPreparePrompt />
      <SavesPlacesPrompt />
      <SavesFullPrompt onFreeUp={() => open({ kind: "settings", section: "cloud" })} />
      <OwnCopyPrompt />
      <Notice />
      {/* Over every dialog that asks for a file or a folder, in Steam's Game Mode. */}
      <FilePicker />
    </div>
    </DiscussionNavProvider>
  );
}

/**
 * Once a page has scrolled a screen or more, a button to go back to its top.
 * Home, and a controller's R3, do the same (rebindable in Settings).
 */
function BackToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const check = () => {
      const page = pageArea();
      setShown(page.scrollTop > page.clientHeight);
    };
    check();
    // The page scrolls in its own area (app.css), whose scroll events don't bubble: caught on the way down.
    window.addEventListener("scroll", check, { capture: true, passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check, { capture: true });
      window.removeEventListener("resize", check);
    };
  }, []);
  if (!shown) return null;
  return (
    // A click doesn't take the focus, so it goes up from wherever it was.
    <button className="back-to-top" aria-label={t`Back to top`} title={t`Back to top`} onMouseDown={(e) => e.preventDefault()} onClick={() => toTop(document.activeElement)}>
      <ArrowUp size={20} />
    </button>
  );
}

/** An app's description on its page: two lines, and a click opens the rest of it downward (and folds it again). */
function Tagline({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <p className="app-tagline" data-open={open || undefined} onClick={() => setOpen(!open)}>
      {text}
    </p>
  );
}

/** In place of a page that failed: what went wrong, and the way back (none beside the library's sidebar). */
function PageProblem({ error, back, onBack }: { error: Error; back?: string; onBack?: () => void }) {
  return (
    <section className="app-page" role="alert">
      {onBack && (
        <div className="backdrop-inner">
          <button className="back-link" onClick={onBack}>
            <ArrowLeft size={15} /> {back}
          </button>
        </div>
      )}
      <div className="empty">
        <h2>
          <Trans>This page hit a problem</Trans>
        </h2>
        <p>{error.message}</p>
        {onBack && (
          <button className="primary" onClick={onBack}>
            <Trans>Go back</Trans>
          </button>
        )}
      </div>
    </section>
  );
}

function BrowsePage({
  onOpen,
  onOpenGame,
  search,
  onSearch,
  kept,
  onKeep,
}: {
  onOpen: (e: Entry, at?: PageAt) => void;
  onOpenGame: (game: GameLink) => void;
  search: string;
  onSearch: (search: string) => void;
  /** The filters the player picked when Browse was last open. */
  kept: KeptBrowse | null;
  onKeep: (kept: KeptBrowse) => void;
}) {
  const { client, config, library, remember, consoles, consoleNames, settings, setSettings, jobs, withShownTags } = useLauncher();
  const saved = useAccount().user?.catalogDefaults;
  // As in Quiver Launcher 3, apps already in the library stay out of Browse unless the player asks for them.
  const showOwned = Boolean(settings.browseShowsLibrary);
  const setShowOwned = (on: boolean) => setSettings({ ...settings, browseShowsLibrary: on || undefined });
  const looks = useBrowseCards();
  // Apps the player hid from Browse (browse-hidden.ts): out of it as soon as they're hidden, unlike the library's.
  const hidden = useMemo(() => new Set(settings.browseHidden?.map((h) => h.id)), [settings.browseHidden]);
  const [hiddenView, setHiddenView] = useState<HiddenView>("hide");
  const only = hiddenView === "only";
  // Only hidden apps: asked for by themselves, as the catalog's pages could have them anywhere in it, and empty for pages of them.
  const [hiddenApps, setHiddenApps] = useState<Entry[] | null>(null);
  // Refresh's presses, which ask for them again.
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    if (!only) return setHiddenApps(null);
    let live = true;
    Promise.allSettled((settings.browseHidden ?? []).map((h) => client.app(h.slug))).then((answers) => {
      if (!live) return;
      // One the catalog no longer lists just doesn't show.
      const found = answers.flatMap((a) => (a.status === "fulfilled" ? [a.value.entry] : []));
      if (!found.length && answers.some((a) => a.status === "rejected")) setError(t`Couldn't reach quiverlauncher.com. Check your connection and try again.`);
      remember(found);
      setHiddenApps(found);
    });
    return () => void (live = false);
  }, [only, client, reloads]); // eslint-disable-line react-hooks/exhaustive-deps
  // The last one shown again: back to the rest, rather than a view of nothing.
  useEffect(() => {
    if (!hidden.size) setHiddenView("hide");
  }, [hidden.size]);
  const libraryNow = useRef(library);
  libraryNow.current = library;
  // The apps left out: those in the library when their page came. One added since stays, with its badge.
  // The site's catalog filters: the ones saved on the account ("Save as my
  // default" on the website), but the platform starts at what this computer
  // runs ("here"), since only those apps can be installed here.
  const fromSaved = (d?: CatalogDefaults): BrowseFilters => ({
    platforms: ["here"],
    sort: SORTS.find((s) => s === d?.sort) ?? "added",
    projectTypes: d?.projectTypes?.filter((t): t is ProjectType => t in PROJECT_TYPES).slice(0, 4),
    consoles: d?.console ? [d.console] : undefined,
    ai: d?.ai === "no-generated" || d?.ai === "no-ai" ? d.ai : undefined,
    setup: d?.setup === "easy" ? "easy" : undefined,
  });
  const [filters, setFilters] = useState(() => kept?.filters ?? fromSaved(saved));
  // The grid as Browse last showed it for this search and these filters, a moment ago (browse-memory.ts): shown at
  // once, where it was, rather than asked for again.
  const gridKey = (f: BrowseFilters, search: string) => JSON.stringify([config.os, search, f]);
  const [remembered] = useState(() => keptGrid(gridKey(filters, search)));
  const [owned, setOwned] = useState<Set<string>>(() => new Set(remembered?.owned));
  // The account can load after Browse opens: its saved filters apply until the player picks their own.
  const picked = useRef(Boolean(kept));
  useEffect(() => {
    if (!picked.current) setFilters(fromSaved(saved));
  }, [JSON.stringify(saved)]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (next: BrowseFilters) => {
    picked.current = true;
    setFilters(next);
  };
  const [pages, setPages] = useState<Page<Entry>[]>(() => remembered?.pages ?? []);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!remembered);
  // Refresh's own first page on its way: its icon turns meanwhile.
  const [refreshing, setRefreshing] = useState(false);
  const [games, setGames] = useState<GameMatch[]>([]);
  // The search whose games are in.
  const [gamesFor, setGamesFor] = useState<string | null>(null);
  const query = useDebounced(search, 250);
  const searching = Boolean(query.trim());
  // Only the newest request's answer is shown: an older one can arrive after it.
  const latest = useRef(0);
  // The cursor of the page on its way, if one is.
  const asking = useRef<string | null>(null);

  // The platforms to ask the catalog for: "here" as catalogOs has it, which on Linux is every one (its apps and
  // Windows' run there), narrowed to what runs here once they come (`runs`).
  const askedOs = filters.platforms?.map((p) => (p === "here" ? catalogOs(config.os) : p));
  const platforms = askedOs?.some((p) => !p) ? undefined : [...new Set(askedOs as Os[])];
  /** The catalog's first page, or the one after `cursor`; `fresh` (Refresh) asks the site again rather than the webview's cache. */
  function load(cursor?: string | null, fresh = false) {
    // A page already on its way isn't asked for again, while its spinner is still to show.
    if (cursor && asking.current === cursor) return;
    asking.current = cursor ?? null;
    const request = ++latest.current;
    const start = () => {
      setLoading(true);
      setRefreshing(fresh);
      setError(null);
    };
    // The next page's spinner between frames: at once, it was a render of the whole page, the front page's shelves and
    // every card so far, that held a scrolling stick still each time. A new search or filter's at once, so what's left
    // of the last one's list (its Show more) goes with it.
    if (cursor) startTransition(start);
    else start();
    const done = () => {
      if (asking.current === cursor) asking.current = null;
    };
    client
      // A search orders by relevance.
      .apps({ ...filters, platforms, search: query, sort: searching ? undefined : filters.sort, cursor, fresh })
      .then((page) => {
        if (request !== latest.current) return;
        done();
        remember(page.items);
        const mine = new Set(libraryNow.current.map((i) => i.id));
        const left = page.items.filter((e) => mine.has(e.id)).map((e) => e.id);
        // Drawn a little at a time, between frames: a page of cards at once held a scrolling d-pad up a moment on a
        // Steam Deck. Still loading till they're in, so the last page's Show more doesn't ask for them again.
        startTransition(() => {
          setOwned((o) => new Set([...(cursor ? o : []), ...left]));
          setPages((p) => (cursor ? [...p, page] : [page]));
          setLoading(false);
          setRefreshing(false);
        });
      })
      .catch(() => {
        if (request !== latest.current) return;
        done();
        setError(t`Couldn't reach quiverlauncher.com. Check your connection and try again.`);
        setLoading(false);
        setRefreshing(false);
      });
  }
  // Asked for once for each search and set of filters (and again for another client: signed in or out), not as
  // Browse opens with the grid it remembered for them; Refresh asks again by itself.
  const asked = useRef<{ key: string; client: typeof client } | null>(remembered ? { key: gridKey(filters, search), client } : null);
  useEffect(() => {
    const key = gridKey(filters, query);
    if (asked.current?.key === key && asked.current.client === client) return;
    asked.current = { key, client };
    load();
  }, [query, JSON.stringify(filters), client]); // eslint-disable-line react-hooks/exhaustive-deps
  // Kept for the next time Browse opens, once a page is in.
  useEffect(() => {
    if (!loading && !error && pages.length) keepGrid(gridKey(filters, query), pages, owned);
  }, [pages, owned, loading, error]); // eslint-disable-line react-hooks/exhaustive-deps
  // As on the website: games whose titles match the search, above the apps, whatever the filters.
  useEffect(() => {
    // As on the website, the last search's games go as soon as the search changes.
    setGames([]);
    setGamesFor(null);
    if (query.trim().length < 2) return setGamesFor(query);
    const kept = keptGames(query);
    if (kept) return void (setGames(kept), setGamesFor(query));
    let live = true;
    client.matchingGames(query).then(
      (found) => live && (keepGames(query, found), setGames(found), setGamesFor(query)),
      () => live && (setGames([]), setGamesFor(query)),
    );
    return () => {
      live = false;
    };
  }, [query, client]);
  // Usage data: a search that found no apps, by its length only, once its games are in too.
  const reported = useRef<string | null>(null);
  useEffect(() => {
    const typed = query.trim();
    if (!typed || loading || error || gamesFor !== query || pages.length !== 1 || pages[0].items.length || reported.current === typed) return;
    reported.current = typed;
    const filtered = filtering > 0;
    track("search_no_results", { query_length: typed.length, results: 0, games: games.length, filtered });
  }, [query, loading, error, gamesFor, pages, games]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (key: keyof typeof filters) => (e: { target: { value: string } }) => choose({ ...filters, [key]: e.target.value || undefined });
  const makers = Object.fromEntries(consoles.map((c) => [c.id, c.brand]));
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Only what this computer runs: the platforms' default.
  const here = filters.platforms?.length === 1 && filters.platforms[0] === "here";
  // How many filters differ from the defaults: any platforms but what this computer runs count.
  const filtering = [filters.projectTypes?.length, filters.consoles?.length, filters.ai, filters.setup, !here].filter(Boolean).length;
  // An order the player picked (the sort, or a shelf's See all): the whole list in it, in place of the front page, as a
  // search or a filter has it; its pill goes back to the front page.
  const [sorted, setSorted] = useState(kept?.sorted ?? false);
  // The front page's own, the same from one drawing to the next, so it isn't drawn again with the grid (Discover).
  const shelfAction = useCallback((entry: Entry) => <BrowseAction entry={entry} onOpen={onOpen} />, [onOpen]);
  const seeAllNow = useRef<(to: SeeAll) => void>(() => {});
  seeAllNow.current = (to) => {
    choose({ ...filters, ...to });
    if ("sort" in to) setSorted(true);
    // To the whole list, at the top, the front page gone: in the shelf's order, or of its console.
    requestAnimationFrame(() => pageArea().scrollTo({ top: 0 }));
  };
  const seeAll = useCallback((to: SeeAll) => seeAllNow.current(to), []);
  // What the player picked, for Browse to start from when they come back to it.
  useEffect(() => {
    if (picked.current) onKeep({ filters, sorted });
  }, [filters, sorted]); // eslint-disable-line react-hooks/exhaustive-deps
  const sortName = (sort: BrowseFilters["sort"]) =>
    ({ added: t`Recently added`, updated: t`Recently updated`, rating: t`Top rated`, name: t`Name A–Z` })[sort ?? "added"];
  // Apps in your library shown, a choice kept from before: on the Filters button's count, not a row of its own.
  const filterCount = filtering + (showOwned ? 1 : 0) + (hiddenView !== "hide" ? 1 : 0);
  // What each filter of several choices has picked, as its pill reads: unset while it's none.
  const consolesOn = pickedLabel("console", filters.consoles, consoleNames);
  const typesOn = pickedLabel("projectType", filters.projectTypes, consoleNames);
  /** A filter's pill: `on` names it while it differs from the default, and removing it goes back to the default. */
  const pill = (key: "ai" | "setup", on: string | undefined, select: ReactNode) =>
    !on && !filtersOpen ? null : (
      <FilterPill key={key} on={on} onClear={() => choose({ ...filters, [key]: undefined })}>
        {select}
      </FilterPill>
    );
  /** A filter of several choices, as the website's: removing it goes back to the default, `none` picked when it's unset. */
  const list = <K extends "platforms" | "consoles" | "projectTypes">(
    key: K,
    label: string,
    text: string,
    on: string | undefined,
    options: MultiOption[],
    { none, max }: { none?: BrowseFilters[K]; max?: number } = {},
  ) =>
    !on && !filtersOpen ? null : (
      <MultiPill
        key={key}
        label={label}
        text={text}
        on={on}
        onClear={() => choose({ ...filters, [key]: none })}
        options={options}
        picked={filters[key] ?? []}
        onChange={(picked) => choose({ ...filters, [key]: picked.length || none ? picked : undefined })}
        max={max}
      />
    );

  // Linux's own alone, beside what it runs: "Linux only".
  const osChoice = (os: Os) =>
    os === "linux" && config.os === "linux" ? t({ message: "Linux only", comment: "Browse's platform filter on Linux: its own apps, not Windows' too" }) : (OS_NAMES[os] ?? os);
  const name = OS_NAMES[config.os] ?? config.os;
  const hereLabel =
    config.os === "linux"
      ? t({ message: "Linux and Windows (this computer)", comment: "Browse's platform filter on Linux: the apps it runs, its own and Windows' through Proton" })
      : config.os === "android"
        ? t`${name} (this device)`
        : t`${name} (this computer)`;
  const platformsOn = filters.platforms?.length ? filters.platforms.map((p) => (p === "here" ? hereLabel : osChoice(p))).join(", ") : undefined;
  const inLibrary = new Set(library.map((i) => i.id));
  // What this computer runs, where the catalog was asked for more (Linux's and Windows' apps: catalogOs).
  const runs = (e: Entry) => !filters.platforms?.length || filters.platforms.some((p) => (p === "here" ? availableOn(e, config.os) : e.supportedOS.includes(p)));
  const matching = only ? (hiddenApps ?? []).filter((e) => hidden.has(e.id) && hiddenMatches(e, query, filters, makers)) : pages.flatMap((p) => p.items);
  const all = matching.filter(runs);
  const shown = (o: { showOwned?: boolean; view?: HiddenView }) => browseShown(all, { owned, showOwned, hidden, view: hiddenView, ...o });
  const entries = shown({});
  // What the notes under the list offer to show: apps in the library, and hidden ones.
  const left = showOwned ? 0 : shown({ showOwned: true }).length - entries.length;
  const hiddenLeft = hiddenView === "hide" ? shown({ view: "show" }).length - entries.length : 0;
  // Only hidden apps has those in the library whichever way this is, so it offers nothing there.
  const mine = showOwned && hiddenView !== "only" ? entries.filter((e) => inLibrary.has(e.id)).length : 0;
  const last = only ? undefined : pages.at(-1);
  const waiting = only ? !hiddenApps && !error : loading;
  // The same search, filters and order asked for again: apps added or updated since show without retyping the search.
  const refresh = () => (only ? (setHiddenApps(null), setReloads((n) => n + 1)) : load(null, true));
  const typed = search.trim();
  return (
    // Its cards selected several at once, to add, install, put on a playlist or hide together (browse-ticking.tsx).
    <BrowseTickArea shown={entries.map((e) => e.id)}>
      {/* The search in the row's middle, as large as the library's; sort, Filters and Submit an app at its end. */}
      <div className="browse-head">
      <div className="browse-bar">
        <div className="browse-tools page-tools">
          {/* How Browse's cards look, as the library's View menu sets its own; Settings has the same. */}
          <button
            className="tool icon-only refresh"
            aria-label={t`Refresh`}
            title={t`Refresh`}
            aria-busy={only ? waiting : refreshing}
            onClick={refresh}
          >
            <RefreshCw size={16} className={(only ? waiting : refreshing) ? "spinning" : undefined} aria-hidden="true" />
          </button>
          <Popover label={t`View options`} icon={<Palette size={17} />} role="group" className="tool icon-only" panel="view-panel" align="end">
            {() => <BrowseCardOptions />}
          </Popover>
          {/* New apps come to the catalog through the website's form; adding one to the library is the library's. */}
          <button
            className="tool submit-app"
            aria-label={t`Submit an app`}
            title={t`Suggest an app for the catalog, on quiverlauncher.com`}
            onClick={() => void native.openUrl(`${SITE}/submit`)}
          >
            <PackagePlus size={15} aria-hidden="true" /> <span><Trans>Submit an app</Trans></span>
          </button>
        </div>
        {/* The search on a row of its own under the tools, centred and larger, as the library's. */}
        <div className="search-row">
          <label className="search browse-search">
            <Search size={17} />
            <input
              // Not on a phone, where the focus brings up the keyboard over the page each time Browse opens.
              autoFocus={config.os !== "android" && config.os !== "ios"}
              aria-label={t`Search the catalog`}
              placeholder={t`Search ports, games and tools`}
              value={search}
              onChange={(e) => onSearch(e.target.value)}
            />
            {search && (
              <button type="button" className="search-clear" aria-label={t`Clear search`} onClick={() => onSearch("")}>
                <X size={14} />
              </button>
            )}
            {/* Filters, its icon alone, at the search's end. */}
            <button type="button" className={`search-filters${filtersOpen || filterCount ? " on" : ""}${filterCount ? " filled" : ""}`} aria-label={t`Filters`} title={t`Filters`} aria-expanded={filtersOpen} aria-controls="browse-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
              <Filter size={16} />
              {filterCount > 0 && <span className="tool-count">{filterCount}</span>}
            </button>
          </label>
          {/* Sort beside the search, on its right. */}
          <span className="page-tools search-sort">
            <span className="quiet-select">
              <ArrowUpDown size={15} className="quiet-select-icon" aria-hidden="true" />
              <select
                aria-label={t({ message: "Sort", comment: "The order the catalog's apps are listed in" })}
                value={searching ? "" : (filters.sort ?? "added")}
                disabled={searching}
                onChange={(e) => (setSorted(true), set("sort")(e))}
              >
                {searching && <option value="">{t`Most relevant`}</option>}
                <option value="added">{t`Recently added`}</option>
                <option value="updated">{t`Recently updated`}</option>
                <option value="rating">{t`Top rated`}</option>
                <option value="name">{t`Name A–Z`}</option>
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </span>
          </span>
        </div>
      </div>
      </div>
      {/*
        Filters: pills to pick from while open; the ones that differ from the defaults stay, each removable, while it's
        closed, with a picked order's first. Apps in your library shown has a pill only beside others, or with it open.
      */}
      {(filtersOpen || filtering > 0 || hiddenView !== "hide" || (sorted && !searching)) && (
        <div id="browse-filters" className="filter-bar" role="group" aria-label={t`Catalog filters`}>
          <span className="filter-pills">
            {sorted && !searching && (
              <FilterPill on={sortName(filters.sort)} onClear={() => (setSorted(false), choose({ ...filters, sort: fromSaved(saved).sort }))}>
                <span className="pill-label">{sortName(filters.sort)}</span>
              </FilterPill>
            )}
            {/* What it runs ("here"): on Linux, Linux's apps and Windows' (through Proton), as the library shows them. None ticked is every platform. */}
            {list(
              "platforms",
              t`Platform`,
              here ? hereLabel : (platformsOn ?? t`All platforms`),
              here ? undefined : (platformsOn ?? t`All platforms`),
              [
                { value: "here", label: hereLabel },
                ...Object.keys(OS_NAMES)
                  .filter((id) => id !== config.os || config.os === "linux")
                  .map((id) => ({ value: id, label: osChoice(id as Os) })),
              ],
              { none: ["here"] },
            )}
            {list("consoles", t({ message: "System", comment: "Filter by the console or system an app is for" }), consolesOn ?? t`Any system`, consolesOn, consoleOptions(consoles, consoleNames), { max: MAX_SYSTEMS })}
            {list("projectTypes", t`Project type`, typesOn ?? t`Any project type`, typesOn, projectTypeOptions())}
            {pill(
              "ai",
              filters.ai && filterLabel("ai", filters.ai, consoleNames),
              <select aria-label={t`AI use`} value={filters.ai ?? ""} onChange={set("ai")}>
                <option value="">{t`Any AI use`}</option>
                <option value="no-generated">{t`Hide mostly AI-generated apps`}</option>
                <option value="no-ai">{t`Hide apps with any AI use`}</option>
              </select>,
            )}
            {pill(
              "setup",
              filters.setup && t`Easy setup`,
              <select
                aria-label={t`Setup`}
                title={t`Easy setup: Quiver Launcher finds your copy of the game and puts it where the app needs it.`}
                value={filters.setup ?? ""}
                onChange={set("setup")}
              >
                <option value="">{t`Any setup`}</option>
                <option value="easy">{t`Easy setup only`}</option>
              </select>,
            )}
            {/* Up here with the filters, not under the list, which loads more as it's reached. */}
            {(filtersOpen || showOwned) && (
              <FilterPill on={showOwned ? t`Apps in your library shown` : undefined} onClear={() => setShowOwned(false)}>
                <select aria-label={t`Apps in your library`} value={showOwned ? "show" : "hide"} onChange={(e) => setShowOwned(e.target.value === "show")}>
                  <option value="hide">{t`Hide apps in your library`}</option>
                  <option value="show">{t`Show apps in your library`}</option>
                </select>
              </FilterPill>
            )}
            {(filtersOpen || hiddenView !== "hide") && hidden.size > 0 && (
              <FilterPill
                on={hiddenView === "show" ? t`Hidden apps shown` : hiddenView === "only" ? t`Hidden apps only` : undefined}
                onClear={() => setHiddenView("hide")}
              >
                <select aria-label={t`Hidden apps`} value={hiddenView} onChange={(e) => setHiddenView(e.target.value as HiddenView)}>
                  <option value="hide">{t`Hide hidden apps`}</option>
                  <option value="show">{t`Show hidden apps`}</option>
                  <option value="only">{t`Only hidden apps`}</option>
                </select>
              </FilterPill>
            )}
            {hiddenView === "only" && hidden.size > 0 && (
              <button type="button" className="text-button" onClick={() => setSettings({ ...settings, browseHidden: undefined })}>
                <Plural value={hidden.size} one="Unhide # app" other="Unhide all # apps" />
              </button>
            )}
          </span>
          {filtering > 0 && (
            <span className="filter-actions">
              <button type="button" className="text-button" onClick={() => choose({ platforms: ["here"], sort: filters.sort })}>
                <Trans>Clear all</Trans>
              </button>
            </span>
          )}
        </div>
      )}
      {/* The front page, while the player isn't looking for something in particular. */}
      {!typed && !filtering && !sorted && !error && hiddenView === "hide" && (
        <Discover onOpen={onOpen} showOwned={showOwned} hidden={hidden} action={shelfAction} onSeeAll={seeAll} />
      )}
      {error ? (
        <div className="empty">
          <p>{error}</p>
          <button className="primary" onClick={() => load()}>
            <Trans>Try again</Trans>
          </button>
        </div>
      ) : (
        <>
          {typed && (
            <p className="results-bar">
              <Trans>Results for “{typed}”</Trans>
            </p>
          )}
          {games.length > 0 && (
            <>
              <GamesSection games={games} onOpen={onOpenGame} />
              <h2 className="catalog-section-label">
                <Trans>Apps</Trans>
              </h2>
            </>
          )}
          <div className={looks.grid}>
            {entries.map((entry) => (
              <GridCard
                key={entry.id}
                entry={entry}
                busy={Boolean(jobs[entry.id])}
                onOpen={onOpen}
                badge={hidden.has(entry.id) ? t`Hidden` : inLibrary.has(entry.id) ? t`In library` : undefined}
              />
            ))}
          </div>
          {/* Or apps came, and none of them is for here, with no note below to say why: Only hidden apps, with none in these filters. */}
          {!waiting && (!all.length || (!entries.length && !left && !hiddenLeft && last?.isDone)) && (
            <p className="empty">
              <Trans>Nothing matches that search and those filters.</Trans>
            </p>
          )}
          {!waiting && left > 0 && (
            <p className={entries.length ? "owned-note" : "empty"}>
              <Plural value={left} one="# app here is already in your library." other="# apps here are already in your library." />{" "}
              <button type="button" className="link-button" onClick={() => setShowOwned(true)}>
                <Plural value={left} one="Show it" other="Show them" />
              </button>
            </p>
          )}
          {!waiting && hiddenLeft > 0 && (
            <p className={entries.length || left ? "owned-note" : "empty"}>
              <Plural value={hiddenLeft} one="# app here is hidden." other="# apps here are hidden." />{" "}
              <button type="button" className="link-button" onClick={() => setHiddenView("show")}>
                <Plural value={hiddenLeft} one="Show it" other="Show them" />
              </button>
            </p>
          )}
          {!waiting && mine > 0 && (
            <p className="owned-note">
              <Trans>Apps in your library are shown here too.</Trans>{" "}
              <button type="button" className="link-button" onClick={() => setShowOwned(false)}>
                <Trans>Hide them</Trans>
              </button>
            </p>
          )}
          {waiting ? (
            <div className="more">
              <span className="spinner" />
            </div>
          ) : (
            last && !last.isDone && <ShowMore onMore={() => load(last.nextCursor)} />
          )}
        </>
      )}
    </BrowseTickArea>
  );
}

/**
 * The catalog's Show more, which presses itself as it nears the screen, so
 * scrolling to the end goes on through the catalog. Each page's comes anew
 * (the spinner's in its place meanwhile), so one still near asks again.
 */
function ShowMore({ onMore }: { onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const more = useRef(onMore);
  more.current = onMore;
  useEffect(() => {
    // Hidden under a page, it isn't near the screen. Near the part of the page that scrolls, which is what the margin
    // is round: round the window, the page's own edge cut it off, so the next page was asked for only once Show more
    // was on the screen, and a stick scrolling down stopped at it each time till it came. Two screens ahead: at a held
    // stick's fastest, most of a second for the next page to come and be drawn.
    const near = new IntersectionObserver(([seen]) => seen.isIntersecting && more.current(), { root: pageArea(), rootMargin: "0px 0px 200% 0px" });
    near.observe(ref.current!);
    return () => near.disconnect();
  }, []);
  return (
    <div className="more" ref={ref}>
      <button onClick={onMore}>
        <Trans>Show more</Trans>
      </button>
    </div>
  );
}

/**
 * A card in Browse's list, drawn again only when its own app or what shows on it changes: not every card so far each
 * time a page of them comes, or its spinner, which held a scrolling stick still.
 */
const GridCard = memo(function GridCard({ entry, busy, onOpen, badge }: { entry: Entry; busy: boolean; onOpen: (e: Entry, at?: PageAt) => void; badge?: string }) {
  const { consoleNames, withShownTags } = useLauncher();
  const looks = useBrowseCards();
  return (
    <TickableCard
      entry={withShownTags(entry)}
      {...looks.card(entry)}
      // A download's progress, or what went wrong, shows over the art without hover.
      className={busy ? "busy" : undefined}
      consoleNames={consoleNames}
      onOpen={() => onOpen(entry)}
      badge={badge}
      action={<BrowseAction entry={entry} onOpen={onOpen} />}
    />
  );
});

/** A Browse card's button, and the menu its card opens (a right-click, a long press): its repository, README and feedback, and hiding it. */
function BrowseAction({ entry, onOpen }: { entry: Entry; onOpen: (e: Entry, at?: PageAt) => void }) {
  return (
    <>
      <Action entry={entry} />
      <BrowseMenu entry={entry} onOpen={() => onOpen(entry)} onReadme={() => onOpen(entry, { readme: true })} onFeedback={() => onOpen(entry, { feedback: true })} />
    </>
  );
}

/** The one button a card needs: Add, Install, progress, Play or Update. `apart`: the page says why a release was withdrawn itself. */
/** `reasonElsewhere`: a failure's reason is shown beside it (the Downloads page's row), so only its buttons here. */
function Action({ entry, apart, reasonElsewhere }: { entry: Entry; apart?: boolean; reasonElsewhere?: boolean }) {
  const { config, library, installs, catalog, get, play, dismiss, setUpdates, cancel, locateInstall, setLaunch, setNotice, addToLibrary, appMoves } = useLauncher();
  const job = useJob(entry.id);
  const install = installs[entry.id];
  // Its verified release was withdrawn too: Choose a version, in place of installing it.
  const [versions, setVersions] = useState(false);
  // Get's arrow: the version, and on Linux the build, to get, in place of Get's own choice.
  const [getting, setGetting] = useState(false);
  const noWayOff = Boolean(pulledVerified(catalog[entry.id] ?? entry));
  // On its page, Play says so when it opens the setup of the player's copy first (own-copy-setup.tsx's chip says which).
  const setsUp = apart && install && foldersOn(config.os) && copiesNeeded(catalog[entry.id] ?? entry, install, config.os).length > 0;
  const playLabel = setsUp ? (
    <>
      <Disc3 size={15} /> <Trans comment="Button that sets up the player's copy of the game, then starts the app">Set up and play</Trans>
    </>
  ) : (
    <>
      <Play size={15} /> <Trans comment="Button that starts an app">Play</Trans>
    </>
  );
  const choose = (
    <>
      <button className="primary" onClick={() => setVersions(true)}>
        <History size={15} aria-hidden="true" /> <Trans>Choose a version</Trans>
      </button>
      {versions && <VersionsDialog entry={catalog[entry.id] ?? entry} onClose={() => setVersions(false)} />}
    </>
  );
  if (job && "error" in job) {
    const instead = job.instead;
    const other = versionLabel(instead?.version);
    return (
      <div className="job-error" role="alert">
        {!reasonElsewhere && (
          <p>
            <TriangleAlert size={15} aria-hidden="true" /> <span>{job.error}</span>
          </p>
        )}
        <div className="row">
          {/* Its file was gone or not the one Quiver checked: the newest other verified release, in its place. */}
          {instead && (
            <button className="primary" onClick={() => get(catalog[entry.id] ?? entry, instead)}>
              <Trans>Install {other} instead</Trans>
            </button>
          )}
          {/* Its folder is gone: moved, most likely, so where it went comes before downloading it again. */}
          {install && locatable(entry.id, install, job) && foldersOn(config.os) && (
            <button className="primary" onClick={() => void locateInstall(entry)}>
              <Trans>Locate existing install…</Trans>
            </button>
          )}
          {/* Nothing in its folder looks like its program: the player can say which it is. */}
          {install && noProgram(job) && (
            <button
              className="primary"
              onClick={() =>
                void native.pickExecutable(install.folder, install.dir).then(
                  (executable) => {
                    if (!executable) return;
                    setLaunch(entry.id, { ...install.launch, executable });
                    dismiss(entry.id);
                    void play(entry.id, executable);
                  },
                  (e) => setNotice(String(e), { stays: true }),
                )
              }
            >
              <Trans>Choose its executable…</Trans>
            </button>
          )}
          {/* A local app has nothing to download: Try again plays it again. */}
          <button onClick={() => (install?.local ? (dismiss(entry.id), void play(entry.id)) : get(entry))}>
            <Trans>Try again</Trans>
          </button>
          <button onClick={() => dismiss(entry.id)}>
            <Trans>Dismiss</Trans>
          </button>
          {/* On its page, one not installed can be found on this computer instead: after the buttons that retry. */}
          {!install && apart && locatable(entry.id, install, job) && foldersOn(config.os) && (
            <button onClick={() => void locateInstall(entry)}>
              <FolderSearch size={17} /> <Trans>Locate existing install…</Trans>
            </button>
          )}
        </div>
      </div>
    );
  }
  const moving = appMoves[entry.id];
  if (moving) return <MovingBar moving={moving} />;
  if (job) {
    const percent = job.total ? Math.round((job.received / job.total) * 100) : null;
    const name = entry.projectName;
    const bar = (
      <div className="progress" aria-label={job.phase === "installing" ? t`Installing` : job.phase === "waiting" ? t`Waiting to download` : t`Downloading`}>
        <div className="bar" style={{ width: `${job.phase === "installing" ? 100 : job.phase === "waiting" ? 0 : (percent ?? 5)}%` }} />
        <span>{job.setup ? (config.os === "android" ? t`Installing: confirm it when Android asks` : t`Installing: finish its setup window`) : job.phase === "installing" ? t`Installing…` : job.phase === "waiting" ? t`Waiting…` : percent === null ? t`Downloading…` : t`Downloading ${percent}%`}</span>
      </div>
    );
    // Once its files are going in, an install finishes: stopping then could leave the app half there.
    if (job.phase === "installing") return bar;
    return (
      <div className="row progress-row">
        {bar}
        <button className="icon cancel-download" aria-label={t`Cancel downloading ${name}`} title={t`Cancel download`} onClick={() => cancel(entry.id)}>
          <X size={15} />
        </button>
      </div>
    );
  }
  const pulled = install && catalog[entry.id]?.withdrawn?.find((w) => w.version === install.version);
  if (pulled) {
    const row = (
      <div className="row">
        {/* A withdrawn release outranks a pin: the way off it is right here. */}
        {noWayOff ? (
          choose
        ) : (
          <button className="primary" onClick={() => (install.updates === "pinned" && setUpdates(entry.id, undefined), get(catalog[entry.id]))}>
            {wayOffLabel(install, catalog[entry.id].verified ?? { version: "" })}
          </button>
        )}
        <button onClick={() => play(entry.id)}>
          <Trans>Play anyway</Trans>
        </button>
      </div>
    );
    if (apart) return row;
    const version = versionLabel(pulled.version);
    const reason = pulled.reason;
    return (
      <div className="job-error" role="alert">
        <p>
          <Trans>{version} was withdrawn: {reason}</Trans>
        </p>
        {row}
      </div>
    );
  }
  if (install && hasUpdate(catalog[entry.id] ?? entry, install)) {
    const next = versionLabel(updateFor(catalog[entry.id] ?? entry, install)?.version);
    return (
      <div className="row">
        <button className="primary" onClick={() => play(entry.id)}>
          {playLabel}
        </button>
        <button onClick={() => get(catalog[entry.id] ?? entry)}>
          <Trans>Update to {next}</Trans>
        </button>
      </div>
    );
  }
  if (install && (install.updates === "pinned" || install.unverified)) {
    const version = versionLabel(install.version);
    const why = install.blocked ?? "";
    return (
      <div className="row pinned-action">
        <button className="primary wide" onClick={() => play(entry.id)}>
          {playLabel}
        </button>
        {install.unverified &&
          (install.blocked ? (
            <span className="blocked-mark" role="img" aria-label={t`Quiver blocked ${version}`} title={t`Quiver blocked ${version}: ${why}`}>
              <ShieldX size={14} />
            </span>
          ) : (
            <span className="unverified-mark" role="img" aria-label={t`${version} was installed before Quiver offered it`} title={t`${version} was installed before Quiver offered it`}>
              <ShieldAlert size={14} />
            </span>
          ))}
        {install.updates === "pinned" && (
          <span className="pin-mark" role="img" aria-label={t`Pinned to ${version}`} title={t`Pinned to ${version}`}>
            <Pin size={14} />
          </span>
        )}
      </div>
    );
  }
  if (install)
    return (
      <button className="primary wide" onClick={() => play(entry.id)}>
        {playLabel}
      </button>
    );
  if (!availableOn(entry, config.os)) {
    const os = OS_NAMES[config.os] ?? config.os;
    return (
      <p className="unavailable">
        <Trans>Not available for {os}</Trans>
      </p>
    );
  }
  // With no verified release, Get offers its newest after a warning; with none upstream either, there's nothing to get.
  if (!canGet(entry, config.os))
    return (
      <p className="unavailable">
        <Trans>No approved release yet</Trans>
      </p>
    );
  // Not in the library yet: Add puts it there without downloading it, and Install takes its place.
  if (!library.some((i) => i.id === entry.id))
    return (
      <button className="primary wide" key="add" onClick={() => addToLibrary(entry)}>
        <Plus size={15} aria-hidden="true" /> <Trans comment="Button that adds an app to the library without installing it">Add</Trans>
      </button>
    );
  if (noWayOff) return <div className="row">{choose}</div>;
  const name = entry.projectName;
  const builds = config.os === "linux" && entry.supportedOS.includes("linux") && entry.supportedOS.includes("windows");
  const getIt = (
    <button className="primary wide" onClick={() => get(entry)}>
      <Download size={15} /> <Trans comment="Button that installs an app">Install</Trans>
    </button>
  );
  // A phone has one build to get, and an app's versions are on its page: Install alone.
  if (config.os === "android") return getIt;
  // Its own key: as a download's row it was, React would keep Cancel's button as the arrow, the focus still on it.
  return (
    <div className="get-split" key="get">
      {getIt}
      <button
        className="primary get-more"
        title={builds ? t`Choose a version or platform` : t`Choose a version`}
        aria-label={builds ? t`Choose a version or platform of ${name}` : t`Choose a version of ${name}`}
        onClick={() => setGetting(true)}
      >
        <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" />
      </button>
      {getting && <VersionsDialog entry={catalog[entry.id] ?? entry} getting onClose={() => setGetting(false)} />}
    </div>
  );
}

/**
 * An app's own page, laid out like its page on quiverlauncher.com. Beside the
 * library's sidebar it has no way back, and shows the player's own play.
 */
/** Each tab of an app's page's icon: outlined and grey, filled in the accent while it's open (app.css). */
const TAB_ICONS = { overview: Info, media: CirclePlay, releases: CircleArrowDown, feedback: Smile, discussions: MessagesSquare, computer: SlidersHorizontal, saves: Save, settings: Settings2 };
/** A tab of an app's page: which, its name, and a count beside it. */
type PageTab = readonly [keyof typeof TAB_ICONS, string, string | undefined];

function AppPage({
  entry: opened,
  back,
  toLibrary,
  toDiscover,
  at,
  tv = false,
  onClose,
  onOpenGame,
  onOpenApp,
  onSignIn,
}: {
  entry: Entry;
  /** What Back goes to; none beside the library's sidebar. */
  back?: string;
  /** The way back goes to the library: a Library icon before its name. */
  toLibrary?: boolean;
  /** Back goes to Discover (not its search's results): its compass before the word, as the library's icon before Library. */
  toDiscover?: boolean;
  /** Opened at its Releases, with that version's notes open, at its feedback, or at its README, rather than at the top of its Overview. */
  at?: PageAt;
  /**
   * Over TV mode: a larger header with its art, read from across a room, and only the buttons for playing it there
   * (its folder and uninstalling are on its Manage tab); Back (B) goes home; the README waits to be asked for.
   */
  tv?: boolean;
  onClose?: () => void;
  onOpenGame: (game: GameLink) => void;
  /** Opens another app's page, from More like this. */
  onOpenApp: (entry: Entry, at?: PageAt) => void;
  onSignIn: () => void;
}) {
  const { client, config, library, installs, jobs, catalog, remove, confirmUninstall, askRename, askName, managing, askManage, consoleNames, setUpdates, declineUpdate, haveUpdate, get, switched, switchToCatalog, locateInstall, askPlace, appMoves, settings, withShownTags } = useLauncher();
  // An app the player added and switched to the catalog's shows the catalog's.
  const id = switched[opened.id] ?? opened.id;
  const item = library.find((i) => i.id === id);
  // The player's own name and artwork, live as they change them.
  const entry = withOverrides(catalog[id] ?? opened, item?.overrides);
  const switchable = useListed(entry).filter((app) => !library.some((i) => i.id === app.id));
  const install = installs[entry.id];
  const job = jobs[entry.id];
  // Apps the player added have no page on the site: no releases or feedback there.
  const site = !isOwn(entry.id);
  const { source, detail } = useAppDetail(entry);
  // The newest releases, which only the feedback form lists: asked for once the player opens the Feedback tab or
  // points at it (below), not with every page.
  const [releasesFor, setReleasesFor] = useState<string | null>(null);
  const releases = useReleases(entry, site && releasesFor === entry.slug);
  const { own, refresh } = useOwnFeedback(entry, site);
  const { user } = useAccount();
  const [tab, setTab] = useState<"overview" | "media" | "releases" | "feedback" | "discussions" | "computer" | "saves" | "settings">(
    at && "releases" in at ? "releases" : at && "feedback" in at ? "feedback" : at && "discussions" in at ? "discussions" : "overview",
  );
  // Another tab: its content keeps the last one's height until it has come (nothing loading in it, and no longer
  // changing size), so More like this, under it, doesn't come up into sight for a moment and go down again.
  const content = useRef<HTMLDivElement>(null);
  const lastHeight = useRef(0);
  useEffect(() => {
    const el = content.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const sized = new ResizeObserver(() => void (el.style.minHeight || (lastHeight.current = el.offsetHeight)));
    sized.observe(el);
    return () => sized.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = content.current;
    if (!el || !lastHeight.current) return;
    el.style.minHeight = `${lastHeight.current}px`;
    // Its own height, under the one it's held at: from its top to its last part's foot.
    const natural = () => (el.lastElementChild ? el.lastElementChild.getBoundingClientRect().bottom - el.getBoundingClientRect().top : 0);
    const start = performance.now();
    let [was, still, frame] = [-1, 0, 0];
    const watch = () => {
      const now = natural();
      still = !el.querySelector(".spinner") && Math.abs(now - was) < 1 ? still + 1 : 0;
      was = now;
      if (still >= 8 || performance.now() - start > 4000) return void (el.style.minHeight = "");
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    return () => {
      cancelAnimationFrame(frame);
      el.style.minHeight = "";
    };
  }, [tab]);
  // Asked for from its menu (All options…): its Manage tab, once.
  useEffect(() => {
    if (managing !== id) return;
    if (item || install) setTab("computer");
    askManage(null);
  }, [managing]); // eslint-disable-line react-hooks/exhaustive-deps
  const readmeAsked = !!at && "readme" in at;
  const [readme, setReadme] = useState(readmeAsked);
  // The app whose README came (or turned out to have none), so More like this, under it, can show.
  const [readmeIn, setReadmeIn] = useState<string>();
  // Wide enough, a catalog app's tabs have its facts and how it runs in a column beside them.
  const page = useRef<HTMLElement>(null);
  const wide = useWiderThan(page, RAIL_FROM);
  const rail = site && !tv && wide;
  // A discussion opened from its Discussions tab, in place of its list there.
  const thread = useThread();
  // Every release, asked for once the player opens the Releases tab or points
  // at it: most visits never do, and an app's history is one of the site's
  // biggest reads.
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  if (tab === "releases" && historyFor !== entry.slug) setHistoryFor(entry.slug);
  const wantHistory = () => setHistoryFor(entry.slug);
  // A tab's first answers asked for as the pointer or the focus comes to it, so it opens whole.
  const discussionsAhead = useDiscussionsAhead();
  if (tab === "feedback" && releasesFor !== entry.slug) setReleasesFor(entry.slug);
  const tabAhead: Partial<Record<string, () => void>> = site
    ? {
        releases: wantHistory,
        feedback: () => {
          prefetchReviews(client, entry.slug);
          setReleasesFor(entry.slug);
        },
        discussions: () => discussionsAhead.board(entry.id),
      }
    : {};
  const history = useReleaseHistory(entry, site && historyFor === entry.slug);
  // Sharing feedback asked for here; signing in comes first when needed.
  const [intent, setIntent] = useState<Intent | null>(null);
  const share = (next: Intent) => {
    setTab("feedback");
    setIntent(next);
    if (!user) onSignIn();
  };
  const said = entry.recommended + entry.reportIssues + entry.reportBroken;
  // Live once the page is open; until that comes, the count the app's details carry, so the tab has it as it opens.
  const threads = useDiscussionCount(entry.id, site) ?? detail?.discussionCount;
  const checking = checkingOf(detail, entry);
  // Only when the app has videos, as on the website.
  const media = detail?.media ?? [];
  const overviewTab: PageTab = ["overview", t({ message: "Overview", comment: "Tab of an app's page" }), undefined];
  const computerTab: PageTab = ["computer", t({ message: "Manage", comment: "Tab of an app's page: its shortcuts, setup and place in the library" }), undefined];
  const savesTab: PageTab[] = install && savesOn(config.os) ? [["saves", t({ message: "Saves", comment: "Tab of an installed app's page: its save backups" }), undefined]] : [];
  // The game's own settings, where its setup file lists some (port-settings.tsx).
  const portSettings = usePortSettings(entry, install);
  const settingsTab: PageTab[] = portSettings.view ? [["settings", t({ message: "Settings", comment: "Tab of an app's page: the game's own settings, from its setup file" }), undefined]] : [];
  // One the player added has no site page, so only its README and what this computer has of it, each a tab as a
  // catalog app's are; a local app has no README, so no tabs.
  const ownTabs: PageTab[] = [...(isLocal(entry.id) ? [] : [overviewTab]), ...(item || install ? [computerTab] : []), ...settingsTab, ...savesTab];
  const siteTabs: PageTab[] = [
    overviewTab,
    ...(media.length ? [["media", t({ message: "Media", comment: "Tab of an app's page, with its videos" }), String(media.length)] as const] : []),
    ["releases", t({ message: "Releases", comment: "Tab of an app's page" }), history.items ? `${history.items.length}${history.more ? "+" : ""}` : undefined],
    ["feedback", t`Player feedback`, String(said)],
    ["discussions", t({ message: "Discussions", comment: "Tab on an app's page: players' threads about it" }), threads === undefined ? undefined : threads >= 100 ? "100+" : String(threads)],
    ...(item || install ? [computerTab] : []),
    ...settingsTab,
    ...savesTab,
  ];
  const tabs = site ? siteTabs : ownTabs.length > 1 ? ownTabs : [];
  // A new tab's content fades in from the side it's on: from the right for a tab further right, from the left for one further left.
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    const from = tabs.findIndex(([key]) => key === shownTab.current);
    const to = tabs.findIndex(([key]) => key === tab);
    shownTab.current = tab;
    const el = content.current;
    if (from < 0 || to < 0 || from === to || !el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const side = to > from ? 40 : -40;
    el.animate([{ opacity: 0, translate: `${side}px 0` }, { opacity: 1, translate: "0 0" }], { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const hero = entry.libraryArt?.hero || entry.libraryArt?.header;
  const [problem, setProblem] = useState<string | null>(null);
  // The installed release was withdrawn: why, over the way off it.
  const pulled = install && catalog[entry.id]?.withdrawn?.find((w) => w.version === install.version);
  // The header's console names, a long one's maker cut short (Nintendo Switch 2 is N Switch 2).
  const headerNames = Object.fromEntries(Object.entries(consoleNames).map(([id, name]) => [id, abbreviatedConsole(name)]));
  // Its consoles, with what the version of the game it's based on adds to them: that version's console when the app
  // doesn't name it, and its edition after that console's name ("PlayStation · Director's Cut"). "Nintendo 64
  // version" alone would only say the console again.
  const basedOn = entry.basedOn;
  const consoleIds = [...new Set([...(basedOn?.console && !(entry.consoles ?? []).includes(basedOn.console) ? [basedOn.console] : []), ...(entry.consoles ?? [])])];
  const consoleLabels = consoleIds.map((c) => {
    const name = headerNames[c] ?? c.toUpperCase();
    return basedOn?.edition && c === basedOn.console ? `${name} · ${basedOn.edition}` : name;
  });
  const eyebrow = [...new Set(basedOn?.edition && !basedOn.console ? [basedOn.edition, ...consoleLabels] : consoleLabels)].join(", ");
  // Put in the sentences below by name.
  const verifiedVersion = versionLabel(entry.verified?.version);
  // The release this computer could update to, which may not be the verified one: that may be for another system.
  const known = catalog[entry.id] ?? entry;
  const update = updateFor(known, install);
  const updateVersion = versionLabel(update?.version);
  // Waiting 48 hours for updates: the newest release, which the player can take early for this app.
  // Not installed: the same release, to install in the offered one's place.
  const early = jobs[entry.id] ? undefined : (earlyOffer(known, install) ?? (canGet(known, config.os) ? earlyGetOffer(known, install) : undefined));
  // In the version box at the top right, a long name (a nightly's) cut short, so the box stays small.
  const boxVersion = (v: string) => (v.length > 14 ? `${v.slice(0, 11)}…` : v);
  const earlyVersion = boxVersion(versionLabel(early?.version));
  const installedVersion = versionLabel(install?.version);
  const pulledVersion = versionLabel(pulled ? pulled.version : undefined);
  const blockedWhy = install?.blocked ?? "";
  const app = entry.projectName;
  // What this computer has of the app, and its setup: a tab of its own, or the page itself for a local app.
  const computer = (item || install) && (
    <section className="app-panel computer-panel" aria-label={t({ message: "Manage", comment: "Tab of an app's page: its shortcuts, setup and place in the library" })}>
      {/* A tab shows it already, so then it's for screen readers and heading lists only. */}
      <h2 className={tabs.length ? "sr-only" : undefined}>
        <Trans comment="Tab of an app's page: its shortcuts, setup and place in the library">Manage</Trans>
      </h2>
      {/* A group with nothing in it for this app (no shortcuts on macOS, say) doesn't show. */}
      <div className="panel-group">
        <h3>
          <Trans>Shortcuts</Trans>
        </h3>
        <Shortcuts entry={entry} />
      </div>
      <div className="panel-group">
        <h3>
          <Trans comment="Heading over an app's mods, launch options, versions and updates">Setup</Trans>
        </h3>
        <ModsButton entry={entry} />
        {install && foldersOn(config.os) && <LaunchOptionsButton id={entry.id} />}
        {filesAddable(install) && foldersOn(config.os) && !(job && !("error" in job)) && <AddFilesButton entry={entry} />}
        {install?.installer && !job && <ReinstallButton id={entry.id} />}
        {renamable(install) && foldersOn(config.os) && !(job && !("error" in job)) && (
          <button className="panel-action opens" onClick={() => askRename(entry)}>
            <FolderPen size={16} aria-hidden="true" /> <Trans>Rename folder</Trans>
          </button>
        )}
        {/* Its own folder somewhere else, as its menu's Move to… and Install to… do. */}
        {foldersOn(config.os) && !isLocal(entry.id) && !(job && !("error" in job)) &&
          (appMoves[entry.id] ? (
            <button className="panel-action" disabled>
              <FolderInput size={16} aria-hidden="true" /> <Trans>Moving…</Trans>
            </button>
          ) : movable(install) ? (
            <button className="panel-action opens" onClick={() => askPlace(entry)}>
              <FolderInput size={16} aria-hidden="true" /> <Trans>Move to…</Trans>
            </button>
          ) : (
            !install &&
            canGet(known, config.os) &&
            !pulledVerified(known) && (
              <button className="panel-action opens" onClick={() => askPlace(entry)}>
                <FolderInput size={16} aria-hidden="true" /> <Trans>Install to…</Trans>
              </button>
            )
          ))}
        {item && !isLocal(item.id) && <Versions entry={entry} source={source} />}
        {locatable(entry.id, install, job) && foldersOn(config.os) && (
          <button className="panel-action opens" onClick={() => void locateInstall(entry)}>
            <FolderSearch size={16} aria-hidden="true" /> <Trans>Locate existing install…</Trans>
          </button>
        )}
        {item && <UpdatesChoice id={item.id} />}
        {item && <PrereleasesChoice id={item.id} />}
        {item && <FormatChoice id={item.id} />}
        <CacheChoice entry={entry} />
        {item && !isLocal(item.id) && <ReleaseFiles entry={entry} source={source} />}
      </div>
      {item && (
        <div className="panel-group">
          <h3>
            <Trans>Library</Trans>
          </h3>
          <Customize id={item.id} />
          {isOwn(item.id) && <ChangeGame id={item.id} />}
          {isLocal(item.id) && <LinkToCatalog id={item.id} />}
          <HideButton id={item.id} />
          <Consoles id={item.id} />
          <Tags id={item.id} />
          <button
            className="panel-action danger"
            onClick={() => {
              // Deleting its files asks first; taking it out of the library alone doesn't.
              if (install && !install.local) return confirmUninstall({ entry, remove: true, then: onClose });
              remove(entry.id);
              onClose?.();
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            {install && !install.local ? t`Remove from library…` : t`Remove from library`}
          </button>
          {install?.local && (
            <p className="muted small">
              <Trans>Removing it from your library leaves its files where they are.</Trans>
            </p>
          )}
        </div>
      )}
    </section>
  );
  const panel = (
    <>
      {tab === "overview" && (
        <>
          {/* Short, general facts first, over the README, which can run long: beside it, with the column. */}
          {site && !rail && <ProjectDetails entry={entry} detail={detail} source={source} />}
          {/* Under its facts, as on the website: something there wrong or missing, for maintainers to fix. */}
          {site && !rail && <CorrectionStatusPanel entry={entry} />}
          {/* In TV mode, long and full of links: there when asked for. */}
          {tv && !readme ? (
            <button type="button" className="panel-action opens tv-readme" onClick={() => setReadme(true)}>
              <BookOpen size={18} aria-hidden="true" /> <Trans>Read the README</Trans>
            </button>
          ) : (
            <Readme entry={entry} source={source} asked={readmeAsked} tall={rail} onArrived={() => setReadmeIn(entry.slug)} />
          )}
        </>
      )}
      {tab === "media" && <MediaTab videos={media} slug={entry.slug} />}
      {tab === "releases" && <ReleasesTab entry={entry} detail={detail} history={history} checking={checking} openVersion={at && "releases" in at ? at.releases : undefined} />}
      {(tabs.length ? tab === "computer" : true) && computer}
      {tab === "settings" && settingsTab.length > 0 && <PortSettingsTab entry={entry} state={portSettings} />}
      {tab === "saves" && savesTab.length > 0 && <SavesTab entry={entry} />}
      {tab === "discussions" && <DiscussionsTab entryId={entry.id} thread={thread} detailsBeside={rail} />}
      {tab === "feedback" && (
        <FeedbackTab
          entry={entry}
          releases={releases.items}
          own={own}
          onSaved={refresh}
          intent={intent}
          onIntentDone={() => setIntent(null)}
          onShare={share}
        />
      )}
    </>
  );
  return (
    <section ref={page} className="app-page" data-tv={tv || undefined} aria-label={entry.projectName}>
      <div className={`app-backdrop${hero ? " has-art" : ""}`}>
        {hero && <SourcedImage key={hero} className="backdrop-art" sources={launcherHero(hero)} alt="" priority onFail={() => {}} />}
        <div className="backdrop-inner">
          {/* The way back, and beside it where the app is: its console and kind. */}
          <div className="app-path">
            {onClose && (
              <button className="back-link" onClick={onClose}>
                <ArrowLeft size={tv ? 18 : 15} />
                {toLibrary && <Library size={tv ? 16 : 13} aria-hidden="true" />}
                {toDiscover && <Compass size={tv ? 16 : 13} aria-hidden="true" />}
                {back}
                {/* Over TV mode, the controller's button that goes back too. */}
                {tv && <TabPrompt step="back" />}
              </button>
            )}
            <div className="eyebrow">{[eyebrow, entry.games.length === 0 && PROJECT_TYPES[entry.projectType] && i18n._(PROJECT_TYPES[entry.projectType])].filter(Boolean).join(" / ").toLocaleUpperCase(i18n.locale)}</div>
            {/* The games it's based on, in place of its kind: each opens the game's page; one game also lists the other ways to play it. */}
            {entry.games.length > 0 && (
              <div className="app-path-games">
                {site && entry.games.length === 1 ? (
                  <WaysToPlay entry={entry} onOpenApp={onOpenApp} onOpenGame={onOpenGame} />
                ) : (
                  entry.games.map((g) => (
                    <button key={g.id} type="button" className="game-chip" data-game={g.slug} onClick={() => onOpenGame(g)}>
                      {/* A disc: one game (no stack of ways to play here), as WaysToPlay's pill has. */}
                      <Disc3 size={13} className="game-chip-disc" aria-hidden="true" />
                      {g.title}
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <div className="app-hero">
            <Artwork src={entry.artwork ?? entry.libraryArt?.logo} name={entry.projectName} />
            <div className="app-heading">
              {/* In the library: a double click on its name, or the pencil beside it, renames it. */}
              <div className="app-title">
                <h1 onDoubleClick={item && !tv ? () => askName(item.id) : undefined}>{entry.projectName}</h1>
                {item && !tv && (
                  <button type="button" className="title-rename" aria-label={t`Rename ${app}`} title={t({ message: "Rename", comment: "Button beside an app's name on its page: gives it a name of the player's own" })} onClick={() => askName(item.id)}>
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                )}
                {/* Signed in as one who looks after the catalog: its entry on the website's admin pages, to change it there. */}
                {site && !tv && managesCatalog(user) && (
                  <button
                    type="button"
                    className="title-rename title-admin"
                    aria-label={t({ message: "Edit in admin", comment: "Button beside an app's name on its page, only for catalog maintainers and admins: opens the app's entry on the website's admin pages" })}
                    title={t`Open ${app} in the catalog's admin pages on quiverlauncher.com`}
                    onClick={() => void native.openUrl(`${SITE}/admin/entries/${encodeURIComponent(entry.id)}/overview`)}
                  >
                    <Wrench size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            {/* The version, apart from the rest at the top right. */}
            {(entry.verified || install || early) && (
              <div className="app-version">
                {/* A withdrawn one says so, never "verified" (the site should have moved verified back). */}
                {entry.verified && pulledVerified(catalog[entry.id]) ? (
                  <span className="verified withdrawn" title={pulledVerified(catalog[entry.id])?.reason}>
                    <ShieldX size={15} />
                    <Trans>{verifiedVersion} · withdrawn</Trans>
                  </span>
                ) : entry.verified && (
                  <span className="verified">
                    <ShieldCheck size={15} />
                    {isOwn(entry.id)
                      ? t`${verifiedVersion} · not checked by Quiver`
                      : entry.verified.pinned
                        ? verifiedVersion
                        : t`${verifiedVersion} · downloads can't be checked`}
                  </span>
                )}
                {/* Not where the green version above it is the same one. */}
                {install && !install.local && !(entry.verified && !pulledVerified(catalog[entry.id]) && versionKnown(install) && versionLabel(install.version) === verifiedVersion) && (
                  <span className="muted">
                    {/* Not 3.x's 0.0.0, which every release is newer than: the update line asks which it is. */}
                    {versionKnown(install) ? (() => {
                      const installedVersion = boxVersion(versionLabel(install.version));
                      return <Trans>Installed {installedVersion}</Trans>;
                    })() : <Trans>Installed, version unknown</Trans>}
                  </span>
                )}
                {install?.unverified &&
                  (install.blocked ? (
                    <ReleaseBadge state="blocked" title={t`Quiver blocked it: ${blockedWhy}`} />
                  ) : (
                    <ReleaseBadge state="unverified" title={t`Installed before Quiver offered it`} />
                  ))}
                {/* A newer release Quiver isn't offering yet: with the version, at the top right. */}
                {early && (
                  <p className="release-pinned-line early-line">
                    <span>
                      {stillWaiting(early.releasedAt) ? (
                        <Trans>{earlyVersion} is less than 48 hours old, so Quiver Launcher isn't offering it yet.</Trans>
                      ) : (
                        <Trans>{earlyVersion} is out, but Quiver Launcher isn't offering it yet.</Trans>
                      )}
                    </span>
                    <button type="button" className="link-button" onClick={() => void get(known, undefined, { early: true })}>
                      {install ? <Trans>Update early…</Trans> : <Trans>Install latest…</Trans>}
                    </button>
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="app-main-actions">
            {pulled && (
              <div className="withdrawn-notice" role="alert">
                <ShieldX size={18} aria-hidden="true" />
                <p>
                  <strong>
                    <Trans>{pulledVersion} was withdrawn</Trans>
                  </strong>
                  <span>{pulled.reason}</span>
                </p>
              </div>
            )}
            <div className="app-actions" data-autofocus={tv || undefined}>
              <Action entry={entry} apart />
              {/* Already on this computer: an app needn't be in the library, or downloaded, for this. */}
              {!install && locatable(entry.id, install, job) && foldersOn(config.os) && !(job && "error" in job) && (
                <button onClick={() => void locateInstall(entry)}>
                  <FolderSearch size={17} /> <Trans>Locate existing install…</Trans>
                </button>
              )}
              {install && foldersOn(config.os) && !tv && (
                // A square with its icon; its name opens out under the pointer (app.css).
                <button className="grow-label" aria-label={t`Open folder`} onClick={() => (setProblem(null), native.openFolder(entry.id).catch((e) => setProblem(String(e))))}>
                  <FolderOpen size={17} />
                  <span className="grow-text" aria-hidden="true">
                    <Trans>Open folder</Trans>
                  </span>
                </button>
              )}
              {/* Its files go; the app stays in the library to get again. Taking it out is under Manage. */}
              {install && !install.local && !(job && !("error" in job)) && !tv && (
                <button className="danger grow-label" aria-label={t`Uninstall`} onClick={() => confirmUninstall({ entry })}>
                  <Trash2 size={17} />
                  <span className="grow-text" aria-hidden="true">
                    <Trans>Uninstall</Trans>
                  </span>
                </button>
              )}
              {/* What's seldom wanted, in a menu at the end so the buttons stay few: hiding it from Discover, as its card's menu has it, and telling the maintainers something on the page is wrong or missing. */}
              {site && <MoreActions entry={entry} discover={!item} installed={install && !install.local ? install.version : undefined} onSignIn={onSignIn} />}
              {install && foldersOn(config.os) && !(job && !("error" in job)) && <OwnCopyChips entry={entry} install={install} />}
            </div>
            {/* When it was added to the library is the sidebar's to say; here, what playing it has come to. */}
            {!onClose && <PlayStats install={install} item={item} added={false} />}
            {problem && (
              <p className="job-error" role="status">
                {problem}
              </p>
            )}
            {switchable.length > 0 && (
              <p className="release-pinned-line">
                <ShieldCheck size={14} aria-hidden="true" />
                <span>
                  {install ? (
                    <Trans>Quiver&apos;s catalog lists this app now, and checks its releases. Switching keeps its files, play time and your settings.</Trans>
                  ) : (
                    <Trans>Quiver&apos;s catalog lists this app now, and checks its releases.</Trans>
                  )}
                </span>
                {switchable.length === 1 ? (
                  <button type="button" className="link-button" onClick={() => switchToCatalog(entry.id, switchable[0])}>
                    <Trans>Switch to the catalog&apos;s</Trans>
                  </button>
                ) : (
                  // One repository's several apps: the player says which this is.
                  switchable.map((app) => {
                    const name = app.projectName;
                    return (
                      <button type="button" key={app.id} className="link-button" onClick={() => switchToCatalog(entry.id, app)}>
                        <Trans>Switch to {name}</Trans>
                      </button>
                    );
                  })
                )}
              </p>
            )}
            {install?.blocked && !install.local && (
              <p className="release-pinned-line blocked" role="alert">
                <ShieldX size={14} aria-hidden="true" />
                <span>
                  <Trans>Quiver blocked {installedVersion}: {blockedWhy}</Trans>
                </span>
                {entry.verified && bare(entry.verified.version) !== bare(install.version) && (
                  <button type="button" className="link-button" onClick={() => get(entry)}>
                    <Trans>Install {verifiedVersion} instead</Trans>
                  </button>
                )}
              </p>
            )}
            {install?.differs && (
              <p className="release-pinned-line differs" role="alert">
                <ShieldAlert size={14} aria-hidden="true" />
                <span>
                  <Trans>The {installedVersion} Quiver offers isn&apos;t the file you installed.</Trans>
                </span>
                <button type="button" className="link-button" onClick={() => get(entry)}>
                  <Trans>Reinstall {installedVersion}</Trans>
                </button>
              </p>
            )}
            {install && !install.local && install.updates === "pinned" && (
              <p className="release-pinned-line">
                <Pin size={14} aria-hidden="true" />
                <span>
                  {/* Quietly: no badge or count, but a pin never hides that there's more. */}
                  {update ? (
                    <Trans>Pinned to {installedVersion}. {updateVersion} is available.</Trans>
                  ) : (
                    <Trans>Pinned to {installedVersion}.</Trans>
                  )}
                </span>
                <button type="button" className="link-button" onClick={() => setUpdates(entry.id, undefined)}>
                  <Trans>Unpin</Trans>
                </button>
              </p>
            )}
            {update && hasUpdate(known, install) && (
              <p className="release-pinned-line">
                <span>
                  {versionKnown(install) ? (
                    <Trans>{updateVersion} is available.</Trans>
                  ) : (
                    <Trans>Quiver Launcher doesn&apos;t know which version this is. {updateVersion} is available.</Trans>
                  )}
                </span>
                <button type="button" className="link-button" onClick={() => declineUpdate(entry.id, update.version)}>
                  <Trans>Skip this update</Trans>
                </button>
                {/* A copy unzipped by hand, or an app that updated itself: the player tells Quiver once, nothing downloaded. */}
                <button type="button" className="link-button" onClick={() => haveUpdate(entry.id, update)}>
                  <Trans>I have {updateVersion}</Trans>
                </button>
              </p>
            )}
            {update && install?.updates !== "pinned" && declinedUpdate(known, install) && (
              <p className="release-pinned-line">
                <span>
                  <Trans>You skipped {updateVersion}. Quiver Launcher offers the next new release.</Trans>
                </span>
                <button type="button" className="link-button" onClick={() => get(known)}>
                  <Trans>Update to {updateVersion}</Trans>
                </button>
              </p>
            )}
            {install && !install.local && updatesOf(settings, install) === "auto" && skipped(known, install) && (
              <p className="release-pinned-line">
                <span>
                  <Trans>Auto Update won&apos;t put {updateVersion} back. It installs the next new release.</Trans>
                </span>
                <button type="button" className="link-button" onClick={() => setUpdates(entry.id, "pinned")}>
                  <Trans>Always stay on {installedVersion}</Trans>
                </button>
              </p>
            )}
          </div>
          {/* What players said, at the foot of the art across from the buttons; opened, the player's own say. */}
          {site && (
            <div className="app-feedback-spot">
              <FeedbackBox entry={entry} count={said} own={own} onShare={share} />
            </div>
          )}
          {entry.description && <Tagline text={entry.description} />}
        </div>
      </div>
      <div className="detail-bar">
        {tabs.length > 0 && (
          <TabScroller open={tab}>
          <div className="detail-tabs" role="tablist" aria-label={t`App sections`}>
            <TabPrompt step="prevTab" />
            {tabs.map(([key, label, count]) => {
              const Icon = TAB_ICONS[key];
              return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                // The tab it's on, chosen again, goes back to its list from a discussion open in it.
                onClick={() => (key === "discussions" && tab === key ? thread.close() : setTab(key))}
                {...(tabAhead[key] ? { onPointerEnter: tabAhead[key], onFocus: tabAhead[key] } : {})}
              >
                <Icon className="tab-icon" size={19} aria-hidden="true" />
                {label}
                {count !== undefined && <span className="tab-count">{count}</span>}
              </button>
              );
            })}
            <TabPrompt step="nextTab" />
          </div>
          </TabScroller>
        )}
        {/* A catalog app's platforms and repository are in its Project details, beside every tab. */}
        {!site && (
          <div className="app-links">
            <PlatformIcons os={entry.supportedOS} />
            {source && <RepositoryLink source={source} />}
          </div>
        )}
      </div>
      <div className="app-columns">
        <div ref={content} className={rail ? "app-content app-split" : "app-content"} role={tabs.length && !rail ? "tabpanel" : undefined}>
          {rail ? (
            <>
              <div className="app-split-main" role={tabs.length ? "tabpanel" : undefined}>
                {panel}
              </div>
              {/* Beside every tab: what the app is and how it runs, wherever the player is on its page. */}
              {/* A discussion open in its tab has its own facts there instead: who started it, when, and following it. */}
              <Rail label={tab === "discussions" && thread.id ? t`About this discussion` : t`About ${app}`}>
                {tab === "discussions" && thread.id ? (
                  <ThreadDetails id={thread.id} />
                ) : (
                  <>
                    {/* Its cover first, as the website's column has it. */}
                    {entry.libraryArt?.header && (
                      <div className="panel rail-cover">
                        <Artwork src={entry.libraryArt.header} sources={cardSources(entry.libraryArt.header, "300px")} name={entry.projectName} />
                      </div>
                    )}
                    <ProjectDetails entry={entry} detail={detail} source={source} />
                    <CorrectionStatusPanel entry={entry} />
                    <HowItRuns entry={entry} onOpen={tab === "feedback" ? undefined : () => setTab("feedback")} />
                  </>
                )}
              </Rail>
            </>
          ) : (
            panel
          )}
        </div>
      </div>
      {site && (
        <MoreLikeThis
          entry={entry}
          onOpen={onOpenApp}
          action={(e) => <BrowseAction entry={e} onOpen={onOpenApp} />}
          held={tab === "overview" && !(tv && !readme) && readmeIn !== entry.slug}
        />
      )}
    </section>
  );
}

/** How wide an app's page is (not the window: in the library it shares it) before its tabs have a column beside them. */
const RAIL_FROM = 1180;

/** How long the pointer rests on a card before its page is asked for ahead. */
const POINTER_REST = 150;
/**
 * How long the focus does. A held direction steps every 120 ms after the first 300 (spatial.ts), and presses in a row
 * come about as fast, so at this only the card a controller or the keys stop on is asked for: each one passed used to
 * be, and asking is what the site pays for.
 */
const FOCUS_REST = 350;

/**
 * The column beside a wide page's tabs. It stays in view as the README scrolls by, when it fits the window
 * whole: one taller would hide its foot until the page's end.
 */
function Rail({ label, children }: { label: string; children: ReactNode }) {
  const rail = useRef<HTMLElement>(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const el = rail.current;
    const view = el?.closest("main");
    if (!el || !view) return;
    const measure = () => setFits(el.offsetHeight + 32 <= view.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const sized = new ResizeObserver(measure);
    sized.observe(el);
    sized.observe(view);
    return () => sized.disconnect();
  }, []);
  return (
    <aside ref={rail} className="app-rail" data-fits={fits || undefined} aria-label={label}>
      {children}
    </aside>
  );
}

// Names put in the language when shown, not here, where the module loads before any is picked.
const PROJECT_TYPES: Record<string, MessageDescriptor> = {
  port: msg({ message: "Port", comment: "A kind of project: a game brought to other platforms" }),
  tool: msg({ message: "Tool", comment: "A kind of project" }),
  emulator: msg`Emulator`,
  game: msg`Standalone game`,
};
const SORTS = ["added", "updated", "rating", "name"] as const;
/** Browse's catalog filters; several kinds of project come from saved filters. */
/** The catalog's filters, with "here" for the platforms this computer runs (catalogOs). */
type BrowseFilters = Omit<AppQuery, "search" | "cursor" | "limit" | "projectType" | "os" | "console" | "platforms"> & { platforms?: (Os | "here")[] };
/** The most consoles and makers the catalog takes at once (the site's catalogFilters.ts). */
const MAX_SYSTEMS = 8;
/** Browse's filters as the player left them, and whether they picked its sort. */
type KeptBrowse = { filters: BrowseFilters; sorted: boolean };

/** Runs a Windows installer's setup again for the installed version, as to repair it. */
function ReinstallButton({ id }: { id: string }) {
  const { reinstall } = useLauncher();
  return (
    <button className="panel-action" onClick={() => void reinstall(id)}>
      <RotateCcw size={16} aria-hidden="true" /> <Trans>Run installer again</Trans>
    </button>
  );
}

/**
 * How an installed app updates on this computer, whatever the player's default (Settings, Updates). A local app has
 * no releases to update from; a Windows installer's setup waits for the player, so it never updates by itself.
 */
function UpdatesChoice({ id }: { id: string }) {
  const { installs, settings, setUpdates } = useLauncher();
  const install = installs[id];
  if (!install || install.local) return null;
  const auto = updatesByItself(install);
  const installedVersion = versionLabel(install.version);
  const byDefault =
    settings.autoUpdates && auto
      ? t({ message: "Use my default (install automatically)", comment: "How an app updates: whatever Settings, Updates says, which is to install them automatically" })
      : t({ message: "Use my default (offer them)", comment: "How an app updates: whatever Settings, Updates says, which is to offer new releases to install" });
  return (
    <label className="panel-field">
      <span className="field-label">
        <Trans comment="How an installed app gets new releases">Updates</Trans>
      </span>
      <select
        value={install.updates === "auto" && !auto ? "ask" : (install.updates ?? "default")}
        onChange={(e) => setUpdates(id, e.target.value === "default" ? undefined : (e.target.value as "auto" | "ask" | "pinned"))}
      >
        <option value="default">{byDefault}</option>
        <option value="ask">{t({ message: "Offer them", comment: "Updates: offer new releases to install" })}</option>
        {auto && <option value="auto">{t`Install automatically`}</option>}
        {/* Staying on a version Quiver doesn't know would be staying on 0.0.0. */}
        {(versionKnown(install) || install.updates === "pinned") && <option value="pinned">{t`Always stay on ${installedVersion}`}</option>}
      </select>
    </label>
  );
}

/**
 * Whether an installed app gets pre-releases, whatever the player's default (Settings, Updates). A version it's set to
 * stay on wins over either.
 */
function PrereleasesChoice({ id }: { id: string }) {
  const { installs, settings, setPrereleases } = useLauncher();
  const install = installs[id];
  if (!install || install.local || isCustom(id)) return null;
  const byDefault = settings.prereleases
    ? t({ message: "Use my default (include pre-releases)", comment: "Which releases an app gets: whatever Settings, Updates says, which is to include pre-releases" })
    : t({ message: "Use my default (main releases only)", comment: "Which releases an app gets: whatever Settings, Updates says, which is main releases only" });
  return (
    <label className="panel-field">
      <span className="field-label">
        <Trans comment="Which of an app's releases it gets: main releases only, or pre-releases too">Releases</Trans>
      </span>
      <select value={install.prereleases ?? "default"} onChange={(e) => setPrereleases(id, e.target.value === "default" ? undefined : (e.target.value as "include" | "main"))}>
        <option value="default">{byDefault}</option>
        <option value="main">{t({ message: "Main releases only", comment: "Which releases an app gets: only the ones its developer didn't mark as pre-releases" })}</option>
        <option value="include">{t({ message: "Include pre-releases", comment: "Which releases an app gets: pre-releases too" })}</option>
      </select>
    </label>
  );
}

/**
 * The kind of file a Linux app's updates install, when a release has more than one: unpacked from an archive, an
 * AppImage, or a Flatpak bundle. It was asked, or taken as Settings prefers, when the app was installed.
 */
function FormatChoice({ id }: { id: string }) {
  const { installs, config, setFormat } = useLauncher();
  const install = installs[id];
  if (config.os !== "linux" || !install || install.local || install.wine || install.installer || install.setup) return null;
  return (
    <label className="panel-field">
      <span className="field-label">
        <Trans comment="The kind of file a Linux app installs from: an archive, an AppImage or a Flatpak bundle">Download format</Trans>
      </span>
      <select value={installedFormat(install)} onChange={(e) => setFormat(id, e.target.value as LinuxFormat)}>
        <option value="archive">{t({ message: "Archive (tar.gz, zip…), unpacked", comment: "Download format: an archive Quiver unpacks into the app's folder" })}</option>
        <option value="appimage">AppImage</option>
        <option value="flatpak">Flatpak</option>
      </select>
      <small className="muted">
        <Trans>Its updates install this kind of file when a release has one.</Trans>
      </small>
    </label>
  );
}

/** Whether the library on this computer shows the app. */
function HideButton({ id }: { id: string }) {
  const { settings, setSettings } = useLauncher();
  const hidden = settings.hidden?.includes(id);
  return (
    <button
      className="panel-action"
      onClick={() =>
        setSettings({ ...settings, hidden: hidden ? settings.hidden!.filter((h) => h !== id) : [...(settings.hidden ?? []), id] })
      }
    >
      {hidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
      {hidden ? t`Show in library` : t`Hide from library`}
    </button>
  );
}

/**
 * The app page's More (⋯) at the end of its buttons: whether Discover shows the app (browse-hidden.ts), for one not in
 * the library, and Report a problem, whose dialog stays when the menu closes.
 */
function MoreActions({ entry, discover, installed, onSignIn }: { entry: Entry; discover: boolean; installed?: string; onSignIn: () => void }) {
  const { settings, setSettings } = useLauncher();
  const spot = useRef<HTMLSpanElement>(null);
  // The menu's button: just before the spot, which holds nothing.
  const report = useReportProblem({ entry, installed, onSignIn, focusBack: () => spot.current?.previousElementSibling as HTMLElement | null });
  const hidden = settings.browseHidden?.some((h) => h.id === entry.id);
  return (
    <>
      <Popover label={t({ message: "More", comment: "App page button: a menu of what's seldom wanted (hide from Discover, report a problem)" })} icon={<MoreHorizontal size={20} />} role="menu" className="more-actions" panel="card-menu-panel">
        {(close) => (
          <div className="game-menu" data-arrows="" onKeyDown={menuArrows}>
            {discover && (
              <button type="button" role="menuitem" data-item onClick={() => (close(), setSettings({ ...settings, browseHidden: toggleHidden(settings.browseHidden, entry) }))}>
                {hidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />} {hidden ? t`Show in Discover` : t`Hide from Discover`}
              </button>
            )}
            <button type="button" role="menuitem" data-item onClick={() => (close(), report.start())}>
              <Flag size={16} aria-hidden="true" /> <Trans comment="App page menu item: tell the maintainers something on the page is wrong or missing">Report a problem…</Trans>
            </button>
          </div>
        )}
      </Popover>
      <span ref={spot} hidden />
      {report.dialog}
    </>
  );
}

/** Overrides the catalog's name and artwork for this player; empty shows the catalog's again. */
function Customize({ id }: { id: string }) {
  const { config, library, catalog, customize } = useLauncher();
  const current = library.find((i) => i.id === id)?.overrides ?? {};
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(current.name ?? "");
  const [art, setArt] = useState(artValues(current));
  if (!open)
    return (
      <button className="panel-action opens" onClick={() => setOpen(true)}>
        <Pencil size={16} aria-hidden="true" /> <Trans>Change name or artwork</Trans>
      </button>
    );
  // Closing without saving puts back what's saved.
  const close = () => (setName(current.name ?? ""), setArt(artValues(current)), setOpen(false));
  const bad = !artValuesOk(art);
  return (
    <form
      className="panel-form customize"
      aria-label={t`Name and artwork`}
      onSubmit={(e) => {
        e.preventDefault();
        if (bad) return;
        customize(id, { name: name.trim() || undefined, ...fromArtValues(art) });
        setOpen(false);
      }}
    >
      <PanelFormHead title={t`Name and artwork`} onClose={close} />
      <label className="panel-field">
        <span className="field-label">
          <Trans>Name</Trans>
        </span>
        <input aria-label={t`Name`} maxLength={200} placeholder={catalog[id]?.projectName} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {/* Android's file picker gives no path to copy a picture from. */}
      <ArtFields values={art} catalog={catalog[id]} canPick={foldersOn(config.os)} onChange={setArt} />
      {bad && (
        <p className="job-error">
          <Trans>Use an https:// image address.</Trans>
        </p>
      )}
      <button type="button" className="link-button" onClick={() => (setName(""), setArt(artValues({})))}>
        <Trans>Use the catalog&apos;s name and artwork</Trans>
      </button>
      <div className="row">
        <button className="primary">
          <Trans>Save</Trans>
        </button>
        <button type="button" onClick={close}>
          <Trans>Cancel</Trans>
        </button>
      </div>
    </form>
  );
}

/** `named`: the player's name (or Sign in) beside the icon, as Show button names has the other buttons'; else the icon alone. */
function AccountButton({ onSignIn, named }: { onSignIn: () => void; named?: boolean }) {
  const { ready, user } = useAccount();
  const { unsynced, signOut } = useLauncher();
  const [asked, setAsked] = useState(false);
  if (!ready) return null;
  const name = user?.name ?? "";
  return (
    <div className={named ? "account" : "account icon-only"}>
      {user ? (
        // One button with the player's name; Sign out is in its menu.
        <Popover
          label={t`Account: ${name}`}
          className="account-button"
          align="end"
          role="menu"
          panel="account-menu"
          icon={
            <>
              <CircleUser size={17} aria-hidden="true" />
              <span>{user.name}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </>
          }
        >
          {(close) =>
            asked ? (
              <>
                <p className="account-menu-note">
                  <Plural value={unsynced} one="# change hasn't synced yet." other="# changes haven't synced yet." />
                </p>
                <button role="menuitem" onClick={() => void signOut().then(() => (setAsked(false), close()))}>
                  <LogOut size={15} aria-hidden="true" /> <Trans>Sign out anyway</Trans>
                </button>
                <button role="menuitem" onClick={() => (setAsked(false), close())}>
                  <Trans>Stay signed in</Trans>
                </button>
              </>
            ) : (
              <>
                {/* Where the button is only its icon (names off, or a phone), the name is here, ticked as signed in. */}
                <p className="account-menu-name">
                  <CircleCheck size={15} className="account-menu-check" aria-hidden="true" />
                  <Trans>
                    Signed in as <strong>{name}</strong>
                  </Trans>
                </p>
                {user.addEmail && (
                  <button role="menuitem" title={t`So you can reset your password if you forget it`} onClick={() => (void native.openUrl(`${SITE}/account#email`), close())}>
                    <Mail size={15} aria-hidden="true" /> <Trans>Add an email</Trans>
                  </button>
                )}
                <button role="menuitem" onClick={() => (unsynced ? setAsked(true) : void signOut().then(close))}>
                  <LogOut size={15} aria-hidden="true" /> <Trans>Sign out</Trans>
                </button>
              </>
            )
          }
        </Popover>
      ) : (
        <button onClick={onSignIn} className="account-sign-in" aria-label={t`Sign in`} title={t`Sign in`}>
          <CircleUser size={17} aria-hidden="true" />
          <span>
            <Trans>Sign in</Trans>
          </span>
        </button>
      )}
    </div>
  );
}

/** Signing in is optional: it syncs the library and lets players review apps. */
function SignIn({ onClose }: { onClose: () => void }) {
  const { signIn, signInWith, emailLogin } = useAccount();
  const [create, setCreate] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  // Shown as it's typed, when the player asks: Steam's keyboard on a Steam Deck shows no key it pressed.
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openedSite, setOpenedSite] = useState(false);
  // The GitHub or Discord sign-in started last. Another started, or the dialog closing, lets go of it, and its result is ignored.
  const attempt = useRef(0);
  useEffect(() => () => void native.browserSignInCancel(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="overlay" {...closesOutside(onClose)}>
      <section className="detail choose" role="dialog" aria-label={t`Sign in`} onClick={(e) => e.stopPropagation()}>
        <form
          className="detail-body"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            signIn(username.trim(), password, create)
              .then((message) => (message ? setError(message) : (track("signed_in", { method: "password", created: create }), onClose())))
              .finally(() => setBusy(false));
          }}
        >
          <h2>{create ? t`Create your Quiver account` : t`Sign in to Quiver`}</h2>
          <p className="muted">
            <Trans>Your library syncs across your devices, and you can review apps. Everything works without an account too.</Trans>
          </p>
          {(["github", "discord"] as const).map((provider) => {
            const service = provider === "github" ? "GitHub" : "Discord";
            return (
              <button
                key={provider}
                type="button"
                disabled={busy}
                // Pressed again, or the other pressed, while one waits: that one starts over (its page opening again), as a
                // browser page left behind, or never shown, would otherwise keep the player from signing in.
                onClick={() => {
                  const mine = ++attempt.current;
                  setWaiting(true);
                  setError(null);
                  void signInWith(provider).then((message) => {
                    if (mine !== attempt.current) return;
                    setWaiting(false);
                    if (message) setError(message);
                    else (track("signed_in", { method: provider }), onClose());
                  });
                }}
              >
                <Trans>Continue with {service}</Trans>
              </button>
            );
          })}
          {waiting && (
            <p className="muted">
              <Trans>Finish signing in in your browser.</Trans>
            </p>
          )}
          <p className="muted or">
            <Trans comment="Between the ways to sign in: with GitHub or Discord, or with a username">or</Trans>
          </p>
          <input
            autoFocus
            required
            placeholder={emailLogin ? t`Email or username` : t`Username`}
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <span className="password-field">
            <input
              required
              type={showPassword ? "text" : "password"}
              placeholder={t`Password`}
              autoComplete={create ? "new-password" : "current-password"}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button type="button" aria-label={showPassword ? t`Hide password` : t`Show password`} title={showPassword ? t`Hide password` : t`Show password`} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </span>
          {error && <p className="job-error">{error}</p>}
          <button className="primary" disabled={busy}>
            {create ? t`Create account` : t`Sign in`}
          </button>
          {emailLogin ? (
            // The site emails a link to confirm the address, which only works in the browser that asked for it.
            <>
              <button type="button" onClick={() => (setOpenedSite(true), void native.openUrl(`${SITE}/signup`))}>
                <Trans>Create an account</Trans>
              </button>
              <button type="button" className="link-button" onClick={() => (setOpenedSite(true), void native.openUrl(`${SITE}/forgot-password`))}>
                <Trans>Forgot your password?</Trans>
              </button>
              {openedSite && (
                <p className="muted">
                  <Trans>Finish in your browser, then sign in here.</Trans>
                </p>
              )}
            </>
          ) : (
            <button type="button" onClick={() => (setCreate(!create), setError(null))}>
              {create ? t`I already have an account` : t`Create an account`}
            </button>
          )}
        </form>
      </section>
    </div>
  );
}

/** How long a notice that needs no answer shows, in ms. */
const NOTICE_SHOWS = 8000;

/**
 * What just happened, over whatever is showing, in every mode and at any scroll: not a banner, which a player scrolled
 * down the page or in TV mode never saw. One that must be read (something failed) takes the focus until OK; another
 * shows for a moment without taking it from the player, gone sooner with a click.
 */
function Notice() {
  const { notice, setNotice } = useLauncher();
  useEffect(() => {
    if (!notice || notice.stays || notice.busy !== undefined) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_SHOWS);
    return () => clearTimeout(timer);
  }, [notice]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!notice) return null;
  const close = () => setNotice(null);
  if (!notice.stays) {
    return (
      <div className={`toast${notice.action ? " has-action" : ""}`} role="status" onClick={close}>
        <p>{notice.text}</p>
        {notice.busy !== undefined && (
          <div className="toast-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(notice.busy * 100)}>
            <span style={{ width: `${Math.round(notice.busy * 100)}%` }} />
          </div>
        )}
        {/* Its click closes the toast too. */}
        {notice.action && (
          <button type="button" className="toast-action" onClick={notice.action.act}>
            {notice.action.label}
          </button>
        )}
      </div>
    );
  }
  return (
    <Dialog label={t({ message: "Notice", comment: "Name, for a screen reader, of the dialog saying something failed or must be read" })} onClose={close}>
      <div className="detail-body notice-prompt">
        <p>{notice.text}</p>
        <div className="row">
          <button className="primary" autoFocus onClick={close}>
            <Trans>OK</Trans>
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Play, for an app whose saves changed both here and in the account since they last matched: which the player keeps. */
/**
 * The account had no room for a backup: said once, with the two ways to make some. The backup is on this computer
 * either way, and is sent by itself once there's room.
 */
function SavesFullPrompt({ onFreeUp }: { onFreeUp: () => void }) {
  const { savesFull: id, closeSavesFull: close, catalog, installs, cloudCatchUp, setNotice, config } = useLauncher();
  const android = config.os === "android";
  const account = useAccount();
  const api = account.cloudSaves;
  const [usage, setUsage] = useState<CloudUsage | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setUsage(null);
    if (id && api) api.usage().then(setUsage, () => {});
  }, [id, Boolean(api)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!id || !api) return null;
  const name = catalog[id]?.projectName ?? "";
  const used = usage ? sizeLabel(usage.used) : "";
  const limit = usage ? sizeLabel(usage.limit) : "";
  // The app keeping the most, when it's installed here: its switch is this computer's to set.
  const [largest] = usage?.apps ?? [];
  const largestInstall = largest && installs[largest.entryId];
  const largestName = largest?.name ?? "";
  const largestSize = largest ? sizeLabel(largest.size) : "";
  const count = largest?.copies.length ?? 0;
  const turnOff = () => {
    if (!largest || !largestInstall) return;
    setBusy(true);
    native
      .savesCloudOff(savesOf(largest.entryId, largestInstall, catalog[largest.entryId]), true)
      .then(() => api.remove({ entryId: largest.entryId }))
      .then(
        () => {
          savesChanged(largest.entryId);
          cloudCatchUp();
          setNotice(t`Cloud saves are off for ${largestName}, and its copies were removed from your account.`);
        },
        () => setNotice(t`Couldn't reach your cloud saves. Check your connection and try again.`, { stays: true }),
      )
      .finally(() => (setBusy(false), close()));
  };
  return (
    <Dialog label={t`Your cloud saves are full`} onClose={close}>
      <div className="detail-body program-prompt saves-full">
        <h2>
          <Cloud size={18} aria-hidden="true" /> <Trans>Your cloud saves are full</Trans>
        </h2>
        <p className="muted">
          {usage ? t`${used} of ${limit} used.` : null} {(android ? t`The newest backup of ${name} is on this device only, and so is each one after it until there's room. Quiver sends it by itself then.` : t`The newest backup of ${name} is on this computer only, and so is each one after it until there's room. Quiver sends it by itself then.`)}
        </p>
        <div className="choices">
          <button autoFocus disabled={busy} onClick={() => (close(), onFreeUp())}>
            <span>
              <strong>
                <Trans>Free up space</Trans>
              </strong>
              <small>
                <Trans>See what each app keeps in your account, and remove copies you don&apos;t need.</Trans>
              </small>
            </span>
          </button>
          {largest && largestInstall && (
            <button disabled={busy} onClick={turnOff}>
              <span>
                <strong>{t`Turn off cloud saves for ${largestName}`}</strong>
                <small>
                  {android
                    ? plural(count, {
                        one: `It keeps the most. Its # copy (${largestSize}) is removed from your account. Its saves and backups on this device stay.`,
                        other: `It keeps the most. Its # copies (${largestSize}) are removed from your account. Its saves and backups on this device stay.`,
                      })
                    : plural(count, {
                        one: `It keeps the most. Its # copy (${largestSize}) is removed from your account. Its saves and backups on this computer stay.`,
                        other: `It keeps the most. Its # copies (${largestSize}) are removed from your account. Its saves and backups on this computer stay.`,
                      })}
                </small>
              </span>
            </button>
          )}
        </div>
        <div className="row">
          <button disabled={busy} onClick={close}>
            <Trans>Not now</Trans>
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function SavesConflictPrompt() {
  const { savesConflict: conflict, catalog, installs, jobs, get, config } = useLauncher();
  const android = config.os === "android";
  if (!conflict) return null;
  // Saves from a newer version than the one installed: updating first is the way that can't go wrong, when there's an update.
  const latest = catalog[conflict.entry.id];
  const update = conflict.newer && latest && !jobs[conflict.entry.id] ? updateFor(latest, installs[conflict.entry.id]) : undefined;
  const updateTo = versionLabel(update?.version);
  const madeWith = versionLabel(conflict.newer?.cloud);
  const have = versionLabel(conflict.newer?.here);
  const name = conflict.entry.projectName;
  const when = (at: number) => new Date(at).toLocaleString(i18n.locale, { dateStyle: "medium", timeStyle: "short" });
  const { cloud, here } = conflict;
  // The other saves are the account's, or the ones in the player's sync folder (sync-folder.ts).
  const folder = conflict.from === "folder";
  const device = cloud.device;
  const cloudWhen = when(cloud.madeAt);
  const hereWhen = here ? when(here.at) : "";
  return (
    <Dialog label={t`Which saves of ${name}?`} onClose={() => conflict.answer(null)}>
      <div className="detail-body program-prompt saves-conflict">
        <h2>
          {folder ? <FolderSync size={18} aria-hidden="true" /> : <Cloud size={18} aria-hidden="true" />} {t`Which saves of ${name} do you want to keep?`}
        </h2>
        {conflict.places?.length ? (
          <>
            <p className="muted">
              {folder ? (
                <Trans>The saves in your sync folder would go in a folder Quiver hasn&apos;t kept this app&apos;s saves in on this computer. Only use them if this is where the app saves:</Trans>
              ) : (
                android ? (
                  <Trans>Your cloud saves would go in a folder Quiver hasn&apos;t kept this app&apos;s saves in on this device. Only use them if this is where the app saves:</Trans>
                ) : (
                  <Trans>Your cloud saves would go in a folder Quiver hasn&apos;t kept this app&apos;s saves in on this computer. Only use them if this is where the app saves:</Trans>
                )
              )}
            </p>
            <SavePlaces places={conflict.places} />
          </>
        ) : conflict.newer ? (
          <p className="muted">
            {folder
              ? update
                ? t`The saves in your sync folder were made with ${madeWith} of this app, and this computer has ${have}. An older version may not be able to load them. Update first, then play.`
                : t`The saves in your sync folder were made with ${madeWith} of this app, and this computer has ${have}. An older version may not be able to load them. The ones you don't pick are kept as a backup on the app's Saves tab.`
              : update
                ? (android ? t`Your cloud saves were made with ${madeWith} of this app, and this device has ${have}. An older version may not be able to load them. Update first, then play.` : t`Your cloud saves were made with ${madeWith} of this app, and this computer has ${have}. An older version may not be able to load them. Update first, then play.`)
                : (android ? t`Your cloud saves were made with ${madeWith} of this app, and this device has ${have}. An older version may not be able to load them. The ones you don't pick are kept as a backup on the app's Saves tab.` : t`Your cloud saves were made with ${madeWith} of this app, and this computer has ${have}. An older version may not be able to load them. The ones you don't pick are kept as a backup on the app's Saves tab.`)}
          </p>
        ) : (
          <p className="muted">
            {(android ? t`${name} was played on this device and on another one since your saves last synced, so there are two different sets of saves now. Choose which to continue from. The other set is kept as a backup on the app's Saves tab.` : t`${name} was played on this computer and on another one since your saves last synced, so there are two different sets of saves now. Choose which to continue from. The other set is kept as a backup on the app's Saves tab.`)}
          </p>
        )}
        <div className="choices">
          {update && latest && (
            <button
              autoFocus
              className="saves-update"
              onClick={() => {
                // Nothing starts and the saves stay as they are: after the update, Play brings the other saves in.
                conflict.answer(null);
                void get(latest);
              }}
            >
              <span>
                <strong>{t`Update to ${updateTo}`}</strong>
                <small>
                  {folder ? <Trans>Then press Play, and the saves in your sync folder are put in place.</Trans> : <Trans>Then press Play, and your cloud saves are put in place.</Trans>}
                </small>
              </span>
            </button>
          )}
          <button autoFocus={!update} onClick={() => conflict.answer("cloud")}>
            <span>
              <strong>
                {folder ? (
                  conflict.newer ? (
                    <Trans>Use the saves in my sync folder anyway</Trans>
                  ) : (
                    <Trans>Use the saves in my sync folder</Trans>
                  )
                ) : conflict.newer ? (
                  <Trans>Use my cloud saves anyway</Trans>
                ) : (
                  <Trans>Use my cloud saves</Trans>
                )}
              </strong>
              <small>{conflict.newer ? t`From ${device}, ${cloudWhen}. The saves here are backed up first.` : t`From ${device}, ${cloudWhen}`}</small>
            </span>
          </button>
          <button onClick={() => conflict.answer("here")}>
            <span>
              <strong>
                {android ? <Trans>Play with the saves on this device</Trans> : <Trans>Play with the saves on this computer</Trans>}
              </strong>
              <small>
                {folder
                  ? conflict.places?.length
                    ? t`The saves in your sync folder stay there as a backup.`
                    : here
                      ? t`Last backed up ${hereWhen}. The saves in your sync folder stay there as a backup. These become your newest.`
                      : t`The saves in your sync folder stay there as a backup. These become your newest.`
                  : conflict.places?.length
                    ? t`Your cloud saves stay in your account as a backup.`
                    : here
                      ? t`Last backed up ${hereWhen}. Your cloud saves stay in your account as a backup. These become your newest.`
                      : t`Your cloud saves stay in your account as a backup. These become your newest.`}
              </small>
            </span>
          </button>
        </div>
        <div className="row">
          <button onClick={() => conflict.answer(null)}>
            <Trans>Don&apos;t play yet</Trans>
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** The folders a backup would be put in, as they are on this computer. */
function SavePlaces({ places }: { places: { template: string; path: string }[] }) {
  return (
    <ul className="save-places">
      {places.map((place) => (
        <li key={place.template}>{place.path || place.template}</li>
      ))}
    </ul>
  );
}

/** Restore, for a backup whose saves were in a folder this computer hasn't kept that app's saves in: the player sees the folder and says whether to go ahead. */
function SavesPlacesPrompt() {
  const { savesPlaces: asked, config } = useLauncher();
  const android = config.os === "android";
  if (!asked) return null;
  const name = asked.name;
  return (
    <Dialog label={t`Restore to this folder?`} onClose={() => asked.answer(false)}>
      <div className="detail-body program-prompt saves-conflict">
        <h2>
          <Cloud size={18} aria-hidden="true" /> {t`Restore ${name}'s saves to this folder?`}
        </h2>
        <p className="muted">
          {android ? <Trans>This backup&apos;s saves were in a folder Quiver hasn&apos;t kept this app&apos;s saves in on this device. Only restore it if this is where the app saves:</Trans> : <Trans>This backup&apos;s saves were in a folder Quiver hasn&apos;t kept this app&apos;s saves in on this computer. Only restore it if this is where the app saves:</Trans>}
        </p>
        <SavePlaces places={asked.places} />
        <div className="row">
          <button onClick={() => asked.answer(false)}>
            <Trans>Cancel</Trans>
          </button>
          <button className="primary" onClick={() => asked.answer(true)}>
            <Trans>Restore</Trans>
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Play, for an app with more than one of its programs picked (its menu's Play with): which one starts. */
function ProgramPrompt() {
  const { choosingProgram: id, chooseProgram, installs, catalog, play } = useLauncher();
  const install = id ? installs[id] : undefined;
  const programs = install?.launch?.programs ?? [];
  if (!id || !programs.length) return null;
  const close = () => chooseProgram(null);
  const name = catalog[id]?.projectName;
  return (
    <Dialog label={name ? t`Play ${name}` : t({ message: "Play", comment: "Button that starts an app" })} onClose={close}>
      <div className="detail-body program-prompt">
        <h2>
          <Play size={18} aria-hidden="true" /> {name ? t`Start which of ${name}'s programs?` : t`Start which program?`}
        </h2>
        <div className="choices">
          {programs.map((p, i) => (
            <button key={p} autoFocus={i === 0} onClick={() => (close(), void play(id, p))}>
              <strong>{fileName(p)}</strong>
              {p !== fileName(p) && <span className="muted">{p}</span>}
            </button>
          ))}
        </div>
        <p className="muted small">
          <Trans>The programs Play offers are under Play with in the app&apos;s menu.</Trans>
        </p>
      </div>
    </Dialog>
  );
}

/**
 * Deleting an app's files takes a yes. Cancel comes first, where a controller starts, and B or Escape is Cancel too.
 * Taking an installed app out of the library asks the same way, with Keep files beside it, for files the player still
 * wants: it leaves the library and its folder stays where it is.
 */
function UninstallPrompt() {
  const { confirming, confirmUninstall, uninstall, remove, library, installs } = useLauncher();
  const [portable, setPortable] = useState(false);
  const going = confirming ? installs[confirming.entry.id] : undefined;
  // Saves kept in its folder leave with it, which a player wouldn't otherwise expect of an uninstall.
  useEffect(() => {
    setPortable(false);
    if (!going) return;
    let current = true;
    native.appFiles(going.folder, going.dir, [PORTABLE_FILE]).then(
      (found) => current && setPortable(Boolean(found?.length)),
      () => {},
    );
    return () => void (current = false);
  }, [confirming]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!confirming) return null;
  const { entry, then } = confirming;
  const name = entry.projectName;
  // Out of the library too: said only when it's in there.
  const leaves = confirming.remove && library.some((i) => i.id === entry.id);
  // Files to keep: an install of Quiver's (a local app's are the player's and always stay).
  const keepable = leaves && going && !going.local;
  const close = () => confirmUninstall(null);
  const go = (keepFiles: boolean) => {
    close();
    void (confirming.remove ? remove(entry.id, keepFiles) : uninstall(entry.id));
    then?.();
  };
  const executable = going?.launch?.executable && outsideFolder(going.launch.executable, going.program) ? going.launch.executable : undefined;
  return (
    <Dialog label={keepable ? t`Remove ${name}` : t`Uninstall ${name}`} onClose={close}>
      <div className="detail-body uninstall-prompt">
        <h2>
          <Trash2 size={18} /> {keepable ? t`Remove ${name} from your library?` : leaves ? t`Uninstall ${name} and remove it from your library?` : t`Uninstall ${name}?`}
        </h2>
        <p>
          {keepable
            ? t`Uninstall and remove sends its files to the trash. Keep files leaves them where they are, and Locate existing install can add them back later.`
            : leaves
              ? t`Its files go to the trash, and it leaves your library.`
              : confirming.remove
                ? t`Its files go to the trash.`
                : t`Its files go to the trash. ${name} stays in your library, so you can get it again.`}
        </p>
        {portable && (
          <p>
            {keepable ? (
              <Trans>This app may keep your saves in its folder. Uninstalling sends them to the trash too.</Trans>
            ) : (
              <Trans>This app may keep your saves in its folder. They&apos;ll go to the trash too.</Trans>
            )}
          </p>
        )}
        {/* What it starts is somewhere else (Launch options): only its folder goes, so the player knows that stays. */}
        {executable && (
          <p>
            <Trans>
              It starts <code>{executable}</code>. That file is outside the app&apos;s folder, so it won&apos;t be deleted. You can delete it yourself if you
              don&apos;t need it.
            </Trans>
          </p>
        )}
        <div className="row">
          <button className="primary" autoFocus onClick={close}>
            <Trans>Cancel</Trans>
          </button>
          {keepable && (
            <button onClick={() => go(true)}>
              <Trans comment="Button: takes an app out of the library and leaves its files on the computer">Keep files</Trans>
            </button>
          )}
          <button className="danger" onClick={() => go(false)}>
            {leaves ? t`Uninstall and remove` : t`Uninstall`}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** An app's versions, from its menu's Change version. */
function ChangeVersion() {
  const { changingVersion, changeVersion, catalog } = useLauncher();
  if (!changingVersion) return null;
  return <VersionsDialog entry={catalog[changingVersion.id] ?? changingVersion} onClose={() => changeVersion(null)} />;
}

/**
 * A new name for an app's folder in the apps folder. Its updates go on
 * installing there; shortcuts made before point at the old name.
 */
function RenameFolderPrompt() {
  const { renaming, askRename, renameFolder, installs, setNotice } = useLauncher();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const install = renaming ? installs[renaming.id] : undefined;
  const folder = install && folderNameOf(install);
  useEffect(() => {
    setName(folder ?? "");
    setError(null);
    // The folder's name fills the field as it opens.
  }, [renaming]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!renaming || folder === undefined) return null;
  const app = renaming.projectName;
  const close = () => askRename(null);
  return (
    <Dialog label={t`Rename ${app}'s folder`} onClose={close}>
      <form
        className="detail-body rename-folder"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          renameFolder(renaming.id, name).then(
            (renamed) => {
              setBusy(false);
              close();
              if (renamed !== folder) setNotice(t`${app}'s folder is now ${renamed}.`);
            },
            (e) => (setBusy(false), setError(e instanceof Error ? e.message : String(e))),
          );
        }}
      >
        <h2>
          <FolderPen size={18} /> <Trans>Rename {app}&apos;s folder</Trans>
        </h2>
        <input autoFocus required aria-label={t`Folder name`} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <p className="muted">
          <Trans>Updates keep installing into it. Desktop and Steam shortcuts you made before point at the old name, so make them again.</Trans>
        </p>
        {error && (
          <p className="job-error" role="status">
            {error}
          </p>
        )}
        <div className="row">
          <button className="primary" disabled={busy}>
            <Trans comment="Renames an app's folder">Rename</Trans>
          </button>
          <button type="button" onClick={close}>
            <Trans>Cancel</Trans>
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * The player's own name for an app in their library, in place of the catalog's: from its menu's Rename…, or its
 * name on its page. Empty, or the catalog's own, shows the catalog's again. Its artwork stays as it is.
 */
function RenamePrompt() {
  const { naming, askName, library, catalog, customize } = useLauncher();
  const item = naming ? library.find((i) => i.id === naming) : undefined;
  const [name, setName] = useState("");
  const original = naming ? catalog[naming]?.projectName : undefined;
  const now = item?.overrides?.name ?? original ?? "";
  useEffect(() => {
    // Its name now fills the field as it opens, selected to type over.
    setName(now);
  }, [naming]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!naming || !item) return null;
  const app = now;
  const close = () => askName(null);
  const save = (to: string) => {
    const next = to.trim();
    customize(naming, { ...item.overrides, name: next && next !== original ? next : undefined });
    close();
  };
  return (
    <Dialog label={t`Rename ${app}`} onClose={close}>
      <form className="detail-body rename-folder" onSubmit={(e) => (e.preventDefault(), save(name))}>
        <h2>
          <Pencil size={18} /> <Trans>Rename {app}</Trans>
        </h2>
        <input autoFocus aria-label={t`Name`} maxLength={200} placeholder={original} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
        <p className="muted">
          <Trans>Only your library shows this name. Its folder keeps the name it has.</Trans>
        </p>
        <div className="row">
          <button className="primary">
            <Trans>Save</Trans>
          </button>
          <button type="button" onClick={close}>
            <Trans>Cancel</Trans>
          </button>
          {original && item.overrides?.name && (
            <button type="button" className="link-button" onClick={() => save("")}>
              <Trans>Use the catalog&apos;s name</Trans>
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

/** How far an app's move to another folder has got: a sweep until it's known to be copying, then its share copied. */
function MovingBar({ moving }: { moving: AppMove }) {
  const percent = moving.size ? Math.round((moving.copied / moving.size) * 100) : null;
  return (
    <div className={percent === null ? "progress waiting" : "progress"} aria-label={t`Moving`}>
      <div className="bar" style={{ width: `${percent ?? 100}%` }} />
      <span>{percent === null ? t`Moving…` : t`Moving ${percent}%`}</span>
    </div>
  );
}

/**
 * Where an app goes, from its menu's Install to… or Move to…: one of the apps folders, or a folder the player
 * chooses. Moving is the apps folder's safe move, for this one app, and its bar shows here and on the app's page.
 */
function PlaceAppPrompt() {
  const { placing: asked, askPlace, installs, catalog, config, appsFolders, appMoves, get, moveApp, setNotice } = useLauncher();
  const placing = asked?.entry;
  const [to, setTo] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const install = placing ? installs[placing.id] : undefined;
  const here = install && (install.dir ? rootOf(install) : config.appsDir);
  const folders = appsFolders().map((f) => f.path);
  useEffect(() => {
    setChosen(null);
    setError(null);
    // The first folder it isn't in already.
    setTo(folders.find((f) => !here || !samePath(f, here)) ?? null);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!placing) return null;
  const entry = catalog[placing.id] ?? placing;
  const app = entry.projectName;
  // Several selected to install (library-ticking.tsx): all of them in the folder chosen.
  const also = asked?.also ?? [];
  const count = also.length + 1;
  // The version it was going to install, when one was chosen (Choose a version…): said, so it's clear which goes.
  const version = asked?.release ? versionLabel(asked.release.version) : null;
  const moving = appMoves[placing.id];
  const close = () => askPlace(null);
  // The apps folders, and where it is now and the folder chosen, when neither is one.
  const options = [...folders, ...[here, chosen].filter((p): p is string => Boolean(p))].filter((p, i, all) => all.findIndex((q) => samePath(p, q)) === i);
  const choose = async () => {
    const picked = await native.pickFolder(install ? t`Choose where to move ${app}` : t`Choose where to install ${app}`).catch(() => null);
    if (picked) {
      setChosen(picked);
      setTo(picked);
      setError(null);
    }
  };
  const go = () => {
    if (!to) return;
    setError(null);
    if (!install) {
      close();
      // Asked once for them all where their setup windows would open (`SetupBatch`).
      const setups = also.length ? setupBatch() : undefined;
      void get(entry, asked?.release, { ...asked?.options, to, ...(setups && { setups }) });
      for (const other of also) void get(catalog[other.id] ?? other, undefined, { to, setups });
      return;
    }
    moveApp(placing.id, to).then(
      ({ left }) => {
        close();
        setNotice(left ? t`${app} is moved. Its old folder couldn't all be deleted: ${left}` : t`${app} is moved.`, left ? { stays: true } : undefined);
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
  };
  return (
    <Dialog label={install ? t`Move ${app}` : also.length ? plural(count, { one: "Install # app to", other: "Install # apps to" }) : version ? t`Install ${app} ${version} to` : t`Install ${app} to`} onClose={close}>
      <div className="detail-body place-app">
        <h2>
          <FolderOpen size={18} /> {install ? <Trans>Move {app}</Trans> : also.length ? <Plural value={count} one="Install # app to" other="Install # apps to" /> : version ? <Trans>Install {app} {version} to</Trans> : <Trans>Install {app} to</Trans>}
        </h2>
        <div className="move-choice" role="radiogroup" aria-label={t`Folder`}>
          {options.map((path) => {
            const current = Boolean(here && samePath(path, here));
            return (
              <label key={path}>
                <input type="radio" name="place-app" checked={Boolean(to && samePath(to, path))} disabled={current || Boolean(moving)} onChange={() => setTo(path)} />
                <span className="place-app-folder">
                  <span className="apps-folder-name">{path}</span>
                  {samePath(path, config.appsDir) && (
                    <span className="apps-folder-badge">
                      <Trans comment="The apps folder new apps install in">Default</Trans>
                    </span>
                  )}
                  {current && (
                    <span className="muted">
                      {" "}
                      <Trans>It's here now.</Trans>
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
        <div className="row place-app-choose">
          <button type="button" disabled={Boolean(moving)} onClick={() => void choose()}>
            <Trans>Choose a folder…</Trans>
          </button>
        </div>
        <p className="muted">
          {install ? (
            <Trans>It gets a folder of its own in there, with its saves and settings. Desktop and Steam shortcuts you made before point at the old place, so make them again.</Trans>
          ) : (
            also.length ? <Trans>Each gets a folder of its own in there, and updates keep installing into it.</Trans> : <Trans>It gets a folder of its own in there, and updates keep installing into it.</Trans>
          )}
        </p>
        {moving && <MovingBar moving={moving} />}
        {error && (
          <p className="job-error" role="status">
            {error}
          </p>
        )}
        <div className="row">
          <button className="primary" disabled={!to || Boolean(moving)} onClick={go}>
            {install ? <Trans comment="Moves an app's folder">Move</Trans> : <Trans comment="Installs an app">Install</Trans>}
          </button>
          <button type="button" onClick={close}>
            {moving ? <Trans>Close</Trans> : <Trans>Cancel</Trans>}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Add files to folder (app-files.tsx), from an app's menu. */
function AddFilesPrompt() {
  const { addingFiles, askAddFiles } = useLauncher();
  if (!addingFiles) return null;
  const close = () => askAddFiles(null);
  return (
    <Dialog label={t`Add files to folder`} onClose={close}>
      <AddFilesDialogBody key={addingFiles.id} entry={addingFiles} onClose={close} />
    </Dialog>
  );
}

function ChooseFile() {
  const { choice } = useLauncher();
  if (!choice) return null;
  // Its own state for each choice, so Show all files starts closed every time.
  return <ChooseFileDialog key={`${choice.entry.id}@${choice.version}`} choice={choice} />;
}

function ChooseFileDialog({ choice }: { choice: Choice }) {
  // Open from the start when nothing else is offered: then the files a maintainer didn't tick are all there is.
  const [showAll, setShowAll] = useState(choice.assets.length === 0);
  const unapproved = new Set(choice.unapproved);
  const { config } = useLauncher();
  // A phone or tablet is a device, not a computer.
  const device = config.os === "android";
  const name = choice.entry.projectName;
  const version = versionLabel(choice.version);
  // The release's other files this computer can install, whatever system the site says they're for.
  const offered = new Set(choice.assets.map((a) => a.id));
  const rest = choice.all.filter((a) => !offered.has(a.id));
  // What the site says each is for, with its name under it.
  const labelled = (a: Asset) => (
    <span>
      <strong>
        {a.os === "unknown" ? t`Platform unspecified` : (OS_NAMES[a.os] ?? a.os)}
        {a.architecture !== "unknown" ? ` · ${a.architecture}` : ""}
        {unapproved.has(a.id)
          ? ` · ${
              // Its scan isn't done, which says more than "Not approved": most files the site leaves out are waiting on theirs.
              a.scan?.verdict === "pending"
                ? t({ message: "Virus scan not finished", comment: "A release file Quiver doesn't offer while its virus scan runs, in Which download?'s Show all files" })
                : t({ message: "Not approved", comment: "A release file a maintainer didn't tick for the app, in Which download?'s Show all files" })
            }`
          : ""}
      </strong>
      <small>{a.filename}</small>
    </span>
  );
  return (
    <div className="overlay">
      <section className="detail choose" role="dialog" aria-label={t`Choose a download`}>
        <div className="detail-body">
          <h2>
            <Trans>Which download?</Trans>
          </h2>
          <p className="muted">
            {choice.unmatched
              ? device
                ? t`None of ${name} ${version}'s files are marked for your device. If you know which one runs on it, pick it.`
                : t`None of ${name} ${version}'s files are marked for your computer. If you know which one runs on it, pick it.`
              : device
                ? t`${name} ${version} has more than one file for your device.`
                : t`${name} ${version} has more than one file for your computer.`}
          </p>
          {choice.assets.length > 0 && (
            <div className="choices">
              {choice.assets.map((a) => (
                <button key={a.id} onClick={() => choice.resolve(a)}>
                  {choice.unmatched ? labelled(a) : a.filename}
                </button>
              ))}
            </div>
          )}
          {rest.length > 0 &&
            (showAll ? (
              <>
                <p className="muted">
                  {choice.assets.length > 0 ? (
                    device ? (
                      <Trans>The release's other files. They may not run on your device.</Trans>
                    ) : (
                      <Trans>The release's other files. They may not run on your computer.</Trans>
                    )
                  ) : device ? (
                    <Trans>The release's files Quiver doesn't offer. They may not run on your device.</Trans>
                  ) : (
                    <Trans>The release's files Quiver doesn't offer. They may not run on your computer.</Trans>
                  )}
                </p>
                <div className="choices">
                  {rest.map((a) => (
                    <button key={a.id} onClick={() => choice.resolve(a)}>
                      {labelled(a)}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <button type="button" className="show-all" aria-expanded={false} onClick={() => setShowAll(true)}>
                <Trans>Show all files</Trans>
              </button>
            ))}
          {showAll && choice.unapproved.length > 0 && <SuggestPlatform choice={choice} files={[...choice.assets, ...rest]} />}
          <button onClick={() => choice.resolve(null)}>
            <Trans>Cancel</Trans>
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * Under Which download?'s files Quiver doesn't offer: tells the maintainers, in a click, which file is the build for
 * which system, so they can tick it and set its platform. Sent as a correction to the app's downloads, as Report a
 * problem sends one; signed in only, as that is.
 */
function SuggestPlatform({ choice, files }: { choice: Choice; files: Asset[] }) {
  const { config, installs } = useLauncher();
  const { user, suggestCorrection } = useAccount();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState(choice.unapproved[0]);
  const [os, setOs] = useState<string>(config.os in OS_NAMES ? config.os : "windows");
  const [state, setState] = useState<"busy" | "sent" | { error: string }>();
  if (!user)
    return (
      <p className="muted">
        <Trans>Sign in to tell the maintainers which file is for which system.</Trans>
      </p>
    );
  if (state === "sent")
    return (
      <p className="correction-sent" role="status">
        <CircleCheck size={14} aria-hidden="true" /> <Trans>Sent. A maintainer will take a look.</Trans>
      </p>
    );
  if (!open)
    return (
      <button type="button" className="show-all" onClick={() => setOpen(true)}>
        <Trans>Tell the maintainers which file is for which system</Trans>
      </button>
    );
  const send = () => {
    const asset = files.find((a) => a.id === file);
    if (!asset) return;
    setState("busy");
    // For the maintainers, who read corrections in English.
    const system = OS_NAMES[os] ?? os;
    suggestCorrection({
      entryId: choice.entry.id,
      topic: "downloads",
      body: `${asset.filename} in ${versionLabel(choice.version)} is the ${system} build${choice.unapproved.includes(asset.id) ? ", but it isn't offered" : `, but it's marked for ${asset.os === "unknown" ? "no platform" : (OS_NAMES[asset.os] ?? asset.os)}`}. Please tick it and set its platform to ${system}. (Sent from Which download? in Quiver Launcher.)`,
      client: correctionClient(config, installs[choice.entry.id]?.version),
    }).then(
      () => (track("correction_sent", { topic: "downloads", from: "file_choice" }), setState("sent")),
      (error) => setState({ error: error instanceof Error ? error.message : String(error) }),
    );
  };
  return (
    <div className="suggest-platform" role="group" aria-labelledby="suggest-platform-title">
      <h3 id="suggest-platform-title">
        <Trans>Submit a correction for a release file's platform</Trans>
      </h3>
      <label className="field">
        <Trans>File</Trans>
        <select value={file} onChange={(e) => setFile(e.target.value)}>
          {files.map((a) => (
            <option key={a.id} value={a.id}>
              {a.filename}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <Trans comment="Which download?: the system a release file is the build for, to tell the maintainers">Is for</Trans>
        <select value={os} onChange={(e) => setOs(e.target.value)}>
          {Object.entries(OS_NAMES).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={state === "busy"} onClick={send}>
        <Trans comment="Sends the maintainers which system a release file is for">Send</Trans>
      </button>
      {typeof state === "object" && (
        <p className="job-error" role="status">
          {state.error}
        </p>
      )}
    </div>
  );
}

/**
 * Asks before an install takes what Quiver hasn't verified, as Change version asks before an unverified release:
 * the newest release of an app with no verified one, or a file of a verified release that changed since or that
 * Quiver has no checksum for. Waiting is the easy choice (Cancel, when nothing says it's verified by itself): it's
 * first, and where a controller starts.
 */
function UnverifiedPrompt() {
  const { asking, choice, installs } = useLauncher();
  // After a file choice already open for another app (Update all), not on top of it.
  if (!asking || choice) return null;
  const { entry, file, reasons, scan, checkEndsAt, early, resolve } = asking;
  // Put in the sentences below by name.
  const release = versionLabel(asking.version);
  const app = entry.projectName;
  const name = file?.name ?? "";
  const unchecked = file?.why === "unchecked";
  // A file a maintainer didn't tick, picked from Show all files.
  const unapproved = file?.why === "unapproved";
  const waits = checkEndsAt !== undefined;
  const hours = waits ? hoursFrom(checkEndsAt) : 0;
  // Newest right away, where only its scan makes it ask: that's the question, not that it isn't offered.
  const scanned = !file && early === "scan";
  const title = unapproved
    ? t`Install a file Quiver doesn't offer?`
    : unchecked
      ? t`Install a file Quiver didn't check?`
      : early === "asked" && waits
        ? installs[asking.entry.id]
          ? t`Update to ${release} before its 48 hours are up?`
          : t`Install ${release} before its 48 hours are up?`
        : scanned
          ? t`Install ${release} with a virus scan warning?`
          : t`Install ${release} before Quiver offers it?`;
  const scanLine = scan && (
    <p className="scan-line">
      VirusTotal: {scanText(scan)}{" "}
      {scan.url && (
        <a href={scan.url} target="_blank" rel="noreferrer">
          <Trans>See the report</Trans>
        </a>
      )}
    </p>
  );
  return (
    // Each question its own: the next one in turn starts afresh, its first button focused.
    <Dialog key={`${entry.id}@${release}:${name}`} label={unchecked || unapproved || scanned ? title : t`Install a release before Quiver offers it`} onClose={() => resolve(false)}>
      <div className="detail-body unverified-prompt">
        <h2>
          <ShieldAlert size={18} /> {title}
        </h2>
        <p>
          {!file
            ? early === "asked" && waits
              ? // They chose to wait for updates: what that wait is for, and that this skips it.
                t`${release} is less than 48 hours old. You've chosen to wait 48 hours for updates, so that if a release turns out to be malicious, Quiver has time to withdraw it before it reaches you. Installing it now skips that wait.`
              : scanned
                ? t`Apps are set to update to the newest release right away, and ${release} is the newest. Quiver Launcher is asking in this case because of its virus scan.`
                : `${early ? "" : `${t`Quiver doesn't offer a release of ${app} yet.`} `}${t`Quiver Launcher isn't offering this release as an update yet.`}`
            : unapproved
              ? scan?.verdict === "pending"
                ? t`Quiver doesn't offer ${name} for ${app}, and its virus scan hasn't finished.`
                : t`Quiver doesn't offer ${name} for ${app}: it may be for another system, or missed when the downloads were picked.`
              : unchecked
                ? t`Quiver checked ${release}'s other files, not ${name}. It downloads as the developer published it.`
                : t`${name} changed after ${release} finished its 48-hour wait, and the new file hasn't been out for 48 hours yet. It installs the file Quiver saw, and refuses one that changed since.`}
        </p>
        {/* Asked because of its scan: the scan first, as what the sentence above leads to. */}
        {scanned && scanLine}
        {reasons.length > 0 && (
          <ul className="unverified-reasons">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
        {!scanned && scanLine}
        {waits && (
          <p className="wait-line">
            <ShieldCheck size={14} aria-hidden="true" />{" "}
            {plural(hours, { one: "If you wait, its 48 hours are up in about # hour.", other: "If you wait, its 48 hours are up in about # hours." })}
          </p>
        )}
        <div className="row">
          <button className="primary" autoFocus onClick={() => resolve(false)}>
            {waits ? t({ message: "Wait", comment: "Button: waits for the release to be verified instead of installing it now" }) : t`Cancel`}
          </button>
          <button onClick={() => resolve(true)}>
            <Trans>Install anyway</Trans>
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * A setup window that opens though "Run setup programs for me" is off (`setupAsked`): an app its setup installed, which
 * updates through it, or a Windows Installer package. Asked once for apps installed or updated together, naming them
 * all (`SetupBatch`). Running it is the default, as the player just asked for the install.
 */
function SetupPrompt() {
  const { askingSetup, asking, choice } = useLauncher();
  // After a file choice or another question open for an app, not on top of it.
  if (!askingSetup || asking || choice) return null;
  return <SetupPromptDialog key={askingSetup.id} question={askingSetup} />;
}

function SetupPromptDialog({ question }: { question: SetupAsking }) {
  const { entries, update, resolve } = question;
  const count = entries.length;
  const name = entries[0].projectName;
  const names = new Intl.ListFormat(i18n.locale, { type: "conjunction" }).format(entries.map((e) => e.projectName));
  const title = count > 1 ? plural(count, { one: "Open the setup program of # app?", other: "Open the setup programs of # apps?" }) : t`Open ${name}'s setup program?`;
  return (
    <Dialog label={title} onClose={() => resolve(false)}>
      <div className="detail-body setup-prompt">
        <h2>
          <Package size={18} /> {title}
        </h2>
        <p>
          {count > 1
            ? update
              ? t`These apps update with their own setup programs: ${names}. Quiver opens them one at a time, and you finish each one there.`
              : t`These apps install with their own setup programs: ${names}. Quiver opens them one at a time, and you finish each one there.`
            : update
              ? t`${name} updates with its own setup program. Quiver opens it, and you finish it there.`
              : t`${name} installs with its own setup program. Quiver opens it, and you finish it there.`}
        </p>
        <p className="muted">
          <Trans>To have Quiver run setup programs without asking, turn on Run setup programs for me in Settings › Apps.</Trans>
        </p>
        <div className="row">
          <button className="primary" autoFocus onClick={() => resolve(true)}>
            {count > 1 ? t`Run their setups` : t`Run its setup`}
          </button>
          <button onClick={() => resolve(false)}>{count > 1 ? t`Skip them` : t`Cancel`}</button>
        </div>
      </div>
    </Dialog>
  );
}

function useDebounced<T>(value: T, ms: number) {
  const [current, setCurrent] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setCurrent(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return current;
}

/** The time, as a console's home screen shows it. */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return <span className="tv-clock">{now.toLocaleTimeString(i18n.locale, { hour: "numeric", minute: "2-digit" })}</span>;
}
