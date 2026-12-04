/**
 * Quiver Launcher updating itself: checked when it starts and from Settings,
 * offered in a banner above the list with its notes a click away, and installed
 * in one click where this copy can update itself (otherwise the release page opens).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { NotesDialog } from "./detail";
import { native, type LauncherUpdate } from "./native";
import { useLauncher } from "./store";
import { IconRain } from "./icon-rain";
import { captureFailure, failureKind, reasonOf, track } from "./telemetry";
import { versionLabel } from "./versions";

type State = {
  available: LauncherUpdate | null;
  checking: boolean;
  /** Settings asked, and there's nothing newer. */
  upToDate: boolean;
  dismissed: boolean;
  installing: { done: number; total?: number | null } | null;
  error: string | null;
};

let state: State = { available: null, checking: false, upToDate: false, dismissed: false, installing: null, error: null };
const listeners = new Set<() => void>();
const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
};
const useUpdateState = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );

async function check(preview: boolean, asked: boolean) {
  set({ checking: true, error: null, upToDate: false });
  try {
    const available = await native.checkUpdate(preview);
    set({ available, upToDate: asked && !available, dismissed: asked ? false : state.dismissed });
  } catch (e) {
    // A check that fails on its own is quiet; one the player asked for says why.
    if (asked) set({ error: String(e) });
    captureFailure("launcher_update_check", e, { asked });
  } finally {
    set({ checking: false });
  }
}

async function install(version: string) {
  set({ installing: { done: 0 }, error: null });
  const off = native.onUpdateProgress((p) => set({ installing: p }));
  track("launcher_update_started", { to: version });
  try {
    // On success this copy closes and the new one starts.
    await native.installUpdate(version);
  } catch (e) {
    set({ installing: null, error: String(e) });
    track("launcher_update_failed", { to: version, reason: reasonOf(e), error: failureKind(e) });
    captureFailure("launcher_update", e, { version });
  } finally {
    void off.then((stop) => stop());
  }
}

