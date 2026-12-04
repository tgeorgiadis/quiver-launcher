/**
 * A library card, in the grid and in TV mode's library alike, as the designers drew it: the picture, with the names
 * under it or over its foot and a mark for this computer's copy (Get's symbol when it isn't installed and can be, a
 * cloud for an update, a warning for a withdrawn release, none when it's ready to play), which says it without a badge
 * on the picture as well. With the names, the details the player picked (view.ts), as Browse's cards have them: its
 * tags, AI label and platforms over the name, what players said and when it was updated under it. On hover or focus the picture dims and the card shows what's installed and verified, buttons
 * for the app's folder, playlists and its menu, and Play: along the foot of the art, with Update to its version under
 * it when there's one (a round Play in the corner, and Update with the small buttons, on an icon card). A download in
 * progress, or one that failed, shows without hover. A withdrawn release's hover or focus says why, with the way off
 * it and Play anyway. In TV mode, focus shows its buttons alone.
 *
 * And a game's card, for its ports in the library (group.ts): the game's name over the port to play, and a list of
 * every port with its button, from the card. Its menu is the app's its Play starts (or the first's), as an app's card
 * has it; a controller's Options button lists the ports instead.
 */
import { memo, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, CloudDownload, Info, Download, EyeOff, FolderOpen, History, Layers, Pin, Play, Plus, ShieldCheck, TriangleAlert } from "lucide-react";
import { plural, t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { Entry } from "@quiverlauncher/api";
import { AiChip, Artwork, OS_ICONS, PlatformIcons, ReleaseAge, Score, ScrollingText, TitleIcon, boxSubtitle, cardSources, coverOf, ownIcon, tagLabel } from "@quiverlauncher/ui";
import { canGet, earlyGet, hasUpdate, notOfferedYet, pulledVerified, stillWaiting, updateFor, useLauncher, useLauncherNow, type CatalogEntry, type Install, type Job } from "./store";
import { bare, versionLabel, wayOffLabel } from "./versions";
import { OverMenu, VersionsDialog, foldersOn } from "./detail";
import { native, type Config } from "./native";
import { CardArt, artSizes } from "./library-view";
import { CopyStatus, Popover } from "./library";
import { CardMenu, GameMenu } from "./card-menu";
import { gameVersionLabel } from "./game";
import { openGamePage, useGameApps } from "./ways-to-play";
import type { Stack } from "./group";
import { useTicked } from "./library-ticking";
import type { CardImage, CardSize, LibraryDetail, NameOrder } from "./view";

/** The large name and the small one under it: the app's, and every game it's based on, as the catalog's cards list them. */
/** A mouse's click (not a key's, a controller's or a finger's), which View options' Clicking a card is about. */
const byMouse = (e: { detail: number; nativeEvent: Event }) => e.detail > 0 && !["touch", "pen"].includes((e.nativeEvent as PointerEvent).pointerType);

/**
 * Clicking a card: Play / Install (the grid's click-play, view.ts). A mouse's click on the card itself presses its main
 * button (Play, Install, a game's Choose…) in place of opening its page or list. Not one downloading (its button there
 * would cancel it), withdrawn, or with no such button: those open as before. Keys, a controller, a finger, TV mode and
 * selecting apps (library-ticking.tsx, ahead of this) are as before. Nothing (click-none): the click does nothing.
 */
function clickPlays(e: ReactMouseEvent<HTMLElement>) {
  const card = e.currentTarget;
  if (!byMouse(e) || e.button !== 0 || !(e.target instanceof Element) || !e.target.closest(".card-open") || card.closest("[data-ticking], .tv-mode")) return;
  const grid = card.closest(".click-play, .click-none");
  if (!grid) return;
  // Nothing: only the card's buttons do anything (as the redesign had it).
  if (grid.matches(".click-none")) return void (e.preventDefault(), e.stopPropagation());
  if (card.hasAttribute("data-busy") || card.hasAttribute("data-withdrawn")) return;
  const main = card.querySelector<HTMLElement>(".tile-main .tile-play:not(.tile-add):not(:disabled)");
  if (!main) return;
  e.preventDefault();
  e.stopPropagation();
  main.click();
}

export function namesOf(entry: Entry, order: NameOrder): [string, string | undefined] {
  const games = entry.games.map((g) => g.title).join(", ");
  if (!games || games === entry.projectName) return [entry.projectName, undefined];
  return order === "game" ? [games, entry.projectName] : [entry.projectName, games];
}

export type Copy = "missing" | "ready" | "update" | "withdrawn" | "busy" | "failed";

/** What this computer has of an app, by `latest`, the catalog's: a download (or one that failed) outranks the rest. */
export function copyFor(latest: CatalogEntry, install: Install | undefined, job: Job | undefined): Copy {
  if (job) return "error" in job ? "failed" : "busy";
  if (install && latest.withdrawn?.some((w) => w.version === install.version)) return "withdrawn";
  if (install && hasUpdate(latest, install)) return "update";
  return install ? "ready" : "missing";
}

/**
 * Beside the name, what the app wants of the player: Get's symbol for one to download (that can be, here), a cloud for
 * an update; nothing for one ready to play. A download's and a failure's marks always show; the rest only with `marks`.
 */
function Mark({ copy, marks, installed, gettable }: { copy: Copy; marks: boolean; installed?: boolean; gettable: boolean }) {
  if (copy === "withdrawn") return <TriangleAlert className="tile-mark" data-copy={copy} size={15} strokeWidth={2.5} aria-hidden="true" />;
  if (copy === "busy" || copy === "failed") return <span className="tile-mark" data-copy={copy} aria-hidden="true" />;
  // Show updates: the cloud on one with an update waiting, the download on one not installed. Show installed: a tick on one installed.
  if (copy === "update" && marks) return <CloudDownload className="tile-mark" data-copy={copy} size={16} strokeWidth={2.5} aria-hidden="true" />;
  if (copy === "missing") return marks && gettable ? <Download className="tile-mark" data-copy={copy} size={15} strokeWidth={2.5} aria-hidden="true" /> : null;
  if (!installed) return null;
  return <Check className="tile-mark" data-copy="installed" size={14} strokeWidth={3} aria-hidden="true" />;
}

/** Beside the name, an app kept on its version: it gets no updates, so no cloud says when there's one. */
const PinMark = () => <Pin className="tile-mark" data-copy="pinned" size={14} strokeWidth={2.5} aria-hidden="true" />;

/** Beside the name, a repository the player added that the catalog lists now: its page offers the switch. */
const ListedMark = () => (
  <ShieldCheck className="tile-mark" data-copy="listed" size={14} strokeWidth={2.5} aria-hidden="true">
    <title>{t`Quiver's catalog lists this app now`}</title>
  </ShieldCheck>
);

/** The line under the name alone, as cards had before they could show more. */
const NAME_ONLY: readonly LibraryDetail[] = ["subtitle"];
const TAG_DETAILS: readonly LibraryDetail[] = ["kinds", "ai", "platforms"];

/**
 * Over the name, those of its tags (not its console), AI label and platforms picked (view.ts), as Browse's cards have
 * them. Its row is there on every card when any is picked, so the names line up along a row of cards.
 *
 * On a game's card (`ports` set), the same for every game, however many ports it has: how each port plays it (a port's
 * first tag, Recomp or Decomp, each once), not the series after it, which the game's name says already; every
 * platform one of them is for; the AI label only with one port (`entry`), as ports differ in it.
 */
function TileTags({ entry, ports, details, consoleNames }: { entry?: Entry; ports?: readonly Entry[]; details: readonly LibraryDetail[]; consoleNames: Record<string, string> }) {
  if (!details.some((d) => TAG_DETAILS.includes(d))) return null;
  const own = (e: Entry) => e.tags.filter((tag) => !Object.hasOwn(consoleNames, tag));
  const kinds = !details.includes("kinds") ? [] : ports ? [...new Set(ports.flatMap((p) => own(p).slice(0, 1)))].slice(0, 3).map(tagLabel) : entry ? own(entry).slice(0, 2).map(tagLabel) : [];
  const os = !details.includes("platforms")
    ? []
    : ports
      ? Object.keys(OS_ICONS).filter((id) => ports.some((p) => (p.supportedOS as readonly string[]).includes(id)))
      : entry
        ? entry.supportedOS.filter((id) => Object.hasOwn(OS_ICONS, id))
        : [];
  return (
    <span className="tile-tags">
      {kinds.length > 0 && (
        <span className="tile-kinds">
          <ScrollingText text={kinds.join(" · ")} />
        </span>
      )}
      {entry && details.includes("ai") && <AiChip level={entry.aiLevel} />}
      {os.length > 0 && <PlatformIcons os={os} />}
    </span>
  );
}

/**
 * Under the names, what players said, when it was last updated, and the version installed here with the update there
 * is to it on a line of its own under that (in the update mark's colour), as Quiver Launcher 3 had them; those picked.
 * Blank lines keep their place, so a row's cards line up: on a game's card with more than one port, and for the
 * version, on an app not installed or with no update. Each scrolls when it's too long for the card.
 */
function TileLines({ entry, details, version, update }: { entry?: Entry; details: readonly LibraryDetail[]; version?: string; update?: string }) {
  const installedLabel = version ? versionLabel(version) : "";
  const availableLabel = update ? versionLabel(update) : "";
  return (
    <>
      {details.includes("rating") && <span className="tile-line">{entry && <Score runs={entry.recommended} issues={entry.reportIssues} broken={entry.reportBroken} scroll />}</span>}
      {details.includes("updated") && <span className="tile-line">{entry && <ReleaseAge entry={entry} />}</span>}
      {details.includes("version") && (
        <span className="tile-line tile-version">
          {entry && version && <ScrollingText text={t({ message: `Installed ${installedLabel}`, comment: "Under an app's name on its library card: the version installed on this computer" })} />}
        </span>
      )}
      {details.includes("update") && <span className="tile-line tile-version-update">{entry && version && update && <ScrollingText text={t`Available ${availableLabel}`} />}</span>}
    </>
  );
}

type TileProps = {
  entry: Entry;
  /** The picture (view.ts): box art, an icon, or the catalog's cover; and the cards' size, for the copy of it to load. */
  image: CardImage;
  size: CardSize;
  names: boolean;
  nameOrder: NameOrder;
  /** The marks for this computer's copy (view.ts): updates. */
  marks: boolean;
  /** A tick beside the name of one installed (view.ts). */
  installedMarks?: boolean;
  /** What it shows with its names (view.ts); unset, the line under the name alone. */
  details?: readonly LibraryDetail[];
  /** In the player's library, not only installed here: its playlists and its menu. */
  inLibrary: boolean;
  /**
   * Installed here but not in the library (library.tsx's section for them): Add as its button, in Play's place, which
   * Options (Y) presses, as Get on a catalog card; Confirm (A) opens its page.
   */
  onAdd?: (entry: Entry) => void;
  /** A download's progress, or what went wrong, in place of its buttons (App.tsx's Action). */
  action: (entry: Entry) => ReactNode;
  onOpen: (entry: Entry) => void;
  /** The letter it files under in a library by name, for the triggers' jumps and the letters beside it. */
  letter?: string;
  /**
   * In TV mode's library: on focus its buttons alone (and a withdrawn release's why), the facts and the small
   * buttons being for a mouse, and small from across a room; its menu from Options or a right-click.
   */
  tv?: boolean;
};

/**
 * A card, with what this computer has of its app. Given the same `action` and `onOpen` from one render to the next,
 * it's drawn again only as its own app changes, not with each change to the launcher (another app's download, say),
 * which redrew every card of a large library.
 */
/**
 * A card's name, with the app's own icon before it when the player shows icons (Browse's card detail), so apps for the
 * same game, with the same box art, tell apart. Not on a card whose picture is that icon already.
 */
function TileTitle({ text, entry, details, image }: { text: string; entry?: Entry; details: readonly LibraryDetail[]; image: CardImage }) {
  const icon = entry && image !== "icon" && details.includes("icon") ? ownIcon(entry) : undefined;
  return (
    <span className={icon ? "card-title with-icon" : "card-title"}>
      {icon && <TitleIcon key={icon} src={icon} />}
      <ScrollingText text={text} />
    </span>
  );
}

export function LibraryTile(props: TileProps) {
  const { config, installs, jobs, catalog, consoleNames, inCatalog, settings } = useLauncher();
  const id = props.entry.id;
  // Selecting many at once (library-ticking.tsx): only an app in the library.
  const { ticking, ticked } = useTicked(props.inLibrary ? [id] : []);
  const hidden = Boolean(props.inLibrary && settings.hidden?.includes(id));
  return <Tile {...props} os={config.os} install={installs[id]} job={jobs[id]} latest={catalog[id] ?? props.entry} consoleNames={consoleNames} listed={inCatalog.has(id)} ticking={ticking && props.inLibrary} ticked={ticked} hidden={hidden} />;
}

/** Over the picture of an app the player hid, which shows on the Hidden tab, or with the others by the filter for it. */
const HiddenMark = () => (
  <span className="hidden-mark" title={t({ message: "Hidden from your library", comment: "Mark on an app's card the player hid" })}>
    <EyeOff size={13} strokeWidth={2.5} aria-hidden="true" />
  </span>
);

/** Over the picture while the library is selecting: ticked or not. */
const TickMark = ({ ticked }: { ticked: boolean }) => <span className="tick-mark" data-ticked={ticked || undefined} aria-hidden="true">{ticked && <Check size={16} strokeWidth={3} />}</span>;

const Tile = memo(function Tile({
  entry,
  image,
  size,
  names,
  nameOrder,
  marks,
  installedMarks,
  details = NAME_ONLY,
  inLibrary,
  onAdd,
  action,
  onOpen,
  letter,
  tv = false,
  os,
  install,
  job,
  latest,
  consoleNames,
  listed,
  ticking,
  ticked,
  hidden,
}: TileProps & { os: Config["os"]; install?: Install; job?: Job; latest: CatalogEntry; consoleNames: Record<string, string>; listed: boolean; ticking: boolean; ticked: boolean; hidden: boolean }) {
  // What a press does, with the launcher as it is then.
  const now = useLauncherNow();
  const card = useRef<HTMLElement>(null);
  const update = Boolean(install && !job && hasUpdate(latest, install));
  // A download, even the one off it, outranks the warning.
  const pulled = install && !job ? latest.withdrawn?.find((w) => w.version === install.version) : undefined;
  const copy = copyFor(latest, install, job);
  const [large, games] = namesOf(entry, nameOrder);
  // Under the app's name, its games and console, as Browse's cards have them.
  const small = nameOrder === "game" ? games : boxSubtitle(entry, (tag) => (Object.hasOwn(consoleNames, tag) ? consoleNames[tag] : undefined)) || undefined;
  const verified = latest.verified?.version;
  const newest = notOfferedYet(latest, install);
  const wide = Boolean(entry.libraryArt?.header || entry.libraryArt?.capsule);
  const coverArt = coverOf(entry);
  // Box art and icons are the library's own pictures; a cover is the catalog card's, at about the size it shows.
  const cover =
    image === "cover" ? (
      <Artwork src={coverArt} sources={coverArt ? cardSources(coverArt, artSizes("cover", size)) : undefined} name={entry.projectName} className={wide ? "cover-photo" : ""} />
    ) : (
      <CardArt entry={entry} image={image} sizes={artSizes(image, size)} />
    );
  // What went wrong or a download's progress: the card's usual button, shown all the time.
  const busy = Boolean(job);
  const pinned = install?.updates === "pinned";
  // The app's other versions, from beside Install; or in its place, when the verified one was withdrawn too.
  const [versions, setVersions] = useState(false);
  const [getting, setGetting] = useState(false);
  const builds = os === "linux" && latest.supportedOS.includes("linux") && latest.supportedOS.includes("windows");
  const noWayOff = Boolean(pulledVerified(latest));
  // Not here yet, but can be: Get's symbol beside its name, and Get as its button.
  const gettable = canGet(entry, os);
  // Play, or Get, as the large round button in the card's corner, which the names make room for (app.css).
  const round = !busy && !pulled && Boolean(install || gettable);
  const open = () => onOpen(entry);
  const get = (e: Entry) => void now.current.get(e);
  const play = () => void now.current.play(entry.id);
  // Plain names for the sentences below to put in place.
  const name = entry.projectName;
  const updateTo = updateFor(latest, install)?.version;
  const updateLabel = versionLabel(updateTo);
  // With Newest right away the newest release is the update itself: it's what's available, and nothing is held back.
  // The same once it's the one installed, however apps update: there's none newer, so it's up to date and nothing to warn of.
  const hasNewest = Boolean(newest && install && bare(install.version) === bare(newest));
  // Not installed yet: the one Install takes.
  const getsNewest = Boolean(newest && !install && bare(earlyGet(latest)?.version ?? "") === bare(newest));
  const offeredEarly = hasNewest || getsNewest || Boolean(newest && updateTo && bare(updateTo) === bare(newest));
  const newer = offeredEarly ? undefined : newest;
  const available = offeredEarly ? newest : verified;
  const availableLabel = versionLabel(available);
  // The version installed is the one available, with none newer to mention: said once, not the number twice.
  const hasAvailable = Boolean(install && available && bare(install.version) === bare(available));
  const upToDate = hasAvailable && !newer;
  const installedLabel = install ? versionLabel(install.version) : "";
  const pulledLabel = pulled ? versionLabel(pulled.version) : "";
  const newerLabel = newer ? versionLabel(newer) : "";
  const getIt = (
    <button type="button" className="tile-play tile-get" onClick={() => get(entry)}>
      <Download size={24} />
      <span className="tile-label">{t({ message: "Install", comment: "Button: download and install the app" })}</span>
    </button>
  );
  const others = (
    <button type="button" className="tile-versions" title={t`Choose a version`} aria-label={t`Choose a version of ${name}`} onClick={() => setVersions(true)}>
      <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
  return (
    <article
      ref={card}
      className="entry-card library-tile"
      data-slug={entry.slug}
      data-letter={letter}
      data-copy={copy}
      data-installed={Boolean(install)}
      data-busy={busy || undefined}
      data-withdrawn={pulled ? "" : undefined}
      data-round={round || undefined}
      data-tick={inLibrary ? entry.id : undefined}
      data-ticked={ticked || undefined}
      onClickCapture={clickPlays}
    >
      {/* TV mode's has no ⋯ button (a mouse's), and its menu, closed, gives the focus back to the card. */}
      {tv && inLibrary && <GameMenu entry={entry} onOpen={open} target={() => card.current} bare where="card" />}
      <button type="button" className="card-open" onClick={open} aria-label={pulled ? t`${name}, ${pulledLabel} was withdrawn` : name} aria-pressed={ticking ? ticked : undefined}>
        <span className="card-cover">
          {cover}
          {hidden && <HiddenMark />}
          {ticking && <TickMark ticked={ticked} />}
        </span>
        <span className="card-body">
          {names ? (
            <>
              <TileTags entry={entry} details={details} consoleNames={consoleNames} />
              <span className="tile-name">
                <TileTitle text={large} entry={entry} details={details} image={image} />
                <Mark copy={copy} marks={marks} installed={installedMarks} gettable={gettable} />
                {pinned && marks && <PinMark />}
                {listed && marks && <ListedMark />}
              </span>
              {small && details.includes("subtitle") && (
                <span className="card-subtitle">
                  <ScrollingText text={small} />
                </span>
              )}
              <TileLines entry={entry} details={details} version={install?.version} update={update && !busy ? updateTo : undefined} />
            </>
          ) : (
            <>
              <Mark copy={copy} marks={marks} installed={installedMarks} gettable={gettable} />
              {pinned && marks && <PinMark />}
              {listed && marks && <ListedMark />}
            </>
          )}
        </span>
      </button>
      <div className="tile-overlay">
        {/* A withdrawn release: why, in place of the rest, which the app's page has. */}
        {(!tv || pulled) && (
          <div className="tile-facts">
            {pulled ? (
              <span className="tile-withdrawn">
                <strong>
                  <Trans>{pulledLabel} was withdrawn.</Trans>
                </strong>{" "}
                {pulled.reason}
              </span>
            ) : (
              <>
                <span className="card-status">
                  <CopyStatus entry={entry} inLibrary={inLibrary} />
                </span>
                {/* Said under the name already, when the cards show the version there. */}
                {install && !(names && details.includes("version")) && (
                  <span>
                    <Trans>Installed {installedLabel}</Trans>
                  </span>
                )}
                {/* On the available version with a newer one not offered yet: that line says it all, without the same number twice. */}
                {/* An update there is: said under the name already, when the cards show updates there. */}
                {available && !(hasAvailable && newer) && !(names && details.includes("update") && install && update && !busy && !upToDate) && (
                  // The version there is to have: in the update mark's blue, so it stands out from what's installed. Up to date: in green.
                  <span className={upToDate ? "tile-current" : "tile-newer"}>
                    {upToDate ? <Trans comment="On an app's card: the installed version is the newest there is">Up to date</Trans> : <Trans>Available {availableLabel}</Trans>}
                  </span>
                )}
                {newer && (
                  <span className="tile-unverified">
                    {stillWaiting(latest.lastReleaseAt) ? <Trans>{newerLabel} not offered yet: less than 48 hours old</Trans> : <Trans>{newerLabel} not offered yet</Trans>}
                  </span>
                )}
                {install?.unverified && (install.blocked || !hasNewest) && <span className="tile-unverified">{install.blocked ? t`Quiver blocked this version` : t`Installed before Quiver offered it`}</span>}
                {pinned && (
                  <span>
                    <Trans>Staying on {installedLabel}</Trans>
                  </span>
                )}
              </>
            )}
          </div>
        )}
        {!tv && (
          // Hover shows three icons in a row: App page, Open folder and the menu.
          <div className="tile-icons">
            <button type="button" className="tile-icon tile-info" title={t`App page`} onClick={open}>
              <Info size={19} />
              <span className="sr-only">
                <Trans>{name}'s page</Trans>
              </span>
            </button>
            {install && foldersOn(os) && (
              <button
                type="button"
                className="tile-icon"
                title={t`Open folder`}
                onClick={() => void native.openFolder(entry.id).catch((e) => now.current.setNotice(String(e), { stays: true }))}
              >
                <FolderOpen size={19} />
                <span className="sr-only">
                  <Trans>Open folder</Trans>
                </span>
              </button>
            )}
            {inLibrary && <CardMenu entry={entry} onOpen={open} />}
          </div>
        )}
        <div className="tile-main">
          {busy ? (
            action(entry)
          ) : onAdd ? (
            <button type="button" className="tile-play tile-get tile-add" onClick={() => onAdd(entry)}>
              <Plus size={24} />
              <span className="tile-label">
                <Trans comment="Button that adds an app installed here to the library">Add</Trans>
              </span>
            </button>
          ) : pulled ? (
            <div className="tile-withdrawn-actions">
              {/* A withdrawn release outranks a pin: the way off it is right here. */}
              {noWayOff ? (
                <button type="button" className="tile-fix" onClick={() => setVersions(true)}>
                  <History size={15} aria-hidden="true" />
                  <span>
                    <Trans>Choose a version</Trans>
                  </span>
                </button>
              ) : (
                verified && (
                  <span className="tile-split">
                    <button
                      type="button"
                      className="tile-fix"
                      title={wayOffLabel(install!, latest.verified!)}
                      onClick={() => (pinned && now.current.setUpdates(entry.id, undefined), get(latest))}
                    >
                      <Download size={15} aria-hidden="true" />
                      <span>{wayOffLabel(install!, latest.verified!)}</span>
                    </button>
                    {others}
                  </span>
                )
              )}
              <button type="button" className="tile-anyway" onClick={play}>
                <Trans>Play anyway</Trans>
              </button>
            </div>
          ) : install ? (
            <>
              <button type="button" className="tile-play" onClick={play}>
                <Play size={26} fill="currentColor" />
                <span className="tile-label">
                  <Trans comment="Button: start the app">Play</Trans>
                </span>
              </button>
              {update && (
                <button type="button" className="tile-update" title={t`Update to ${updateLabel}`} onClick={() => get(latest)}>
                  {/* To which version; on a narrow card, the word alone (app.css). */}
                  <span className="tile-label tile-label-long">
                    <Trans>Update to {updateLabel}</Trans>
                  </span>
                  <span className="tile-label tile-label-short">
                    <Trans context="button" comment="Button on a library card: update the app to the newest version Quiver offers">
                      Update
                    </Trans>
                  </span>
                </button>
              )}
            </>
          ) : gettable && noWayOff ? (
            <button type="button" className="tile-play tile-get" title={t`Its newest available version was withdrawn: choose a version`} onClick={() => setVersions(true)}>
              <History size={24} />
              <span className="tile-label">{t`Choose a version`}</span>
            </button>
          ) : (
            gettable &&
            // A phone has one build to get, and an app's versions are in its menu: Get alone.
            (os === "android" ? (
              getIt
            ) : (
              // Get, and joined to it an arrow for the version, and on Linux the build, to get in place of Get's own choice.
              <span className="tile-get-split">
                {getIt}
                <button
                  type="button"
                  className="tile-versions tile-get-more"
                  title={builds ? t`Choose a version or platform` : t`Choose a version`}
                  aria-label={builds ? t`Choose a version or platform of ${name}` : t`Choose a version of ${name}`}
                  onClick={() => setGetting(true)}
                >
                  <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" />
                </button>
              </span>
            ))
          )}
        </div>
      </div>
      {versions && <VersionsDialog entry={latest} onClose={() => setVersions(false)} />}
      {getting && <VersionsDialog entry={latest} getting onClose={() => setGetting(false)} />}
    </article>
  );
});

/**
 * A game's ports, from its card: each one's picture, names and state, the way to its page, and its button. A download
 * started here, or a port played, closes it and puts the focus back on the card, which shows the download from then on;
 * Cancel, Try again and Dismiss keep it open. A port's button that changes under the focus (a download done, Play in its
 * place) leaves it on that port's line, not on nothing.
 */
function PortList({
  title,
  ports,
  consoleNames,
  inLibrary,
  action,
  onOpen,
  close,
  card,
}: {
  title: string;
  ports: Entry[];
  consoleNames: Record<string, string>;
  inLibrary: (id: string) => boolean;
  action: (entry: Entry) => ReactNode;
  onOpen: (entry: Entry) => void;
  close: () => void;
  /** The card's own button, for the focus. */
  card: () => HTMLElement | null | undefined;
}) {
  const { jobs, installs } = useLauncher();
  const list = useRef<HTMLDivElement>(null);
  // The ports with a download (or one that failed) as it opened, and when each was played.
  const was = useRef({ jobs: new Set(ports.flatMap((p) => (jobs[p.id] ? [p.id] : []))), played: Object.fromEntries(ports.map((p) => [p.id, installs[p.id]?.lastPlayed ?? 0])) });
  // The port whose line had the focus last.
  const line = useRef<string>(undefined);
  // As the download shows, before anything after it (Which download?, which gives the focus back to what had it then).
  useLayoutEffect(() => {
    const started = ports.some((p) => jobs[p.id] && !was.current.jobs.has(p.id));
    const played = ports.some((p) => (installs[p.id]?.lastPlayed ?? 0) > was.current.played[p.id]);
    if (started || played) {
      close();
      card()?.focus({ preventScroll: true });
      return;
    }
    // A download stopped or dismissed here: another started after it closes the list too.
    for (const id of was.current.jobs) if (!jobs[id]) was.current.jobs.delete(id);
    const now = document.activeElement;
    if (!line.current || (now && now !== document.body)) return;
    const row = list.current?.querySelector(`.port-row[data-slug="${CSS.escape(line.current)}"]`);
    (row?.querySelector<HTMLElement>(".port-action :is(button, a[href]):not(:disabled)") ?? row?.querySelector<HTMLElement>(".port-open"))?.focus({ preventScroll: true });
  });
  const apps = ports.length;
  return (
    <div className="port-list" ref={list} onFocus={(e) => list.current?.contains(e.target) && (line.current = e.target.closest(".port-row")?.getAttribute("data-slug") ?? undefined)}>
      <div className="port-head">
        <strong>{title}</strong>
        <span className="muted">{plural(apps, { one: "# way to play", other: "# ways to play" })}</span>
      </div>
      {ports.map((port) => {
        // How it plays the game, and who made it.
        const about = [port.basedOn && gameVersionLabel(port.basedOn, consoleNames), port.developer?.name].filter(Boolean).join(" · ");
        return (
          <div key={port.id} className="port-row" data-slug={port.slug}>
            <button type="button" className="port-open" onClick={() => (close(), onOpen(port))}>
              <CardArt entry={port} image="icon" sizes="48px" />
              <span className="port-names">
                <strong>{port.projectName}</strong>
                {about && <small>{about}</small>}
                <small className="card-status">
                  <CopyStatus entry={port} inLibrary={inLibrary(port.id)} />
                </small>
              </span>
            </button>
            <div className="port-action">{action(port)}</div>
          </div>
        );
      })}
    </div>
  );
}

/** A game's ways to play, to choose the one its card's Play starts: each with its icon, name and what this computer has of it. */
function PortChoice({ game, ports, chosen, onPick, onOpen, close }: { game: { slug: string; title: string }; ports: Entry[]; chosen?: Entry; onPick: (port: Entry) => void; onOpen: (port: Entry) => void; close: () => void }) {
  const { installs, jobs, catalog } = useLauncher();
  // The game's ways to play on Discover that aren't here: one line under these opens the game's page, with them all.
  const known = useGameApps(game.slug);
  const more = known ? known.entries.filter((e) => !ports.some((p) => p.id === e.id)).length : 0;
  return (
    <>
      <div className="port-choice-head">{plural(ports.length, { one: "# Port installed:", other: "# Ports installed:" })}</div>
      {ports.map((port) => {
        const on = port.id === chosen?.id;
        const have = copyFor(catalog[port.id] ?? port, installs[port.id], jobs[port.id]);
        return (
          <div key={port.id} className="port-choice-row">
            <button type="button" role="menuitemradio" aria-checked={on} className="port-choice" title={t({ message: "The selected game will take over the card's buttons", comment: "Tooltip on a game in a library card's list of its installed ports" })} onClick={() => onPick(port)}>
              <span className="port-choice-on">{on && <Check size={15} aria-hidden="true" />}</span>
              <CardArt entry={port} image="icon" sizes="32px" />
              <span className="port-choice-names">
                <strong>{port.projectName}</strong>
                <small className="muted">{have === "missing" ? t`Not installed` : t`Installed`}</small>
              </span>
            </button>
            <button type="button" className="tile-icon port-choice-info" title={t`App page`} onClick={() => onOpen(port)}>
              <Info size={17} />
            </button>
            <CardMenu entry={port} onOpen={() => onOpen(port)} />
          </div>
        );
      })}
      {more > 0 && (
        <>
          <hr className="ways-divider" />
          <div className="port-row ways-more">
            <button type="button" className="port-open" onClick={() => (close(), openGamePage(game))}>
              <Layers size={16} aria-hidden="true" />
              <span className="port-names">
                <strong>{plural(more, { one: "# more way to play", other: "# more ways to play" })}</strong>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </>
  );
}

type GameTileProps = Omit<TileProps, "entry" | "nameOrder" | "inLibrary"> & {
  stack: Stack;
  /** The big name: the app's, that of the port chosen (the game's while none is), or the game's. */
  nameOrder?: NameOrder;
  /** Whether a port is in the player's library, not only on a playlist: what its line in the list says. */
  inLibrary: (id: string) => boolean;
};

/** Which of the game's marks outranks the others: a download or a failure, then a withdrawn release, an update, one installed. */
const COPY_RANK: Copy[] = ["failed", "busy", "withdrawn", "update", "ready", "missing"];

/**
 * A game's card. It's drawn again only as one of its ports, or what this computer has of one, changes; a download's
 * progress and the list's lines follow the launcher by themselves (App.tsx's Action, CopyStatus).
 */
export function GameTile(props: GameTileProps) {
  const { config, installs, jobs, catalog, consoleNames, settings } = useLauncher();
  const { ports } = props.stack;
  const copies = ports.map((p) => copyFor(catalog[p.id] ?? p, installs[p.id], jobs[p.id]));
  const copy = COPY_RANK.find((c) => copies.includes(c)) ?? "missing";
  const gettable = ports.some((p) => canGet(p, config.os));
  // The port Play starts: the first installed, the one played last before any other (group.ts).
  const ready = ports.find((p, i) => installs[p.id] && copies[i] !== "withdrawn");
  // The port whose download, or failure, the card shows, as an app's own card does.
  const busy = ports.find((_, i) => copies[i] === "busy" || copies[i] === "failed");
  const state = ports.map((p, i) => `${p.id} ${copies[i]} ${installs[p.id]?.lastPlayed ?? ""} ${installs[p.id]?.version ?? ""} ${props.inLibrary(p.id)}`).join("|");
  // The version installed, under the name: of its one port.
  const version = ports.length === 1 ? installs[ports[0].id]?.version : undefined;
  const one = ports.length === 1 ? ports[0] : undefined;
  const update = one && installs[one.id] && !jobs[one.id] && hasUpdate(catalog[one.id] ?? one, installs[one.id]) ? updateFor(catalog[one.id] ?? one, installs[one.id])?.version : undefined;
  const installed = ports.some((p) => Boolean(installs[p.id]));
  // Selecting many at once (library-ticking.tsx): the card stands for its ports in the library.
  const mine = ports.filter((p) => props.inLibrary(p.id)).map((p) => p.id);
  const { ticking, ticked } = useTicked(mine);
  const hidden = mine.length > 0 && mine.every((id) => settings.hidden?.includes(id));
  // Of several ports, the one the player chose for its Play, else the one installed and played last (as before there
  // was a choice); with neither, its button is Choose….
  const chosen = ports.length > 1 ? (ports.find((p) => p.id === settings.gamePorts?.[props.stack.game.id]) ?? ready) : undefined;
  const chosenReady = Boolean(chosen && installs[chosen.id] && copies[ports.indexOf(chosen)] !== "withdrawn");
  return <Game {...props} chosen={chosen} chosenReady={chosenReady} tick={mine.join(" ")} ticking={ticking && mine.length > 0} ticked={ticked} hidden={hidden} copy={copy} gettable={gettable} ready={ready} busy={busy} installed={installed} version={version} update={update} state={state} consoleNames={consoleNames} />;
}

const Game = memo(
  function Game({
    stack: { game, ports },
    nameOrder,
    image,
    size,
    names,
    marks,
    installedMarks,
    details = NAME_ONLY,
    inLibrary,
    action,
    onOpen,
    letter,
    tv = false,
    copy,
    gettable,
    ready,
    busy,
    installed,
    version,
    update,
    consoleNames,
    tick,
    ticking,
    ticked,
    hidden,
    chosen,
    chosenReady,
  }: GameTileProps & { chosen?: Entry; chosenReady: boolean; tick: string; ticking: boolean; ticked: boolean; hidden: boolean; copy: Copy; gettable: boolean; ready?: Entry; busy?: Entry; installed: boolean; version?: string; update?: string; state: string; consoleNames: Record<string, string> }) {
    const now = useLauncherNow();
    // Read as the launcher is when it is pressed (the card is kept while its own ports don't change).
    const choose = (port: Entry) => {
      const { settings, setSettings } = now.current;
      setSettings({ ...settings, gamePorts: { ...settings.gamePorts, [game.id]: port.id } });
    };
    const article = useRef<HTMLElement>(null);
    const first = ports[0];
    const coverArt = coverOf(first);
    const wide = Boolean(first.libraryArt?.header || first.libraryArt?.capsule);
    const cover =
      image === "cover" ? (
        <Artwork src={coverArt} sources={coverArt ? cardSources(coverArt, artSizes("cover", size)) : undefined} name={game.title} className={wide ? "cover-photo" : ""} />
      ) : (
        <CardArt entry={first} image={image} sizes={artSizes(image, size)} />
      );
    const apps = ports.length;
    // The port its details are of: its only one (a game's ports differ in theirs).
    const one = apps === 1 ? first : undefined;
    // Under the game's name, its one port's, or how many it has.
    const small = apps === 1 ? first.projectName : plural(apps, { one: "# way to play", other: "# ways to play" });
    const title = game.title;
    const name = ready?.projectName ?? "";
    // The app its menu is for: the one Play starts, else the first; named over the menu where there are others.
    const mine = ready ?? first;
    const menu = inLibrary(mine.id);
    const heading = apps > 1 ? mine.projectName : undefined;
    const openMine = () => onOpen(mine);
    const cardButton = () => article.current?.querySelector<HTMLElement>(".card-open");
    // App page (the grid's usual click): a mouse's click on a card of several ports opens the chosen one's page, not
    // their list (which the stack button, keys, a controller and a finger still open). Play / Install and Nothing as clickPlays has them.
    const clickGame = (e: ReactMouseEvent<HTMLElement>) => {
      clickPlays(e);
      if (e.isPropagationStopped() || apps < 2 || !byMouse(e) || e.button !== 0 || !(e.target instanceof Element) || !e.target.closest(".card-open")) return;
      if (e.currentTarget.closest("[data-ticking], .tv-mode, .click-play, .click-none")) return;
      e.preventDefault();
      e.stopPropagation();
      onOpen(chosen ?? mine);
    };
    return (
      <article ref={article} className="entry-card library-tile game-tile" data-game={game.slug} data-letter={letter} data-copy={copy} data-installed={installed} data-busy={busy ? "" : undefined} data-round={(!busy && (apps > 1 || Boolean(ready))) || undefined} data-tick={tick || undefined} data-ticked={ticked || undefined} onClickCapture={clickGame}>
        {/* TV mode's has no ⋯ button (a mouse's), and its menu, closed, gives the focus back to the card. */}
        {tv && menu && <GameMenu entry={mine} onOpen={openMine} target={() => article.current} bare where="card" heading={heading} pad={false} />}
        <Popover
          label={title}
          panelLabel={t`Ways to play ${title}`}
          role="group"
          className="card-open"
          panel="port-panel"
          icon={
            <>
              <span className="card-cover">
                {cover}
                {hidden && <HiddenMark />}
                {ticking && <TickMark ticked={ticked} />}
              </span>
              <span className="card-body">
                {names ? (
                  <>
                    <TileTags entry={one} ports={ports} details={details} consoleNames={consoleNames} />
                    <span className="tile-name">
                      <TileTitle text={nameOrder === "app" && chosen ? chosen.projectName : title} entry={one ?? chosen ?? first} details={details} image={image} />
                      <Mark copy={copy} marks={marks} installed={installedMarks} gettable={gettable} />
                    </span>
                    {details.includes("subtitle") && (
                      <span className="card-subtitle">
                        <ScrollingText text={small} />
                      </span>
                    )}
                    <TileLines entry={one} details={details} version={version} update={update} />
                  </>
                ) : (
                  <Mark copy={copy} marks={marks} installed={installedMarks} gettable={gettable} />
                )}
              </span>
            </>
          }
        >
          {(close) => (
            // A port's versions open over the list, which stays open under them.
            <OverMenu.Provider value={true}>
              <PortList title={title} ports={ports} consoleNames={consoleNames} inLibrary={inLibrary} action={action} onOpen={onOpen} close={close} card={cardButton} />
            </OverMenu.Provider>
          )}
        </Popover>
        <div className={`tile-overlay${!busy && apps > 1 && chosen ? " has-ports" : ""}`}>
          {!tv && menu && (
            <div className="tile-icons">
              <button type="button" className="tile-icon tile-info" title={t`App page`} onClick={openMine}>
                <Info size={19} />
                <span className="sr-only">
                  <Trans>{mine.projectName}'s page</Trans>
                </span>
              </button>
              <CardMenu entry={mine} onOpen={openMine} heading={heading} pad={false} />
            </div>
          )}
          {/* Its ports: a small button at the top left, the stack and how many, to choose one; shown hovered or not (app.css). */}
          {!busy && apps > 1 && (
            <Popover label={t`Choose another way to play ${title}`} icon={
                <>
                  <Layers size={15} aria-hidden="true" />
                  <span>{apps}</span>
                </>
              } role="menu" className="tile-ports" panel="port-choice-panel" align="center" >
              {(close) => <PortChoice game={game} ports={ports} chosen={chosen} onPick={(port) => (close(), choose(port))} onOpen={(port) => (close(), onOpen(port))} close={close} />}
            </Popover>
          )}
          {!tv && ready && (
            <div className="tile-facts">
              <span className="card-status">
                <CopyStatus entry={ready} inLibrary={inLibrary(ready.id)} />
              </span>
              {apps > 1 && <span>{name}</span>}
            </div>
          )}
          <div className="tile-main">
            {busy ? (
              action(busy)
            ) : apps > 1 ? (
              // Several ports: Choose… until one is chosen; then its Play (or Install), the stack button over it choosing again.
              chosen ? (
                // Its Play (or Install), as any card's; the ports button at the top left chooses another.
                chosenReady ? (
                  <button type="button" className="tile-play" title={t`Play ${chosen.projectName}`} onClick={() => void now.current.play(chosen.id)}>
                    <Play size={26} fill="currentColor" />
                    <span className="tile-label">
                      <Trans comment="Button: start the app">Play</Trans>
                    </span>
                  </button>
                ) : (
                  action(chosen)
                )
              ) : (
                <Popover
                  label={t({ message: "Choose…", comment: "Button on a game's card with several ways to play: pick the one its Play starts" })}
                  icon={
                    <>
                      <Layers size={26} aria-hidden="true" />
                      <span className="tile-label">{t({ message: "Choose…", comment: "Button on a game's card with several ways to play: pick the one its Play starts" })}</span>
                    </>
                  }
                  role="menu"
                  className="tile-play tile-choose"
                  panel="port-choice-panel" align="center"
                >
                  {(close) => <PortChoice game={game} ports={ports} onPick={(port) => (close(), choose(port))} onOpen={(port) => (close(), onOpen(port))} close={close} />}
                </Popover>
              )
            ) : (
              ready && (
                // Which port it starts, where there's more than one: its words, a controller's hint (spatial.ts) too.
                <button type="button" className="tile-play" title={apps > 1 ? t`Play ${name}` : undefined} onClick={() => void now.current.play(ready.id)}>
                  <Play size={26} fill="currentColor" />
                  <span className="tile-label">{apps > 1 ? t`Play ${name}` : <Trans comment="Button: start the app">Play</Trans>}</span>
                </button>
              )
            )}
          </div>
        </div>
      </article>
    );
  },
  // Its ports by themselves, not the list made of them again each time, and what this computer has of each (`state`).
  (a, b) =>
    a.state === b.state &&
    a.copy === b.copy &&
    a.gettable === b.gettable &&
    a.ready === b.ready &&
    a.busy === b.busy &&
    a.installed === b.installed &&
    a.version === b.version &&
    a.update === b.update &&
    a.tick === b.tick &&
    a.ticking === b.ticking &&
    a.ticked === b.ticked &&
    a.hidden === b.hidden &&
    a.chosen === b.chosen &&
    a.chosenReady === b.chosenReady &&
    a.nameOrder === b.nameOrder &&
    a.stack.game.id === b.stack.game.id &&
    a.stack.game.title === b.stack.game.title &&
    a.stack.ports.length === b.stack.ports.length &&
    a.stack.ports.every((p, i) => p === b.stack.ports[i]) &&
    a.image === b.image &&
    a.size === b.size &&
    a.names === b.names &&
    a.marks === b.marks &&
    a.installedMarks === b.installedMarks &&
    a.details === b.details &&
    a.letter === b.letter &&
    a.tv === b.tv &&
    a.consoleNames === b.consoleNames &&
    a.action === b.action &&
    a.onOpen === b.onOpen,
);
