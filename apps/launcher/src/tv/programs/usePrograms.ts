/**
 * A game that closed with an error or crashed right after it started (src-tauri/src/game_log.rs). One that said it
 * needs the player's own copy of the game (a ROM) opens the ROM dialog (RomDialog.tsx) and shows as the app's error,
 * in both modes; any other shows as the app's error in TV mode, where the desktop's report dialog
 * (game-report-prompt.tsx) is out of reach under it.
 */
import { useEffect, useRef } from "react";
import { t } from "@lingui/core/macro";
import { useLauncher } from "../../store";
import { native } from "../../native";
import { failureLine } from "../../game-report";
import { useTvMode } from "../mode";
import { romNeed } from "./romNeed";

export function useFailures() {
  const launcher = useLauncher();
  const tv = useTvMode();
  const latest = useRef({ launcher, tv: tv.open });
  latest.current = { launcher, tv: tv.open };

  useEffect(() => {
    const stop = native.onAppFailed((payload) => {
      const { launcher, tv } = latest.current;
      const { installs, fail, catalog, library, config } = launcher;
      const id = payload.id ?? Object.keys(installs).find((key) => installs[key].folder === payload.folder);
      if (!id) return;
      if (payload.rom) {
        // Before fail(): Notices leaves out the game the dialog is about.
        const entry = catalog[id];
        const title = library.find((i) => i.id === id)?.overrides?.name || entry?.projectName || entry?.name || t({ message: "This game", comment: "A game with no name known, as in “This game needs your own copy of the game”" });
        romNeed.set({ id, title, ...payload.rom });
        fail(id, payload.line ?? failureLine(payload, config.os));
      } else if (tv) {
        // What happened, and the game's own last word on it.
        const what = payload.kind === "message" ? payload.line ?? failureLine(payload, config.os) : `${failureLine(payload, config.os)}.${payload.line ? ` “${payload.line}”` : ""}`;
        fail(id, what);
      }
    });
    return () => void stop.then((s) => s());
  }, []);
}