/** Checks once when the launcher starts. */
export function useUpdateCheck() {
  const { settings } = useLauncher();
  useEffect(() => void check(Boolean(settings.previewUpdates), false), []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The launcher's own update, for Downloads: what's out, and installing it. */
export function useLauncherUpdate() {
  const { available, installing, error } = useUpdateState();
  return { available, installing, error, install };
}

const percent = (p: { done: number; total?: number | null }) => (p.total ? Math.floor((p.done / p.total) * 100) : null);

/** The update's page on GitHub, from its notes, as a release's card says it. */
function ReleasePageButton({ update }: { update: LauncherUpdate }) {
  const version = versionLabel(update.version);
  const host = "GitHub";
  return (
    <button type="button" className="changelog-other" onClick={() => void native.openUrl(update.url)}>
      <Trans>
        View {version} on {host}
      </Trans>
    </button>
  );
}

/**
 * The update's notes, over the page: the banner's What's new and Downloads' See changelog.
 * Update now at the end where this copy can update itself; otherwise its page is the way on.
 */
export function LauncherNotes({ update, onClose }: { update: LauncherUpdate; onClose: () => void }) {
  const { error } = useUpdateState();
  const name = "Quiver Launcher";
  return (
    <NotesDialog
      title={t`What's new in ${name}`}
      releases={[{ version: update.version, notes: update.notes }]}
      other={<ReleasePageButton update={update} />}
      update={
        update.manual ? undefined : (
          <button type="button" className="primary" onClick={() => (onClose(), void install(update.version))}>
            {error ? t`Try again` : t`Update now`}
          </button>
        )
      }
      onClose={onClose}
    />
  );
}

/** Above the list while an update is waiting. */
export function UpdateBanner() {
  const { available, dismissed, installing, error } = useUpdateState();
  const [reading, setReading] = useState(false);
  if (!available || dismissed) return null;
  const version = available.version;
  const done = installing && percent(installing);
  return (
    <div className="banner launcher-update" role="status" aria-label={t`Launcher update`}>
      {installing ? (
        <p>
          {done === null
            ? t`Updating to ${version}… Quiver Launcher restarts when it's done.`
            : t`Updating to ${version}… ${done}% Quiver Launcher restarts when it's done.`}
        </p>
      ) : (
        <>
          <p>
            {available.preview ? t`A preview of Quiver Launcher ${version} is out.` : t`Quiver Launcher ${version} is out.`}
            {available.manual ? ` ${available.manual}` : ""}
            {error && <span className="job-error"> {error}</span>}
          </p>
          {available.manual ? (
            <button className="primary" onClick={() => void native.openUrl(available.url)}>
              <Trans>Open the release page</Trans>
            </button>
          ) : (
            <>
              <button className="primary" onClick={() => void install(available.version)}>
                {error ? t`Try again` : t`Update now`}
              </button>
              <button onClick={() => setReading(true)}>
                <Trans>What&apos;s new</Trans>
              </button>
            </>
          )}
          <button onClick={() => set({ dismissed: true })}>
            <Trans>Not now</Trans>
          </button>
          {reading && <LauncherNotes update={available} onClose={() => setReading(false)} />}
        </>
      )}
    </div>
  );
}

/**
 * Settings: Quiver Launcher's version with a way to check for a newer one beside it, then preview updates; the first
 * of App updates (app-updates.tsx).
 */
/** The directions of the lines bursting out of the version number as it's clicked. */
const BURST = [0, 45, 90, 135, 180, 225, 270, 315];

export function UpdateSettings() {
  const { config, settings, setSettings } = useLauncher();
  const { available, checking, upToDate, error, dismissed } = useUpdateState();
  const version = config.version;
  const newer = available?.version;
  // Clicks on the version number, each within a moment of the last: the third starts the icons falling.
  const [clicks, setClicks] = useState({ count: 0, at: 0 });
  const [raining, setRaining] = useState(false);
  // Its burst plays once by itself each time it comes into sight: Quiver updates opened, in two columns or three.
  const versionButton = useRef<HTMLButtonElement>(null);
  const [seenAt, setSeenAt] = useState(0);
  useEffect(() => {
    const el = versionButton.current;
    if (!el) return;
    const watch = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && setSeenAt(Date.now()));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const burstAt = Math.max(clicks.at, seenAt);
  const stopRain = useCallback(() => setRaining(false), []);
  const clicked = () => {
    const now = Date.now();
    const count = now - clicks.at < 1500 ? clicks.count + 1 : 1;
    setClicks({ count: count >= 3 ? 0 : count, at: now });
    if (count >= 3) setRaining(true);
  };
  return (
    <>
      <div className="version-row">
        {/* Not text to select, but to click: three times, and something falls (icon-rain.tsx). */}
        <button ref={versionButton} type="button" className="version-number" onClick={clicked}>
          <Trans>Version {version}</Trans>
          {/* A burst of lines round it at each click, drawn again each time (a new key). */}
          {burstAt > 0 && (
            <span key={burstAt} className="version-burst" aria-hidden="true">
              {BURST.map((a, i) => (
                <span key={i} style={{ "--a": `${a}deg`, "--reach": i % 2 ? "34px" : "46px" } as CSSProperties} />
              ))}
            </span>
          )}
        </button>
        {raining && <IconRain onDone={stopRain} />}
        <button disabled={checking} onClick={() => void check(Boolean(settings.previewUpdates), true)}>
          {checking ? t`Checking…` : t`Check for updates`}
        </button>
      </div>
      <label className="toggle">
        <input
          type="checkbox"
          checked={Boolean(settings.previewUpdates)}
          onChange={(e) => setSettings({ ...settings, previewUpdates: e.target.checked })}
        />
        <Trans>Include preview updates</Trans>
      </label>
      {upToDate && (
        <p role="status">
          <Trans>You have the newest version.</Trans>
        </p>
      )}
      {available && !dismissed && (
        <p role="status">
          <Trans>{newer} is ready to install: see the banner above the list.</Trans>
        </p>
      )}
      {error && !available && (
        <p className="job-error" role="status">
          {error}
        </p>
      )}
    </>
  );
}
