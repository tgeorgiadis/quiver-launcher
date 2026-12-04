/**
 * Settings, Saves, Custom games: every app in the library the player changed on its page (its name or pictures, the
 * files it installs from, its own folder, how it starts, its updates), with what they changed, and its page a click
 * away.
 */
import { SlidersHorizontal } from "lucide-react";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Artwork, cardSources } from "@quiverlauncher/ui";
import { SettingsGroup } from "./settings-heading";
import { OPEN_APP } from "./cloud-saves-page";
import { useLauncher, type Install, type LibraryItem } from "./store";

/** What the player changed of an app, in words; empty when nothing. */
function changes(item: LibraryItem, install?: Install) {
  const o = item.overrides;
  const launch = install?.launch;
  return [
    o?.name && t({ message: "Name", comment: "Settings → Saves → Custom games: what the player changed of an app" }),
    (o?.cover || Object.keys(o?.pictures ?? {}).length > 0) && t({ message: "Pictures", comment: "Settings → Saves → Custom games: what the player changed of an app" }),
    o?.consoles && t({ message: "Consoles", comment: "Settings → Saves → Custom games: what the player changed of an app" }),
    o?.releaseFiles && t({ message: "Release files", comment: "Settings → Saves → Custom games: what the player changed of an app" }),
    install?.dir && !install.inApps && t({ message: "Own folder", comment: "Settings → Saves → Custom games: the app is installed in a folder the player chose" }),
    (launch?.executable || launch?.runner || launch?.prefix || launch?.command) && t({ message: "Launch options", comment: "Settings → Saves → Custom games: what the player changed of an app" }),
    (install?.updates || install?.prereleases) && t({ message: "Updates", comment: "Settings → Saves → Custom games: what the player changed of an app" }),
  ].filter((c): c is string => Boolean(c));
}

export function CustomGames() {
  const { library, installs, catalog } = useLauncher();
  const games = library.flatMap((item) => {
    if (item.removed) return [];
    const changed = changes(item, installs[item.id]);
    return changed.length ? [{ item, changed, entry: catalog[item.id] }] : [];
  });
  return (
    <div className="custom-games" role="group" aria-label={t`Custom games`}>
      <SettingsGroup icon={<SlidersHorizontal size={16} aria-hidden="true" />} title={<Trans comment="Heading in Settings → Saves: the apps the player changed on their pages">Custom games</Trans>} />
      <p className="muted">
        {games.length ? (
          <Trans>The games you changed on their pages, such as their name, pictures, folder or how they start.</Trans>
        ) : (
          <Trans>Games you change on their pages, such as their name, pictures, folder or how they start, are listed here.</Trans>
        )}
      </p>
      {games.length > 0 && (
        <ul className="cloud-apps">
          {games.map(({ item, changed, entry }) => {
            const name = item.overrides?.name ?? entry?.projectName ?? item.slug;
            const art = entry?.artwork ?? entry?.libraryArt?.logo;
            return (
              <li key={item.id} className="cloud-app">
                <button type="button" className="cloud-app-row" disabled={!entry} onClick={() => entry && window.dispatchEvent(new CustomEvent(OPEN_APP, { detail: entry }))}>
                  <span className="cloud-app-icon">
                    <Artwork src={art} sources={art ? cardSources(art, "36px") : undefined} name={name} />
                  </span>
                  <span className="save-main">
                    <span>{name}</span>
                    <span className="save-note">{changed.join(" · ")}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
