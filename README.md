# Quiver Launcher

[![Download](https://img.shields.io/github/v/release/tgeorgiadis/quiver-launcher?label=Download)](https://github.com/tgeorgiadis/quiver-launcher/releases)
[![Windows](https://img.shields.io/badge/Windows-0078D4)](https://github.com/tgeorgiadis/quiver-launcher/releases)
[![macOS](https://img.shields.io/badge/macOS-555555)](https://github.com/tgeorgiadis/quiver-launcher/releases)
[![Linux](https://img.shields.io/badge/Linux-333333)](https://github.com/tgeorgiadis/quiver-launcher/releases)
[![Steam Deck](https://img.shields.io/badge/Steam_Deck-1A9FFF)](https://github.com/tgeorgiadis/quiver-launcher/releases)
[![Android](https://img.shields.io/badge/Android-3A7D44)](https://github.com/tgeorgiadis/quiver-launcher/releases)

[![Join the community on Discord](https://img.shields.io/badge/Join_the_community-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/5XRThpWHGk)
[![Support Quiver on Patreon](https://img.shields.io/badge/Support_on_Patreon-B8394A?style=for-the-badge&logo=patreon&logoColor=white)](https://www.patreon.com/c/quiverlauncher)

**One place to find, install, update and play the games and apps people release on GitHub, GitLab and other forges**,
such as modern ports (source ports and recompilations) and fan projects. Browse the [Quiver catalog](https://quiverlauncher.com), press
**Get**, and Quiver downloads it, checks it and installs it. Then it keeps it up to date.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/launcher-library.webp" alt="Quiver Launcher's library of installed games, with playlists in a side panel" /><br /><b>Your library.</b> Everything you've installed, with your playlists in a side panel.</td>
    <td width="50%"><img src="docs/screenshots/launcher-library-top.webp" alt="Quiver Launcher's library grid, with playlists along the top" /><br /><b>Playlists along the top.</b> The same grid, with your playlists in a row above it.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/launcher-list.webp" alt="Quiver Launcher's library as a list, with Ship of Harkinian open" /><br /><b>List view.</b> Your library as a list, with the app you pick open beside it.</td>
    <td width="50%"><img src="docs/screenshots/launcher-browse.webp" alt="Browsing the Quiver catalog of ports in Quiver Launcher" /><br /><b>Thousands of ports.</b> Browse the catalog and see what other players say about how each one runs.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/launcher-app.webp" alt="Dusklight's page in Quiver Launcher, with its README and releases" /><br /><b>One click to install.</b> Each app comes straight from its developers' own releases.</td>
    <td width="50%"><img src="docs/screenshots/launcher-tv.webp" alt="Quiver Launcher in TV mode, made for a controller" /><br /><b>TV mode.</b> A full-screen launcher for playing with a controller from the couch.</td>
  </tr>
</table>

## What it does

- **Thousands of ports in one catalog.** Browse the [quiverlauncher.com](https://quiverlauncher.com) catalog of
  recomps, source ports, recreations and fan projects. Search and filter by console, platform and type, and see what
  other players said about how each one runs.
- **One click to install.** Press **Get**, and Quiver downloads the app from its developers' own releases, checks it,
  installs it and adds it to your library. It keeps it up to date after that.
- **Easy setup.** For apps that support it, you only provide your own copy of the game (a ROM or disc image), and
  Quiver finds it in the folders you set up and puts it where the app needs it. Quiver never hosts game files.
- **Updates your way.** Choose one of two options. **Wait 48 hours** means Quiver won't update you to a release
  that's less than 48 hours old, so the Quiver team has time to pull a harmful release before it reaches you. **Get
  updates right away** skips the wait. Either way, you can choose a specific version to download at any time.
  Quiver also makes sure every download matches the file fingerprint recorded when the release first came out.
- **Cloud saves.** Your saves are backed up each time you play. Sign in and they follow you to your other computers,
  or keep them in a folder that Dropbox, OneDrive or Syncthing syncs. See [cloud saves](docs/cloud-saves.md) and
  [sync folder](docs/sync-folder.md).
- **Your library, your way.** A list view, or a grid with box art, covers or icons and your playlists along the top or
  in a side panel. Sort and filter by console, and make playlists, share them, and follow other people's.
- **Made for the couch.** TV mode turns Quiver into a full-screen launcher for a controller, with a Home of what you
  played and what's new, a tab for each console, Discover and Downloads, sized for the screen from a Steam Deck to a
  4K TV. It comes on by itself in the Steam Deck's Game Mode.
- **Mods.** Browse, install and update mods from Thunderstore and GameBanana for the apps that support them.
- **Play it your way.** Add any app to Steam or the desktop, and run Windows builds on Linux with Wine or Proton.
- **Any app, from almost anywhere.** Add any repository from GitHub, GitLab, Gitea/Forgejo (including Codeberg),
  Bitbucket, self-hosted GitLab, GitHub Enterprise or a JSON release feed, a program already on your computer, or a
  folder you fill yourself. See [docs/providers.md](docs/providers.md) for tokens, checksums and self-hosting notes.
- **Sign in to sync** (optional). Sign in with GitHub or Discord to keep your library, playlists and saves the same on
  every device.
- **In your language.** English, Português (Brasil), Español (Latinoamérica), Deutsch, Français, Русский, Italiano,
  한국어, 简体中文 and 繁體中文.

## Download

Get the latest version from [Releases](https://github.com/tgeorgiadis/quiver-launcher/releases). Quiver updates
itself after that.

**Official downloads** come only from this repository's Releases page and from Quiver's own updates. A copy from
anywhere else isn't made by us.

| Your device | Download | Then |
| --- | --- | --- |
| **Windows** | `QuiverLauncher-win-Portable.zip` | Extract it anywhere and run `QuiverLauncher.exe`. It updates itself from there. |
| **macOS** | `…_universal.dmg` | Open it and drag Quiver Launcher into Applications. Works on Intel and Apple silicon. |
| **Linux** | `…_amd64.AppImage` or `…_x86_64.flatpak` | AppImage: mark it executable, then run it. Flatpak: in a terminal, run `flatpak install --user --bundle` followed by the file. |
| **Steam Deck** | `…_amd64.AppImage` or `…_x86_64.flatpak` | In Desktop Mode, mark the AppImage executable, or install the Flatpak from Konsole as for Linux. Then add Quiver to Steam to start it from Game Mode. |
| **Android** | `…_arm64.apk` | Open it on your phone and allow installing from this source when asked. Android 7 or newer. |

**Installed the Flatpak with Discover or another software center, and it can't update itself?** Run
`flatpak install --user --bundle` once with the newest release's file. Quiver updates itself from then on.

## Coming from Quiver Launcher 3

Your apps come with you, and nothing needs downloading again. On its first start, Quiver Launcher 4 asks where your
Quiver Launcher 3 folder is (or finds it by itself), shows what it found and adds your apps to your library, with the
tags you gave them, your hidden apps, the pictures you chose and your tag filters (as playlists). For a portable copy,
choose the folder you unzipped it to. You can do this later too, in **Settings › Library**.

Adding them moves nothing: anything already installed stays where Quiver Launcher 3 put it and plays from there. The
setup then shows that folder beside Quiver Launcher 4's and asks whether to move the apps across now, or keep them there for
now. If you keep them, don't delete your Quiver Launcher 3 folder yet, as that would delete those apps: move them once
you've tried Quiver Launcher 4, in **Settings › Apps folder**, and delete the old folder after.

Quiver Launcher 3 is still available on the [`v3` branch](https://github.com/tgeorgiadis/quiver-launcher/tree/v3)
and its [releases](https://github.com/tgeorgiadis/quiver-launcher/releases?q=v3).

## Privacy

Quiver sends optional usage data, such as which screens are opened and which apps are installed, to help improve
it. When you're signed in, events are linked to your Quiver account; earlier events from the same device may also
become linked after sign-in. It doesn't send what you type, your files, paths or your computer's name. You can turn
usage data off on first start, in **Settings**, or through your Quiver account.
See [what's sent, exactly](docs/usage-data.md).

## Help

- Ask on [Discord](https://discord.gg/5XRThpWHGk)
- [Report a bug or ask for a feature](https://github.com/tgeorgiadis/quiver-launcher/issues)

## License

Quiver Launcher 4 is **source-available** under the Business Source License 1.1. You can read, build, modify and test
the source code, contribute changes, and use official releases or copies you build yourself from our published source.
You can also share source code and modified builds for development and testing.

During the first year after a version is first published, production use is allowed only as described in the
[Additional Use Grant](LICENSE). Unofficial builds distributed by others do not have production-use permission. One
year after each version is first publicly available, that version becomes
[MIT licensed](https://opensource.org/license/mit).

The Quiver name, logo and icons are covered by a separate [trade mark policy](TRADEMARKS.md). Quiver Launcher 3 and
earlier remain MIT licensed. Quiver Launcher started as a fork of
[GithubLauncher](https://github.com/SirDiabo/GithubLauncher) by SirDiabo.

## Contributing

Want to build Quiver from source or help out? [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set it up, run the
tests and send a pull request.
