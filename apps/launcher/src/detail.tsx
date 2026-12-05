/**
 * The parts of an app's page beyond Get and Play: its repository, README and
 * releases, the project's details, shortcuts, picking another version, and
 * the player's tags.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, BadgeCheck, Ban, Check, ChevronDown, ChevronRight, CircleCheck, CircleX, Download, ExternalLink, GitBranch, Github, Gitlab, History, Monitor, Package, Pin, ShieldAlert, ShieldCheck, ShieldX, ThumbsUp, TriangleAlert, X } from "lucide-react";
import { FaSteam } from "react-icons/fa6";
import { msg, plural, t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { MessageDescriptor } from "@lingui/core";
import { ApiError, providerFor, type AiUse, type Asset, type Checking, type Client, type DeveloperProfile, type Detail, type Entry, type HistoryRelease, type Os, type Page, type Readme as ReadmeText, type Release, type ReleaseScan, type RepositoryRef, type Withdrawn } from "@quiverlauncher/api";
import { EasySetupChip, OS_NAMES, ReleaseBadge, alertTitles, badgeState, hasEasySetup, fullDate, platformList, relativeTime, tagLabel } from "@quiverlauncher/ui";
import { hiddenOnApp, hideOnApp, hideableTags } from "./catalog-tags";
import { Markdown, readmeImages } from "@quiverlauncher/ui/markdown";
import { cacheOf, keepsReadme } from "./cache";
import { FIRST_RELEASES, answer, appKey, keptAnswer, prefetchApp } from "./app-memory";
import { i18n } from "@quiverlauncher/i18n";
import { earlyHereFor, onlyPrereleases, pulledVerified, useLauncher, type Install, type Settings } from "./store";
import { launchCopies } from "./own-copy";
import { bare, changesUpTo, saidOf, scanAsks, unverifiedFile, unverifiedIn, versionLabel, versionList, withdrawnAsBlocked, type Said, type Version } from "./versions";
import { native, type ShortcutRequest } from "./native";
import { hasBuildFor, otherSystems, releaseFor, runsHere } from "./assets";
import { fromKey, isCustom, isLocal } from "./custom";
import { Dialog, PlaylistChoices } from "./library";
import { haloMoved } from "./spatial";

export type Source = RepositoryRef & { url: string };

/** What a source's host is called on screen. */
export const providerName = (provider: string, host?: string) =>
  provider === "github" ? "GitHub" : provider === "gitlab" ? "GitLab" : provider === "gitea" ? "Gitea / Forgejo" : provider === "bitbucket" ? "Bitbucket" : host ?? provider;

const sourceOf = (provider: string, repository?: string, host?: string): Source | null => {
  // A Gitea or Forgejo repository can be on any host: without one, there's nothing to link to.
  if (!repository || (provider === "gitea" && !host)) return null;
  const ref: RepositoryRef = { provider, ...(host ? { host } : {}), repository };
  const found = providerFor(ref);
  return found ? { ...ref, url: found.webUrl(ref) } : null;
};

/**
 * The app's page on the site, and where its code lives. Each is undefined
 * while loading, null when there's none (apps the player added have no page).
 */
export function useAppDetail(entry: Entry): { source: Source | null | undefined; detail: Detail | null | undefined } {
  const { client, library } = useLauncher();
  const custom = library.find((i) => i.id === entry.id)?.custom;
  const own = isCustom(entry.id) || isLocal(entry.id);
  // One asked ahead (app-memory.ts) draws the page whole at once.
  const [detail, setDetail] = useState<Detail | null | undefined>(() => (own ? null : keptAnswer<Detail>(appKey.detail(entry.slug))));
  useEffect(() => {
    if (own) return;
    let live = true;
    // The README with it, not after it.
    prefetchApp(client, entry.slug);
    answer(appKey.detail(entry.slug), () => client.app(entry.slug)).then(
      (d) => live && setDetail(d),
      () => live && setDetail(null),
    );
    return () => void (live = false);
  }, [client, entry.slug, own]);
  const source = custom
    ? sourceOf(custom.provider, custom.repository, custom.host)
    : isCustom(entry.id)
      ? (() => {
          const app = fromKey(entry.id);
          return sourceOf(app.provider, app.repository, app.host);
        })()
      : detail === undefined
        ? undefined
        : detail && sourceOf(detail.project.provider, detail.project.repository, detail.project.host);
  return { source, detail };
}

/** The catalog's apps for one the player added from its repository, once the catalog lists it. */
export function useListed(entry: Entry): Entry[] {
  const { listedAs, moved } = useLauncher();
  const custom = isCustom(entry.id);
  // Asked again once its repository turns out to have a new name, which the catalog may list it under.
  const now = moved[entry.id];
  const [listed, setListed] = useState<Entry[]>([]);
  useEffect(() => {
    setListed([]);
    if (!custom) return;
    let live = true;
    listedAs(entry.id).then(
      (e) => live && setListed(e),
      () => {},
    );
    return () => void (live = false);
  }, [entry.id, custom, now]); // eslint-disable-line react-hooks/exhaustive-deps
  return listed;
}

/** A release its developer marked as a pre-release, with what that means on hover. */
export function PrereleaseTag() {
  return (
    <span
      className="prerelease-tag"
      title={t`An early or experimental build the developer marked as a pre-release. It may change how things work or leave out some systems.`}
    >
      <Trans comment="A release its developer marked as a pre-release: an early or experimental build">Pre-release</Trans>
    </span>
  );
}

/**
 * The releases the site approved, newest first: 5, then 10 more at a time. Asked for once `on`: only the feedback
 * form lists them, and the site keeps no copy of this answer, so asked with every page it was the site's biggest read.
 */
