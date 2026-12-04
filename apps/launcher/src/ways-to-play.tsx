/**
 * Ways to play, on an app's page: a pill beside "Based on" saying how many apps
 * play its game, with a list of them, best first by player feedback, so a
 * player sees at once whether there's a better one for them.
 */
import { useEffect, useState } from "react";
import { Check, Disc3, Layers, SquareArrowOutUpRight } from "lucide-react";
import { plural, t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { Entry, GameDetail } from "@quiverlauncher/api";
import { OS_ICONS, OS_NAMES } from "@quiverlauncher/ui";
import { CardArt } from "./library-view";
import { Popover } from "./library";
import { availableOn, useLauncher } from "./store";
import { byPlayerFeedback, feedbackScore, reportCount } from "./catalog";
import { answer, appKey, keptAnswer } from "./app-memory";

/** Fewer reports than this, and an app's share of "runs well" says too little to show, or to rank it top. */
export const ENOUGH_REPORTS = 5;

/** The share of players who said an app runs well, in whole percent; none without enough reports. */
export function runsWellShare(entry: Pick<Entry, "recommended" | "reportIssues" | "reportBroken">) {
  const total = reportCount(entry);
  return total >= ENOUGH_REPORTS ? Math.round((100 * entry.recommended) / total) : undefined;
}

/**
 * The apps that play a game, best first, those this computer can run before
 * those it can't; and the one players rate top, when it has enough reports and
 * is ahead of the next (not tied with it).
 */
export function waysToPlay(entries: Entry[], os: string) {
  const best = [...entries].sort(byPlayerFeedback);
  const [first, second] = best;
  const top = first && reportCount(first) >= ENOUGH_REPORTS && (!second || feedbackScore(first) > feedbackScore(second)) ? first.id : undefined;
  return {
    here: best.filter((e) => availableOn(e, os)),
    elsewhere: best.filter((e) => !availableOn(e, os)),
    top,
  };
}

/** A game's apps, kept for the session: the pill shows at once on an app's page opened again. */
const seen = new Map<string, GameDetail | null>();

type Launcher = Pick<ReturnType<typeof useLauncher>, "client" | "remember">;

/** `slug`'s game's apps: those kept, else asked once for everyone waiting, the game's page among them (app-memory.ts). */
function gameApps({ client, remember }: Launcher, slug: string): Promise<GameDetail | null> {
  if (seen.has(slug)) return Promise.resolve(seen.get(slug) ?? null);
  return answer(appKey.game(slug), () => client.game(slug)).then((d) => {
    seen.set(slug, d);
    if (d) remember(d.entries);
    return d;
  });
}

/**
 * The apps that play an app's game, asked ahead as the pointer or the focus rests on its card (App.tsx), so its page
 * shows how many ways there are to play with the rest, rather than a moment after.
 */
export function prefetchWaysToPlay(launcher: Launcher, entry: Pick<Entry, "games">) {
  if (entry.games.length === 1) gameApps(launcher, entry.games[0].slug).catch(() => {});
}

/** Asks for a game's page, with all its ways to play, from anywhere (App.tsx opens it): a library card's list of ports. */
export const OPEN_GAME = "quiver-open-game";
export const openGamePage = (game: { slug: string; title: string }) => window.dispatchEvent(new CustomEvent(OPEN_GAME, { detail: game }));

/** The apps that play `slug`'s game, once they've come. */
export function useGameApps(slug: string | undefined) {
  const launcher = useLauncher();
  const { client } = launcher;
  const [data, setData] = useState(() => (slug ? (seen.get(slug) ?? keptAnswer<GameDetail | null>(appKey.game(slug))) : undefined));
  useEffect(() => {
    if (!slug) return setData(undefined);
    if (seen.has(slug)) return setData(seen.get(slug));
    setData(undefined);
    let live = true;
    gameApps(launcher, slug).then(
      (d) => {
        if (live) setData(d);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [client, slug]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

/** Every platform in its place (app.css), the ones it doesn't run on see-through: a phone's (iOS where it has that and not Android), macOS, Linux, Windows. */
function WayPlatforms({ os }: { os: readonly string[] }) {
  const phone = os.includes("ios") && !os.includes("android") ? "ios" : "android";
  const on = [phone, "macos", "linux", "windows"].filter((id) => os.includes(id));
  const label = on.map((id) => OS_NAMES[id]).join(", ");
  return (
    <span className="platform-icons" role="img" aria-label={label} title={label}>
      {[phone, "macos", "linux", "windows"].map((id) => {
        const Icon = OS_ICONS[id];
        return <Icon key={id} data-os={id} data-off={os.includes(id) ? undefined : ""} aria-hidden />;
      })}
    </span>
  );
}

/** How a share of "runs well" looks: the colours the feedback summary uses. */
const tone = (share: number) => (share >= 80 ? "positive" : share >= 50 ? "caution" : "negative");

/** `far`: not for this computer, fainter till pointed at (app.css). */
function Way({ entry, current, top, installed, far, onOpen }: { entry: Entry; current: boolean; top: boolean; installed: boolean; far?: boolean; onOpen: () => void }) {
  const total = reportCount(entry);
  const share = runsWellShare(entry);
  return (
    <div className="port-row way-row" data-slug={entry.slug} data-current={current || undefined} data-top={top || undefined} data-far={far || undefined}>
      <button type="button" className="port-open" aria-current={current ? "page" : undefined} onClick={onOpen}>
        <CardArt entry={entry} image="icon" sizes="44px" />
        <span className="port-names">
          <span className="way-title">
            <strong>{entry.projectName}</strong>
            {installed && (
              <span className="way-tag installed">
                <Check size={11} strokeWidth={3} aria-hidden="true" />
                {t({ message: "Installed", context: "badge", comment: "On an app this computer has installed, in a list of a game's apps" })}
              </span>
            )}
          </span>
          {entry.developer?.name && <small>{entry.developer.name}</small>}
        </span>
        {/* Its feedback on two lines, on the right at a set distance from the edge (app.css). */}
        {share !== undefined ? (
          <span className={`way-feedback ${tone(share)}`}>
            <strong>{share}%</strong>
            <small>{t({ message: "Runs well", comment: "Under the share of players who said an app runs well, on a list of a game's apps" })}</small>
          </span>
        ) : total ? (
          <span className="way-feedback muted">
            <strong>{t({ message: "Too few", comment: "First line of Too few reports, on two lines on a list of a game's apps" })}</strong>
            <small>{t({ message: "reports", comment: "Second line of Too few reports, on two lines on a list of a game's apps" })}</small>
          </span>
        ) : (
          <span className="way-feedback muted">
            <strong>{t({ message: "Not rated", comment: "First line of Not rated yet, on two lines on a list of a game's apps" })}</strong>
            <small>{t({ message: "yet", comment: "Second line of Not rated yet, on two lines on a list of a game's apps" })}</small>
          </span>
        )}
        {/* How many reports, right of its feedback. */}
        <span className="way-reports">{total ? plural(total, { one: "# report", other: "# reports" }) : t`No reports yet`}</span>
        <WayPlatforms os={entry.supportedOS} />
      </button>
    </div>
  );
}

/**
 * The game's name, for an app based on one game: with other apps playing it too, one button with how many there are,
 * whose list starts with the game's page (all its ports); else just the game's name, which opens its page.
 */
export function WaysToPlay({ entry, onOpenApp, onOpenGame }: { entry: Entry; onOpenApp: (entry: Entry) => void; onOpenGame: (game: { slug: string; title: string }) => void }) {
  const { config, installs } = useLauncher();
  const game = entry.games.length === 1 ? entry.games[0] : undefined;
  const data = useGameApps(game?.slug);
  const entries = data?.entries ?? [];
  if (!game) return null;
  if (entries.length < 2)
    return (
      <button type="button" className="game-chip" data-game={game.slug} onClick={() => onOpenGame(game)}>
        {/* A disc: one game, where a stack would say there are more ways to play it. In the name's colour, with it under the pointer. */}
        <Disc3 size={13} className="game-chip-disc" aria-hidden="true" />
        {game.title}
      </button>
    );
  const { here, elsewhere, top } = waysToPlay(entries, config.os);
  const apps = entries.length;
  const title = game.title;
  const way = (close: () => void) => (e: Entry) => (
    <Way key={e.id} entry={e} current={e.id === entry.id} top={e.id === top} installed={Boolean(installs[e.id])} far={!availableOn(e, config.os)} onOpen={() => (close(), e.id !== entry.id && onOpenApp(e))} />
  );
  return (
    <Popover
      label={plural(apps, { one: "# way to play", other: "# ways to play" })}
      panelLabel={t`Ways to play ${title}`}
      role="group"
      className="game-chip ways-chip"
      panel="port-panel ways-panel"
      // The game's name, then the stack's icon and how many ways there are.
      icon={
        <>
          <span className="ways-game">{title}</span>
          <span className="ways-count" aria-hidden="true">
            <Layers size={13} />
            {apps}
          </span>
        </>
      }
    >
      {(close) => (
        <div className="port-list">
          <div className="ways-heading">
            <Layers size={13} aria-hidden="true" />
            {plural(apps, { one: "# result for this game", other: "# results for this game" })}
            {/* On the right of the same line: the game's page, with all its ports. */}
            <button type="button" className="ways-all-button" data-game={game.slug} onClick={() => (close(), onOpenGame(game))}>
              {t({ message: "Show all ports", comment: "First line of an app page's list of the apps that play its game: opens the game's page, with all of them" })}
              <SquareArrowOutUpRight size={14} aria-hidden="true" />
            </button>
          </div>
          {/* The open app in its place, on a highlight (app.css). */}
          {here.map(way(close))}
          {elsewhere.length > 0 && (
            <div className="ways-group" role="presentation">
              {config.os === "android" ? <Trans>Not for this device</Trans> : <Trans>Not for this computer</Trans>}
            </div>
          )}
          {elsewhere.map(way(close))}
          <div className="ways-foot">
            <span className="muted">{t`"Runs well" is the share of players who said it runs well for them.`}</span>
          </div>
        </div>
      )}
    </Popover>
  );
}
