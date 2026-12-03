/**
 * Downloads: Update all (when there are updates), then what's
 * downloading, waiting, failed, and finished this session. A plays a finished
 * game or retries a failed one; X updates all, or (held) takes a waiting
 * download out of the queue. One already downloading can't be stopped (as upstream).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Download, RefreshCw } from "lucide-react";
import { plural, t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useTv, useInputHandler } from "../context";
import { SourcedImage, cardSources } from "@quiverlauncher/ui";
import type { TvApp } from "../bridge";
import type { InputAction } from "../input/actions";
import type { ButtonHint } from "../input/router";
import { versionLabel } from "../../versions";
import { glideIntoView } from "./glide";
import { CANCEL_HOLD_MS, HINT, useTileActions, type Back } from "./tileActions";
import { downloadRows, type DownloadRow } from "./lists";

/** "Finished this session" counts from when the launcher started. */
const SESSION_START = Date.now();

type Props = {
  onFocus: (app: TvApp | null) => void;
  onGlobal: (action: InputAction) => boolean;
  back?: Back;
  onDetails: (app: TvApp) => void;
};

function statusOf(row: Extract<DownloadRow, { kind: "app" }>) {
  const { app, status } = row;
  if (status === "active") {
    if (app.phase === "installing") return t`Installing…`;
    // Behind others while Settings' Downloads at once is reached.
    if (app.phase === "waiting") return t`Waiting its turn`;
    if (app.progress === null) return t`Downloading…`;
    const percent = Math.round(app.progress * 100);
    return t`Downloading ${percent}%`;
  }
  if (status === "queued") return t`Waiting for the download ahead`;
  if (status === "failed") return app.error ?? t({ message: "Failed", comment: "A download that didn't finish, when there's no message saying why" });
  const version = versionLabel(app.installedVersion);
  return t({ message: `Installed ${version}`, comment: "A finished download: the version now installed, as in Installed v1.2" });
}

function hintsFor(row: DownloadRow | undefined, back?: Back): ButtonHint[] {
  const hints: ButtonHint[] = [];
  if (row?.kind === "updateAll") hints.push({ action: "secondary", label: t`Update all` });
  else if (row?.status === "done") hints.push({ action: "accept", label: HINT.play() });
  else if (row?.status === "failed") hints.push({ action: "accept", label: row.app.installedVersion ? HINT.play() : HINT.retry() });
  else if (row?.status === "queued") hints.push({ action: "secondary", label: HINT.cancel(), hold: true });
  if (row?.kind === "app") hints.push({ action: "details", label: HINT.details() });
  if (back) hints.push({ action: "back", label: back.label });
  return hints;
}

export function Downloads({ onFocus, onGlobal, back, onDetails }: Props) {
  const { bridge } = useTv();
  const actions = useTileActions(() => {});
  const rows = useMemo(() => downloadRows(bridge.apps, SESSION_START), [bridge.apps]);
  // Focus follows the row's app, not its place: rows move as downloads finish.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const keyOf = (r: DownloadRow) => (r.kind === "updateAll" ? "updateAll" : r.app.id);
  const found = rows.findIndex((r) => keyOf(r) === focusKey);
  const index = found >= 0 ? found : 0;
  const row = rows[index];
  const app = row?.kind === "app" ? row.app : null;

  useEffect(() => onFocus(app), [app, onFocus]);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) glideIntoView(list.current, list.current.querySelector(".tv-dl-row.focused"));
  }, [index]);

  const move = (to: number) => rows[to] && setFocusKey(keyOf(rows[to]));
  const act = (r: DownloadRow | undefined, action: InputAction) => {
    if (!r) return;
    if (r.kind === "updateAll") {
      if (action === "secondary" || action === "accept") actions.updateAll(r.apps);
    } else if (action === "accept" && (r.status === "done" || r.status === "failed")) actions.primary(r.app);
    else if (action === "details") onDetails(r.app);
  };

  useInputHandler({
    onAction(action) {
      if (onGlobal(action)) return;
      if (action === "up") move(index - 1);
      else if (action === "down") move(index + 1);
      else if (action === "back") back?.go();
      else act(row, action);
    },
    holdFor: (action) => (action === "secondary" && row?.kind === "app" && row.status === "queued" ? CANCEL_HOLD_MS : undefined),
    onHold: (action) => action === "secondary" && actions.cancel(app),
    hints: () => hintsFor(row, back),
  });

  if (!rows.length) {
    return (
      <div className="tv-empty">
        <h2>
          <Trans>Nothing downloading</Trans>
        </h2>
        <p>
          <Trans>Games you get in Discover, and updates, download here.</Trans>
        </p>
      </div>
    );
  }

  return (
    <div className="tv-downloads" ref={list}>
      {rows.map((r, i) => {
        const focused = i === index;
        const click = () => {
          move(i);
          act(r, r.kind === "updateAll" ? "secondary" : "accept");
        };
        if (r.kind === "updateAll") {
          const count = r.apps.length;
          return (
            <div key="updateAll" className={`tv-dl-row update-all${focused ? " focused" : ""}`} onMouseMove={() => move(i)} onClick={click}>
              <span className="tv-dl-icon">
                <RefreshCw aria-hidden="true" />
              </span>
              <span className="tv-dl-text">
                <strong>
                  <Trans>Update all</Trans>
                </strong>
                <span>{plural(count, { one: "# game has an update", other: "# games have updates" })}</span>
              </span>
            </div>
          );
        }
        const Icon = r.status === "done" ? CheckCircle2 : r.status === "failed" ? AlertTriangle : r.status === "queued" ? Clock : Download;
        return (
          <div key={r.app.id} className={`tv-dl-row ${r.status}${focused ? " focused" : ""}`} onMouseMove={() => move(i)} onClick={click}>
            {r.app.art.capsule ? <SourcedImage key={r.app.art.capsule} className="tv-dl-art" sources={cardSources(r.app.art.capsule, "96px")} alt="" onFail={() => {}} /> : <span className="tv-dl-art" />}
            <span className="tv-dl-text">
              <strong>{r.app.title}</strong>
              <span className="tv-dl-status">
                <Icon aria-hidden="true" />
                {statusOf(r)}
              </span>
              {r.status === "active" && (
                <span className={`tv-dl-progress${r.app.progress === null ? " indeterminate" : ""}`}>
                  <i style={{ width: `${(r.app.progress ?? 0.3) * 100}%` }} />
                </span>
              )}
            </span>
            {r.app.latestVersion && <span className="tv-dl-version">{versionLabel(r.app.latestVersion)}</span>}
          </div>
        );
      })}
    </div>
  );
}
