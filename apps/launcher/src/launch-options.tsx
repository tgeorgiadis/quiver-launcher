/**
 * Launch options for an installed app, for when the launcher's own choice
 * isn't right: which of its programs starts it, whether it runs directly,
 * through Wine or through a Proton (Linux), and launch options written the
 * way Steam takes them. Play, desktop shortcuts and Steam shortcuts all use them.
 */
import { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { FaWindows } from "react-icons/fa6";
import { t } from "@lingui/core/macro";
import { SettingsHeading } from "./settings-heading";
import { Trans } from "@lingui/react/macro";
import { PanelFormHead } from "./detail";
import { native, type LaunchOptions, type Proton, type WindowsRunner } from "./native";
import { useLauncher } from "./store";

type Runner = LaunchOptions["runner"];

const runnerValue = (runner: Runner) => (!runner ? "" : runner.kind === "proton" ? `proton:${runner.path}` : runner.kind);
const runnerFrom = (value: string): Runner =>
  value === "direct" || value === "wine" ? { kind: value } : value.startsWith("proton:") ? { kind: "proton", path: value.slice(7) } : undefined;
/**
 * Whether an app's program is a Windows one, which on Linux runs through Wine or a Proton: the program the player
 * chose, by its name as launch reads it, else the release they installed. Only then is there a runner to choose.
 */
export const windowsProgram = (executable: string | undefined, wine: boolean | undefined) => (executable ? /\.(exe|bat)$/i.test(executable) : Boolean(wine));
/**
 * Whether the program the player chose is outside the app's folder, kept by its full path: a game the app's own
 * installer put on another drive, say. Moving, renaming, updating and uninstalling the app leave it where it is. An
 * app the player added (`program`) always keeps a full path, and has no folder of Quiver's.
 */
export const outsideFolder = (executable: string | undefined, program?: string) => Boolean(executable && !program && /^([a-z]:[\\/]|[\\/])/i.test(executable));
/** A file's name, from its path on any system. */
const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
/** A Proton's name from its folder. */
const folderName = (path: string) => path.replace(/[/\\]+$/, "").split(/[/\\]/).pop() || path;

/**
 * What runs a program, as a dropdown: Automatic first, saying what it runs Windows programs with (`automatic`), then
 * Wine, each Proton found, and another Proton the player picks. `direct`: running the program itself, for one app.
 */
export function RunnerSelect({ value, onChange, onError, automatic, direct }: { value: Runner; onChange: (runner: Runner) => void; onError: (error: string) => void; automatic: string; direct?: boolean }) {
  const [protons, setProtons] = useState<Proton[]>([]);
  useEffect(() => {
    native.listProtons().then(setProtons, () => setProtons([]));
  }, []);
  const pick = (choice: string) => {
    if (choice !== "other") return onChange(runnerFrom(choice));
    native.pickProton().then(
      (path) => path && onChange({ kind: "proton", path }),
      (e) => onError(String(e)),
    );
  };
  const listed = value?.kind === "proton" && !protons.some((p) => p.path === value.path) ? [...protons, { name: folderName(value.path), path: value.path }] : protons;
  return (
    <select aria-label={t`Run with`} value={runnerValue(value)} onChange={(e) => pick(e.target.value)}>
      <option value="">{automatic}</option>
      {direct && <option value="direct">{t`Nothing, run it directly`}</option>}
      <option value="wine">Wine</option>
      {listed.map((p) => (
        <option key={p.path} value={`proton:${p.path}`}>
          {p.name}
        </option>
      ))}
      <option value="other">{t`Another Proton…`}</option>
    </select>
  );
}

/** What Automatic runs Windows programs with here, by name: a Proton Steam has, else Wine; null with neither, undefined until known. */
export function useAutomaticRunner() {
  const { config } = useLauncher();
  const [name, setName] = useState<string | null>();
  // Only Linux runs Windows programs through a runner: elsewhere there's nothing to look for.
  const linux = config.os === "linux";
  useEffect(() => {
    if (linux) native.automaticRunner().then(setName, () => setName(null));
  }, [linux]);
  return name;
}

/** A runner Settings set, by name. */
const runnerName = (runner: NonNullable<Runner>) => (runner.kind === "proton" ? folderName(runner.path) : runner.kind === "wine" ? "Wine" : t`Nothing, run it directly`);

/** Automatic's line in a Run with dropdown, saying what it runs Windows programs with. */
const automaticLine = (name: string | null | undefined) =>
  name === undefined ? t`Automatic` : name === null ? t`Automatic (no Proton or Wine found)` : t`Automatic: ${name}`;

/** One app's Run with: its first line is what Settings runs Windows programs with, which the app keeps to unless it has its own. */
function AppRunner({ value, onChange, onError, defaultRunner }: { value: Runner; onChange: (runner: Runner) => void; onError: (error: string) => void; defaultRunner?: WindowsRunner }) {
  const automatic = useAutomaticRunner();
  const name = defaultRunner && runnerName(defaultRunner);
  const first = name ? t({ message: `As in Settings: ${name}`, comment: "Run with: the runner chosen in Settings for every Windows app" }) : automaticLine(automatic);
  return <RunnerSelect value={value} onChange={onChange} onError={onError} automatic={first} direct />;
}

/** Settings' Run with for every Windows program on Linux, where an app has none of its own (Launch options). */
export function WindowsRunnerSetting() {
  const { config, settings, setSettings } = useLauncher();
  const automatic = useAutomaticRunner();
  const [error, setError] = useState<string | null>(null);
  if (config.os !== "linux") return null;
  return (
    <section className="settings-section" aria-label={t`Windows apps`}>
      <SettingsHeading
        icon={<FaWindows size={16} aria-hidden="true" />}
        title={<Trans>Windows apps</Trans>}
        summary={t({ message: "Run Windows apps on this computer", comment: "Settings: short description under the Windows apps heading" })}
        details={t({ message: "How apps made for Windows run on this computer: with a Proton that Steam has, with Wine, or with another runner. Each app's own launch options can choose another.", comment: "Settings: description under the Windows apps heading, while it's open" })}
      />
      <label>
        <Trans>Run with</Trans>{" "}
        <RunnerSelect
          value={settings.windowsRunner}
          onChange={(runner) => (setError(null), setSettings({ ...settings, windowsRunner: runner?.kind === "direct" ? undefined : runner }))}
          onError={setError}
          automatic={automaticLine(automatic)}
        />
      </label>
      <p className="muted">
        <Trans>Automatic uses a Proton that Steam has, which comes with what most games need, or Wine where there's no Proton. An app's own launch options can choose another.</Trans>
      </p>
      {error && <p className="job-error">{error}</p>}
    </section>
  );
}

export function LaunchOptionsButton({ id }: { id: string }) {
  const { installs, config, settings, setLaunch } = useLauncher();
  const install = installs[id];
  const [open, setOpen] = useState(false);
  const [executable, setExecutable] = useState<string | undefined>();
  const [runner, setRunner] = useState<Runner>();
  const [command, setCommand] = useState("");
  const [prefix, setPrefix] = useState("");
  // A prefix Quiver Launcher 3 kept in the app's folder, to offer: where it is, and whether it's Wine's own.
  const [oldPrefix, setOldPrefix] = useState<[string, boolean] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The executable Quiver starts when the player chooses none, to name it: undefined until known, null when it picks no file.
  const [found, setFound] = useState<string | null>();
  const linux = config.os === "linux";
  useEffect(() => {
    if (!open || !install) return;
    let current = true;
    setFound(install.program);
    if (!install.program)
      native.foundProgram(install.folder, install.dir, install.executables, Boolean(install.wine)).then(
        (path) => current && setFound(path ?? null),
        () => current && setFound(null),
      );
    setOldPrefix(null);
    if (linux) native.oldPrefix(install.folder, install.dir).then((old) => current && setOldPrefix(old), () => {});
    return () => void (current = false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || !install) return;
    setExecutable(install.launch?.executable);
    setRunner(install.launch?.runner);
    setCommand(install.launch?.command ?? "");
    setPrefix(install.launch?.prefix ?? "");
    setError(null);
    // What's saved fills the form as it opens.
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!install) return null;
  const set = Boolean(install.launch);
  if (!open)
    return (
      <button className="panel-action opens" onClick={() => setOpen(true)}>
        <SlidersHorizontal size={16} aria-hidden="true" /> <Trans>Launch options</Trans>
        {set && (
          <span className="action-note">
            {" "}
            <Trans comment="Beside Launch options: the player changed them">(changed)</Trans>
          </span>
        )}
      </button>
    );
  const choose = () => {
    setError(null);
    native.pickExecutable(install.folder, install.dir, install.program).then(
      (path) => path && setExecutable(path),
      (e) => setError(String(e)),
    );
  };
  const name = found ? fileName(found) : "";
  const unclosed = (command.match(/"/g)?.length ?? 0) % 2 === 1 || (command.match(/'/g)?.length ?? 0) % 2 === 1;
  // A Linux program runs as itself: a runner would only break it, so there's none to choose, and none is kept.
  // The one Quiver finds counts too: an app that came from Quiver Launcher 3 isn't marked as a Windows build.
  const runs = linux && windowsProgram(executable ?? found ?? undefined, install.wine);
  // Run directly, it has no prefix.
  const prefixed = runs && runner?.kind !== "direct";
  const choosePrefix = () => {
    setError(null);
    native.pickFolder(t`Choose a Wine prefix folder`, prefix.startsWith("/") ? prefix : undefined).then(
      (path) => path && setPrefix(path),
      (e) => setError(String(e)),
    );
  };
  return (
    <form
      className="panel-form launch-options"
      aria-label={t`Launch options`}
      onSubmit={(e) => {
        e.preventDefault();
        if (unclosed) return;
        setLaunch(id, { executable, runner: runs ? runner : undefined, prefix: (prefixed && prefix.trim()) || undefined, command: command.trim() || undefined });
        setOpen(false);
      }}
    >
      <PanelFormHead title={t`Launch options`} onClose={() => setOpen(false)} />
      <div className="launch-program">
        <span className="field-label">
          <Trans>Executable</Trans>
        </span>
        <p className="muted">
          {executable ? (
            <Trans>
              Quiver will launch <code>{executable}</code> when you press Play.
            </Trans>
          ) : found ? (
            <Trans>
              Quiver will launch <code title={found}>{name}</code> when you press Play. You can choose another executable to run instead.
            </Trans>
          ) : found === null ? (
            t`Choose the executable you want Quiver to run. It can be in any folder or drive.`
          ) : (
            "\u00a0"
          )}
        </p>
        {outsideFolder(executable, install.program) && (
          <p className="muted small">
            <Trans>This file is outside the app&apos;s folder, so Quiver never moves or deletes it.</Trans>
          </p>
        )}
        <div className="row">
          <button type="button" onClick={choose}>
            <Trans>Choose executable…</Trans>
          </button>
          {executable && (
            <button type="button" onClick={() => setExecutable(undefined)}>
              <Trans>Let Quiver choose</Trans>
            </button>
          )}
        </div>
      </div>
      {runs && (
        <label>
          <span className="field-label">
            <Trans>Run with</Trans>
          </span>
          <AppRunner value={runner} onChange={(r) => (setError(null), setRunner(r))} onError={setError} defaultRunner={settings.windowsRunner} />
        </label>
      )}
      {prefixed && (
        <div className="launch-prefix">
          <label>
            <span className="field-label">
              <Trans>Wine prefix</Trans>
            </span>
            <input aria-label={t`Wine prefix`} placeholder={t`Quiver's own folder for this app`} value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </label>
          <span className="muted small">
            <Trans>The folder where Wine or Proton keeps this app&apos;s Windows files and settings. Leave it empty to use Quiver&apos;s own.</Trans>
          </span>
          <div className="row">
            <button type="button" onClick={choosePrefix}>
              <Trans>Choose folder…</Trans>
            </button>
            {oldPrefix && oldPrefix[0] !== prefix.trim() && (
              <button
                type="button"
                onClick={() => {
                  setPrefix(oldPrefix[0]);
                  // Wine's own prefix runs with Wine; a Proton's with the Proton chosen, as long as it's one.
                  if (oldPrefix[1]) setRunner({ kind: "wine" });
                  else if (runner?.kind === "wine") setRunner(undefined);
                }}
              >
                <Trans comment="Launch options: fills in the Wine prefix folder that Quiver Launcher 3 made for this app">Use the one from Quiver Launcher 3</Trans>
              </button>
            )}
          </div>
        </div>
      )}
      <label>
        <span className="field-label">
          <Trans>Launch flags</Trans>
        </span>
        <input
          aria-label={t`Launch flags`}
          placeholder={linux ? t`e.g. gamemoderun %command% --fullscreen` : t`e.g. --fullscreen`}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
        />
        <span className="muted small">
          <Trans>These go after the executable. To put the executable somewhere else, write %command% there. NAME=value at the start sets an environment variable.</Trans>
        </span>
      </label>
      {unclosed && (
        <p className="job-error">
          <Trans>A quote isn&apos;t closed.</Trans>
        </p>
      )}
      {error && (
        <p className="job-error" role="status">
          {error}
        </p>
      )}
      <div className="row">
        <button className="primary">
          <Trans>Save</Trans>
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          <Trans>Cancel</Trans>
        </button>
        {set && (
          <button type="button" onClick={() => (setLaunch(id, {}), setOpen(false))}>
            <Trans comment="Puts the launch options back as Quiver chose them">Reset</Trans>
          </button>
        )}
      </div>
    </form>
  );
}
