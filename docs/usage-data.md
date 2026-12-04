# Usage data

Like quiverlauncher.com, the launcher sends usage data to Google Analytics, and errors to Sentry, to help improve it
unless you turn it off. In the EU, the UK and Switzerland it asks first, and sends nothing until you allow it. You can
change your mind on first start, in Settings ("Send usage data"), or through your Quiver account. The launcher follows
your account's setting while you're signed in, but what it sends isn't linked to your account: only to a random
identifier for this computer, which is replaced if you turn usage data off.

The launcher sends named events only (`apps/launcher/src/telemetry.ts`):

- **Starting up:** the launcher starting, first-run setup finishing, usage data being allowed (and where), and each kind
  of controller connected (Xbox, PlayStation and so on, not its name).
- **How it's set up** (`settings_loaded`, each launch): theme, language, TV mode, interface scale, the screen's resolution and scale, the
  library's layout and sort, the kind of Windows runner, and whether close to tray, full screen, a background picture or
  music, preview updates or a GitHub token are in use. Only that they are: never the files or the
  token.
- **What's in the library:** counts of its apps by kind, installed, with updates waiting, updating by themselves,
  pinned and hidden (`library_loaded`, each launch), and once a day each catalog app installed, with its version, how
  it updates and whether an update is waiting (`app_on_computer`, at most 40).
- **Apps:** catalog apps installed, updated, launched, closed (with the seconds played), uninstalled, added and removed,
  by slug, and when launched or closed, the version, whether Play or a desktop or Steam shortcut started it (and
  whether that shortcut had to start Quiver), and how a shortcut's game ended: it quit, Steam's Stop or Exit Game ended
  it, or Exit Game's two seconds handed its saves to another Quiver to send. Apps players add are named only by kind. Installs cancelled and
  at what stage; failed installs and launches, why, and what kind of failure; an app that closed with an error right
  after starting or crashed (`app_failed`: which of the two), and that you sent a report of it
  (`app_failure_reported`); an app's folder renamed and the apps
  folder moved; an app's menu opened and its videos played, and several apps changed at once from the library (what was changed and how many apps, not which).
- **Mods:** the mods screen opened, and mods installed, updated, uninstalled or failing to install: the catalog app's
  slug, the mod's id at its source, and the source.
- **Everything else:** screens opened (each once per launch), playlists made, shared and followed, searches that found
  nothing (their length, not their words), corrections to an app's page started and sent (the topic, never
  what they say), announcements dismissed and their links opened, the catalog falling back to
  its backup or not answering at all, the launcher's own updates starting and failing, and sign-in and sign-out.

With usage data on, the launcher also tells quiverlauncher.com where it saw a catalog app keep its saves, so the
catalog can list the place for every player (`apps/launcher/src/saves.ts`). It sends the app, the system, and each
folder as a path under one of the system's own folders, such as `data/Game/saves`: no account, no identifier for the
computer, no user name, and no file names or contents. A folder you chose yourself is never sent, each folder is sent
once, and nothing is sent for an app whose save locations the catalog already lists. This doesn't go to Google
Analytics.

It also tells quiverlauncher.com when a catalog app's newest save backup looks like more than saves (over 16 MB, over
200 files, mostly pictures, or a folder too big to back up), and when you say on the Saves tab that the folder holds
your saves, so staff can see which apps' save locations need fixing (`reportSaveWarning` in `saves.ts`). It sends the
app, the system, where the folder came from (the catalog, a folder the launcher found, or one you chose), the signs,
the backup's size and file count, and the five file extensions that filled it most with their share of its bytes: no
account, no identifier for the computer, and no file or folder names. Each is sent once while the folder stays the
same. This doesn't go to Google Analytics either.

Every event carries the launcher's version, how this copy was installed (installer, portable, Flatpak and so on), the
OS, its version (on Linux, with the distribution's name) and architecture, and whether it's a Steam Deck or in Steam's
Game Mode.

Google Analytics allows 25 properties on an event, and one over that loses those that count it as activity. Every event
carries 10, so one may add at most 15 (`usage-summary.test.ts` checks the largest).

Error reports cover crashes in the window, and failures installing, launching, uninstalling or reinstalling an app or
updating the launcher, with the app's slug and what was being done. Failures that aren't the launcher's to fix aren't
reported, such as no connection, a service that's down, a full disk, or a message already written for the player.
Errors from before the launcher knows your choice wait in memory until it does. If it can't start far enough to find
out (or opens on the library recovery screen), they're sent only if usage data was allowed the last time it ran and you
haven't turned it off on this computer since, so a change made on your account meanwhile counts from its next full start.

When a catalog port's own setup step doesn't finish (the step Play runs first to build the game from your copy),
that's reported too: the app's slug and version, how the step ended (its exit code, or that it printed nothing for an
hour), whether it ran through Wine or Proton, and the last lines it printed, which are the ones Quiver shows you (at
most 6,000 characters), with paths, folders and the computer's user name removed like everything else. A step you
stopped isn't reported, nor one of an app you added yourself.

When an app closes with an error right after starting, or crashes, Quiver says so and offers to report it. Nothing
is sent unless you press Send report, and the button is only there for a catalog app while usage data is on. The
report goes to Sentry like the error reports above, and has the app's slug and version, what happened (the exit
code or the kind of crash), whether it ran through Wine or Proton, and the end of what the app wrote as it ran (at
most 6,000 characters), with paths, folders and the computer's user name removed like everything else. The app's own
output is kept on this computer in `game-logs/` in Quiver's data folder, one file per app, started again each time
the app starts, and whenever it passes 8 MB while Quiver is running. Copy details puts the
same text on your clipboard and sends nothing.

Events go to quiverlauncher.com (the website's `worker/launcherUsage.ts`), which keeps the secret Google Analytics
needs and passes them on with your country, so Google doesn't get your IP address. Error reports go directly to
Sentry's EU region, which is set not to store IP addresses, or any location more exact than your country. Those are
settings in the Sentry project (Security & Privacy), not in this code: its Advanced Data Scrubbing rules remove
`user.geo.city` and `user.geo.subdivision`, which Sentry works out from your IP address even when it doesn't store it.

Nothing is captured automatically (no clicks, text, page views or replays), and paths, home and apps folders,
and the computer's user name are removed from data sent. When Play can't find an app's program, its error report
lists the kinds of file in the app's folder (`dll`, `pak`), never their names.

| Variable            | When       | What                                                                                |
| ------------------- | ---------- | ----------------------------------------------------------------------------------- |
| `VITE_USAGE_DATA`   | build time | `1` sends usage data. Without it nothing is sent or shown.                          |
| `VITE_USAGE_DEV`    | build time | `1` lets `pnpm dev` send too; dev builds send nothing otherwise.                    |
| `VITE_SENTRY_DSN`   | build time | Sentry's launcher project. Without it no error reports are sent.                    |
| `SENTRY_AUTH_TOKEN` | build time | Uploads the source maps for error reports. Without it they aren't made.             |
| `QUIVER_USAGE_HOST` | run time   | Where events go; `https://quiverlauncher.com` unless set. The e2e tests use their mock, and anywhere else sends no error reports. |
