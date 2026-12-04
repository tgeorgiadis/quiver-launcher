/**
 * A picture behind the library's grid (library-background.tsx), as Quiver Launcher 3 had: a file to choose, its opacity
 * as it'll look over the page's background, and none. In Settings' Library look, as its Background section (library-view.tsx).
 * Not on a phone, whose picker gives a file without a path to read it by.
 */
import { useState } from "react";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@quiverlauncher/ui/controls";
import { useLauncher } from "./store";
import { native } from "./native";
import { PICTURE_OPACITY, useBackgroundImage } from "./library-background";
import { OptionText } from "./settings-heading";

/** Greyed out (`disabled`) unless the Background section's Picture is picked. */
export function BackgroundOptions({ disabled }: { disabled?: boolean }) {
  const { settings, setSettings } = useLauncher();
  const picture = settings.libraryBackground;
  const name = picture?.split(/[\\/]/).pop();
  const url = useBackgroundImage(picture);
  // A file it read but can't show.
  const [broken, setBroken] = useState<string>();
  const choose = async () => {
    // Opening where the last one was.
    const dir = picture && name ? picture.slice(0, -name.length) : undefined;
    const picked = await native.pickBackground(t`Choose a picture for the library's background`, dir).catch(() => null);
    if (picked) setSettings({ ...settings, libraryBackground: picked });
  };
  return (
    <fieldset className="view-fieldset" disabled={disabled}>
      {/* One row as a setting's, as Sounds' Music file: its short name and the file (or none) under it, the buttons on the right. */}
      <div className="steam-row-line">
        <OptionText
          name={<Trans comment="Setting: the picture shown behind the library's grid">Picture file</Trans>}
          description={name ?? <Trans comment="Under the Picture file setting, while no picture is chosen">None chosen. The List layout doesn't show it.</Trans>}
        />
        <div className="music-buttons">
          <Button onClick={() => void choose()}>{picture ? <Trans>Change…</Trans> : <Trans>Choose a picture…</Trans>}</Button>
          {picture && (
            <Button onClick={() => setSettings({ ...settings, libraryBackground: undefined })}>
              <Trans comment="Button: no background music, or no background picture">Remove</Trans>
            </Button>
          )}
        </div>
      </div>
      {url && broken !== url && (
        <div className="background-preview">
          {/* At full strength: the Opacity slider above sets how strongly it shows in the library. */}
          <img src={url} alt="" style={{ opacity: PICTURE_OPACITY }} onError={() => setBroken(url)} />
        </div>
      )}
      {picture && (url === null || (url && broken === url)) && (
        <p className="job-error" role="status">
          <Trans>Quiver couldn't show that picture. It may have been moved or deleted.</Trans>
        </p>
      )}
    </fieldset>
  );
}