export function useReleases(entry: Entry, on: boolean) {
  const { client } = useLauncher();
  const first = () => keptAnswer<Page<Release>>(appKey.releases(entry.slug));
  const [items, setItems] = useState<Release[] | undefined>(() => first()?.items);
  const [next, setNext] = useState<string | null>(() => {
    const page = first();
    return page && !page.isDone ? page.nextCursor : null;
  });
  const [loading, setLoading] = useState(false);
  function load(cursor: string | null, count: number) {
    setLoading(true);
    // The first few as app-memory.ts keeps them, maybe asked ahead; more as asked.
    const asked = cursor ? client.releases(entry.slug, count, cursor) : answer(appKey.releases(entry.slug), () => client.releases(entry.slug, count, null));
    asked.then(
      (page) => {
        setItems((list) => (cursor ? [...(list ?? []), ...page.items] : page.items));
        setNext(page.isDone ? null : page.nextCursor);
        setLoading(false);
      },
      () => (setItems((list) => list ?? []), setLoading(false)),
    );
  }
  useEffect(() => {
    if (on) return load(null, FIRST_RELEASES);
    // Not wanted yet: none of another app's, should the page have gone on to this one.
    const page = first();
    setItems(page?.items);
    setNext(page && !page.isDone ? page.nextCursor : null);
  }, [client, entry.slug, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return { items, more: Boolean(next), loading, loadMore: () => load(next, 10) };
}
export type Releases = ReturnType<typeof useReleases>;

/** A verified release as the full list has it, for a site that doesn't list every release yet. */
const asHistory = (r: Release): HistoryRelease => ({
  releaseId: r.id,
  version: r.version,
  releasedAt: r.releasedAt,
  notes: r.notes ?? "",
  prerelease: r.prerelease,
  state: "verified",
  reasons: [],
  assets: r.assets,
  ...(r.installationOverride ? { installationOverride: r.installationOverride } : {}),
});

/** Releases the Releases tab shows at first, and how many more each time. */
const HISTORY_SHOWN = 10;
/**
 * Asked a hundred at a time: the site keeps that one address for every
 * launcher and clears it when the history changes, so it rarely reaches
 * the site's database. Any other size is worked out again each time.
 */
const HISTORY_PAGE = 100;

/** A page of the app's history; of its verified releases from a site that doesn't list them all yet. */
const historyPage = (client: Client, slug: string, cursor?: string | null) =>
  client.releaseHistory(slug, HISTORY_PAGE, cursor).catch((e: unknown) => {
    if (!(e instanceof ApiError && e.status === 404)) throw e;
    return client.releases(slug, HISTORY_PAGE, cursor).then((page) => ({ ...page, items: page.items.map(asHistory) }));
  });

/** The first page of every release, kept with the app's page (app-memory.ts). */
const historyFirst = (client: Client, slug: string) => answer(appKey.history(slug), () => historyPage(client, slug, null));

/**
 * An app's releases asked ahead with its page, as the pointer or the focus rests on its card (App.tsx): the page opens
 * with its Releases tab's count, and the tab whole. The address every launcher asks, which the site's cache keeps.
 */
export function prefetchHistory(client: Client, slug: string) {
  historyFirst(client, slug).catch(() => {});
}

/**
 * Every release of the app's repository, newest first, verified or not, as
 * the website's Releases tab lists them: 10, then 10 more at a time. A site
 * that doesn't list them all yet gives its verified ones. Asked for once
 * `on`; one asked ahead (prefetchHistory) shows at once, `on` or not.
 */
export function useReleaseHistory(entry: Entry, on: boolean) {
  const { client } = useLauncher();
  const [kept] = useState(() => keptAnswer<Page<HistoryRelease>>(appKey.history(entry.slug)));
  const [all, setAll] = useState<HistoryRelease[] | undefined>(kept?.items);
  const [shown, setShown] = useState(HISTORY_SHOWN);
  const [next, setNext] = useState<string | null>(kept && !kept.isDone ? kept.nextCursor : null);
  const [loading, setLoading] = useState(false);
  function load(cursor: string | null) {
    setLoading(true);
    (cursor ? historyPage(client, entry.slug, cursor) : historyFirst(client, entry.slug)).then(
      (page) => {
        setAll((list) => (cursor ? [...(list ?? []), ...page.items] : page.items));
        setNext(page.isDone ? null : page.nextCursor);
        setLoading(false);
      },
      () => (setAll((list) => list ?? []), setLoading(false)),
    );
  }
  useEffect(() => {
    setShown(HISTORY_SHOWN);
    if (on) load(null);
  }, [client, entry.slug, on]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = all?.slice(0, shown);
  return {
    items,
    more: (all?.length ?? 0) > shown || Boolean(next),
    loading,
    loadMore: () => {
      setShown((n) => n + HISTORY_SHOWN);
      if (all && shown + HISTORY_SHOWN > all.length && next) load(next);
    },
  };
}
export type ReleaseHistory = ReturnType<typeof useReleaseHistory>;

/** A project's repository: its host's mark (named for a screen reader), then its path, onto another line only after a slash. */
export function RepositoryLink({ source }: { source: Source }) {
  const host = providerName(source.provider, source.host);
  const Mark = source.provider === "github" ? Github : source.provider === "gitlab" ? Gitlab : GitBranch;
  const parts = source.repository.split("/");
  return (
    <a className="repo-link" href={source.url} title={`${host}: ${source.repository}`} aria-label={`${host}: ${source.repository}`}>
      <Mark size={14} aria-hidden="true" />
      {/* Each part whole (a name's hyphens aren't where it breaks), its slash at the end of the line before. */}
      <span>
        {parts.map((part, i) => (
          <span key={i} className="repo-part">
            {part}
            {i < parts.length - 1 && "/"}
          </span>
        ))}
      </span>
    </a>
  );
}

/**
 * Long text cut to its start, `height` pixels of it fading out, with Read more to show the rest and Show less to fold it
 * again: what's under a README, or a release's long notes, stays in reach. Text that nearly fits shows whole.
 */
function Clipped({ height, opened = false, children }: { height: number; opened?: boolean; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(opened);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    // Its whole height, as pictures in it load too.
    const measure = () => setLong(el.scrollHeight > height + 80);
    measure();
    if (typeof ResizeObserver === "undefined" || !el.firstElementChild) return;
    const sized = new ResizeObserver(measure);
    sized.observe(el.firstElementChild);
    return () => sized.disconnect();
  }, [height]);
  // Where the fold was, once it's open: the focus waits there for the d-pad (or the keys) to read on from.
  const fold = useRef<HTMLSpanElement>(null);
  const folded = long && !open;
  return (
    <>
      <div
        ref={body}
        className={folded ? "clipped" : "clip-open"}
        style={folded ? { maxHeight: height } : undefined}
        // Tab to a link under the fold: it opens, so what has the focus shows.
        onFocus={(e) => folded && e.target.getBoundingClientRect().bottom > e.currentTarget.getBoundingClientRect().bottom && setOpen(true)}
      >
        {children}
        {long && open && <span ref={fold} className="clip-fold" tabIndex={-1} style={{ top: height }} />}
      </div>
      {long && (
        <button
          type="button"
          className="clip-toggle"
          aria-expanded={open}
          onClick={(e) => {
            const button = e.currentTarget;
            // A controller's A or the keys (not a click, detail 0): the focus to the fold, as the button goes to the end.
            const keyed = e.detail === 0;
            setOpen(!open);
            requestAnimationFrame(() =>
              // Folding it back, from far down a long text: back to where it now ends.
              open ? button.scrollIntoView({ block: "nearest" }) : keyed && fold.current?.focus({ preventScroll: true }),
            );
          }}
        >
          {open ? <Trans>Show less</Trans> : <Trans>Read more</Trans>}
        </button>
      )}
    </>
  );
}

/** Over a README the download cache kept, shown as quiverlauncher.com can't be reached: that it's a saved copy, and from when. */
function KeptReadmeNote({ at }: { at: number }) {
  const when = new Date(at).toLocaleDateString(i18n.locale, { year: "numeric", month: "short", day: "numeric" });
  return (
    <p className="readme-kept" role="note">
      <Trans>quiverlauncher.com can't be reached, so this is the copy saved in your download cache on {when}.</Trans>
    </p>
  );
}

/** The window's height, kept current as it's resized. */
function useWindowHeight() {
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const resized = () => setHeight(window.innerHeight);
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, []);
  return height;
}

/**
 * The project's README: the site's copy, else straight from its host. Asked for (`asked`), it's shown whole, scrolled to, with the focus to read on
 * from. `onArrived` hears once it came, or that there's none: what's under it waits for that, so it isn't pushed down. `tall`, with the
 * app's facts and More like this beside it rather than under it: more of it shows before Read more, most of the window's height.
 */
export function Readme({ entry, source, asked, tall, onArrived }: { entry: Entry; source: Source | null | undefined; asked?: boolean; tall?: boolean; onArrived?: () => void }) {
  const windowHeight = useWindowHeight();
  const { client, providers, settings, config, installs } = useLauncher();
  // A kept copy, while quiverlauncher.com can't be reached: its pictures, and when it was kept. The site's copy, when
  // one asked ahead came (app-memory.ts), is drawn with the page.
  const [readme, setReadme] = useState<(ReadmeText & { images?: Record<string, string>; keptAt?: number }) | null | undefined>(() =>
    isCustom(entry.id) || isLocal(entry.id) ? undefined : (keptAnswer<ReadmeText | null>(appKey.readme(entry.slug)) ?? undefined),
  );
  const start = useRef<HTMLSpanElement>(null);
  const arrived = readme !== undefined;
  useEffect(() => {
    if (!asked || !arrived) return;
    start.current?.parentElement?.scrollIntoView({ block: "start" });
    start.current?.focus({ preventScroll: true });
  }, [asked, arrived]);
  useEffect(() => {
    if (arrived) onArrived?.();
  }, [arrived]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = asked && <span ref={start} className="clip-fold" tabIndex={-1} />;
  useEffect(() => {
    if (source === undefined || isLocal(entry.id)) return;
    let live = true;
    const upstream = () => (source ? providers.readme(source) : Promise.resolve(null)).catch(() => null);
    const cache = cacheOf(settings.cache, config.cacheDir ?? "");
    void (async () => {
      // The site's copy, else straight from its host, as ever: always the newest there is, when either answers.
      const site = isCustom(entry.id) ? undefined : await answer(appKey.readme(entry.slug), () => client.readme(entry.slug)).then((r) => ({ r, reached: true }), () => ({ r: null, reached: false }));
      const online = site?.r ?? (await upstream());
      if (online) {
        if (live) setReadme(online);
        // Kept for the download cache's apps, in place of the copy before when it changed.
        if (!isCustom(entry.id) && keepsReadme(cache, entry.id, Boolean(installs[entry.id])))
          void native.cacheReadmeSave(cache.dir, entry.id, entry.slug, online, readmeImages(online.markdown, online)).catch(() => {});
        return;
      }
      // Only when the site couldn't be reached at all (not when it has none): the copy the cache keeps.
      const kept = site && !site.reached && cache.on ? await native.cacheReadmeRead(cache.dir, entry.id, entry.slug).catch(() => null) : null;
      if (live) setReadme(kept);
    })();
    return () => void (live = false);
  }, [client, providers, entry.id, entry.slug, source]); // eslint-disable-line react-hooks/exhaustive-deps
  // No README: what the catalog says about it, as on the website.
  if (readme === null && entry.description.trim() && !isLocal(entry.id))
    return (
      <section className="readme">
        {top}
        <h2>
          <Trans>About this app</Trans>
        </h2>
        <p className="detail-description">{entry.description}</p>
      </section>
    );
  if (!readme) return null;
  const host = source && providerName(source.provider, source.host);
  return (
    <section className="readme">
      {top}
      <div className="readme-top">
        <h2>README</h2>
        {/* The whole README, store badges included, as its host shows it. */}
        {source && (
          <a className="readme-full" href={source.url}>
            <Trans>View full README on {host}</Trans>
            <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        )}
      </div>
      <div className="readme-body">
        <Clipped height={tall ? Math.max(320, Math.round(windowHeight * 0.6)) : 320} opened={asked}>
          {readme.keptAt !== undefined && <KeptReadmeNote at={readme.keptAt} />}
          <Markdown text={readme.markdown} rawBase={readme.rawBase} htmlBase={readme.htmlBase} alertTitles={alertTitles()} images={readme.images} />
        </Clipped>
      </div>
    </section>
  );
}

/** Where a newer, unverified release stands, as the website words it; kept current each minute. */
export function CheckingStatus({ checking }: { checking: Checking }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  // Each follows "Version 1.2 is".
  if (checking.checkEndsAt === undefined)
    return checking.needsReview
      ? t({ message: "not offered yet · waiting for a maintainer", comment: "Follows “Version 1.2 is”" })
      : t({ message: "not offered yet · being checked", comment: "Follows “Version 1.2 is”" });
  const hours = Math.ceil((checking.checkEndsAt - now) / 3_600_000);
  return hours <= 0
    ? t({ message: "not offered yet · available shortly", comment: "Follows “Version 1.2 is”" })
    : plural(hours, { one: "not offered yet · available in about # hour", other: "not offered yet · available in about # hours" });
}

/**
 * The newer release being checked, shown only when the app has an approved one to install meanwhile: the one its
 * entry says the launcher installs (`verified`), which is there exactly when its list of approved releases isn't empty.
 */
export const checkingOf = (detail: Detail | null | undefined, entry: Pick<Entry, "verified">) => ((detail?.entry.verified ?? entry.verified) ? detail?.checking : undefined);

/**
 * One release, in release order with the others, as on the website: a
 * verified one links its files; an unverified one stands out in orange and
 * says why, with its files under a warning; a blocked one stands out in red,
 * says why and links nothing.
 */
function ReleaseCard({
  release,
  open,
  onToggle,
  host,
  installed,
  offered,
  checking,
  said,
  onInstall,
  runsHere,
}: {
  /** A withdrawn one is blocked (withdrawnAsBlocked), with why. */
  release: HistoryRelease & { withdrawn?: Withdrawn };
  open: boolean;
  onToggle: () => void;
  host: string;
  /** The version installed on this computer. */
  installed: boolean;
  /** With Newest right away, the release that's this app's update ahead of its wait: available, as the card has it. */
  offered: boolean;
  /** Where it stands while the site still checks it (how long its wait has left, say): said in its header, with Not offered. */
  checking?: Checking;
  said?: Said;
  /** Installs this release, asking first as Change version does: `asset`, the file the player chose. Unset when it can't install now. */
  onInstall?: (asset?: string) => void;
  /** Whether this computer can install a file: those it can install it in place of opening it on its host. */
  runsHere: (asset: Asset) => boolean;
}) {
  const { state, scan, withdrawn, version } = release;
  const files = release.assets.length;
  // A release the site lists no files for (a blocked one from before blocked installs, or one with nothing to install) can't install, as in Change version.
  const install = onInstall && !(state !== "verified" && files === 0) ? onInstall : undefined;
  const hours = release.checkEndsAt !== undefined ? hoursFrom(release.checkEndsAt) : 0;
  const engines = scan?.engines ?? t({ message: "flagged", comment: "What VirusTotal said of a release's files, after “VirusTotal:”" });
  // The one file this computer runs is named by Install, which installs it, and not listed again; with several, Install asks which.
  const here = install && state !== "blocked" ? release.assets.filter(runsHere) : [];
  const one = here.length === 1 ? here[0] : undefined;
  // A blocked one doesn't link its files.
  const listed = state === "blocked" ? [] : release.assets.filter((a) => a !== one);
  const [others, setOthers] = useState(false);
  return (
    <article className={`panel release release-${state}${open ? " open" : ""}`}>
      <button type="button" className="release-summary" aria-expanded={open} onClick={onToggle}>
        <span>
          <strong>
            {release.version}
            {release.prerelease && (
              <PrereleaseTag />
            )}
          </strong>
          <small className="muted">
            {fullDate(release.releasedAt)} · {plural(files, { one: "# file", other: "# files" })}
          </small>
        </span>
        {/* Everything right of the name, together: on a narrow screen it goes under the name as one. */}
        <span className="release-side">
          <span className="release-tags">
            {said && <SaidLine said={said} />}
            {withdrawn && (
              <span className="release-tag withdrawn" title={withdrawn.reason}>
                <Ban size={13} aria-hidden="true" /> <Trans comment="A release that was taken back">Withdrawn</Trans>
              </span>
            )}
            {installed && (
              <span className="release-tag installed">
                <Check size={13} strokeWidth={3} aria-hidden="true" /> <Trans context="release" comment="This release is the one on this computer">Installed</Trans>
              </span>
            )}
          </span>
          {/* One status each: Withdrawn says it all, in place of Blocked. */}
          {!withdrawn && (
            <ReleaseBadge
              state={offered || checking ? state : badgeState(release)}
              label={
                offered ? (
                  t({ message: "Available", comment: "A release Quiver Launcher offers: its files have been out for 48 hours" })
                ) : checking ? (
                  // Worded to follow "Version 1.2 is": here it stands alone, so its first letter is a capital (app.css).
                  <span className="release-checking">
                    <CheckingStatus checking={checking} />
                  </span>
                ) : undefined
              }
              title={offered ? t`Apps are set to update to the newest release right away, so Quiver Launcher offers this one now` : undefined}
            />
          )}
          <span className="release-chevron" aria-hidden="true">
            <ChevronDown size={20} />
          </span>
        </span>
      </button>
      {(state === "blocked" || (state === "unverified" && open)) && (
        <div className="release-why">
          {release.reasons.map((r) => (
            <p key={r}>{r}</p>
          ))}
          {release.checkEndsAt !== undefined && (
            <>
              <p>
                {plural(hours, {
                  one: "It's in its 48-hour waiting period, which ends in about # hour.",
                  other: "It's in its 48-hour waiting period, which ends in about # hours.",
                })}
              </p>
              <p className="muted">
                <Trans>Quiver waits until each file has been out for 48 hours, so a hacked or malicious update can be caught before it reaches you.</Trans>
              </p>
            </>
          )}
          {/* Not offered, in words a player knows: an update won't bring it, and installing it is theirs to choose. */}
          {state === "unverified" && !offered && install && (
            <p>
              <Trans>Updates won&apos;t install it for you, but you can still install it here. You&apos;ll be asked to confirm first.</Trans>
            </p>
          )}
          {state === "blocked" && (
            <p>
              <strong>
                {installed
                  ? t`You have it installed. If you're happy to accept the risk, you can keep using it; otherwise, remove it and install an available release instead.`
                  : t`If you installed it and are happy to accept the risk, you can keep using it; otherwise, remove it and install an available release instead.`}
              </strong>
            </p>
          )}
          {scan?.url && (scan.verdict === "flagged" || scan.verdict === "warning") && (
            <a className="release-hold-link" href={scan.url}>
              VirusTotal: {engines}
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
      {open && (
        <div className="release-details">
          {state === "blocked" ? (
            <p className="release-files-note">
              {withdrawn
                ? t`This release was withdrawn, so it doesn't link its files. Installing it asks you to accept the risk first.`
                : t`Quiver blocked this release, so it doesn't link its files. Installing it asks you to accept the risk first.`}
            </p>
          ) : (
            // Not offered, it says so over its files (release-why); offered, nothing, unless its scan still makes it ask (versions.ts's scanAsks).
            state === "unverified" &&
            offered &&
            scanAsks(scan) && (
              <p className="release-files-note">
                <Trans>VirusTotal hasn&apos;t cleared this release, so installing it asks you to confirm first.</Trans>
              </p>
            )
          )}
          {/* Getting it, in a box of its own over the notes: Install, the file it installs beside it, and the release's other files. */}
          {(install || listed.length > 0) && (
            <section className="release-get" aria-label={t`Get ${version}`}>
              {install && (
                <div className="release-get-main">
                  <button type="button" className={`release-install ${state}`} onClick={() => install(one?.filename)}>
                    <Download size={18} aria-hidden="true" /> {installLabel(version)}
                  </button>
                  {one && (
                    <span className="release-get-file">
                      <FileFacts file={one} release={release} />
                    </span>
                  )}
                </div>
              )}
              {listed.length > 0 && (
                <div className="release-files">
                  {/* Under the file Install names, the rest fold away, so Install stays the first thing in sight. */}
                  {one ? (
                    <button type="button" className="release-files-toggle" aria-expanded={others} onClick={() => setOthers((o) => !o)}>
                      {plural(listed.length, { one: "# other file", other: "# other files" })}
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  ) : (
                    install && <h4 className="release-get-title">{t({ message: "Files", comment: "Over a release's files" })}</h4>
                  )}
                  {(!one || others) && (
                    <div className="download-list">
                      {listed.map((a) =>
                        // One this computer runs installs, as the player chose it; any other opens on its host.
                        install && runsHere(a) ? (
                          <button type="button" className="download" key={a.id} onClick={() => install(a.filename)}>
                            <Download size={16} aria-hidden="true" />
                            <FileFacts file={a} release={release} />
                            <span className="download-go">
                              <Trans comment="Button that installs this version">Install</Trans>
                            </span>
                          </button>
                        ) : (
                          <a className="download" key={a.id} href={a.url}>
                            <Download size={16} aria-hidden="true" />
                            <FileFacts file={a} release={release} />
                            <ExternalLink size={14} aria-hidden="true" />
                          </a>
                        ),
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
          {/* Its notes after its files, cut to their start: a long changelog doesn't push them out of sight. */}
          <h4 className="release-notes-title">
            <Trans comment="Over a release's notes">Release notes</Trans>
          </h4>
          {release.notes.trim() ? (
            <div className="release-notes">
              <Clipped height={180}>
                <Markdown text={release.notes} alertTitles={alertTitles()} />
              </Clipped>
            </div>
          ) : (
            <p className="muted release-notes">
              <Trans>No release notes provided.</Trans>
            </p>
          )}
          {state !== "verified" && release.upstreamUrl && (
            <a className="release-hold-link" href={release.upstreamUrl}>
              <Trans>
                View {version} on {host}
              </Trans>
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </article>
  );
}

/**
 * A release's file: its system, architecture and name, marked when it isn't verified with its release, as on the
 * website, so a player sees which one waits.
 */
function FileFacts({ file: a, release }: { file: Asset; release: HistoryRelease }) {
  const why = unverifiedFile(a, release);
  const changed = why === "changed" ? changedFile(a.checkEndsAt) : undefined;
  return (
    <>
      <span className="file-facts">
        <strong>
          {a.os === "unknown" ? t`Platform unspecified` : (OS_NAMES[a.os] ?? a.os)} · {a.architecture}
        </strong>
        <small>{a.filename}</small>
        {changed && <small className="file-why">{changed}</small>}
      </span>
      {changed && (
        <span className="file-mark">
          <ReleaseBadge state="unverified" title={changed} />
        </span>
      )}
      {why === "unchecked" && (
        <span className="file-mark unchecked">{t({ message: "Not checked by Quiver", comment: "A release's file Quiver has no checksum for, though it has for the release's other files" })}</span>
      )}
    </>
  );
}

/** "Install v1.2", as the button that takes an app off a withdrawn release says it. */
function installLabel(release: string) {
  const version = versionLabel(release);
  return t`Install ${version}`;
}

/**
 * Why a file of a verified release isn't verified with it, as the website says it: it changed on GitHub since, and
 * when it's verified by itself, unless the site's automatic verification is paused (no `checkEndsAt`).
 */
function changedFile(checkEndsAt?: number) {
  if (checkEndsAt === undefined) return t`Changed on GitHub after this release finished its 48-hour wait.`;
  // "in 31 hours", as the player's language says it.
  const when = new Intl.RelativeTimeFormat(i18n.locale, { numeric: "auto" }).format(hoursFrom(checkEndsAt), "hour");
  return t({ message: `Changed on GitHub after this release finished its 48-hour wait. Its own wait ends ${when}`, comment: "{when} reads “in 31 hours”" });
}

/**
 * Every release of the app in release order, verified or not, as on the
 * website's Releases tab. Each but the installed one installs from here, or
 * one of its files does, asking first as Change version does.
 */
export function ReleasesTab({
  entry,
  detail,
  history,
  checking,
  openVersion,
}: {
  entry: Entry;
  detail: Detail | null | undefined;
  history: ReleaseHistory;
  /** A newer release the site is still checking, said over the list. */
  checking?: Checking;
  /** A version whose notes start open too, as the one just installed (Downloads' See changelog). */
  openVersion?: string;
}) {
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const { items } = history;
  const { client, installs, jobs, catalog, config, settings, library } = useLauncher();
  const install = installs[entry.id];
  // A release the player chose to install, with the file they chose, in Change version's dialog for its questions.
  const [chosen, setChosen] = useState<{ version: string; asset?: string } | null>(null);
  const job = jobs[entry.id];
  // The player's own files are never downloaded over, and one download at a time.
  const canInstall = !isLocal(entry.id) && !install?.local && !(job && !("error" in job));
  const fits = (a: Asset) => runsHere(a, config.os, config.arch);
  // What players said of each version, from the newest feedback: the first page, the one address the site keeps for every launcher.
  const [said, setSaid] = useState<Map<string, Said>>(new Map());
  useEffect(() => {
    let live = true;
    client.reviews(entry.slug, null, 10).then(
      (page) => live && setSaid(saidOf(page.items)),
      () => undefined,
    );
    return () => void (live = false);
  }, [client, entry.slug]);
  const custom = library.find((i) => i.id === entry.id)?.custom;
  const host = custom ? providerName(custom.provider, custom.host) : providerName(detail?.project.provider ?? "github", detail?.project.host);
  // A withdrawn release is blocked, whatever the site still says of it.
  const releases = items && withdrawnAsBlocked<HistoryRelease & { withdrawn?: Withdrawn }>(items, (r) => r.version, detail?.withdrawn);
  const newestVerified = releases?.find((r) => r.state === "verified");
  // Put in the sentence by name, as it was on the page's top.
  const checkingVersion = checking?.version;
  // With Newest right away, the release that's this install's update though its wait isn't over.
  const early = earlyHereFor(catalog[entry.id] ?? entry, install)?.version;
  const isChecking = (r: HistoryRelease & { withdrawn?: Withdrawn }) => Boolean(checking && r.state === "unverified" && !r.withdrawn && bare(r.version) === bare(checking.version));
  const checkingListed = Boolean(releases?.some(isChecking));
  return (
    <section className="release-section">
      {/* As on the website: a newer release the site is still checking. */}
      {/* How releases are offered, first: the notices under it are about this app's own. */}
      {releases && releases.length > 0 && (
        <p className="muted release-intro">
          {settings.appUpdates === "newest" ? (
            <Trans>Apps are set to update to the newest release right away (Settings, Updates), so Quiver Launcher offers an app&apos;s newest release as soon as it&apos;s out, without the 48-hour wait. A release marked Not offered or Blocked installs only if you choose it and confirm. Quiver Launcher checks that every download hasn&apos;t changed since its release came out.</Trans>
          ) : (
            <Trans>Quiver Launcher offers a release once each of its files has been out for 48 hours, so there was time for a bad upload to be spotted and withdrawn. A release marked Not offered or Blocked installs only if you choose it and confirm. Quiver Launcher checks that every download hasn&apos;t changed since its release came out. If a file is replaced after that, the new one waits its own 48 hours.</Trans>
          )}
        </p>
      )}
      {/* Only when its release isn't in the list below, whose header says it. */}
      {checking && !checkingListed && !(early && bare(early) === bare(checking.version)) && (
        <p className="release-checking-line">
          <ShieldAlert size={14} aria-hidden="true" />
          <span>
            <Trans>
              Version {checkingVersion} is <CheckingStatus checking={checking} />
            </Trans>
          </span>
        </p>
      )}
      {onlyPrereleases(catalog[entry.id] ?? entry) && (
        <div className="prerelease-notice" role="note">
          <Trans>This project only publishes pre-releases, so Quiver Launcher offers its newest one.</Trans>
        </div>
      )}
      {releases === undefined ? (
        <div className="more" role="status" aria-label={t`Loading releases`}>
          <span className="spinner" />
        </div>
      ) : releases.length === 0 ? (
        <div className="empty compact panel">
          <Package size={28} />
          <h3>
            <Trans>Releases are being cataloged</Trans>
          </h3>
          <p>
            <Trans>There are no releases yet. Check the upstream project for downloads.</Trans>
          </p>
        </div>
      ) : (
        <>
          {releases.map((release) => {
            // The newest verified release starts open; the others fold.
            const open = (release === newestVerified || (openVersion !== undefined && bare(release.version) === bare(openVersion))) !== toggled.has(release.releaseId);
            // A fresh set each time: React may run this twice, so it mustn't change the one it's given.
            const flip = () =>
              setToggled((t) => {
                const next = new Set(t);
                if (!next.delete(release.releaseId)) next.add(release.releaseId);
                return next;
              });
            const installed = Boolean(install && !install.local && bare(install.version) === bare(release.version));
            const offered = Boolean(early && release.state === "unverified" && bare(early) === bare(release.version));
            const facts = { installed, offered, checking: !offered && isChecking(release) ? checking : undefined, said: said.get(bare(release.version)) };
            const onInstall = canInstall && !installed ? (asset?: string) => setChosen({ version: release.version, ...(asset ? { asset } : {}) }) : undefined;
            return <ReleaseCard key={release.releaseId} release={release} open={open} onToggle={flip} host={host} onInstall={onInstall} runsHere={fits} {...facts} />;
          })}
        </>
      )}
      {chosen && <VersionsDialog entry={catalog[entry.id] ?? entry} start={chosen} onClose={() => setChosen(null)} />}
      {history.more && (
        <button className="button secondary" disabled={history.loading} onClick={history.loadMore}>
          <Trans>Show older releases</Trans>
        </button>
      )}
    </section>
  );
}

/**
 * A release's notes, read over the page and closed again, with its buttons always in sight. It starts on Close, so a
 * controller's A can't update by accident, and the whole dialog is what the d-pad and the right stick scroll.
 */
export function NotesDialog({
  title,
  releases,
  other,
  update,
  onClose,
}: {
  title: string;
  /** Newest first; undefined while loading, none when they couldn't load. */
  releases: { version: string; releasedAt?: number; notes: string }[] | undefined;
  /** The way to more, at the buttons' start. */
  other: ReactNode;
  /** The way to update, at their end, if there's an update to take. */
  update?: ReactNode;
  onClose: () => void;
}) {
  // Not autoFocus, which would scroll the notes' start away to bring Close clear of the scroll padding (app.css).
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus({ preventScroll: true }), []);
  // Over the page, as Change version's dialog is.
  return createPortal(
    <Dialog label={title} className="changelog" onClose={onClose}>
      <h2 className="changelog-head">{title}</h2>
      <div className="changelog-notes">
        {releases === undefined ? (
          <div className="more" role="status" aria-label={t`Loading releases`}>
            <span className="spinner" />
          </div>
        ) : releases.length === 0 ? (
          <p className="muted">
            <Trans>Couldn&apos;t load the release notes.</Trans>
          </p>
        ) : (
          releases.map((release) => (
            <article key={release.version}>
              <h3>
                {versionLabel(release.version)}
                {release.releasedAt ? <small>{fullDate(release.releasedAt)}</small> : null}
              </h3>
              {release.notes.trim() ? (
                <div className="release-notes">
                  <Markdown text={release.notes} alertTitles={alertTitles()} />
                </div>
              ) : (
                <p className="muted release-notes">
                  <Trans>No release notes provided.</Trans>
                </p>
              )}
            </article>
          ))
        )}
      </div>
      <div className="changelog-foot">
        {other}
        <button type="button" ref={close} onClick={onClose}>
          <Trans>Close</Trans>
        </button>
        {update}
      </div>
    </Dialog>,
    document.body,
  );
}

/** Downloads' See changelog: what an update brings, from the app's history. */
export function ChangelogDialog({
  entry,
  to,
  have,
  onUpdate,
  onAll,
  onClose,
}: {
  entry: Entry;
  to: string;
  /** The version installed, for an update still to come: the notes go back to it. */
  have?: string;
  /** Updates to `to`; none once it's installed. */
  onUpdate?: () => void;
  /** The app's Releases, with all the rest. */
  onAll: () => void;
  onClose: () => void;
}) {
  const { client, catalog } = useLauncher();
  const [history, setHistory] = useState<HistoryRelease[] | undefined>();
  useEffect(() => {
    let live = true;
    historyPage(client, entry.slug).then(
      (page) => live && setHistory(page.items),
      () => live && setHistory([]),
    );
    return () => void (live = false);
  }, [client, entry.slug]);
  const releases = history && changesUpTo(withdrawnAsBlocked(history, (r) => r.version, catalog[entry.id]?.withdrawn), to, have);
  const name = entry.projectName;
  const out = versionLabel(to);
  return (
    <NotesDialog
      title={t`What's new in ${name}`}
      releases={releases}
      other={
        <button type="button" className="changelog-other" onClick={onAll}>
          <Trans>See all releases</Trans>
        </button>
      }
      update={
        onUpdate && (
          <button type="button" className="primary" onClick={onUpdate}>
            <Download size={15} /> <Trans>Update to {out}</Trans>
          </button>
        )
      }
      onClose={onClose}
    />
  );
}

/** A version's feedback, in its title bar: how many said it runs great, had minor or major issues, or found it broken. */
function SaidLine({ said }: { said: Said }) {
  // How many players said each: "3 runs great", "1 minor issues", "2 broken".
  const { runs, minor, major, broken } = said;
  const parts: [keyof Said, string, ReactNode][] = [
    ["runs", plural(runs, { one: "# runs great", other: "# runs great" }), <ThumbsUp size={13} aria-hidden="true" />],
    ["minor", plural(minor, { one: "# minor issues", other: "# minor issues" }), <CircleCheck size={13} aria-hidden="true" />],
    ["major", plural(major, { one: "# major issues", other: "# major issues" }), <TriangleAlert size={13} aria-hidden="true" />],
    ["broken", plural(broken, { one: "# broken", other: "# broken" }), <CircleX size={13} aria-hidden="true" />],
  ];
  const total = runs + minor + major + broken;
  return (
    <span
      className="release-said"
      title={plural(total, {
        one: "From the newest player feedback: # report on this version",
        other: "From the newest player feedback: # reports on this version",
      })}
    >
      {parts
        .filter(([key]) => said[key])
        .map(([key, words, icon]) => (
          <span key={key} className={`said-${key}`}>
            {icon} {words}
          </span>
        ))}
    </span>
  );
}

const DEVELOPER_SAYS: Record<string, MessageDescriptor> = { none: msg`No AI used`, assisted: msg`Some AI assistance`, generated: msg`Mostly AI-generated` };
/** Where the AI use row's finding came from, each a whole sentence: {date} is when it was checked. */
const AI_SOURCES: Record<AiUse["source"], MessageDescriptor> = {
  developer: msg({ message: "Based on the developer's answer, checked {date}" }),
  readme: msg({ message: "Based on the project's README, checked {date}" }),
  signals: msg({ message: "Based on repository signals, checked {date}" }),
  admin: msg({ message: "Based on a moderator, checked {date}" }),
};

/** How much AI wrote it, as the website's AI use row says it: the finding, where it came from, and what the developer says. */
function aiFindings(ai?: AiUse) {
  const label = !ai || ai.level === "none"
    ? ai?.source === "readme" || (ai?.developerAnswer === "none" && ai.answeredBy === "developer") ? t`Developer states no AI` : t`No AI use found`
    : ai.level === "assisted" ? t`AI-assisted` : t`Mostly AI-generated`;
  const answer = ai?.developerAnswer && ai.developerAnswer !== "unknown" && ai.source !== "developer" ? ai.developerAnswer : undefined;
  const says = answer && answer !== "credited" ? i18n._(DEVELOPER_SAYS[answer]) : "";
  return {
    label,
    from: ai ? i18n._({ ...AI_SOURCES[ai.source], values: { date: fullDate(ai.checkedAt) } }) : t`Not checked yet`,
    developer: answer && (answer === "credited" ? t`Developer wasn't sure` : t`Developer says: ${says}`),
  };
}

/**
 * The AI use's finding alone, and the way to the rest (AiEvidence), which shows under all the facts: down this narrow
 * column it ran a few words a line, far past the others. Not checked yet, it says so here.
 */
function AiUseSummary({ ai, evidence, onEvidence }: { ai?: AiUse; evidence: boolean; onEvidence: () => void }) {
  const { label, from } = aiFindings(ai);
  return (
    <div className="ai-use">
      <strong>{label}</strong>
      {ai ? (
        <button type="button" className="ai-evidence-toggle" aria-expanded={evidence} aria-controls="ai-evidence" onClick={onEvidence}>
          <ChevronRight size={14} aria-hidden="true" />
          <Trans>Evidence</Trans>
        </button>
      ) : (
        <span className="muted"> · {from}</span>
      )}
    </div>
  );
}

/** Where the AI use's finding came from, what the developer says, and the evidence, across the panel. */
function AiEvidence({ ai }: { ai: AiUse }) {
  const { from, developer } = aiFindings(ai);
  return (
    <div className="ai-evidence" id="ai-evidence">
      <p className="muted">{developer ? `${from} · ${developer}` : from}</p>
      {ai.evidence.length > 0 && (
        <ul>
          {ai.evidence.map((e, i) => (
            <li key={i}>{e.url ? <a href={e.url}>{e.detail}</a> : e.detail}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Who made it: a link to their profile on the website, with the badges it gives them (Trusted creator, Verified
 * developer). The app's details say which (`badges`), so they show with the page. A site whose details don't yet is
 * asked for the profile, as before; an older site still, or an app the player added, has no profile, and the name is
 * plain.
 */
function DeveloperLink({ developer, name, own, badges }: { developer: { key: string; name: string }; name: string; own: boolean; badges?: Detail["developerBadges"] }) {
  const { client } = useLauncher();
  const ask = !own && !badges;
  // One asked for before (app-memory.ts) shows with the page, not a moment after.
  const [asked, setAsked] = useState<DeveloperProfile | null | undefined>(() => (ask ? keptAnswer<DeveloperProfile | null>(appKey.developer(developer.key)) : undefined));
  useEffect(() => {
    if (!ask) return;
    let live = true;
    answer(appKey.developer(developer.key), () => client.developer(developer.key)).then(
      (p) => live && setAsked(p),
      () => live && setAsked(null),
    );
    return () => void (live = false);
  }, [client, developer.key, ask]);
  const profile = own ? undefined : badges ? { name, trusted: badges.trusted, verified: badges.verified } : asked;
  if (!profile) return <>{name}</>;
  return (
    <>
      <a className="developer-link" href={`https://quiverlauncher.com/developers/${encodeURIComponent(developer.key)}`} title={t`See ${profile.name} on quiverlauncher.com`}>
        {name}
      </a>
      {profile.trusted && (
        <span className="trusted-badge" title={t`Quiver's maintainers trust this creator`}>
          <ShieldCheck size={12} aria-hidden="true" /> <Trans>Trusted creator</Trans>
        </span>
      )}
      {!profile.trusted && profile.verified && (
        <span className="verified-developer-badge" title={t`The developer proved they make this app`}>
          <BadgeCheck size={12} aria-hidden="true" /> <Trans>Verified</Trans>
        </span>
      )}
    </>
  );
}

/**
 * The app's facts at the top of its page's Overview: who made it, where it runs and its repository, its latest
 * release and its use of AI. It folds away to a line, and stays folded for every app once the player folds it.
 */
export function ProjectDetails({ entry, detail, source }: { entry: Entry; detail: Detail | null | undefined; source: Source | null | undefined }) {
  const { settings, setSettings } = useLauncher();
  const open = !settings.projectDetailsClosed;
  const latest = entry.verified
    ? { version: entry.verified.version, at: entry.verified.releasedAt }
    : entry.lastReleaseAt
      ? { version: entry.lastReleaseVersion, at: entry.lastReleaseAt }
      : undefined;
  const stale = latest && Date.now() - latest.at > 365 * 24 * 60 * 60 * 1000;
  const developer = detail?.entry.developer ?? entry.developer;
  const ai = detail?.project.aiUse;
  const [evidence, setEvidence] = useState(false);
  return (
    <section className="panel content-panel project-details" data-open={open || undefined} aria-label={t`App details`}>
      <button type="button" className="eyebrow project-details-toggle" aria-expanded={open} onClick={() => setSettings({ ...settings, projectDetailsClosed: open || undefined })}>
        <Trans>APP DETAILS</Trans>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <dl>
          {developer && (
            <div>
              <dt>
                <Trans>Made by</Trans>
              </dt>
              <dd>
                <DeveloperLink developer={developer} name={detail?.project.author || developer.name} own={!detail} badges={detail?.developerBadges} />
              </dd>
            </div>
          )}
          <div>
            <dt>
              <Trans>Supported platforms</Trans>
            </dt>
            <dd>{platformList(entry.supportedOS)}</dd>
            {/* Not a cell of its own, which would take a row more. Its title says what it means. */}
            {hasEasySetup(entry) && (
              <dd className="easy-setup">
                <EasySetupChip />
              </dd>
            )}
          </div>
          {/* Its row there while the site's answer is on its way, as AI use's is, so the list doesn't grow when it comes. */}
          {source !== null && (
            <div>
              <dt>
                <Trans comment="Where an app's code is: a link to its repository">Source</Trans>
              </dt>
              <dd>{source ? <RepositoryLink source={source} /> : <span className="muted">…</span>}</dd>
            </div>
          )}
          <div>
            <dt>
              <Trans>Latest release</Trans>
            </dt>
            <dd>
              {latest ? (
                <span className={stale ? "release-age stale" : ""} title={fullDate(latest.at)}>
                  {latest.version ? `${latest.version} · ` : ""}
                  {relativeTime(latest.at)}
                </span>
              ) : (
                t`No releases found`
              )}
            </dd>
          </div>
          <div>
            <dt>
              <Trans>AI use</Trans>
            </dt>
            <dd>{detail === undefined ? <span className="muted">…</span> : <AiUseSummary ai={ai} evidence={evidence} onEvidence={() => setEvidence(!evidence)} />}</dd>
          </div>
        </dl>
      )}
      {open && evidence && ai && <AiEvidence ai={ai} />}
      {open && entry.projectType === "port" && <Features entry={entry} />}
    </section>
  );
}

/**
 * A port's features, as on the website (its convex/featureTags.ts and labels.ts): its feature tags in the site's order,
 * display, input, multiplayer, then extras, and Mod support for one with mods set up.
 */
const FEATURES: [string, MessageDescriptor][] = [
  ["widescreen", msg`Widescreen`],
  ["ultrawide", msg`Ultrawide`],
  ["unlocked framerate", msg`Unlocked framerate`],
  ["increased internal resolution", msg`Increased internal resolution`],
  ["controller support", msg`Controller support`],
  ["keyboard and mouse", msg`Keyboard and mouse`],
  ["online co-op", msg`Online co-op`],
  ["split-screen co-op", msg`Split-screen co-op`],
  ["split screen", msg`Split screen`],
  ["online multiplayer", msg`Online multiplayer`],
  ["mod support", msg`Mod support`],
];

/** A port's feature (Widescreen, say): listed under Features in App details, so not among its tags. */
export const isFeatureTag = (tag: string) => FEATURES.some(([feature]) => feature === tag);

function Features({ entry }: { entry: Entry }) {
  const has = new Set([...(entry.tags ?? []), ...(entry.launcher?.mods ? ["mod support"] : [])]);
  const features = FEATURES.filter(([tag]) => has.has(tag));
  return (
    <div className="features">
      <h3 className="eyebrow">
        <Trans comment="Heading over a port's features, as Widescreen or Controller support">FEATURES</Trans>
      </h3>
      {features.length ? (
        <ul className="feature-list">
          {features.map(([tag, name]) => (
            <li key={tag}>{i18n._(name)}</li>
          ))}
        </ul>
      ) : (
        <p className="muted feature-empty">
          <Trans>No features listed yet.</Trans>
        </p>
      )}
    </div>
  );
}

/** Why Add to Steam is greyed out where Steam is running Quiver (lib.rs); on Linux it can add games even then. */
export const steamRunsUsNote = () => t`Steam is running Quiver, so it can't add games now. Close Steam and start Quiver on its own, then add it from there.`;

/** A desktop shortcut through Quiver, and a Steam shortcut that launches through Quiver or bypasses it. */
export function Shortcuts({ entry }: { entry: Entry }) {
  const { installs, config, settings } = useLauncher();
  const install = installs[entry.id];
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  if (!install || !shortcutsOn(config.os)) return null;
  const request = shortcutRequest(entry, install, settings);
  const run = (action: Promise<string>) =>
    action.then(
      (text) => setMessage({ text }),
      (e) => setMessage({ text: String(e), error: true }),
    );
  return (
    <div className="shortcuts">
      <button className="panel-action" onClick={() => run(native.createShortcut(request))}>
        <Monitor size={16} aria-hidden="true" /> <Trans>Desktop shortcut</Trans>
      </button>
      <div className="steam-choices">
        <p className="muted"><Trans>Add to Steam</Trans></p>
        <button className="panel-action" disabled={config.steamRunsUs && config.os !== "linux"} onClick={() => run(native.addToSteam(request))}>
          <FaSteam size={15} aria-hidden="true" /> <Trans>Launch through Quiver</Trans>
        </button>
        <button className="panel-action" disabled={config.steamRunsUs && config.os !== "linux"} onClick={() => run(native.addToSteam(request, true))}>
          <FaSteam size={15} aria-hidden="true" /> <Trans>Bypass Quiver (no cloud saves)</Trans>
        </button>
      </div>
      {config.steamRunsUs && config.os !== "linux" && <p className="muted">{steamRunsUsNote()}</p>}
      {message && (
        <p className={message.error ? "job-error" : "muted"} role="status">
          {message.text}
        </p>
      )}
    </div>
  );
}

/** The title of a form opened in the app page's side panel, and its close button. */
export function PanelFormHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="panel-form-head">
      <h4>{title}</h4>
      <button type="button" className="panel-close" aria-label={t({ message: `Close ${title}`, comment: "Close button of a form; {title} is the form's name" })} title={t`Close`} onClick={onClose}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Desktop and Steam shortcuts are made on Windows and Linux. */
export const shortcutsOn = (os: string) => os === "windows" || os === "linux";

/** Android keeps an app's files to itself: there's no folder to open, or program to choose. */
export const foldersOn = (os: string) => os !== "android" && os !== "ios";

/** What a desktop or Steam shortcut to an installed app starts, and its pictures; `settings` has the runner for Windows programs on Linux. */
export function shortcutRequest(entry: Entry, install: Install, settings: Settings): ShortcutRequest {
  const art = entry.libraryArt ?? {};
  return {
    id: entry.id,
    name: entry.projectName,
    folder: install.folder,
    dir: install.dir,
    preferred: install.executables,
    wine: Boolean(install.wine),
    program: install.program,
    launch: { ...install.launch, windowsRunner: settings.windowsRunner, copies: launchCopies(entry, install) },
    art: { icon: entry.artwork ?? art.logo, header: art.header, capsule: art.capsule, hero: art.hero, logo: art.logo },
  };
}

/** About how many hours from now, at least one, for a release's wait. */
export const hoursFrom = (at: number) => Math.max(1, Math.ceil((at - Date.now()) / 3_600_000));

/** What VirusTotal said, for a player deciding. */
export function scanText(scan: ReleaseScan) {
  // Each follows "VirusTotal:"; engines reads "1 of 70 engines".
  const { engines } = scan;
  if (scan.verdict === "clean") return t({ message: "no antivirus engine flags its files.", comment: "Follows “VirusTotal:”" });
  if (scan.verdict === "warning")
    return engines
      ? t({ message: `${engines} flag one of its files. A lone detection is often a false alarm.`, comment: "Follows “VirusTotal:”; {engines} reads “1 of 70 engines”" })
      : t({ message: "an engine flags one of its files. A lone detection is often a false alarm.", comment: "Follows “VirusTotal:”" });
  if (scan.verdict === "flagged")
    return engines
      ? t({ message: `${engines} flag one of its files.`, comment: "Follows “VirusTotal:”; {engines} reads “3 of 70 engines”" })
      : t({ message: "several engines flag one of its files.", comment: "Follows “VirusTotal:”" });
  if (scan.verdict === "pending") return t({ message: "still scanning its files.", comment: "Follows “VirusTotal:”" });
  return t({ message: "couldn't scan every file.", comment: "Follows “VirusTotal:”" });
}

/** Keeps the app on a version: pressed while it's pinned there. Its words show for keyboards and controllers. */
function PinButton({ pressed, onClick }: { pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" className="pin-button" aria-pressed={pressed} title={pressed ? t`Pinned: click to unpin` : t`Always stay on this version`} onClick={onClick}>
      <Pin size={14} aria-hidden="true" />
      <span className="pin-label">
        <Trans>Always stay on this version</Trans>
      </span>
    </button>
  );
}

/**
 * Every release of the app, verified or not. A verified one installs from
 * the site's checked files. For a catalog app, an unverified one asks
 * first, steering toward waiting for it to be verified; a blocked one asks
 * harder, and installs only once the player ticks that they understand.
 * Installing one only installs it: staying on it is the pin, which the
 * player sets on purpose (never on a blocked one).
 */
export function Versions({
  entry,
  source,
  onClose,
  start,
  getting,
  over,
}: {
  entry: Entry;
  source: Source | null | undefined;
  /** Set, the list opens at once in a dialog of its own, which this closes. */
  onClose?: () => void;
  /** A release the player chose already, on the Releases tab: it installs as if picked from the list, which shows only when it isn't there. `asset` is the file they chose. */
  start?: { version: string; asset?: string };
  /** Set, it's Get's own choices, from beside Get: what Get would install first, and the build to install where there's a choice. */
  getting?: boolean;
  /** Its dialog over a floating panel that stays open under it (Dialog's `over`). */
  over?: boolean;
}) {
  const { client, providers, installs, get, jobs, setUpdates, catalog, config, settings, library } = useLauncher();
  // On Linux, an app with a build for each: Windows' runs through Wine, which plays some apps better.
  const builds: Os[] = getting && config.os === "linux" && entry.supportedOS.includes("linux") && entry.supportedOS.includes("windows") ? ["linux", "windows"] : [];
  const [platform, setPlatform] = useState<Os | undefined>(builds[0]);
  const lacks = (release: Release) => Boolean(platform) && release.assets.length > 0 && !hasBuildFor(release.assets, config.os, config.arch, platform!);
  const [versions, setVersions] = useState<Version[] | string | null>(null);
  // The list growing the dialog moves Get's button in it, the focus's box with it.
  useEffect(() => haloMoved(), [versions]);
  // The release from `start`, once it's found in the list: cancelling its question closes the dialog, as there's no list behind it.
  const [started, setStarted] = useState<Version | null>(null);
  // An unverified release the player chose, waiting for them to confirm; `pin` keeps the app on it after.
  const [asking, setAsking] = useState<{ version: Version; pin: boolean } | null>(null);
  // A blocked release the player chose: installed only once they tick that they understand.
  const [insisting, setInsisting] = useState<Version | null>(null);
  const [understood, setUnderstood] = useState(false);
  const install = installs[entry.id];
  const pinned = install?.updates === "pinned";
  // A custom app has nothing Quiver checks, so nothing to mark or warn about.
  const custom = isCustom(entry.id);
  const app = entry.projectName;
  // As a dialog, the list loads as soon as it knows where the app's releases are.
  useEffect(() => {
    if (onClose && source !== undefined && versions === null) void load();
  }, [source]); // eslint-disable-line react-hooks/exhaustive-deps
  // Before it paints: the list only flashes by otherwise.
  useLayoutEffect(() => {
    if (!start || started || !Array.isArray(versions)) return;
    const chosen = versions.find((v) => bare(v.release.version) === bare(start.version));
    if (!chosen) return;
    setStarted(chosen);
    pick(chosen);
  }, [versions]); // eslint-disable-line react-hooks/exhaustive-deps
  if (source === undefined || jobs[entry.id]) return null;
  async function load() {
    setVersions("loading");
    const upstream = async (count = 50) => (!source ? [] : providers.releases(source, count));
    const missing = (e: unknown) => {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    };
    try {
      // A withdrawn version is blocked here too: installed only when the player insists.
      const pulled = (list: Version[]) => withdrawnAsBlocked(list, (v) => v.release.version, catalog[entry.id]?.withdrawn);
      if (custom) return setVersions(versionList([], [], await upstream()));
      // The site's history marks every release of the repository itself, at the
      // one address Cloudflare keeps for every launcher. The host only
      // adds the newest few, which the site may not have seen yet: the host
      // allows a network only 60 requests an hour, so the list doesn't wait on it.
      const [checked, history, newest] = await Promise.all([
        // Every verified release, pre-releases too: the player picks.
        client.releases(entry.slug, 100, null, true).then((p) => p.items),
        client.releaseHistory(entry.slug, 100).then((p) => p.items, missing),
        upstream(3).catch((): Release[] => []),
      ]);
      if (history) return setVersions(pulled(versionList(checked, unverifiedIn(history), newest)));
      // A site that doesn't list the history yet: the releases it knows, and the rest from the host.
      const [unverified, others] = await Promise.all([client.unverifiedReleases(entry.slug).catch(missing), upstream()]);
      setVersions(pulled(versionList(checked, unverified, others)));
    } catch (e) {
      setVersions(e instanceof Error ? e.message : String(e));
    }
  }
  function installVersion(version: Version, pin: boolean) {
    setVersions(null);
    const blocked = !custom && version.state === "blocked" ? (version.reasons[0] ?? "Quiver blocked this release.") : undefined;
    // By its version: a verified one installs from the effect that found it, before `started` is set.
    const asset = start && bare(version.release.version) === bare(start.version) ? start.asset : undefined;
    void get(entry, version.release, { pin, unverified: !custom && version.state !== "verified", ...(blocked ? { blocked } : {}), ...(asset ? { asset } : {}), ...(platform ? { platform } : {}) });
    onClose?.();
  }
  function pick(version: Version, pin = false) {
    if (version.state === "blocked" && !custom) return (setUnderstood(false), setInsisting(version));
    // With Newest right away the app's update installs without the question, here as from Update (store.tsx), unless its scan asks.
    const early = earlyHereFor(catalog[entry.id] ?? entry, install)?.version;
    const offered = Boolean(early && bare(early) === bare(version.release.version)) && !scanAsks(version.scan);
    if (version.state === "unverified" && !custom && !offered) return setAsking({ version, pin });
    installVersion(version, pin);
  }
  if (insisting) {
    const close = () => (insisting === started ? onClose?.() : setInsisting(null));
    const { release, reasons, scan, withdrawn } = insisting;
    const keep = install && !install.local ? versionLabel(install.version) : undefined;
    // Withdrawn or blocked, the same insisting: only the words differ.
    const { version } = release;
    return (
      <Dialog label={withdrawn ? t`Install a withdrawn release` : t`Install a blocked release`} onClose={close}>
        <div className="detail-body unverified-prompt blocked-prompt">
          <h2>
            <ShieldX size={18} /> {withdrawn ? t`Install a withdrawn release?` : t`Install a blocked release?`}
          </h2>
          <p>
            {withdrawn ? t`${version} was withdrawn, so it's not meant to be installed.` : t`Quiver blocked ${version}, so it's not meant to be installed.`}{" "}
            <Trans>Quiver Launcher never updates to it. Install it only if you know why you need this exact version and accept the risk.</Trans>
          </p>
          {reasons.length > 0 && (
            <ul className="unverified-reasons">
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          {scan && (
            <p className="scan-line">
              VirusTotal: {scanText(scan)}{" "}
              {scan.url && (
                <a href={scan.url} target="_blank" rel="noreferrer">
                  <Trans>See the report</Trans>
                </a>
              )}
            </p>
          )}
          <label className="blocked-consent">
            <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />{" "}
            {withdrawn ? t`I understand this release was withdrawn, and I accept the risk` : t`I understand Quiver blocked this release`}
          </label>
          <div className="row">
            {/* Keeping what they have is the easy choice: it's first, and where a controller starts. */}
            <button className="primary" autoFocus onClick={close}>
              {keep ? t`Keep ${keep}` : t`Cancel`}
            </button>
            <button
              className="danger"
              disabled={!understood}
              onClick={() => {
                close();
                installVersion(insisting, false);
              }}
            >
              <Trans>Install {version} anyway</Trans>
            </button>
          </div>
        </div>
      </Dialog>
    );
  }
  if (asking) {
    const close = () => (asking.version === started ? onClose?.() : setAsking(null));
    const { version, pin } = asking;
    const host = providerName(source?.provider ?? "github", source?.host);
    const waits = version.checkEndsAt !== undefined;
    const hours = waits ? hoursFrom(version.checkEndsAt!) : 0;
    const release = version.release.version;
    // Why it asks, by how apps update (Settings, Updates). Newest right away: this app's update, which only its scan
    // holds back, as Update asks of it (App.tsx). Waiting 48 hours: one still in its wait, which is the player's choice.
    const rightAway = settings.appUpdates === "newest";
    const early = earlyHereFor(catalog[entry.id] ?? entry, install)?.version;
    const scanned = version.known && rightAway && Boolean(early && bare(early) === bare(release));
    const chose = version.known && !rightAway && waits;
    const title = scanned
      ? t`Install ${release} with a virus scan warning?`
      : chose
        ? t`Install ${release} before its 48 hours are up?`
        : t`Install ${release} before Quiver offers it?`;
    return (
      <Dialog label={scanned || chose ? title : t`Install a release before Quiver offers it`} onClose={close}>
        <div className="detail-body unverified-prompt">
          <h2>
            <ShieldAlert size={18} /> {title}
          </h2>
          <p>
            {version.known
              ? scanned
                ? t`Apps are set to update to the newest release right away, and ${release} is the newest. Quiver Launcher is asking in this case because of its virus scan.`
                : chose
                  ? t`You've chosen to wait 48 hours for updates, so Quiver Launcher won't install ${release} yet unless you choose to.`
                  : t`Quiver Launcher isn't offering this release as an update yet.`
              : t`Quiver hasn't checked this release's files. It downloads straight from ${host}, as the developer published it.`}
          </p>
          {version.reasons.length > 0 && (
            <ul className="unverified-reasons">
              {version.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          {version.scan && (
            <p className="scan-line">
              VirusTotal: {scanText(version.scan)}{" "}
              {version.scan.url && (
                <a href={version.scan.url} target="_blank" rel="noreferrer">
                  <Trans>See the report</Trans>
                </a>
              )}
            </p>
          )}
          {waits && (
            <p className="wait-line">
              <ShieldCheck size={14} aria-hidden="true" />{" "}
              {plural(hours, {
                one: "If you wait, its 48 hours are up in about # hour, and it's offered as an update then.",
                other: "If you wait, its 48 hours are up in about # hours, and it's offered as an update then.",
              })}
            </p>
          )}
          {pin && (
            <p>
              <Trans>{app} then stays on this version until you unpin it.</Trans>
            </p>
          )}
          <div className="row">
            {/* Waiting is the easy choice: it's first, and where a controller starts. */}
            <button className="primary" autoFocus onClick={close}>
              {waits ? t({ message: "Wait", comment: "Button: waits for the release to be verified instead of installing it now" }) : t`Cancel`}
            </button>
            <button
              onClick={() => {
                close();
                installVersion(version, pin);
              }}
            >
              <Trans>Install anyway</Trans>
            </button>
          </div>
        </div>
      </Dialog>
    );
  }
  // Get's own choices: the build, then what Get installs of it (its newest verified release), over the other versions.
  const newest = entry.verified && !pulledVerified(catalog[entry.id] ?? entry) ? entry.verified.version : undefined;
  // The newest verified one this computer can install, as Get would take: the site's newest may only have another system's build.
  const listed = Array.isArray(versions) ? versions : [];
  const checked = listed.filter((v) => custom || v.state === "verified").map((v) => v.release);
  const stable = custom && checked.some((r) => !r.prerelease) ? checked.filter((r) => !r.prerelease) : checked;
  const fitting = newest ? releaseFor(stable, config.os, config.arch, { filter: custom ? undefined : (r) => (r.installationOverride ?? entry.launcher).releaseAssetFilter, platform, files: library.find((i) => i.id === entry.id)?.overrides?.releaseFiles }) : undefined;
  const newestRelease = fitting ?? listed.find((v) => newest && bare(v.release.version) === bare(newest))?.release;
  const buildName = (os: Os) => (os === "windows" ? t`Windows (Wine)` : (OS_NAMES[os] ?? os));
  const build = platform && buildName(platform);
  const missing = build && t`No ${build} build`;
  const version = versionLabel(newestRelease?.version);
  const head = getting && (
    <div className="get-choices">
      <PanelFormHead title={t`Install ${app}`} onClose={onClose!} />
      {builds.length > 0 && (
        <div className="segmented" role="group" aria-label={t({ message: "Build", comment: "Which platform's build of an app to install, as Linux or Windows through Wine" })}>
          {builds.map((os) => (
            <button key={os} type="button" aria-pressed={os === platform} onClick={() => setPlatform(os)}>
              {buildName(os)}
            </button>
          ))}
        </div>
      )}
      {newestRelease && lacks(newestRelease) ? (
        <p className="muted">{missing}</p>
      ) : (
        <button
          className="primary"
          autoFocus
          onClick={() => {
            onClose?.();
            void get(entry, undefined, platform ? { platform } : undefined);
          }}
        >
          <Download size={15} aria-hidden="true" /> {newestRelease ? t`Install ${version}` : t({ message: "Install", comment: "Button that installs an app" })}
        </button>
      )}
    </div>
  );
  // As a dialog: the list, or how it's loading, in one.
  const shown = (body: ReactNode) =>
    onClose ? (
      <Dialog label={getting ? t`Install ${app}` : t`Versions`} className="versions-window" onClose={onClose} over={over}>
        <div className="detail-body versions-dialog">
          {head}
          {body}
        </div>
      </Dialog>
    ) : (
      body
    );
  if (versions === null)
    return onClose ? null : (
      <button className="panel-action opens" onClick={load}>
        <History size={16} aria-hidden="true" /> <Trans>Change version</Trans>
      </button>
    );
  if (typeof versions === "string")
    return shown(versions === "loading" ? <span className="spinner" /> : <p className="job-error">{versions}</p>);
  return shown(
    <section className="panel-form versions" aria-label={t`Versions`}>
      {getting ? (
        <h3 className="versions-heading">
          <Trans comment="Over the list of an app's versions, under Get's own button for its newest">Other versions</Trans>
        </h3>
      ) : (
        <PanelFormHead title={onClose ? t`${app} versions` : t`Versions`} onClose={onClose ?? (() => setVersions(null))} />
      )}
      {versions.length === 0 && (
        <p className="muted">
          <Trans>No releases found.</Trans>
        </p>
      )}
      <ul>
        {versions.map((version) => {
          const { release, state, reasons } = version;
          // A site from before blocked installs lists no files for one; a release with nothing to install has none either.
          const unavailable = !custom && state !== "verified" && release.assets.length === 0;
          const why =
            custom || state !== "blocked" ? "" : [...(version.withdrawn ? [t({ message: "Withdrawn:", comment: "Before why a release was withdrawn" })] : []), ...reasons, ...(unavailable ? [t`Quiver won't install it.`] : [])].join(" ");
          // "No files" for one with nothing to install, though not for one Quiver hasn't seen, whose files the host lists.
          const badge = version.known ? badgeState({ state, assets: release.assets }) : state;
          // Files for other systems only: still the player's to install, as the site can mark a file wrongly, but it says so.
          const elsewhere = otherSystems(release.assets, config.os, config.arch);
          const systems = platformList(elsewhere);
          // One row each: the badge as its icon (its word for screen readers and on hover), the version with when under it, its buttons, and why.
          return (
            <li key={release.id + release.version} className={`version ${custom ? "verified" : state}`}>
              {!custom && <ReleaseBadge state={badge} title={reasons.join(" ") || undefined} />}
              <strong>{release.version}</strong>
              {(release.releasedAt || release.prerelease || elsewhere.length > 0) && (
                <span className="version-date muted">
                  {release.releasedAt ? <span>{fullDate(release.releasedAt)}</span> : null}
                  {release.prerelease && (
              <PrereleaseTag />
            )}
                  {elsewhere.length > 0 && (
                    <span className="other-system-tag">
                      <Trans comment="A release with files for these systems and none for this computer, as 'Linux only'">{systems} only</Trans>
                    </span>
                  )}
                </span>
              )}
              {install && bare(install.version) === bare(release.version) ? (
                <span className="version-actions">
                  <span className="installed">
                    <Trans context="release" comment="This version is the one on this computer">Installed</Trans>
                  </span>
                  {state !== "blocked" && <PinButton pressed={pinned} onClick={() => setUpdates(entry.id, pinned ? undefined : "pinned")} />}
                </span>
              ) : unavailable ? null : lacks(release) ? (
                <span className="version-actions muted">{missing}</span>
              ) : (
                <span className="version-actions">
                  <button className={state === "verified" || custom ? undefined : `quiet ${state}`} onClick={() => pick(version)}>
                    <Trans comment="Button that installs this version">Install</Trans>
                  </button>
                  {(state !== "blocked" || custom) && <PinButton pressed={false} onClick={() => pick(version, true)} />}
                </span>
              )}
              {why && <span className="version-why">{why}</span>}
            </li>
          );
        })}
      </ul>
    </section>,
  );
}

/**
 * Set inside a floating panel that stays open under the dialogs opened from it (a game's ports, from its card): their
 * versions show over it, and closing them goes back to it.
 */
export const OverMenu = createContext(false);

/**
 * The app's versions in a dialog of their own, from a library card's Install button or its menu's Change version;
 * from the Releases tab, the one release the player chose (`start`). Inside OverMenu, over the panel it came from.
 */
export function VersionsDialog({ entry, onClose, start, getting }: { entry: Entry; onClose: () => void; start?: { version: string; asset?: string }; getting?: boolean }) {
  const { source } = useAppDetail(entry);
  const over = useContext(OverMenu);
  // Over the page, not in the card, which a lifted (transformed) card would hold it inside.
  return createPortal(<Versions entry={entry} source={source} onClose={onClose} start={start} getting={getting} over={over} />, document.body);
}

/**
 * The consoles a library app is for, as the library groups and filters it:
 * the catalog's (or its game's, for an app the player added), unless the
 * player picked their own. The catalog's consoles by maker, to pick from.
 */
export function useConsolePicks(id: string) {
  const { library, catalog, consoles, setConsoles } = useLauncher();
  const own = library.find((i) => i.id === id)?.overrides?.consoles;
  const chosen = own ?? catalog[id]?.consoles ?? [];
  const brands = [...new Set(consoles.map((c) => c.brand))].map((brand) => ({
    brand,
    label: brand === "OtherPlatforms" ? t`Other platforms` : brand,
    consoles: consoles.filter((c) => c.brand === brand),
  }));
  return {
    chosen,
    brands,
    /** Picked by the player rather than the catalog's. */
    own: Boolean(own),
    toggle: (console: string) => setConsoles(id, chosen.includes(console) ? chosen.filter((c) => c !== console) : [...chosen, console]),
    reset: () => setConsoles(id, undefined),
  };
}

/** The consoles the app is for, to add to or take away from; the library's sections and filters go by them. */
export function Consoles({ id }: { id: string }) {
  const { consoleNames } = useLauncher();
  const { chosen, brands, own, toggle, reset } = useConsolePicks(id);
  return (
    <section className="tags" aria-label={t`Consoles`}>
      <div className="tag-field">
        <span className="field-label">
          <Trans>Consoles</Trans>
        </span>
        <div className="chips">
          {chosen.map((c) => {
            const name = consoleNames[c] ?? c.toUpperCase();
            return (
              <button type="button" key={c} className="chip on" aria-label={t`Remove console ${name}`} onClick={() => toggle(c)}>
                {name} ×
              </button>
            );
          })}
          {/* Picking one adds it; the choice goes back to the prompt. */}
          <select className="add-console" aria-label={t`Add a console`} value="" onChange={(e) => e.target.value && toggle(e.target.value)}>
            <option value="">{t`Add a console…`}</option>
            {brands.map(({ brand, label, consoles }) => (
              <optgroup key={brand} label={label}>
                {consoles
                  .filter((c) => !chosen.includes(c.id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {consoleNames[c.id] ?? c.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </div>
        {own && (
          <button type="button" className="link-button" onClick={reset}>
            <Trans>Use the catalog&apos;s consoles</Trans>
          </button>
        )}
      </div>
    </section>
  );
}

/** An app's tags with a typed one added: within what a tag and an app may have, and not one it has already. */
export const withTag = (tags: string[], input: string) => {
  const tag = input.trim().slice(0, 50);
  return tag && !tags.some((t) => t.toLowerCase() === tag.toLowerCase()) && tags.length < 20 ? [...tags, tag] : tags;
};

/** The player's playlists the app is on (or a new one), and their own tags on it. */
export function Tags({ id }: { id: string }) {
  const { library, collections, setTags, catalog, settings, setSettings, consoleNames } = useLauncher();
  const tags = library.find((i) => i.id === id)?.overrides?.tags ?? [];
  const theirs = hideableTags(catalog[id], settings.hiddenTags, consoleNames);
  const [input, setInput] = useState("");
  const has = (tag: string) => tags.some((t) => t.toLowerCase() === tag.toLowerCase());
  const toggle = (tag: string) => setTags(id, has(tag) ? tags.filter((t) => t.toLowerCase() !== tag.toLowerCase()) : [...tags, tag]);
  return (
    <section className="tags" aria-label={t`Playlists and tags`}>
      <div className="tag-field">
        <span className="field-label">
          <Trans>Playlists</Trans>
        </span>
        <div className="chips">
          <PlaylistChoices id={id} playlists={collections.filter((c) => !c.follows)} />
        </div>
      </div>
      <form
        className="tag-field"
        onSubmit={(e) => {
          e.preventDefault();
          const next = withTag(tags, input);
          if (next !== tags) setTags(id, next);
          setInput("");
        }}
      >
        <span className="field-label">
          <Trans>Your tags</Trans>
        </span>
        <div className="chips">
          {tags.map((tag) => (
            <button type="button" key={tag} className="chip on" aria-label={t`Remove tag ${tag}`} onClick={() => toggle(tag)}>
              {tag} ×
            </button>
          ))}
          <input aria-label={t`Add a tag`} placeholder={t`Add a tag…`} value={input} onChange={(e) => setInput(e.target.value)} />
        </div>
      </form>
      {theirs.length > 0 && (
        <div className="tag-field">
          <span className="field-label">
            <Trans comment="Label on an app's page, over the tags the catalog gave it">From the catalog</Trans>
          </span>
          <div className="chips">
            {theirs.map((tag) => {
              const off = hiddenOnApp(settings.hiddenTags, id, tag);
              const name = tagLabel(tag);
              return (
                <button
                  type="button"
                  key={tag}
                  className={off ? "chip" : "chip on"}
                  aria-pressed={!off}
                  aria-label={off ? t`Show the catalog's tag ${name} on this app` : t`Hide the catalog's tag ${name} on this app`}
                  onClick={() => setSettings((s) => ({ ...s, hiddenTags: hideOnApp(s.hiddenTags, id, tag, !off) }))}
                >
                  {name}
                  {!off && " ×"}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
