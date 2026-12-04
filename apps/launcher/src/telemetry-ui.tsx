/** Usage data in the window: starting it, the switch in Settings, and the first-run notice. */
import { useEffect } from "react";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { telemetryContext, useLauncher, type Settings } from "./store";
import { useAccount } from "./account";
import { native, type PadLabels } from "./native";
import { setTelemetryAccount, setTelemetryEnabled, setTelemetryLocal, startTelemetry, telemetryAvailable, track, useTelemetryChoice } from "./telemetry";
import { settingsSummary } from "./usage-summary";
import { OptionText, SettingsGroup } from "./settings-heading";
import { ChartNoAxesColumn } from "lucide-react";

let started = false;

/** Starts usage data once, following this computer's choice and, signed in, the account's. */
export function useTelemetrySetup() {
  const { config, settings, setSettings, githubToken } = useLauncher();
  const { ready, user } = useAccount();
  useEffect(() => setTelemetryLocal(!settings.telemetryOff, Boolean(settings.telemetryConsent)), [settings.telemetryOff, settings.telemetryConsent]);
  useEffect(() => {
    if (started) return;
    started = true;
    startTelemetry(telemetryContext(config));
    track("launcher_started", { first_run: !settings.launched });
    void native
      .screen()
      .catch(() => null)
      .then((screen) => track("settings_loaded", settingsSummary(settings, config, Boolean(githubToken), screen)));
    if (!settings.launched) setSettings({ ...settings, launched: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Each kind of controller once per launch: its kind, as a controller's own name can be one the player gave it.
  useEffect(() => {
    if (!telemetryAvailable()) return;
    const seen = new Set<string>();
    const note = (labels: PadLabels | null) => {
      if (!labels || seen.has(labels.kind)) return;
      seen.add(labels.kind);
      track("gamepad_connected", { kind: labels.kind });
    };
    void native.controllerLabels().then(note, () => {});
    const off = native.onControllerLabels(note);
    return () => void off.then((stop) => stop());
  }, []);
  useEffect(
    () => setTelemetryAccount(!ready ? undefined : user && { optOut: Boolean(user.analyticsOptOut) }),
    [ready, Boolean(user), user?.analyticsOptOut], // eslint-disable-line react-hooks/exhaustive-deps
  );
}

/** The switch: on or off here, and on the account too while signed in, as on the website. */
export function useTelemetrySwitch() {
  const { settings, setSettings } = useLauncher();
  const { user, setAnalytics } = useAccount();
  const choice = useTelemetryChoice();
  const setEnabled = (enabled: boolean, more: Partial<Settings> = {}) => {
    setSettings({ ...settings, telemetryOff: enabled ? undefined : true, telemetryConsent: enabled ? true : undefined, ...more });
    setTelemetryEnabled(enabled);
    // Turned off, this goes nowhere, as it should.
    if (enabled) track("usage_data_enabled", { via: more.telemetryNoticeSeen ? "notice" : "settings" });
    if (user) void setAnalytics(enabled).catch(() => {});
  };
  return { ...choice, setEnabled };
}

/**
 * In Settings → General → Behavior, under its own group title: a switch like the others there, its description under
 * its name. (Loose under the parts' list, its long description once stretched that list across a wide window.)
 */
export function TelemetrySetting() {
  const { available, enabled, signedIn, setEnabled } = useTelemetrySwitch();
  if (!available) return null;
  return (
    <>
      <SettingsGroup icon={<ChartNoAxesColumn size={16} aria-hidden="true" />} title={t`Usage data`} />
      <label className="toggle">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <OptionText
          name={<Trans>Send usage data</Trans>}
          description={
            <>
              <Trans>Helps improve Quiver Launcher: which screens and features get used, and errors. Never your files or folders.</Trans>{" "}
              <Trans>It isn&apos;t linked to your Quiver account.</Trans>
              {signedIn && (
                <>
                  {" "}
                  <Trans>You&apos;re signed in, so this follows your Quiver account&apos;s setting, as on quiverlauncher.com.</Trans>
                </>
              )}
            </>
          }
        />
      </label>
    </>
  );
}

/**
 * Once, on the first start: what's sent, and the way to turn it off. Where the player must say yes first, it asks
 * until they answer, whatever an earlier version told them. Above the list, never over it.
 */
export function TelemetryNotice() {
  const { settings, setSettings } = useLauncher();
  const { available, enabled, ask, setEnabled } = useTelemetrySwitch();
  if (ask)
    return (
      <div className="banner telemetry-notice" role="status" aria-label={t`Usage data`}>
        <p>
          <Trans>Can Quiver Launcher send usage data to help improve it? It isn&apos;t linked to your Quiver account, and nothing is sent unless you allow it. You can change this in Settings.</Trans>
        </p>
        <button className="primary" onClick={() => setEnabled(true, { telemetryNoticeSeen: true })}>
          <Trans comment="Allow usage data to be sent">Allow</Trans>
        </button>
        <button onClick={() => setEnabled(false, { telemetryNoticeSeen: true })}>
          <Trans comment="Don't send usage data">Don&apos;t allow</Trans>
        </button>
      </div>
    );
  if (!available || !enabled || settings.telemetryNoticeSeen) return null;
  return (
    <div className="banner telemetry-notice" role="status" aria-label={t`Usage data`}>
      <p>
        <Trans>Quiver Launcher sends usage data to help improve it. It isn&apos;t linked to your Quiver account. You can turn this off in Settings.</Trans>
      </p>
      <button className="primary" onClick={() => setSettings({ ...settings, telemetryNoticeSeen: true })}>
        <Trans comment="Accept the usage data notice">OK</Trans>
      </button>
      <button onClick={() => setEnabled(false, { telemetryNoticeSeen: true })}>
        <Trans comment="Turn usage data off">Turn off</Trans>
      </button>
    </div>
  );
}
