#[cfg(target_os = "android")]
mod android;
mod apps_folder;
mod browser;
mod cache;
mod custom_art;
mod device;
mod discord;
#[cfg(windows)]
mod elevate;
mod flatpak;
mod game_log;
mod gamepad;
mod host;
mod install;
mod keyboard;
mod launch;
mod links;
mod mods;
mod net;
mod move_journal;
mod msi;
mod own_copy;
mod port_config;
mod port_inputs;
mod port_prepare;
mod port_setup;
mod picker;
mod provider_http;
#[cfg_attr(target_os = "android", allow(dead_code))]
mod sandbox;
mod script;
mod saves;
mod secrets;
mod session;
mod setup;
mod shortcut;
mod shortcut_play;
mod snapshots;
mod specs;
mod steam;
mod sync_folder;
#[cfg(windows)]
mod tray;
mod update;
mod v3;
mod window_state;
#[cfg(all(feature = "cef", target_os = "linux"))]
mod x11_wheel;

use serde::Serialize;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{Emitter, Manager, State};

/// Where the launcher keeps its files: `QUIVER_DATA`, else a `data` folder
/// beside a portable install (one with `portable.txt` next to it), else the
/// OS's app data folder.
/// The data folder, and the apps folder (apps_folder.rs), which can change.
struct Data(PathBuf, std::sync::Mutex<PathBuf>);

impl Data {
    fn apps(&self) -> PathBuf {
        self.1.lock().unwrap().clone()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    api: String,
    /// The Convex deployment for sign-in, sync and reviews.
    convex: String,
    /// A stand-in account service, for end-to-end tests.
    account_api: Option<String>,
    /// GitHub's API, for custom apps (overridden in end-to-end tests).
    github_api: String,
    /// GitLab's API, for custom apps (overridden in end-to-end tests).
    gitlab_api: String,
    /// Where GitHub and Discord sign-in return to.
    return_to: &'static str,
    os: &'static str,
    arch: &'static str,
    apps_dir: String,
    /// The download cache's folder unless the player picks another: `cache` in the data folder (beside a portable copy).
    cache_dir: String,
    /// Where anonymous usage data goes: the website, or a stand-in in end-to-end tests.
    usage_host: String,
    /// This build's version, sent with usage data.
    version: String,
    /// The home folder and the user's name on this computer, which usage data
    /// must never contain: the UI takes them out of anything it sends.
    home: Option<String>,
    user: Option<String>,
    /// Under gamescope, as a Steam Deck's Game Mode runs it: TV mode comes on by itself (tv.tsx).
    game_mode: bool,
    /// An X11 desktop on Linux, where the page moves the window itself (`x11_session`).
    x11: bool,
    /// Steam's on-screen keyboard can be asked for (keyboard.rs): what a controller types with, so TV mode offers its
    /// search here.
    steam_keyboard: bool,
    /// Steam is running Quiver, so Add to Steam can't work now (add_to_steam): the UI greys it out.
    steam_runs_us: bool,
    /// The system's version, sent with usage data (device.rs).
    os_version: Option<String>,
    /// A Steam Deck, sent with usage data.
    steam_deck: bool,
    /// How this copy was installed, sent with usage data (update.rs).
    package: &'static str,
    /// Started by a shortcut, with no window (shortcut_play.rs): what for.
    shortcut: shortcut_play::Started,
}

/// Steam is running Quiver as one of its games, so it would overwrite a new shortcut as it closes.
fn steam_runs_us() -> bool {
    std::env::var_os("SteamGameId").is_some()
}

const OS: &str = match std::env::consts::OS.as_bytes() {
    b"macos" => "macos",
    b"windows" => "windows",
    b"android" => "android",
    b"ios" => "ios",
    _ => "linux",
};
const ARCH: &str = match std::env::consts::ARCH.as_bytes() {
    b"x86_64" => "x64",
    b"aarch64" => "arm64",
    b"x86" => "x86",
    _ => "arm",
};

#[tauri::command]
fn config(app: tauri::AppHandle, data: State<Data>) -> Config {
    Config {
        api: std::env::var("QUIVER_API").unwrap_or_else(|_| "https://api.quiverlauncher.com/api/v1".into()),
        convex: std::env::var("QUIVER_CONVEX").unwrap_or_else(|_| "https://convex.quiverlauncher.com".into()),
        account_api: std::env::var("QUIVER_ACCOUNT_API").ok(),
        github_api: std::env::var("QUIVER_GITHUB_API").unwrap_or_else(|_| "https://api.github.com".into()),
        gitlab_api: gitlab_api(),
        return_to: browser::RETURN_TO,
        os: OS,
        arch: ARCH,
        apps_dir: data.apps().to_string_lossy().into(),
        cache_dir: data.0.join("cache").to_string_lossy().into(),
        usage_host: std::env::var("QUIVER_USAGE_HOST").unwrap_or_else(|_| "https://quiverlauncher.com".into()),
        version: app.package_info().version.to_string(),
        home: std::env::var(if OS == "windows" { "USERPROFILE" } else { "HOME" }).ok().filter(|h| !h.is_empty()),
        user: std::env::var("USERNAME").or_else(|_| std::env::var("USER")).ok().filter(|u| !u.is_empty()),
        game_mode: keyboard::game_mode(|name| std::env::var(name).ok()),
        x11: OS == "linux" && x11_session(|name| std::env::var(name).ok()),
        steam_keyboard: cfg!(target_os = "linux") && keyboard::offered(|name| std::env::var(name).ok()),
        steam_runs_us: steam_runs_us(),
        os_version: device::os_version(),
        steam_deck: device::steam_deck(|name| std::env::var(name).ok(), device::board_vendor()),
        package: update::package(),
        shortcut: shortcut_play::started(&std::env::args().collect::<Vec<_>>()),
    }
}

/// The computer's processor, graphics card and memory, for feedback (specs.rs). Read off the main thread: on Linux and
/// macOS it reads files and runs sysctl.
#[tauri::command(async)]
fn pc_specs() -> specs::Specs {
    specs::read()
}

/// The launcher's own JSON files: the library, installs and the catalog cache.
fn state_file(data: &Data, name: &str) -> Result<PathBuf, String> {
    match name {
        "library" | "installs" | "catalog" | "settings" | "collections" => Ok(data.0.join(format!("{name}.json"))),
        _ => Err(format!("Unknown state file {name}")),
    }
}

#[tauri::command]
fn read_state(data: State<Data>, name: String) -> Result<Option<serde_json::Value>, String> {
    match std::fs::read(state_file(&data, &name)?) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).ok()),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
fn write_state(app: tauri::AppHandle, data: State<Data>, snapshotted: State<Snapshotted>, name: String, value: serde_json::Value) -> Result<(), String> {
    let path = state_file(&data, &name)?;
    let temp = path.with_extension("json.tmp");
    std::fs::create_dir_all(&data.0).map_err(|e| e.to_string())?;
    std::fs::write(&temp, serde_json::to_vec_pretty(&value).map_err(|e| e.to_string())?)
        .and_then(|_| std::fs::rename(&temp, &path))
        .map_err(|e| e.to_string())?;
    // A moved app's old copy goes only now its new place is saved.
    if name == "installs" {
        delete_moved(Some(app), &data.0, move_journal::recorded(&data.0, &value, &data.apps()));
    }
    if snapshots::FILES.contains(&name.as_str()) {
        let first = !snapshotted.0.swap(true, std::sync::atomic::Ordering::Relaxed);
        if let Err(e) = snapshots::take(&data.0, first) {
            append_log(&data.0.join("quiver.log"), &format!("Couldn't take a library snapshot: {e}"));
        }
    }
    Ok(())
}

/// Deletes moved apps' old copies, off the window's thread: one big one takes a while. One that can't all go is
/// said ("app-move-left"), and logged.
fn delete_moved(app: Option<tauri::AppHandle>, data: &Path, old: Vec<PathBuf>) {
    if old.is_empty() {
        return;
    }
    let log = data.join("quiver.log");
    std::thread::spawn(move || {
        for path in old {
            if let Err(e) = std::fs::remove_dir_all(&path) {
                append_log(&log, &format!("Couldn't delete a moved app's old copy at {}: {e}", path.display()));
                if let Some(app) = &app {
                    let _ = app.emit("app-move-left", path.to_string_lossy());
                }
            }
        }
    });
}

/// Whether this run of the launcher has saved yet: its first save takes a snapshot.
struct Snapshotted(std::sync::atomic::AtomicBool);

#[derive(Serialize)]
struct StateProblem {
    name: &'static str,
    problem: snapshots::Problem,
}

/// Saved files that can't be read, or that are gone though snapshots show a library: the launcher
/// won't start over them, since its first save would replace what could still be restored.
#[tauri::command]
fn state_problems(data: State<Data>) -> Vec<StateProblem> {
    snapshots::FILES.iter().filter_map(|&name| Some(StateProblem { name, problem: snapshots::health(&data.0, name)? })).collect()
}

#[tauri::command]
fn list_snapshots(data: State<Data>) -> Vec<snapshots::Snapshot> {
    snapshots::list(&data.0)
}

#[tauri::command]
fn restore_snapshot(data: State<Data>, id: String) -> Result<(), String> {
    snapshots::restore(&data.0, &id)
}

#[tauri::command]
fn start_empty_library(data: State<Data>) -> Result<(), String> {
    snapshots::start_empty(&data.0)
}

#[tauri::command]
async fn install(app: tauri::AppHandle, request: install::InstallRequest) -> Result<install::Installed, String> {
    let apps = app.state::<Data>().apps();
    let id = request.id.clone();
    let (cancel, cancelled) = tokio::sync::watch::channel(false);
    app.state::<Installing>().0.lock().unwrap().insert(id.clone(), cancel);
    let result = install::install(&apps, request, cancelled, |p| {
        let _ = app.emit("install-progress", p);
    })
    .await;
    app.state::<Installing>().0.lock().unwrap().remove(&id);
    result
}

/// The download cache's fetches (cache.rs), one at a time: sending true cancels the one under way.
#[derive(Default)]
struct CacheFetching(std::sync::Mutex<Option<tokio::sync::watch::Sender<bool>>>);

/// Downloads a release file into the download cache, without installing it. Its progress comes as `cache-progress`.
#[tauri::command]
async fn cache_fetch(app: tauri::AppHandle, request: install::InstallRequest) -> Result<(), String> {
    let (cancel, cancelled) = tokio::sync::watch::channel(false);
    *app.state::<CacheFetching>().0.lock().unwrap() = Some(cancel);
    let result = install::fetch_to_cache(request, cancelled, |p| {
        let _ = app.emit("cache-progress", p);
    })
    .await;
    *app.state::<CacheFetching>().0.lock().unwrap() = None;
    result
}

/// Stops the download cache's fetch under way; it fails with "cancelled".
#[tauri::command]
fn cache_fetch_cancel(fetching: State<CacheFetching>) {
    if let Some(cancel) = fetching.0.lock().unwrap().as_ref() {
        let _ = cancel.send(true);
    }
}

/// Clears what a launcher closed mid-download left in the download cache (cache.rs's `clean`): only while no fetch is
/// under way, so one coming in is never taken from under it. How many files went.
#[tauri::command]
async fn cache_clean(app: tauri::AppHandle, dir: String) -> Result<usize, String> {
    if app.state::<CacheFetching>().0.lock().unwrap().is_some() {
        return Ok(0);
    }
    tauri::async_runtime::spawn_blocking(move || cache::clean(Path::new(&dir))).await.map_err(|e| e.to_string())
}

/// The most of a README's pictures the download cache keeps: how many, how large each, and how much in all.
const README_IMAGES: usize = 40;
const README_IMAGE_BYTES: usize = 10 << 20;
const README_ALL_BYTES: usize = 50 << 20;

/// Keeps an app's README in the download cache with the pictures it shows (`images`, as the page resolves their
/// addresses), unless the one kept is this already. Whether it kept it. A picture that doesn't come is left out.
#[tauri::command]
async fn cache_readme_save(dir: String, app: String, slug: String, readme: cache::ReadmeCopy, images: Vec<String>) -> Result<bool, String> {
    let at = PathBuf::from(&dir);
    if cache::readme_is(&at, &app, &slug, &cache::readme_hash(&readme)) {
        return Ok(false);
    }
    let client = crate::net::client_builder()
        .user_agent("QuiverLauncher/4")
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let (mut kept, mut total) = (Vec::new(), 0usize);
    let mut seen = std::collections::HashSet::new();
    for url in images.into_iter().filter(|u| u.starts_with("https://") || u.starts_with("http://")) {
        if kept.len() >= README_IMAGES || !seen.insert(url.clone()) {
            continue;
        }
        let Ok(response) = client.get(&url).send().await else { continue };
        if !response.status().is_success() {
            continue;
        }
        let given = response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        // A host that serves a picture as plain text (as some do an .svg): its type by its address.
        let mime = if given.starts_with("image/") { given } else { readme_image_type(&url).unwrap_or_default().to_string() };
        if mime.is_empty() {
            continue;
        }
        let Ok(bytes) = response.bytes().await else { continue };
        if bytes.len() > README_IMAGE_BYTES || total + bytes.len() > README_ALL_BYTES {
            continue;
        }
        total += bytes.len();
        kept.push(cache::ReadmeImage { url, bytes: bytes.to_vec(), mime });
    }
    tauri::async_runtime::spawn_blocking(move || cache::keep_readme(&at, &app, &slug, &readme, &kept))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    Ok(true)
}

/// A picture's type by the extension its address ends in, for a host that doesn't say.
fn readme_image_type(url: &str) -> Option<&'static str> {
    let path = url.split(['?', '#']).next().unwrap_or(url).to_ascii_lowercase();
    [(".png", "image/png"), (".jpg", "image/jpeg"), (".jpeg", "image/jpeg"), (".gif", "image/gif"), (".webp", "image/webp"), (".svg", "image/svg+xml"), (".avif", "image/avif")]
        .into_iter()
        .find(|(ext, _)| path.ends_with(ext))
        .map(|(_, mime)| mime)
}

/// The README the download cache keeps of an app, for its page while the site can't be reached.
#[tauri::command]
async fn cache_readme_read(dir: String, app: String, slug: String) -> Result<Option<cache::ReadmeKept>, String> {
    tauri::async_runtime::spawn_blocking(move || cache::read_readme(Path::new(&dir), &app, &slug)).await.map_err(|e| e.to_string())
}

/// What's in the download cache. `names`: apps' ids to their slugs, for files an older build kept without one, which
/// move to their app's folder.
#[tauri::command]
async fn cache_status(dir: String, names: Option<std::collections::HashMap<String, String>>) -> Result<cache::Status, String> {
    tauri::async_runtime::spawn_blocking(move || cache::status(Path::new(&dir), &names.unwrap_or_default())).await.map_err(|e| e.to_string())
}

/// Which of these files (`sha256:<hex>`) the download cache has.
#[tauri::command]
fn cache_has(dir: String, checksums: Vec<String>) -> Vec<bool> {
    cache::has(Path::new(&dir), &checksums)
}

/// Rotates the download cache down to `limit` bytes (none for no limit), keeping `protect`'s files.
#[tauri::command]
async fn cache_trim(dir: String, limit: Option<u64>, protect: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || cache::trim(Path::new(&dir), limit, &protect)).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())
}

/// Removes these files from the download cache, or all of them when `hashes` is none.
#[tauri::command]
async fn cache_remove(dir: String, hashes: Option<Vec<String>>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || cache::remove(Path::new(&dir), hashes.as_deref())).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())
}

/// Shows the download cache's folder: the one settings.json names, else `cache` in the data folder. Never another
/// path, as the page can't name one.
#[tauri::command]
fn cache_open(data: State<Data>) -> Result<(), String> {
    let settings: serde_json::Value = std::fs::read(state_file(&data, "settings")?)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let dir = settings["cache"]["dir"].as_str().map(str::trim).filter(|d| !d.is_empty()).map(PathBuf::from).unwrap_or_else(|| data.0.join("cache"));
    std::fs::create_dir_all(&dir).map_err(|_| "Couldn't open the cache folder. Is its drive connected?".to_string())?;
    reveal(&dir)
}

/// Shows an app's folder in the download cache: in the cache folder settings.json names (as `cache_open`), where the
/// index says its files are. Never another path.
#[tauri::command]
fn cache_open_app(data: State<Data>, app: String) -> Result<(), String> {
    let settings: serde_json::Value = std::fs::read(state_file(&data, "settings")?)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let dir = settings["cache"]["dir"].as_str().map(str::trim).filter(|d| !d.is_empty()).map(PathBuf::from).unwrap_or_else(|| data.0.join("cache"));
    let folder = cache::app_folder(&dir, &app).ok_or("None of this app's files are in the download cache yet.")?;
    reveal(&folder)
}

/// Installs under way, by app id: sending true cancels one.
#[derive(Default)]
struct Installing(std::sync::Mutex<std::collections::HashMap<String, tokio::sync::watch::Sender<bool>>>);

/// Cancels an app's install while it downloads; it then fails with "cancelled".
#[tauri::command]
fn cancel_install(installing: State<Installing>, id: String) {
    if let Some(cancel) = installing.0.lock().unwrap().get(&id) {
        let _ = cancel.send(true);
    }
}

/// An app's folder: one in `apps`, or an install adopted from 3.x (`dir`).
fn app_dir(data: &Data, folder: &str, dir: Option<String>) -> Result<PathBuf, String> {
    match dir {
        Some(dir) => Ok(PathBuf::from(dir)),
        None => Ok(data.apps().join(install::plain_name(folder)?)),
    }
}

const NO_PROGRAM: &str = "Couldn't find a program to start in this app's folder.";
/// The page offers Locate existing install on these words (`folderGone`).
const FOLDER_GONE: &str = "This app's folder isn't there any more.";

/// An app's folder, as long as it's still there.
fn present_app_dir(data: &Data, folder: &str, dir: Option<String>) -> Result<PathBuf, String> {
    let dir = app_dir(data, folder, dir)?;
    if dir.is_dir() {
        Ok(dir)
    } else {
        Err(FOLDER_GONE.into())
    }
}

/// What starts an installed app: its program, or Wine (on Linux) or `open` (a macOS .app) with it.
/// `program` is one the player picked: exactly that file, never a guess.
fn target(data: &Data, folder: &str, dir: Option<String>, preferred: &[String], wine: bool, program: Option<String>, options: &launch::LaunchOptions) -> Result<shortcut::Target, String> {
    let app_folder = app_dir(data, folder, dir.clone()).ok();
    let (exe, wine) = match (&options.executable, program) {
        // The program the player chose in Launch options.
        // A full path is one anywhere, such as a game an installer in the app's folder put on another drive: it starts
        // whether or not the folder is still there.
        (Some(chosen), program) => {
            let anywhere = program.is_some() || Path::new(chosen).is_absolute();
            let exe = if anywhere { PathBuf::from(chosen) } else { present_app_dir(data, folder, dir)?.join(chosen) };
            if !exe.exists() {
                return Err(if anywhere {
                    launch::program_gone(&exe)
                } else {
                    format!("Can't find {chosen} in the app's folder. Choose the executable again in Launch options.")
                });
            }
            let windows = exe.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe") || e.eq_ignore_ascii_case("bat"));
            (exe, OS == "linux" && windows)
        }
        (None, Some(program)) => {
            let exe = PathBuf::from(&program);
            if !exe.exists() {
                let user = std::env::var("USER").or_else(|_| std::env::var("LOGNAME")).ok();
                if let Some(drive) = launch::missing_drive(&exe, user.as_deref(), Path::exists) {
                    return Err(launch::drive_gone(&exe, &drive));
                }
                // A Windows installer's program: the player can choose it again, or run the installer again.
                if app_dir(data, folder, dir).is_ok_and(|d| msi::installed(&d) || setup::elsewhere(&d)) {
                    return Err(format!("Can't find the executable at {program}. Choose it again in Launch options, or run the installer again."));
                }
                return Err(format!("The program isn't at {program} any more. Remove this app and add it again from where it is now."));
            }
            (exe, wine)
        }
        (None, None) => {
            let dir = present_app_dir(data, folder, dir)?;
            if msi::installed(&dir) || setup::elsewhere(&dir) {
                return Err("Quiver doesn't know which program its installer put on this computer yet. Press Play to choose it.".into());
            }
            if let Some(id) = flatpak::installed(&dir) {
                let flatpak = flatpak::program();
                let options = launch::parse(options.command.as_deref().unwrap_or_default())?;
                return Ok(shortcut::Target { exe: flatpak.clone(), program: flatpak, args: vec!["run".into(), id], env: vec![], dir, extract_appimage: false, steam_proton: false, options });
            }
            match install::find_executable(&dir, preferred, if wine { "windows" } else { OS }) {
                // A script that installs the app somewhere else: what it installed, once that's there (script.rs).
                Some(exe) if cfg!(windows) && script::installs(&dir, &exe) => (script::installed(&dir).unwrap_or(exe), wine),
                Some(exe) => (exe, wine),
                // A folder with only a Windows build runs through Wine on Linux.
                None if OS == "linux" && !wine => (install::find_executable(&dir, preferred, "windows").ok_or(NO_PROGRAM)?, true),
                None => return Err(NO_PROGRAM.into()),
            }
        }
    };
    let quoted = || vec![exe.to_string_lossy().into_owned()];
    let mut env = Vec::new();
    // The prefix the player chose for it (Launch options), which Quiver makes when it isn't there yet.
    let chosen = launch::chosen_prefix(options.prefix.as_deref(), app_folder.as_deref());
    let made = |prefix: &Path, of: &str| std::fs::create_dir_all(prefix).map_err(|e| format!("Couldn't make a folder for {of}: {e}"));
    // Through a Proton, each app gets its own Wine prefix, as Steam gives each game.
    let through_proton = |env: &mut Vec<(String, String)>, path: &str| -> Result<(PathBuf, Vec<String>, bool), String> {
        let prefix = match &chosen {
            Some(prefix) => prefix.clone(),
            None => data.0.join("proton").join(install::plain_name(folder)?),
        };
        made(&prefix, "Proton")?;
        env.push(("STEAM_COMPAT_DATA_PATH".to_string(), prefix.to_string_lossy().into_owned()));
        env.push(("STEAM_COMPAT_CLIENT_INSTALL_PATH".to_string(), launch::steam_client().to_string_lossy().into_owned()));
        Ok((launch::proton_script(path)?, [vec!["run".to_string()], quoted()].concat(), true))
    };
    // Wine keeps to its own prefix (~/.wine) unless the player chose one for this app.
    let through_wine = |env: &mut Vec<(String, String)>, steam_proton: bool| -> Result<(PathBuf, Vec<String>, bool), String> {
        if let Some(prefix) = &chosen {
            made(prefix, "Wine")?;
            env.push(("WINEPREFIX".to_string(), prefix.to_string_lossy().into_owned()));
        }
        Ok((PathBuf::from("wine"), quoted(), steam_proton))
    };
    let (program, args, steam_proton) = match &options.runner {
        Some(launch::Runner::Direct) => (exe.clone(), vec![], false),
        Some(launch::Runner::Wine) => through_wine(&mut env, false)?,
        Some(launch::Runner::Proton { path }) => through_proton(&mut env, path)?,
        None if wine => match &options.windows_runner {
            // What Settings runs every Windows program with.
            Some(launch::Runner::Proton { path }) => through_proton(&mut env, path)?,
            Some(launch::Runner::Wine) => through_wine(&mut env, false)?,
            // Automatic: a Proton Steam has, which brings what games need that Wine alone often lacks; with none, Wine.
            _ => match automatic_proton() {
                Some(proton) => through_proton(&mut env, &proton.path)?,
                None => through_wine(&mut env, true)?,
            },
        },
        None if OS == "macos" && exe.extension().is_some_and(|e| e == "app") => (PathBuf::from("open"), quoted(), false),
        // A shortcut the player picked: Explorer starts what it points at.
        None if OS == "windows" && exe.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk")) => (PathBuf::from("explorer"), quoted(), false),
        None => (exe.clone(), vec![], false),
    };
    let copies = &options.copies;
    let setup_file = options.setup_file.as_deref();
    let plain = options.plain;
    let mut options = launch::parse(options.command.as_deref().unwrap_or_default())?;
    // The player's own copies of the game, as the catalog says to give them (own_copy.rs), before their own options.
    // Through Wine or Proton (Quiver's or Steam's), the game reads a Windows path.
    let windows_paths = OS == "linux" && (program != exe || steam_proton);
    let (mut copy_args, mut copy_env) = launch::copy_words(copies, windows_paths);
    // Then what the port's own setup file starts its program with (port_setup.rs).
    // Not while its own setup step hasn't done its work here (skipped, failed, or done in the port's own window): then
    // it starts as opening it from its folder would, and its own window takes the player through it.
    let words = app_folder.as_deref().filter(|_| !plain).and_then(|d| {
        let m = port_setup::read(d, setup_file).filter(|m| port_prepare::set_up(&data.0, m, d))?;
        Some(port_setup::start_words(&m, d, &exe, windows_paths, &port_config::picks(&data.0, d)))
    });
    if let Some(words) = words {
        copy_args.extend(words.args);
        copy_env.extend(words.env);
    }
    options.after.splice(0..0, copy_args);
    options.env.splice(0..0, copy_env);
    // `open` keeps the arguments it's given for itself unless they follow --args.
    if program == Path::new("open") && !options.after.is_empty() && !options.after.iter().any(|a| a == "--args") {
        options.after.insert(0, "--args".into());
    }
    // Many distros no longer ship FUSE 2, which AppImages mount themselves with.
    let extract_appimage = exe.extension().is_some_and(|e| e.eq_ignore_ascii_case("appimage")) && !has_fuse2();
    Ok(shortcut::Target { dir: exe.parent().unwrap_or(Path::new(".")).to_path_buf(), exe, program, args, env, extract_appimage, steam_proton, options })
}

/// An app the launcher started has closed: how long it ran, for its play time.
#[derive(Clone, Serialize)]
struct Played {
    id: String,
    seconds: u64,
}

/// Not on the window's thread: on Android, starting an app goes through the system, which answers on that thread.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn launch(
    app: tauri::AppHandle,
    data: State<'_, Data>,
    id: Option<String>,
    folder: String,
    dir: Option<String>,
    preferred: Vec<String>,
    wine: bool,
    program: Option<String>,
    launch: Option<launch::LaunchOptions>,
    presence: Option<discord::Game>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let _ = (preferred, wine, program, launch, presence);
        let package = android::package(&app_dir(&data, &folder, dir)?).ok_or("This app has no Android version installed. Get its Android download to play it here.")?;
        android::launch(&package)?;
        // Its play time: until the player comes back to Quiver. Kept on disk too: Android often closes Quiver behind
        // the app it started, and the Quiver that opens next has to hear of it (`played_while_closed`).
        match &id {
            Some(id) => { let _ = std::fs::write(playing_file(&data), playing_record(id, now_secs())); }
            None => { let _ = std::fs::remove_file(playing_file(&data)); }
        }
        *app.state::<Playing>().0.lock().unwrap() = id.map(|id| (id, std::time::Instant::now()));
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    start(app, &data, id, &folder, dir, &preferred, wine, program, &launch.unwrap_or_default(), presence)
}

/// Waits for a started program to close; whether that could be told. On Android too, as session.rs names it.
type Waiting = Box<dyn FnOnce() -> bool + Send>;
/// Whether Android no longer has an app Quiver installed from an APK: the player removed it in the system's settings.
/// False for an app that wasn't installed that way, and everywhere else. Not on the window's thread, as `launch` isn't.
#[tauri::command]
async fn android_app_gone(data: State<'_, Data>, folder: String, dir: Option<String>) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        let Some(package) = android::package(&app_dir(&data, &folder, dir)?) else { return Ok(false) };
        android::is_installed(&package).map(|installed| !installed)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (data, folder, dir);
        Ok(false)
    }
}

#[cfg(not(target_os = "android"))]
#[allow(clippy::too_many_arguments)]
fn start(
    app: tauri::AppHandle,
    data: &Data,
    id: Option<String>,
    folder: &str,
    dir: Option<String>,
    preferred: &[String],
    wine: bool,
    program: Option<String>,
    launch: &launch::LaunchOptions,
    presence: Option<discord::Game>,
) -> Result<(), String> {
    let app_folder = app_dir(data, folder, dir.clone()).ok();
    let target = target(data, folder, dir, preferred, wine, program, launch)?;
    let (program, args, env) = target.command();
    let wine = program == Path::new("wine");
    let mut command = host::command(&program);
    command.args(&args).envs(env).current_dir(&target.dir);
    // Its output, in a log of its own (game-logs/), so a game that fails can say why (game_log.rs). A file rather
    // than a pipe: the game outlives the launcher, and a pipe would close under it.
    // Named for the app, and not started again under one that's already running.
    let already = id.as_ref().is_some_and(|id| app.state::<Running>().has(id));
    let log = game_log::GameLog::new(&data.0, id.as_deref().unwrap_or(folder), !already);
    // The values the port's own setup file asks for in its settings files (port_config.rs), before it reads them. Not
    // under a copy already running, which may be writing them itself.
    if let Some(d) = app_folder.as_deref().filter(|_| !already) {
        if let Some(m) = port_setup::read(d, launch.setup_file.as_deref()).filter(|m| port_setup::starts(m, d, &target.exe) && port_prepare::set_up(&data.0, m, d)) {
            let game = launch::port_inputs(&launch.copies).remove("game");
            port_config::at_start(&m, d, OS == "linux" && (target.program != target.exe || target.steam_proton), game.as_deref());
        }
    }
    let spawned: std::io::Result<session::Started> = sandbox::check(&program)
        .and_then(|_| {
            sandbox::game(command)
                // The game outlives the launcher's console; it shouldn't hold it open.
                .stdin(std::process::Stdio::null())
                .stdout(log.stdio())
                .stderr(log.stdio())
                .spawn()
        })
        .map(session::Started::Child);
    // One that needs administrator rights: Windows asks the player, as a double click would.
    #[cfg(windows)]
    let spawned = spawned.or_else(|e| match e.raw_os_error() {
        Some(elevate::REQUIRED) => elevate::start(&program, &args, &target.dir)
            .map(|process| session::Started::Elsewhere(Box::new(move || process.is_some_and(|p| p.wait())) as Waiting)),
        _ => Err(e),
    });
    spawned
        .map(|game| {
            // The app's install script: Quiver looks for what it installs from now on.
            if let Some(folder) = app_folder.as_ref().filter(|f| cfg!(windows) && target.exe.starts_with(f) && script::installs(f, &target.exe)) {
                script::ran(folder);
            }
            // Its play time: from now until it closes, or until a program it handed off to does (session.rs).
            let shown = id.as_ref().is_some_and(|id| {
                app.state::<Running>().started(id);
                // On the player's Discord profile while it runs (discord.rs).
                presence.map(|game| app.state::<discord::Presence>().started(id, game)).is_some()
            });
            // Its folder tells the game's other processes apart only when it's the app's own: a program elsewhere may sit
            // in a folder others share (/usr/bin, say), whose every program would count as the game.
            let own = app_folder.as_ref().is_some_and(|f| session::inside(&target.exe, f)).then(|| target.dir.clone());
            let folder = folder.to_string();
            // What the port's own setup file says its exit codes mean (port_setup.rs).
            let manifest = app_folder.as_deref().and_then(|d| port_setup::read(d, launch.setup_file.as_deref()).map(|m| (m, d.to_path_buf())));
            let exe = target.exe.clone();
            session::track(game, own, move |ended| {
                // A code the port explains: its message, or nothing for a normal close. Otherwise, it closed with an
                // error right after starting, or crashed: the page offers to report it. Not a second copy of an app
                // already running, whose output is mixed with the first's.
                let explained = manifest.as_ref().and_then(|(m, dir)| game_log::explained(&ended, id.clone(), &folder, |code| port_setup::exit(m, dir, &exe, code)));
                let failure = match explained {
                    Some(said) => said,
                    None => game_log::failure(&ended, id.clone(), &folder, &log),
                };
                if let Some(failure) = failure.filter(|_| !already) {
                    let _ = app.emit("app-failed", failure);
                }
                let Some(id) = id else { return };
                app.state::<Running>().closed(&id);
                if shown {
                    app.state::<discord::Presence>().closed(&id);
                }
                if let Some(seconds) = ended.seconds {
                    let _ = app.emit("app-closed", Played { id, seconds });
                }
            });
        })
        .map_err(|e| match e.kind() {
            // No, at Windows' prompt for administrator rights.
            #[cfg(windows)]
            _ if e.raw_os_error() == Some(elevate::DECLINED) => "cancelled".into(),
            // Automatic found no Proton either; or the player chose Wine.
            std::io::ErrorKind::NotFound if wine && target.steam_proton => "This is a Windows app. Install Steam (it brings Proton) or Wine to play it on Linux.".into(),
            std::io::ErrorKind::NotFound if wine => "Wine isn't installed. Install it, or choose a Proton under Run with, in Settings or the app's launch options.".into(),
            std::io::ErrorKind::NotFound if target.program.ends_with("flatpak") => "This app is a Flatpak, and Flatpak isn't installed on this computer.".into(),
            std::io::ErrorKind::NotFound if program != target.exe => format!("Couldn't find {} on this computer. Check the app's launch options.", program.display()),
            // A downloaded AppImage or program isn't executable until it's allowed to run.
            std::io::ErrorKind::PermissionDenied if OS != "windows" => format!(
                "{} isn't allowed to run as a program. Allow it in its file properties (Permissions), or run chmod +x on it, then press Play again.",
                target.exe.display()
            ),
            _ => format!("Couldn't start {}: {e}", target.exe.display()),
        })
}

/// The Android app the player last started from Quiver, and when.
/// Apps the launcher started that haven't closed yet, by app id: how many of each.
#[derive(Default)]
struct Running(std::sync::Mutex<std::collections::HashMap<String, usize>>);

impl Running {
    fn started(&self, id: &str) {
        *self.0.lock().unwrap().entry(id.to_string()).or_default() += 1;
    }

    fn closed(&self, id: &str) {
        let mut running = self.0.lock().unwrap();
        if let Some(n) = running.get_mut(id) {
            *n -= 1;
            if *n == 0 {
                running.remove(id);
            }
        }
    }

    fn has(&self, id: &str) -> bool {
        self.0.lock().unwrap().contains_key(id)
    }
}

/// An app, as the window names it for its saves (saves.rs).
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavesOf {
    id: String,
    folder: String,
    dir: Option<String>,
    /// A Windows build run through Wine or Proton here: its saves are in its prefix.
    #[serde(default)]
    wine: bool,
    /// The prefix the player chose for it in Launch options, in place of the one Quiver keeps.
    #[serde(default)]
    prefix: Option<String>,
    /// Where the catalog says it keeps its saves (`launcher.saves.locations`).
    #[serde(default)]
    locations: Vec<saves::Location>,
    version: Option<String>,
    /// What it's called, to find folders named like it: its name, its folder, its repository.
    #[serde(default)]
    names: Vec<String>,
}

/// What an app's Saves tab shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavesInfo {
    places: Vec<saves::Shown>,
    /// Who said where they are: "you", "catalog", "found" or "none".
    from: &'static str,
    backups: Vec<saves::Backup>,
    /// The player switched cloud saves off for this app.
    cloud_off: bool,
    /// The player said this app's saves load on any system.
    anywhere: bool,
    /// Signs that the places hold more than saves (saves::looks), for the tab to ask about.
    look: Option<saves::Look>,
    /// Android only: what stands between Quiver and the app's saves.
    #[serde(skip_serializing_if = "Option::is_none")]
    device: Option<SavesDevice>,
}

/// How an Android app's saves are reached, for its Saves tab. Android keeps an app's files from other apps, so the
/// player allows one of two things: all files access, for places in the device's shared storage, or a folder they
/// pick in Android's file picker.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct SavesDevice {
    /// A place is in shared storage and Quiver may not read it yet.
    needs_files: bool,
    /// A place is in the folder the app offers the file picker, and none is picked, or Android took it back.
    needs_pick: bool,
    /// The picked folder's name.
    picked: Option<String>,
}

/// One backup or restore at a time, so two never read and write the same saves.
static SAVES_BUSY: std::sync::Mutex<()> = std::sync::Mutex::new(());
/// What was in each running app's likely save places when it started, by app id.
#[derive(Default)]
struct Watching(std::sync::Mutex<std::collections::HashMap<String, saves::Watch>>);

const CLOSE_FIRST: &str = "Close the app first.";

/// A Windows user's folder in the prefix a Windows app runs in here: the one Quiver keeps for Proton, else Wine's own.
fn wine_user(data: &Data, of: &SavesOf) -> Option<PathBuf> {
    let folder = of.folder.as_str();
    let users = Path::new("drive_c").join("users");
    // The prefix the player chose for it (Launch options): a Proton's, else Wine's own.
    if let Some(prefix) = launch::chosen_prefix(of.prefix.as_deref(), app_dir(data, folder, of.dir.clone()).ok().as_deref()) {
        let proton = prefix.join("pfx").join(&users).join("steamuser");
        let wine = std::env::var("USER").ok().map(|user| prefix.join(&users).join(user));
        return Some(proton).filter(|p| p.is_dir()).or_else(|| wine.filter(|p| p.is_dir()));
    }
    let proton = install::plain_name(folder).ok().map(|name| data.0.join("proton").join(name).join("pfx").join(&users).join("steamuser"));
    let wine = || {
        let prefix = std::env::var_os("WINEPREFIX").map(PathBuf::from).or_else(|| own_copy::host_home().map(|h| h.join(".wine")))?;
        Some(prefix.join(&users).join(std::env::var("USER").ok()?))
    };
    proton.filter(|p| p.is_dir()).or_else(|| wine().filter(|p| p.is_dir()))
}

/// Where an app's save roots are on this computer, its backups, and the system its saves are for.
fn saves_at(data: &Data, of: &SavesOf) -> Result<(saves::Roots, PathBuf, &'static str), String> {
    let store = data.0.join("saves").join(saves::store_name(&of.id));
    // An Android app's files are Android's: only shared storage and a folder the player picked can be reached.
    #[cfg(target_os = "android")]
    {
        let storage = android::files_access().ok().filter(|a| a.granted).map(|a| PathBuf::from(a.storage)).filter(|p| p.is_absolute());
        let tree = saves::state(&store).tree;
        let picked = tree.as_ref().map(|_| store.join(PICKED));
        return Ok((saves::Roots { storage, picked, picked_of: tree.map(|t| t.uri), ..Default::default() }, store, OS));
    }
    #[cfg(not(target_os = "android"))]
    saves_at_computer(data, of, store)
}

/// Quiver's copy of the save files in the folder the player picked for an app (Android), beside its backups.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
const PICKED: &str = "picked";

/// Android: makes an app's save places readable before anything reads them. A place Quiver may not reach is an error,
/// never a place with no saves in it: an unreadable folder must not look empty, or a backup would be put over it.
/// The picked folder's save files are copied to Quiver's own copy of them, which is what the places resolve to.
#[allow(unused_variables)]
fn saves_reach(store: &Path, state: &saves::State, places: &[String]) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        if places.iter().any(|t| t.starts_with("storage/")) && !android::files_access().is_ok_and(|a| a.granted) {
            return Err(saves::FILES_ACCESS.into());
        }
        let paths = saves::picked_paths(places);
        if !paths.is_empty() {
            let tree = state.tree.as_ref().ok_or(saves::PICK_FIRST)?;
            if !android::tree_held(&tree.uri) {
                return Err(saves::PICK_AGAIN.into());
            }
            let mirror = android::Mirror { uri: &tree.uri, dir: store.join(PICKED).to_string_lossy().into_owned(), paths, rules: saves::tree_rules() };
            if !android::pull(&mirror)? {
                return Err(saves::TOO_BIG.into());
            }
        }
    }
    Ok(())
}

/// Android: after a backup was put back in Quiver's copy of the picked folder's saves, the folder itself is made the same.
#[allow(unused_variables)]
fn saves_settle(store: &Path, state: &saves::State, places: &[String]) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let paths = saves::picked_paths(places);
        if let (false, Some(tree)) = (paths.is_empty(), state.tree.as_ref()) {
            android::push(&android::Mirror { uri: &tree.uri, dir: store.join(PICKED).to_string_lossy().into_owned(), paths, rules: saves::tree_rules() })?;
        }
    }
    Ok(())
}

#[cfg_attr(target_os = "android", allow(dead_code))]
fn saves_at_computer(data: &Data, of: &SavesOf, store: PathBuf) -> Result<(saves::Roots, PathBuf, &'static str), String> {
    let app = app_dir(data, &of.folder, of.dir.clone())?;
    if of.wine && OS != "windows" {
        let roots = match wine_user(data, of) {
            Some(user) => saves::Roots::windows_user(app, &user),
            // No prefix yet: only its own folder is known.
            None => saves::Roots { app, ..Default::default() },
        };
        return Ok((roots, store, "windows"));
    }
    let root = |name: &str| own_copy::root_dir(Some(name), &app, false).ok();
    let home = own_copy::host_home();
    let documents = if sandbox::id().is_some() { home.as_ref().map(|h| h.join("Documents")) } else { dirs::document_dir().or_else(|| home.as_ref().map(|h| h.join("Documents"))) };
    let roots = saves::Roots { data: root("data"), config: root("config"), local_data: root("localData"), documents, home, app, ..Default::default() };
    Ok((roots, store, OS))
}

fn saves_shown(data: &Data, of: &SavesOf) -> Result<SavesInfo, String> {
    let (roots, store, os) = saves_at(data, of)?;
    let state = saves::state(&store);
    let (places, from) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    let look = saves::looks(&store, &state, &places);
    #[cfg(target_os = "android")]
    let device = {
        let held = state.tree.as_ref().filter(|tree| android::tree_held(&tree.uri));
        Some(SavesDevice {
            needs_files: places.iter().any(|t| t.starts_with("storage/")) && roots.storage.is_none(),
            needs_pick: !saves::picked_paths(&places).is_empty() && held.is_none(),
            picked: held.map(|tree| tree.name.clone()),
        })
    };
    #[cfg(not(target_os = "android"))]
    let device = None;
    Ok(SavesInfo { places: saves::shown(&places, &roots, &saves::chosen_abs(&state)), from, backups: saves::list(&store), cloud_off: state.cloud_off, anywhere: state.anywhere, look, device })
}

/// Where an app's saves are and its backups, for its Saves tab.
#[tauri::command]
async fn saves_info(data: State<'_, Data>, of: SavesOf) -> Result<SavesInfo, String> {
    saves_shown(&data, &of)
}

/// Backs up an app's saves now, if they changed since the last backup: "manual" from its Saves tab, "update" and
/// "uninstall" before those. Null when there was nothing new to keep. Only a manual one says there are no saves.
#[tauri::command]
async fn saves_backup(data: State<'_, Data>, running: State<'_, Running>, of: SavesOf, reason: String) -> Result<Option<saves::Backup>, String> {
    if !["manual", "update", "uninstall"].contains(&reason.as_str()) {
        return Err("Unknown reason for a backup.".into());
    }
    if running.has(&of.id) {
        return Err(CLOSE_FIRST.into());
    }
    let (roots, store, os) = saves_at(&data, &of)?;
    let state = saves::state(&store);
    let (places, _) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    saves_reach(&store, &state, &places)?;
    let made = saves::backup(&store, &places, &roots, &saves::chosen_abs(&state), &saves::Stamp { app: &of.id, version: of.version.as_deref(), reason: &reason, os })?;
    if made.is_none() && reason == "manual" && saves::shown(&places, &roots, &saves::chosen_abs(&state)).iter().all(|p| !p.exists) {
        return Err(saves::NO_SAVES.into());
    }
    Ok(made)
}

/// The folders restoring a backup would write to that this computer doesn't keep the app's saves in yet, for the
/// player to agree to before `saves_restore`. None for a backup of the places known here; refused when one of its
/// places is nowhere an app saves.
#[tauri::command]
async fn saves_restore_plan(data: State<'_, Data>, of: SavesOf, name: String) -> Result<Vec<saves::Shown>, String> {
    let (roots, store, os) = saves_at(&data, &of)?;
    let state = saves::state(&store);
    let (known, _) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    let moved = saves::moves(&of.locations, os, &known);
    saves::restore_plan(&store, &name, &roots, &saves::chosen_abs(&state), &saves::Trust { known: &known, confirmed: &[], names: &of.names, moved: &moved })
}

/// Puts a backup back, after backing up what's there. Resolves to how many files it put back. Its files only go to
/// the places this computer keeps the app's saves in, and to those of `saves_restore_plan` the player agreed to
/// (`confirmed`), which are remembered as places the app saves in.
#[tauri::command]
async fn saves_restore(data: State<'_, Data>, running: State<'_, Running>, of: SavesOf, name: String, confirmed: Option<Vec<String>>) -> Result<usize, String> {
    if running.has(&of.id) {
        return Err(CLOSE_FIRST.into());
    }
    let (roots, store, os) = saves_at(&data, &of)?;
    let mut state = saves::state(&store);
    let (known, _) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    let confirmed = confirmed.unwrap_or_default();
    let moved = saves::moves(&of.locations, os, &known);
    let trust = saves::Trust { known: &known, confirmed: &confirmed, names: &of.names, moved: &moved };
    let abs = saves::chosen_abs(&state);
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    saves_reach(&store, &state, &known)?;
    // Only the places the backup really has, whatever the window sent.
    let agreed: Vec<String> = saves::restore_plan(&store, &name, &roots, &abs, &trust)?.into_iter().map(|p| p.template).filter(|t| confirmed.contains(t)).collect();
    let put = saves::restore(&store, &name, &roots, &abs, &saves::Stamp { app: &of.id, version: of.version.as_deref(), reason: "restore", os }, &trust)?;
    saves_settle(&store, &state, &known)?;
    if !agreed.is_empty() {
        state.found = saves::merge(&state.found, &agreed);
        saves::set_state(&store, &state)?;
    }
    Ok(put)
}

/// Removes one of an app's backups.
#[tauri::command]
async fn saves_remove(data: State<'_, Data>, id: String, name: String) -> Result<(), String> {
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    saves::remove(&data.0.join("saves").join(saves::store_name(&id)), &name)
}

/// The player's own answer to where an app saves (a folder they picked), or none to go back to what Quiver works out.
#[tauri::command]
async fn saves_choose(data: State<'_, Data>, of: SavesOf, path: Option<String>) -> Result<SavesInfo, String> {
    let (roots, store, _) = saves_at(&data, &of)?;
    let mut state = saves::state(&store);
    // Android: a folder is picked with `saves_pick`; this only takes the player's pick back.
    #[cfg(target_os = "android")]
    {
        if path.is_some() {
            return Err("Choose the folder with Android's file picker.".into());
        }
        if let Some(tree) = state.tree.take() {
            android::drop_tree(&tree.uri);
            let _ = std::fs::remove_dir_all(store.join(PICKED));
        }
    }
    state.chosen = match path {
        Some(path) => {
            let path = PathBuf::from(path);
            if !path.is_dir() {
                return Err("That folder isn't there.".into());
            }
            vec![saves::templatize(&path, &roots)?]
        }
        None => vec![],
    };
    saves::set_state(&store, &state)?;
    saves_shown(&data, &of)
}

/// Android: asks the player to let Quiver read the device's shared storage, for an app that keeps its saves there.
#[tauri::command]
async fn saves_files_ask(data: State<'_, Data>, of: SavesOf) -> Result<SavesInfo, String> {
    #[cfg(target_os = "android")]
    android::ask_files_access()?;
    saves_shown(&data, &of)
}

/// Android: the player picks the app's save folder in Android's file picker, which an app can offer its own files
/// in. Where the catalog names places inside that folder they stay the places; otherwise the folder is the place.
#[tauri::command]
async fn saves_pick(data: State<'_, Data>, of: SavesOf) -> Result<SavesInfo, String> {
    #[cfg(target_os = "android")]
    {
        let (_, store, os) = saves_at(&data, &of)?;
        let tree = android::pick_tree()?;
        let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
        let mut state = saves::state(&store);
        if let Some(old) = state.tree.as_ref().filter(|old| old.uri != tree.uri) {
            android::drop_tree(&old.uri);
        }
        // The copy was of the folder before.
        let _ = std::fs::remove_dir_all(store.join(PICKED));
        let named = !saves::picked_paths(&saves::catalog_templates(&of.locations, os)).is_empty();
        state.chosen = if named { vec![] } else { vec!["picked".into()] };
        state.tree = Some(tree);
        saves::set_state(&store, &state)?;
    }
    saves_shown(&data, &of)
}

/// Opens one of an app's save places in the file manager: one of the places its Saves tab lists, never any other path.
#[tauri::command]
async fn saves_open(data: State<'_, Data>, of: SavesOf, template: String) -> Result<(), String> {
    let (roots, store, os) = saves_at(&data, &of)?;
    let state = saves::state(&store);
    let (places, _) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    if !places.contains(&template) {
        return Err("That isn't one of this app's save places.".into());
    }
    let folder = saves::folder_of(&saves::resolve(&template, &roots, &saves::chosen_abs(&state))?);
    if !folder.is_dir() {
        return Err("This folder isn't there yet. It's made when the app first saves.".into());
    }
    reveal(&folder)
}

/// Before an app starts: what's in its likely save places, to tell afterwards where it saved (`saves_played`).
#[tauri::command]
async fn saves_watch(data: State<'_, Data>, watching: State<'_, Watching>, of: SavesOf) -> Result<(), String> {
    let (roots, _, _) = saves_at(&data, &of)?;
    let watch = saves::watch_start(&roots, &of.names);
    watching.0.lock().unwrap().insert(of.id.clone(), watch);
    Ok(())
}

/// After an app closed: the places it wrote saves to are remembered, and its saves backed up if they changed.
#[tauri::command]
async fn saves_played(data: State<'_, Data>, running: State<'_, Running>, watching: State<'_, Watching>, of: SavesOf) -> Result<Option<saves::Backup>, String> {
    // Started again already (or a second copy still runs): the next close backs up.
    if running.has(&of.id) {
        return Ok(None);
    }
    let (roots, store, os) = saves_at(&data, &of)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = saves::state(&store);
    let watch = watching.0.lock().unwrap().remove(&of.id);
    if let Some(watch) = watch {
        let found = saves::merge(&state.found, &saves::watch_end(watch, &roots));
        if found != state.found {
            state.found = found;
            saves::set_state(&store, &state)?;
        }
    }
    let (places, _) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    // Android, before the player let Quiver reach its saves: there's nothing to back up yet, and nothing wrong.
    if cfg!(target_os = "android") && saves_reach(&store, &state, &places).is_err() {
        return Ok(None);
    }
    saves::backup(&store, &places, &roots, &saves::chosen_abs(&state), &saves::Stamp { app: &of.id, version: of.version.as_deref(), reason: "played", os })
}

/// What to tell the catalog about where an app saves.
#[derive(Serialize)]
struct SavesReport {
    /// The system the places are for: "windows" for a Windows build run through Wine or Proton.
    os: &'static str,
    places: Vec<String>,
}

/// An app's saves as cloud saves compares them (cloud-saves.ts).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavesCloud {
    /// The checksum of the saves as they are now; none when there are none here.
    hash: Option<String>,
    /// Their checksum when they last matched the account's newest copy.
    synced: Option<String>,
    /// The player switched cloud saves off for this app.
    off: bool,
    os: &'static str,
    /// The player said this app's saves load on any system.
    anywhere: bool,
}

#[tauri::command]
async fn saves_cloud(data: State<'_, Data>, of: SavesOf) -> Result<SavesCloud, String> {
    let (roots, store, os) = saves_at(&data, &of)?;
    let state = saves::state(&store);
    let (places, _) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    saves_reach(&store, &state, &places)?;
    let hash = saves::current_hash(&places, &roots, &saves::chosen_abs(&state))?;
    Ok(SavesCloud { hash, synced: state.synced, off: state.cloud_off, os, anywhere: state.anywhere })
}

/// Remembers that the saves with this checksum match the account's newest copy, or with none that nothing does.
#[tauri::command]
async fn saves_synced(data: State<'_, Data>, of: SavesOf, hash: Option<String>) -> Result<(), String> {
    let (_, store, _) = saves_at(&data, &of)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = saves::state(&store);
    if state.synced != hash {
        state.synced = hash;
        saves::set_state(&store, &state)?;
    }
    Ok(())
}

/// Switches cloud saves off, or back on, for one app.
#[tauri::command]
async fn saves_cloud_off(data: State<'_, Data>, of: SavesOf, off: bool) -> Result<(), String> {
    let (_, store, _) = saves_at(&data, &of)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = saves::state(&store);
    state.cloud_off = off;
    saves::set_state(&store, &state)
}

/// Says whether one app's saves load on any system, for when the catalog doesn't say.
#[tauri::command]
async fn saves_anywhere(data: State<'_, Data>, of: SavesOf, anywhere: bool) -> Result<(), String> {
    let (_, store, _) = saves_at(&data, &of)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = saves::state(&store);
    state.anywhere = anywhere;
    saves::set_state(&store, &state)
}

/// The biggest copy the account takes, which is also the most a download may hold.
const MAX_CLOUD_COPY: u64 = 100 * 1024 * 1024;
const CLOUD_UNREACHABLE: &str = "Couldn't reach cloud saves. Check your connection and try again.";

/// A link the site signed for one copy: https, or this computer itself (tests).
fn cloud_link(url: &str) -> Result<reqwest::Url, String> {
    let link = reqwest::Url::parse(url).map_err(|_| CLOUD_UNREACHABLE.to_string())?;
    let local = matches!(link.host_str(), Some("127.0.0.1" | "localhost"));
    if link.scheme() == "https" || (link.scheme() == "http" && local) {
        Ok(link)
    } else {
        Err(CLOUD_UNREACHABLE.into())
    }
}

fn cloud_client() -> Result<reqwest::Client, String> {
    crate::net::client_builder().user_agent("QuiverLauncher/4").connect_timeout(std::time::Duration::from_secs(15)).build().map_err(|e| e.to_string())
}

/// Sends one of an app's backups to the link the site signed for it, with the headers that link was signed with.
#[tauri::command]
async fn saves_upload(data: State<'_, Data>, id: String, name: String, url: String, headers: std::collections::HashMap<String, String>) -> Result<(), String> {
    let file = saves::file_of(&data.0.join("saves").join(saves::store_name(&id)), &name)?;
    let body = tokio::fs::read(&file).await.map_err(|e| format!("Couldn't read that backup: {e}"))?;
    if body.len() as u64 > MAX_CLOUD_COPY {
        return Err("That backup is too big for cloud saves.".into());
    }
    let mut request = cloud_client()?.put(cloud_link(&url)?);
    // Its length is the body's own; the rest is what the link was signed with.
    for (key, value) in headers.iter().filter(|(key, _)| !key.eq_ignore_ascii_case("content-length")) {
        request = request.header(key.as_str(), value.as_str());
    }
    let response = request.body(body).send().await.map_err(|_| CLOUD_UNREACHABLE.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Cloud saves didn't take that backup ({}).", response.status().as_u16()));
    }
    Ok(())
}

/// Downloads a copy from the account's link and takes it in among the app's backups, checked against the checksum
/// the account has for it. Nothing of the player's saves is touched, and nothing it says about where the app saves
/// is taken up: `saves_restore` puts it in place, in the places this computer knows or the player agrees to.
#[tauri::command]
async fn saves_download(data: State<'_, Data>, of: SavesOf, url: String, size: u64, hash: String) -> Result<saves::Backup, String> {
    let (_, store, _) = saves_at(&data, &of)?;
    if size == 0 || size > MAX_CLOUD_COPY {
        return Err(saves::BAD_COPY.into());
    }
    let mut response = cloud_client()?.get(cloud_link(&url)?).send().await.map_err(|_| CLOUD_UNREACHABLE.to_string())?;
    if !response.status().is_success() {
        return Err(CLOUD_UNREACHABLE.into());
    }
    std::fs::create_dir_all(&store).map_err(|e| e.to_string())?;
    // Never a name a backup has, so half a download is never listed as one.
    let part = store.join(format!(".cloud-{}.part", std::process::id()));
    let written = async {
        use tokio::io::AsyncWriteExt;
        let mut file = tokio::fs::File::create(&part).await.ok()?;
        let mut total = 0u64;
        while let Some(chunk) = response.chunk().await.ok()? {
            total += chunk.len() as u64;
            if total > size {
                return None;
            }
            file.write_all(&chunk).await.ok()?;
        }
        file.flush().await.ok()?;
        (total == size).then_some(())
    }
    .await;
    if written.is_none() {
        let _ = std::fs::remove_file(&part);
        return Err(saves::BAD_COPY.into());
    }
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    saves::adopt(&store, &part, &hash)
}

/// The folder save backups are also kept in for the folder the player picked (sync_folder.rs): that one, or a
/// "Quiver Saves" folder inside it.
#[tauri::command]
async fn saves_folder_choose(data: State<'_, Data>, path: String) -> Result<String, String> {
    let (picked, own) = (PathBuf::from(path), data.0.clone());
    let folder = tauri::async_runtime::spawn_blocking(move || sync_folder::choose(&picked, &own)).await.map_err(|e| e.to_string())??;
    Ok(folder.to_string_lossy().into())
}

/// What the sync folder holds, by app, for Settings. `there`: false when the folder can't be found now.
#[derive(Serialize)]
struct SyncFolderKept {
    there: bool,
    apps: Vec<sync_folder::AppKept>,
}

#[tauri::command]
async fn saves_folder_summary(folder: String) -> Result<SyncFolderKept, String> {
    // Off the window's thread: a folder on a drive that's asleep, or on the network, can take a while.
    tauri::async_runtime::spawn_blocking(move || {
        let folder = PathBuf::from(folder);
        SyncFolderKept { there: folder.is_dir(), apps: sync_folder::summary(&folder) }
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn saves_folder_open(folder: String) -> Result<(), String> {
    let folder = PathBuf::from(folder);
    if !folder.is_dir() {
        return Err(sync_folder::GONE.into());
    }
    reveal(&folder)
}

/// An app's saves beside the sync folder's backups of them, as they're compared before it starts (sync-folder.ts).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavesFolder {
    /// The checksum of the saves as they are now; none when there are none here.
    hash: Option<String>,
    /// The checksum they had when they last matched the newest backup in this folder.
    synced: Option<String>,
    os: &'static str,
    /// False when the folder can't be found now: a drive that isn't plugged in.
    there: bool,
    /// The folder's backups of the app, newest first. The first arrived whole.
    copies: Vec<sync_folder::Kept>,
    /// The player said this app's saves load on any system.
    anywhere: bool,
}

#[tauri::command]
async fn saves_folder_state(data: State<'_, Data>, of: SavesOf, folder: String) -> Result<SavesFolder, String> {
    let (roots, store, os) = saves_at(&data, &of)?;
    let state = saves::state(&store);
    let (places, _) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let hash = saves::current_hash(&places, &roots, &saves::chosen_abs(&state))?;
    let anywhere = state.anywhere;
    let synced = state.folder_synced.filter(|s| s.folder == folder).map(|s| s.hash);
    let at = Path::new(&folder);
    Ok(SavesFolder { hash, synced, os, there: at.is_dir(), copies: sync_folder::list(at, &of.id, true), anywhere })
}

/// Remembers that the saves with this checksum match the newest backup in this sync folder, or with none that
/// nothing does.
fn folder_synced(store: &Path, folder: &str, hash: Option<String>) -> Result<(), String> {
    let mut state = saves::state(store);
    let synced = hash.map(|hash| saves::FolderSynced { folder: folder.to_string(), hash });
    if state.folder_synced != synced {
        state.folder_synced = synced;
        saves::set_state(store, &state)?;
    }
    Ok(())
}

#[tauri::command]
async fn saves_folder_synced(data: State<'_, Data>, of: SavesOf, folder: String, hash: Option<String>) -> Result<(), String> {
    let (_, store, _) = saves_at(&data, &of)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    folder_synced(&store, &folder, hash)
}

/// Keeps one of an app's backups in the sync folder too, as the newest there, and remembers the two match.
#[tauri::command]
async fn saves_folder_put(data: State<'_, Data>, of: SavesOf, folder: String, name: String) -> Result<sync_folder::Kept, String> {
    let (_, store, _) = saves_at(&data, &of)?;
    let file = saves::file_of(&store, &name)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let label = of.names.first().map(String::as_str).unwrap_or_default();
    let kept = sync_folder::put(Path::new(&folder), &of.id, label, &file)?;
    folder_synced(&store, &folder, Some(kept.hash.clone()))?;
    Ok(kept)
}

/// Takes one of the sync folder's backups in among the app's own. Nothing of the player's saves is touched, and
/// nothing it says about where the app saves is taken up: `saves_restore` puts it in place, in the places this
/// computer knows or the player agrees to.
#[tauri::command]
async fn saves_folder_take(data: State<'_, Data>, of: SavesOf, folder: String, name: String) -> Result<saves::Backup, String> {
    let (_, store, _) = saves_at(&data, &of)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    sync_folder::take(Path::new(&folder), &of.id, &name, &store)
}

/// The places the launcher saw an app save in that the catalog hasn't been told about (`saves::to_report`). None
/// for an app whose saves the catalog lists.
#[tauri::command]
async fn saves_to_report(data: State<'_, Data>, of: SavesOf) -> Result<SavesReport, String> {
    let (roots, store, os) = saves_at(&data, &of)?;
    let places = if saves::catalog_templates(&of.locations, os).is_empty() { saves::to_report(&saves::state(&store), &roots) } else { vec![] };
    Ok(SavesReport { os, places })
}

/// The player said the places Quiver backs up hold their saves, though a backup of them looked like more.
#[tauri::command]
async fn saves_fine(data: State<'_, Data>, of: SavesOf) -> Result<SavesInfo, String> {
    let (_, store, os) = saves_at(&data, &of)?;
    {
        let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
        let mut state = saves::state(&store);
        let (places, _) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
        state.fine = Some(saves::places_key(&places));
        saves::set_state(&store, &state)?;
    }
    saves_shown(&data, &of)
}

/// What to tell the catalog about how an app's backups look (saves::Look).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavesWarning {
    os: &'static str,
    /// Where the places came from: "catalog", "found" or "player".
    source: &'static str,
    #[serde(flatten)]
    look: saves::Look,
    /// The player said the places hold their saves.
    fine: bool,
    /// What it's remembered by once sent (`saves_warned`).
    key: String,
}

/// How an app's backups look, when the catalog hasn't been told yet: their signs, or that the player said they're
/// saves. None when there's nothing to tell.
#[tauri::command]
async fn saves_warning(data: State<'_, Data>, of: SavesOf) -> Result<Option<SavesWarning>, String> {
    let (_, store, os) = saves_at(&data, &of)?;
    let mut state = saves::state(&store);
    let (places, from) = saves::places(&state, &saves::catalog_templates(&of.locations, os));
    let source = match from {
        "catalog" => "catalog",
        "found" => "found",
        "you" => "player",
        _ => return Ok(None),
    };
    let key = saves::places_key(&places);
    let fine = state.fine.as_deref() == Some(key.as_str());
    // Asked about what the newest backup shows, without the player's word.
    state.fine = None;
    let Some(look) = saves::looks(&store, &state, &places) else { return Ok(None) };
    let key = if fine { format!("fine:{key}") } else { look.report_key(&key) };
    if state.warned.contains(&key) {
        return Ok(None);
    }
    Ok(Some(SavesWarning { os, source, look, fine, key }))
}

/// The catalog took (or refused) a report of how an app's backups look: it isn't sent again.
#[tauri::command]
async fn saves_warned(data: State<'_, Data>, of: SavesOf, key: String) -> Result<(), String> {
    let (_, store, _) = saves_at(&data, &of)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = saves::state(&store);
    if !state.warned.contains(&key) {
        state.warned.push(key);
        // A few sets of places and signs per app; the oldest are long out of date.
        if state.warned.len() > 20 {
            state.warned.remove(0);
        }
        saves::set_state(&store, &state)?;
    }
    Ok(())
}

/// The catalog took (or refused) a report of these places: they aren't sent again.
#[tauri::command]
async fn saves_reported(data: State<'_, Data>, of: SavesOf, places: Vec<String>) -> Result<(), String> {
    let (_, store, _) = saves_at(&data, &of)?;
    let _busy = SAVES_BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = saves::state(&store);
    let before = state.reported.len();
    for place in places {
        if state.found.contains(&place) && !state.reported.contains(&place) {
            state.reported.push(place);
        }
    }
    if state.reported.len() != before {
        saves::set_state(&store, &state)?;
    }
    Ok(())
}

#[cfg(target_os = "android")]
#[derive(Default)]
struct Playing(std::sync::Mutex<Option<(String, std::time::Instant)>>);

/// Where Android's Quiver notes the app it started, for the Quiver that opens after Android closed this one.
#[cfg(target_os = "android")]
fn playing_file(data: &Data) -> PathBuf {
    data.0.join("playing.json")
}

#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// The note of an app started at `started` (seconds since 1970).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn playing_record(id: &str, started: u64) -> String {
    serde_json::json!({ "id": id, "started": started }).to_string()
}

/// A session longer than this isn't counted as play time: the note was left behind, by a restart of the device, say.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
const LONGEST_SESSION_SECS: u64 = 12 * 60 * 60;

/// The session a note tells of, read at `now`; none when it isn't a note. Its saves are still looked at when the time
/// can't be trusted, with no play time counted.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn played_from(record: &str, now: u64) -> Option<Played> {
    let note: serde_json::Value = serde_json::from_str(record).ok()?;
    let id = note.get("id")?.as_str().filter(|id| !id.is_empty())?.to_string();
    let seconds = note.get("started").and_then(|s| s.as_u64()).and_then(|started| now.checked_sub(started)).filter(|s| *s <= LONGEST_SESSION_SECS).unwrap_or(0);
    Some(Played { id, seconds })
}

#[cfg(test)]
mod played_tests {
    use super::*;

    #[test]
    fn a_note_of_a_started_app_tells_how_long_it_ran() {
        let played = played_from(&playing_record("dusklight", 1_000), 1_600).unwrap();
        assert_eq!((played.id.as_str(), played.seconds), ("dusklight", 600));
    }

    #[test]
    fn a_note_left_behind_counts_no_play_time_but_still_names_the_app() {
        // Read a day later, or with the clock set back: the saves are looked at, no hours are made up.
        assert_eq!(played_from(&playing_record("a", 1_000), 1_000 + LONGEST_SESSION_SECS + 1).unwrap().seconds, 0);
        assert_eq!(played_from(&playing_record("a", 1_000), 900).unwrap().seconds, 0);
        assert_eq!(played_from(r#"{"id":"a"}"#, 900).unwrap().seconds, 0);
    }

    #[test]
    fn what_isnt_a_note_tells_nothing() {
        assert!(played_from("", 10).is_none());
        assert!(played_from("{}", 10).is_none());
        assert!(played_from(r#"{"id":""}"#, 10).is_none());
    }
}

/// Android: tells the page of the app this Quiver's last run started, when Android closed that run before the player
/// came back, so its play time is counted and its saves are backed up all the same. The page asks once it listens.
/// Elsewhere Quiver stays open behind the app, so there's nothing to tell.
#[tauri::command]
fn played_while_closed(app: tauri::AppHandle, data: State<'_, Data>) {
    #[cfg(target_os = "android")]
    {
        // Still open since it started the app: coming back tells of it (RunEvent::Resumed).
        if app.state::<Playing>().0.lock().unwrap().is_some() {
            return;
        }
        let file = playing_file(&data);
        let Ok(record) = std::fs::read_to_string(&file) else { return };
        let _ = std::fs::remove_file(&file);
        if let Some(played) = played_from(&record, now_secs()) {
            let _ = app.emit("app-closed", played);
        }
    }
    #[cfg(not(target_os = "android"))]
    let _ = (app, data);
}

/// The app's icon, saved for shortcuts; none if it can't be fetched.
async fn shortcut_icon(data: &Data, request: &shortcut::ShortcutRequest) -> Option<PathBuf> {
    let url = request.art.icon.as_deref()?;
    shortcut::save_icon(url, &data.0, &data.0.join("icons").join(install::plain_name(&request.folder).ok()?)).await.ok()
}

/// Puts a shortcut that starts the game on the desktop.
#[tauri::command]
async fn create_shortcut(app: tauri::AppHandle, request: shortcut::ShortcutRequest) -> Result<String, String> {
    let data = app.state::<Data>();
    // Whether it can start now, said here rather than when the shortcut is used.
    let game = target(&data, &request.folder, request.dir.clone(), &request.preferred, request.wine, request.program.clone(), &request.launch)?;
    // Through Quiver, so its saves sync first and are backed up after (shortcut_play.rs).
    let target = shortcut_play::shortcut_target(&request.id);
    let icon = shortcut_icon(&data, &request).await.or_else(|| cfg!(windows).then(|| game.exe.clone()));
    let path = shortcut::desktop(&target, &request.name, icon.as_deref())?;
    Ok(format!("{} is on your desktop.", path.file_name().unwrap_or_default().to_string_lossy()))
}

/// What adding a shortcut to Steam did, for saying it in one message or a batch's.
#[derive(Clone, Copy, PartialEq, Eq)]
enum SteamOutcome {
    AlreadyThere,
    Added,
    AddedAfterRestart,
    Changed,
    ChangedAfterRestart,
}

/// What adding one shortcut to Steam did, and the notes its message adds: a Windows game set to run with Proton, one
/// the player must choose Proton for, or artwork that waits for Steam to restart.
#[derive(Clone, Copy)]
struct SteamDone {
    outcome: SteamOutcome,
    proton: bool,
    choose_proton: bool,
    art_after_restart: bool,
}

impl SteamDone {
    fn already_there() -> Self {
        Self { outcome: SteamOutcome::AlreadyThere, proton: false, choose_proton: false, art_after_restart: false }
    }

    fn added(proton: bool, choose_proton: bool, art_after_restart: bool) -> Self {
        Self { outcome: SteamOutcome::Added, proton, choose_proton, art_after_restart }
    }

    fn added_after_restart() -> Self {
        Self { outcome: SteamOutcome::AddedAfterRestart, proton: false, choose_proton: false, art_after_restart: false }
    }

    fn changed() -> Self {
        Self { outcome: SteamOutcome::Changed, proton: false, choose_proton: false, art_after_restart: false }
    }

    fn changed_after_restart() -> Self {
        Self { outcome: SteamOutcome::ChangedAfterRestart, proton: false, choose_proton: false, art_after_restart: false }
    }

    /// A shortcut held to be written at once that has to wait for Steam to close instead: Steam opened meanwhile.
    fn after_restart(&mut self) {
        self.outcome = match self.outcome {
            SteamOutcome::Added => SteamOutcome::AddedAfterRestart,
            SteamOutcome::Changed => SteamOutcome::ChangedAfterRestart,
            other => other,
        };
    }

    /// The notes a message about this shortcut adds after its sentence.
    fn notes(&self) -> String {
        let mut notes = String::new();
        if self.proton {
            notes.push_str(" It's set to run with Proton.");
        }
        if self.choose_proton {
            notes.push(' ');
            notes.push_str(choose_proton());
        }
        if self.art_after_restart {
            notes.push_str(" Artwork will appear after restarting Steam.");
        }
        notes
    }
}

/// How a shortcut starts: through Quiver, or the game itself when the player bypasses it.
fn launch_how(bypass: Option<bool>) -> &'static str {
    if bypass.unwrap_or(false) { "the game directly" } else { "through Quiver" }
}

/// Says what adding one shortcut did.
fn steam_message(name: &str, done: SteamDone, how: &str) -> String {
    let notes = done.notes();
    match done.outcome {
        SteamOutcome::AlreadyThere => already_in_steam(),
        SteamOutcome::Added => format!("{}{notes}", added_to_steam(name)),
        SteamOutcome::AddedAfterRestart => format!("{}{notes}", added_after_restart(name)),
        SteamOutcome::Changed => changed_in_steam(name, how),
        SteamOutcome::ChangedAfterRestart => changes_after_restart(name, how),
    }
}

/// Several shortcuts being added to Steam together. Steam is looked for once, as the batch starts: the shortcuts it
/// can't add itself are held, then written in one go (one write of Steam's file and one backup, not one for every
/// game) if Steam was closed, or left in one file for a waiting copy if it was open.
struct SteamBatch {
    open: bool,
    held: Vec<steam::Shortcut>,
}

/// Whether Steam is open for adding a shortcut: as a batch found it, or now.
fn steam_open(batch: &Option<&mut SteamBatch>) -> bool {
    batch.as_ref().map_or_else(steam::running, |b| b.open)
}

/// What a shortcut for one game needs before Steam is touched: what it starts, its icon and its artwork.
struct SteamReady {
    name: String,
    folder: String,
    target: shortcut::Target,
    icon: Option<PathBuf>,
    art: Vec<(String, PathBuf)>,
}

/// The game's icon and Steam artwork, downloaded and saved in the data folder. The icon's picture is fetched once,
/// for the shortcut's icon and Steam's `_icon` both. A batch runs several of these at once.
async fn steam_pictures(dir: PathBuf, folder: String, art: shortcut::Art) -> (Option<PathBuf>, Vec<(String, PathBuf)>) {
    let mut icon = None;
    let mut saved: Vec<(String, PathBuf)> = Vec::new();
    let pictures = [("", &art.header), ("p", &art.capsule), ("_hero", &art.hero), ("_logo", &art.logo), ("_icon", &art.icon)];
    let mut icon_image = None;
    if let Some(url) = &art.icon {
        if let Ok(image) = shortcut::download_image(url, &dir).await {
            icon = shortcut::save_icon_image(&image, &dir.join("icons").join(&folder)).ok();
            icon_image = Some(image);
        }
    }
    for (suffix, url) in pictures {
        let Some(url) = url else { continue };
        let path = dir.join("steam-art").join(format!("{folder}{suffix}.png"));
        let image = match (suffix, icon_image.take()) {
            ("_icon", Some(image)) => Ok(image),
            _ => shortcut::download_image(url, &dir).await,
        };
        if let Ok(image) = image {
            if std::fs::create_dir_all(path.parent().unwrap()).is_ok() && image.save(&path).is_ok() {
                saved.push((suffix.into(), path));
            }
        }
    }
    (icon, saved)
}

/// What starts the game from Steam, worked out before its pictures are fetched, and its folder's name. Steam starts
/// Quiver with --launch, so its saves sync first and are backed up after (shortcut_play.rs), unless the player bypasses
/// Quiver. On Windows the game's own program is its icon when the catalog has none.
fn steam_target(data: &Data, request: &shortcut::ShortcutRequest, bypass: Option<bool>) -> Result<(shortcut::Target, String, Option<PathBuf>), String> {
    // Whether it can start now, said here rather than when Steam starts it.
    let game = target(data, &request.folder, request.dir.clone(), &request.preferred, request.wine, request.program.clone(), &request.launch)?;
    let folder = install::plain_name(&request.folder)?.to_string();
    let icon = cfg!(windows).then(|| game.exe.clone());
    let target = if bypass.unwrap_or(false) { game } else { shortcut_play::shortcut_target(&request.id) };
    Ok((target, folder, icon))
}

/// Adds one game to Steam as a non-Steam game, with its artwork, and says how it did. A batch holds the shortcuts
/// Steam can't add itself, to write them all together.
fn place_in_steam(data: &Data, ready: SteamReady, bypass: Option<bool>, batch: Option<&mut SteamBatch>) -> Result<SteamDone, String> {
    let SteamReady { name, folder, target, icon, art } = ready;
    // A Windows game on Linux that bypasses Quiver keeps Steam's own Proton.
    #[cfg(target_os = "linux")]
    if target.steam_proton {
        return add_proton(data, &name, &folder, &target, icon.as_deref(), art, batch);
    }
    put_in_steam(data, &name, &folder, &target, icon.as_deref(), art, Some(bypass.unwrap_or(false)), batch)
}

/// Adds the game to Steam as a non-Steam game, with its artwork; says what happened.
#[tauri::command]
async fn add_to_steam(app: tauri::AppHandle, request: shortcut::ShortcutRequest, bypass: Option<bool>) -> Result<String, String> {
    let data = app.state::<Data>();
    let (target, folder, game_icon) = steam_target(&data, &request, bypass)?;
    steam::account()?;
    let (icon, art) = steam_pictures(data.0.clone(), folder.clone(), request.art.clone()).await;
    let icon = icon.or(game_icon);
    let ready = SteamReady { name: request.name.clone(), folder, target, icon, art };
    let done = place_in_steam(&data, ready, bypass, None)?;
    Ok(steam_message(&request.name, done, launch_how(bypass)))
}

/// How far adding several games to Steam has got: games ready of the batch's.
#[derive(Clone, Serialize)]
struct SteamProgress {
    done: usize,
    total: usize,
}

/// How many games' pictures a batch fetches at once.
const STEAM_PICTURES_AT_ONCE: usize = 8;

/// Adds every selected game to Steam the same way; says what happened to them all, or what failed too.
#[tauri::command]
async fn add_selected_to_steam(app: tauri::AppHandle, requests: Vec<shortcut::ShortcutRequest>, bypass: Option<bool>) -> Result<String, String> {
    use futures_util::StreamExt;
    let data = app.state::<Data>();
    // One answer for all of them, rather than the same failure once for every game.
    steam::account()?;
    // The player can add games one at a time from Steam's Big Picture instead; the launcher can't while it runs under Steam.
    #[cfg(not(target_os = "linux"))]
    if steam_runs_us() {
        return Err("Steam is running Quiver, so it can't add games now. Switch to Desktop Mode (or close Steam) and add them from there.".into());
    }
    let mut failed = Vec::new();
    // What each starts, then every game's pictures, several games at a time: one after another, a hundred games'
    // downloads took minutes.
    let mut targets = Vec::new();
    for request in requests {
        match steam_target(&data, &request, bypass) {
            Ok((target, folder, game_icon)) => targets.push((request, target, folder, game_icon)),
            Err(why) => failed.push(format!("Couldn't add {} to Steam: {why}", request.name)),
        }
    }
    let jobs: Vec<_> = targets.iter().map(|(request, _, folder, _)| (data.0.clone(), folder.clone(), request.art.clone())).collect();
    let total = jobs.len();
    let mut fetching = futures_util::stream::iter(jobs)
        .map(|(dir, folder, art)| tauri::async_runtime::spawn(steam_pictures(dir, folder, art)))
        .buffered(STEAM_PICTURES_AT_ONCE);
    let mut batch = SteamBatch { open: steam::running(), held: Vec::new() };
    let mut done = Vec::new();
    // Each game goes to Steam as its pictures come in, counted for the Library to show while it works.
    let _ = app.emit("steam-progress", SteamProgress { done: 0, total });
    let mut targets = targets.into_iter();
    let mut counted = 0;
    while let Some(pictures) = fetching.next().await {
        let Some((request, target, folder, game_icon)) = targets.next() else { break };
        let (icon, art) = pictures.unwrap_or_default();
        let icon = icon.or(game_icon);
        let ready = SteamReady { name: request.name.clone(), folder, target, icon, art };
        match place_in_steam(&data, ready, bypass, Some(&mut batch)) {
            Ok(report) => done.push(report),
            Err(why) => failed.push(format!("Couldn't add {} to Steam: {why}", request.name)),
        }
        counted += 1;
        let _ = app.emit("steam-progress", SteamProgress { done: counted, total });
    }
    let SteamBatch { open, held } = batch;
    if !held.is_empty() {
        // Steam was closed: all of them in one write. Opened since, they wait for it to close like the rest.
        let written = if open { Err(String::new()) } else { steam::apply_all(&held) };
        if let Err(why) = written {
            if open || steam::running() {
                // One waiting copy writes them all in one go, so they can't overwrite one another as Steam closes.
                match queue_steam_selected(&data, held) {
                    Ok(()) => {
                        if !open {
                            done.iter_mut().for_each(SteamDone::after_restart);
                        }
                    }
                    Err(why) => {
                        failed.push(format!("Couldn't leave the shortcuts for Steam to add: {why}"));
                    }
                }
            } else {
                done.retain(|d| d.outcome == SteamOutcome::AlreadyThere);
                failed.push(format!("Couldn't add the shortcuts to Steam: {why}"));
            }
        }
    }
    let summary = selected_steam_message(&done, bypass);
    if failed.is_empty() {
        return Ok(summary);
    }
    let failed = failed.join(" ");
    Ok(if summary.is_empty() { failed } else { format!("{summary} {failed}") })
}

/// Says what adding several shortcuts together did, in a sentence for each thing that happened.
fn selected_steam_message(done: &[SteamDone], bypass: Option<bool>) -> String {
    let count = |outcome| done.iter().filter(|d| d.outcome == outcome).count();
    let shortcuts = |n| if n == 1 { "1 shortcut".to_string() } else { format!("{n} shortcuts") };
    let how = launch_how(bypass);
    let mut parts = Vec::new();
    let added = count(SteamOutcome::Added);
    if added > 0 {
        parts.push(format!("Added {} to Steam.", shortcuts(added)));
    }
    let changed = count(SteamOutcome::Changed);
    if changed > 0 {
        parts.push(format!("Updated {} to launch {how}.", shortcuts(changed)));
    }
    let already = count(SteamOutcome::AlreadyThere);
    if already > 0 {
        parts.push(format!("{} already existed.", shortcuts(already)));
    }
    let added_later = count(SteamOutcome::AddedAfterRestart);
    if added_later > 0 {
        parts.push(format!("{} will be added after Steam is restarted.", shortcuts(added_later)));
    }
    let changed_later = count(SteamOutcome::ChangedAfterRestart);
    if changed_later > 0 {
        parts.push(format!("{} will be updated to launch {how} after Steam is restarted.", shortcuts(changed_later)));
    }
    if done.iter().any(|d| d.choose_proton) {
        parts.push("For the Windows games, open each one's Properties in Steam, go to Compatibility and choose a Proton version.".into());
    } else if done.iter().any(|d| d.proton) {
        parts.push("The Windows games are set to run with Proton.".into());
    }
    if done.iter().any(|d| d.art_after_restart) {
        parts.push("Artwork will appear after restarting Steam.".into());
    }
    parts.join(" ")
}

/// Quiver's own artwork for its Steam shortcut, by grid file suffix: the portrait and wide capsules, the hero and the
/// logo over it. Its icon is the app's.
const QUIVER_STEAM_ART: [(&str, &[u8]); 5] = [
    ("", include_bytes!("../steam-art/header.png")),
    ("p", include_bytes!("../steam-art/capsule.png")),
    ("_hero", include_bytes!("../steam-art/hero.png")),
    ("_logo", include_bytes!("../steam-art/logo.png")),
    ("_icon", include_bytes!("../icons/128x128@2x.png")),
];

/// Adds Quiver Launcher itself to Steam as a non-Steam game, with its own artwork, so it starts from Steam's
/// library, Big Picture or a Steam Deck's Game Mode; says what happened.
#[tauri::command]
async fn add_quiver_to_steam(app: tauri::AppHandle) -> Result<String, String> {
    let data = app.state::<Data>();
    steam::account()?;
    let folder = "quiver-launcher";
    let dir = data.0.join("steam-art");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut art: Vec<(String, PathBuf)> = Vec::new();
    for (suffix, bytes) in QUIVER_STEAM_ART {
        let path = dir.join(format!("{folder}{suffix}.png"));
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
        art.push((suffix.into(), path));
    }
    // Windows shows a program's own icon best; elsewhere the PNG.
    let icon = if cfg!(windows) { std::env::current_exe().ok() } else { Some(dir.join(format!("{folder}_icon.png"))) };
    let done = put_in_steam(&data, "Quiver Launcher", folder, &shortcut_play::quiver_target(), icon.as_deref(), art, None, None)?;
    Ok(steam_message("Quiver Launcher", done, launch_how(None)))
}

/// Puts a shortcut in Steam with its artwork, at once or, while Steam runs, as it allows; says what happened.
/// `bypass`, when set, says whether it starts the game itself rather than through Quiver: a shortcut of the other
/// kind keeps its id, but Steam's add can't change it while Steam runs.
fn put_in_steam(data: &Data, name: &str, folder: &str, target: &shortcut::Target, icon: Option<&Path>, art: Vec<(String, PathBuf)>, bypass: Option<bool>, batch: Option<&mut SteamBatch>) -> Result<SteamDone, String> {
    // On Linux a `.desktop` names what Steam starts: Quiver and its arguments for
    // a through-Quiver shortcut, the game itself for one that bypasses it.
    #[cfg(target_os = "linux")]
    {
        add_native(data, name, folder, target, icon, art, bypass, batch)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let existing = steam::existing_named(name);
        // It's already in Steam the way it would be made: leave Steam's files as they are.
        if existing.is_some_and(|(_, through)| same_kind(through, bypass)) {
            return Ok(SteamDone::already_there());
        }
        let mut shortcut = steam::Shortcut::new(name, target, icon);
        shortcut.art = art;
        if !steam_open(&batch) {
            let done = if existing.is_some() { SteamDone::changed() } else { SteamDone::added(shortcut.proton, false, false) };
            match batch {
                Some(batch) => batch.held.push(shortcut),
                None => steam::apply(&shortcut)?,
            }
            return Ok(done);
        }
        // Steam overwrites its shortcuts as it closes, so a waiting copy writes them after.
        if steam_runs_us() {
            return Err("Steam is running Quiver, so it can't add games now. Switch to Desktop Mode (or close Steam) and add it from there.".into());
        }
        queue_or_hold(data, folder, &shortcut, batch)?;
        Ok(if existing.is_some() {
            SteamDone::changed_after_restart()
        } else {
            let mut done = SteamDone::added_after_restart();
            done.proton = shortcut.proton;
            done
        })
    }
}

/// Whether a shortcut Steam has, which starts the game through Quiver or not, is the kind asked for: through Quiver
/// unless the player asked to bypass it.
fn same_kind(through: bool, bypass: Option<bool>) -> bool {
    through != bypass.unwrap_or(false)
}

/// Says a shortcut of the kind asked for is already in Steam, so nothing was written.
fn already_in_steam() -> String {
    "That shortcut already exists.".into()
}

/// Says a new shortcut was added to Steam.
fn added_to_steam(name: &str) -> String {
    format!("A shortcut for {name} has been added to Steam.")
}

/// Says a new shortcut will be added once Steam restarts.
fn added_after_restart(name: &str) -> String {
    format!("A shortcut for {name} will be added after Steam is restarted.")
}

/// Says a shortcut already in Steam will change how it starts after Steam restarts.
fn changes_after_restart(name: &str, how: &str) -> String {
    format!("A shortcut for {name} exists already. It will be updated to launch {how} after you restart Steam.")
}

/// Says a shortcut already in Steam now starts the other way, written at once.
fn changed_in_steam(name: &str, how: &str) -> String {
    format!("A shortcut for {name} exists already. It now launches {how}.")
}

#[cfg(test)]
mod shortcut_message_tests {
    use super::{
        added_after_restart, added_to_steam, already_in_steam, changed_in_steam, changes_after_restart, same_kind,
        selected_steam_message, steam_message, SteamDone, SteamOutcome,
    };

    #[test]
    fn a_shortcut_of_the_same_kind_is_left_alone() {
        assert_eq!(already_in_steam(), "That shortcut already exists.");
    }

    #[test]
    fn a_new_shortcut_says_it_was_added() {
        assert_eq!(added_to_steam("Test Port"), "A shortcut for Test Port has been added to Steam.");
    }

    #[test]
    fn a_new_shortcut_added_at_restart_says_so() {
        assert_eq!(
            added_after_restart("Test Port"),
            "A shortcut for Test Port will be added after Steam is restarted."
        );
    }

    #[test]
    fn the_kind_asked_for_is_through_quiver_unless_bypassing() {
        assert!(same_kind(true, None));
        assert!(!same_kind(false, None));
        assert!(same_kind(true, Some(false)));
        assert!(same_kind(false, Some(true)));
        assert!(!same_kind(true, Some(true)));
        assert!(!same_kind(false, Some(false)));
    }

    #[test]
    fn a_shortcut_that_changes_kind_says_to_restart_steam() {
        assert_eq!(
            changes_after_restart("Test Port", "through Quiver"),
            "A shortcut for Test Port exists already. It will be updated to launch through Quiver after you restart Steam."
        );
        assert_eq!(
            changes_after_restart("Test Port", "the game directly"),
            "A shortcut for Test Port exists already. It will be updated to launch the game directly after you restart Steam."
        );
    }

    #[test]
    fn a_windows_game_added_while_steam_runs_says_to_pick_proton() {
        assert_eq!(super::choose_proton(), "To play it, open its Properties in Steam, go to Compatibility and choose a Proton version.");
    }

    #[test]
    fn a_shortcut_changed_at_once_says_how_it_starts_now() {
        assert_eq!(
            changed_in_steam("Test Port", "the game directly"),
            "A shortcut for Test Port exists already. It now launches the game directly."
        );
    }

    #[test]
    fn one_shortcut_reads_as_before() {
        assert_eq!(
            steam_message("Test Port", SteamDone::added(false, false, false), "through Quiver"),
            "A shortcut for Test Port has been added to Steam."
        );
        assert_eq!(
            steam_message("Test Port", SteamDone::added_after_restart(), "through Quiver"),
            "A shortcut for Test Port will be added after Steam is restarted."
        );
        assert_eq!(
            steam_message("Test Port", SteamDone::changed(), "the game directly"),
            "A shortcut for Test Port exists already. It now launches the game directly."
        );
        assert_eq!(
            steam_message("Test Port", SteamDone::changed_after_restart(), "through Quiver"),
            "A shortcut for Test Port exists already. It will be updated to launch through Quiver after you restart Steam."
        );
    }

    #[test]
    fn one_shortcut_keeps_its_proton_and_artwork_notes() {
        assert_eq!(
            steam_message("Test Port", SteamDone::added(true, false, false), "the game directly"),
            "A shortcut for Test Port has been added to Steam. It's set to run with Proton."
        );
        assert_eq!(
            steam_message("Test Port", SteamDone::added(false, true, true), "the game directly"),
            "A shortcut for Test Port has been added to Steam. To play it, open its Properties in Steam, go to Compatibility and choose a Proton version. Artwork will appear after restarting Steam."
        );
    }

    #[test]
    fn a_batch_says_what_happened_to_all_of_them() {
        let done = [
            SteamDone::added(false, false, false),
            SteamDone::already_there(),
            SteamDone::added_after_restart(),
        ];
        assert_eq!(
            selected_steam_message(&done, None),
            "Added 1 shortcut to Steam. 1 shortcut already existed. 1 shortcut will be added after Steam is restarted."
        );
    }

    #[test]
    fn a_batch_of_the_same_kind_changed_says_so_once() {
        let done = [SteamDone::changed(), SteamDone::changed_after_restart(), SteamDone::changed_after_restart()];
        assert_eq!(
            selected_steam_message(&done, Some(true)),
            "Updated 1 shortcut to launch the game directly. 2 shortcuts will be updated to launch the game directly after Steam is restarted."
        );
    }

    #[test]
    fn a_batch_of_the_same_kind_that_already_exists_leaves_them_alone() {
        let done = [SteamDone::already_there(), SteamDone::already_there()];
        assert_eq!(selected_steam_message(&done, None), "2 shortcuts already existed.");
        assert!(done.iter().all(|d| d.outcome == SteamOutcome::AlreadyThere));
    }

    #[test]
    fn a_batch_keeps_its_proton_and_artwork_notes() {
        let done = [SteamDone::added(false, true, true)];
        assert_eq!(
            selected_steam_message(&done, Some(true)),
            "Added 1 shortcut to Steam. For the Windows games, open each one's Properties in Steam, go to Compatibility and choose a Proton version. Artwork will appear after restarting Steam."
        );
    }
}

/// Adds a Windows game Steam runs with its own Proton: a `.desktop` naming the game, so Steam stores it as the
/// program and applies a compat tool. Added at once through the running Steam, or written directly once Steam
/// closes. Linux only.
#[cfg(target_os = "linux")]
fn add_proton(data: &Data, name: &str, folder: &str, target: &shortcut::Target, icon: Option<&Path>, art: Vec<(String, PathBuf)>, batch: Option<&mut SteamBatch>) -> Result<SteamDone, String> {
    let existing = steam::existing_desktop(&steam::Launcher::desktop_at(&data.0, folder));
    // It's already in Steam the way it would be made: leave Steam's files as they are.
    if matches!(existing, Some((_, false))) {
        return Ok(SteamDone::already_there());
    }
    let launcher = steam::Launcher::write_proton(&data.0, folder, name, target, icon)?;
    let mut shortcut = steam::Shortcut::new(name, target, icon);
    shortcut.shortcut_path = launcher.desktop().to_string_lossy().into_owned();
    shortcut.art = art;
    // Steam reads the grid folder as it loads, so artwork added now shows after a restart; the shortcut itself is already there.
    let art_after_restart = !shortcut.art.is_empty();
    if !steam_open(&batch) {
        let done = if existing.is_some() { SteamDone::changed() } else { SteamDone::added(true, false, false) };
        match batch {
            Some(batch) => batch.held.push(shortcut),
            None => steam::apply(&shortcut)?,
        }
        return Ok(done);
    }
    // Steam is running: it adds the shortcut itself, at once, and its own write is what lasts.
    let ids = match existing {
        // One of this app that starts through Quiver: Steam's add can't change it, so a waiting copy writes this one
        // with its id once Steam closes.
        Some((id, true)) => {
            shortcut.appid = Some(id);
            queue_or_hold(data, folder, &shortcut, batch)?;
            return Ok(SteamDone::changed_after_restart());
        }
        Some((id, false)) => vec![id],
        None => match steam::add_now(launcher.desktop()) {
            Ok(()) => steam_ids(&launcher, name),
            // Steam wouldn't take it now: a waiting copy adds it once Steam closes.
            Err(_) => {
                queue_or_hold(data, folder, &shortcut, batch)?;
                return Ok(SteamDone::added_after_restart());
            }
        },
    };
    if let Ok((user, _)) = steam::account() {
        for id in ids {
            let _ = steam::place_art(&user, id, &shortcut.art);
        }
    }
    // Steam keeps its compat tools in config.vdf, which it rewrites as it closes, so one written now wouldn't last:
    // the player picks Proton in Steam.
    Ok(SteamDone::added(false, true, art_after_restart))
}

/// Says to pick Proton in Steam for a Windows game added while Steam runs, which Quiver can't set then.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn choose_proton() -> &'static str {
    "To play it, open its Properties in Steam, go to Compatibility and choose a Proton version."
}

/// Adds a native Linux shortcut: a `.desktop` naming the game's own program, so
/// Steam stores the program and starts it in the game's folder. Added at once
/// through the running Steam, which writes it itself, or written directly once
/// Steam closes. Linux only.
#[cfg(target_os = "linux")]
fn add_native(data: &Data, name: &str, folder: &str, target: &shortcut::Target, icon: Option<&Path>, art: Vec<(String, PathBuf)>, bypass: Option<bool>, batch: Option<&mut SteamBatch>) -> Result<SteamDone, String> {
    let existing = steam::existing_desktop(&steam::Launcher::desktop_at(&data.0, folder));
    // It's already in Steam the way it would be made: leave Steam's files as they are.
    if existing.is_some_and(|(_, through)| same_kind(through, bypass)) {
        return Ok(SteamDone::already_there());
    }
    let launcher = steam::Launcher::write(&data.0, folder, name, target, icon)?;
    let shortcut = launcher.shortcut(name, target, icon, art);
    // Steam reads the grid folder as it loads, so artwork added now shows after a restart; the shortcut itself is already there.
    let art_after_restart = !shortcut.art.is_empty();
    if !steam_open(&batch) {
        let done = if existing.is_some() { SteamDone::changed() } else { SteamDone::added(false, false, false) };
        match batch {
            Some(batch) => batch.held.push(shortcut),
            None => steam::apply(&shortcut)?,
        }
        return Ok(done);
    }
    // Steam is running: it adds the shortcut itself, at once, and its own write is what lasts.
    let ids = match existing {
        // The player chose the other kind for this app: Steam's add can't change the one it has, so a waiting copy
        // writes this one with its id once Steam closes.
        Some((id, _)) => {
            let mut shortcut = shortcut;
            shortcut.appid = Some(id);
            queue_or_hold(data, folder, &shortcut, batch)?;
            return Ok(SteamDone::changed_after_restart());
        }
        None => match steam::add_now(launcher.desktop()) {
            Ok(()) => steam_ids(&launcher, name),
            // Steam wouldn't take it now: a waiting copy adds it once Steam closes.
            Err(_) => {
                queue_or_hold(data, folder, &shortcut, batch)?;
                return Ok(SteamDone::added_after_restart());
            }
        },
    };
    if let Ok((user, _)) = steam::account() {
        for id in ids {
            let _ = steam::place_art(&user, id, &shortcut.art);
        }
    }
    Ok(SteamDone::added(false, false, art_after_restart))
}

/// The app ids to name a live add's artwork for. Steam assigns a shortcut's id
/// itself when it adds one, and it need not be the CRC of the program and name,
/// so its own write of shortcuts.vdf is read back, for a few seconds, and the
/// id it chose is used. Without one in time, the ids the shortcut might get are
/// guessed instead, so the artwork lands whichever way Steam wrote it.
#[cfg(target_os = "linux")]
fn steam_ids(launcher: &steam::Launcher, name: &str) -> Vec<u32> {
    for _ in 0..16 {
        if let Some(id) = steam::existing_id(launcher).or_else(|| steam::id_of(name, &launcher.exe())) {
            return vec![id];
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
    launcher.app_ids(name)
}

/// Leaves a shortcut for a separate copy of the launcher to add once Steam closes.
fn queue_steam(data: &Data, folder: &str, shortcut: &steam::Shortcut) -> Result<(), String> {
    queue_steam_file(&data.0, &data.0.join(format!("steam-{folder}.json")), shortcut)
}

/// Queues the shortcut for a separate copy of the launcher to write once Steam closes, or, in a batch, holds it for
/// the batch to leave with the others in one file.
fn queue_or_hold(data: &Data, folder: &str, shortcut: &steam::Shortcut, batch: Option<&mut SteamBatch>) -> Result<(), String> {
    match batch {
        Some(batch) => {
            batch.held.push(shortcut.clone());
            Ok(())
        }
        None => queue_steam(data, folder, shortcut),
    }
}

/// Leaves several shortcuts for a separate copy of the launcher to add in one write once Steam closes, so they can't
/// overwrite each other as one waiting copy per shortcut could.
fn queue_steam_selected(data: &Data, all: Vec<steam::Shortcut>) -> Result<(), String> {
    if all.is_empty() {
        return Ok(());
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    queue_steam_file(&data.0, &data.0.join(format!("steam-selected-{stamp}.json")), &all)
}

/// Leaves what's in `queued` (a shortcut, or several) in the data folder `dir` to be written once Steam closes.
fn queue_steam_file(dir: &Path, queued: &Path, what: &impl Serialize) -> Result<(), String> {
    std::fs::write(queued, serde_json::to_vec(what).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    wait_for_steam(dir, queued)
}

/// On Windows this Quiver waits for Steam to close itself, one wait for every shortcut queued (steam::wait_in_background).
/// A separate waiting copy kept Quiver's program open for as long as Steam stayed open, up to a day, so it couldn't be
/// rebuilt, updated or uninstalled meanwhile. What's still queued when Quiver closes is written after it starts again.
#[cfg(windows)]
fn wait_for_steam(dir: &Path, _queued: &Path) -> Result<(), String> {
    steam::wait_in_background(dir.to_path_buf());
    Ok(())
}

/// Elsewhere a separate copy of the launcher waits, which outlives it: Linux and macOS let a running program be
/// replaced, and a Steam Deck closes the desktop's Quiver as it switches to Game Mode.
#[cfg(not(windows))]
fn wait_for_steam(_dir: &Path, queued: &Path) -> Result<(), String> {
    let args = [OsStr::new("--add-to-steam"), queued.as_os_str()];
    // A Flatpak's copy in a sandbox of its own: this one's ends with the launcher.
    let mut waiting = match sandbox::relaunch(&args) {
        Some(command) => command,
        None => {
            let exe = std::env::var_os("APPIMAGE").map(PathBuf::from).or_else(|| std::env::current_exe().ok()).ok_or("Couldn't find Quiver Launcher's program.")?;
            let mut command = Command::new(exe);
            command.args(args);
            command
        }
    };
    waiting
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Opens an installed app's folder in the file manager: the folder of an app
/// in installs.json, by the app's id.
#[tauri::command]
fn open_folder(data: State<Data>, id: String) -> Result<(), String> {
    let installs: serde_json::Value = std::fs::read(state_file(&data, "installs")?)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let install = installs.get(&id).ok_or("This app isn't installed.")?;
    // A Windows installer's files are where its program is, not in the app's folder.
    if let Some(program) = install["program"].as_str().filter(|_| install["installer"] == "msi" || install["installer"] == "setup") {
        if let Some(parent) = Path::new(program).parent().filter(|p| p.is_dir()) {
            return reveal(parent);
        }
    }
    let folder = install["folder"].as_str().unwrap_or_default();
    reveal(&present_app_dir(&data, folder, install["dir"].as_str().map(str::to_string))?)
}

/// Opens an apps folder in the file manager: the one apps install in, or one
/// an installed app is kept in (installs.json), never any other path.
#[tauri::command]
fn open_apps_folder(data: State<Data>, path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    let installs: serde_json::Value = std::fs::read(state_file(&data, "installs")?)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let holds_one = installs
        .as_object()
        .into_iter()
        .flat_map(|o| o.values())
        .filter_map(|i| i["dir"].as_str())
        .any(|d| Path::new(d).parent().is_some_and(|p| p == path));
    if path != data.apps() && !holds_one {
        return Err("That isn't one of your apps folders.".into());
    }
    if !path.is_dir() {
        return Err("This folder isn't there. Is its drive connected?".into());
    }
    reveal(&path)
}

/// Shows a folder in Explorer, Files or Finder. End-to-end tests note it in
/// `QUIVER_OPENED` instead of opening a window.
fn reveal(dir: &Path) -> Result<(), String> {
    if let Some(log) = std::env::var_os("QUIVER_OPENED") {
        append_log(Path::new(&log), &dir.to_string_lossy());
        return Ok(());
    }
    if cfg!(target_os = "android") {
        return Err("Android keeps an app's files to itself, so there's no folder to open.".into());
    }
    // The system's file manager, from a Flatpak too, rather than the portal's choice of app (host.rs).
    host::open(dir, None).map_err(|e| e.to_string())
}

/// Makes a new folder in the apps folder for an app the player fills
/// themselves, opens it for them, and resolves to its name. Never one that's
/// already there: it could be another app's.
#[tauri::command]
fn create_app_folder(data: State<Data>, name: String) -> Result<String, String> {
    let name = install::plain_name(&name)?.to_string();
    let dir = data.apps().join(&name);
    if dir.exists() {
        return Err(format!("There's already a folder named {name} in your apps folder. Choose another name."));
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    reveal(&dir)?;
    Ok(name)
}

/// Renames an installed app's folder, and its Proton prefix (named `from`, the
/// folder name the launcher keeps for it) with it: one at the top of the apps
/// folder, or `dir`, where it is (its console's folder, or a folder the player
/// located), whatever that's called. Not while the launcher has it running: its
/// files are in use.
#[tauri::command]
fn rename_app_folder(data: State<Data>, running: State<Running>, id: String, from: String, to: String, dir: Option<String>) -> Result<(), String> {
    if running.has(&id) {
        return Err("Close the app first, then rename its folder.".into());
    }
    let from = install::plain_name(&from)?;
    let to = install::plain_name(&to)?;
    // One kept elsewhere (a console folder, or one the player located) is renamed where it is, whatever it's called.
    let old = match dir {
        None => data.apps().join(from),
        Some(dir) => PathBuf::from(dir),
    };
    apps_folder::rename(&old, &data.0.join("proton"), from, to)
}

/// Those of `names` that are files in an installed app's folder.
#[tauri::command]
fn app_files(data: State<Data>, folder: String, dir: Option<String>, names: Vec<String>) -> Result<Vec<String>, String> {
    Ok(install::files_present(&present_app_dir(&data, &folder, dir)?, &names))
}

/// Adds and takes away the empty files in an installed app's folder (Add files
/// to folder); returns those that stayed because they weren't empty. Not while
/// the launcher has it running: it wouldn't see them until its next start.
#[tauri::command]
fn set_app_files(data: State<Data>, running: State<Running>, id: String, folder: String, dir: Option<String>, add: Vec<String>, remove: Vec<String>) -> Result<Vec<String>, String> {
    if running.has(&id) {
        return Err("Close the app first, then change the files in its folder.".into());
    }
    install::set_files(&present_app_dir(&data, &folder, dir)?, &add, &remove)
}

/// Asks the player for a program on this computer, looking in `dir` first; null if they cancel.
/// `QUIVER_PICK` answers instead in end-to-end tests.
#[tauri::command]
async fn pick_program(app: tauri::AppHandle, window: tauri::WebviewWindow, dir: Option<String>) -> Option<String> {
    if let Some(path) = std::env::var_os("QUIVER_PICK") {
        return Some(path.to_string_lossy().into());
    }
    let filter: Option<(&str, &[&str])> = match OS {
        "windows" => Some(("Programs", &["exe", "lnk", "bat", "cmd"])),
        "macos" => Some(("Apps", &["app"])),
        _ => None,
    };
    let path = picker::choose(&app, &window, picker::Want::File, "Choose the executable that starts the app", dir.as_deref().map(Path::new), filter).await?;
    Some(path.to_string_lossy().into())
}

/// The kinds of sound file the launcher's music can be: what WebView2, Chromium (CEF) and a Mac's WebKit all play.
const MUSIC_EXTENSIONS: &[&str] = &["mp3", "ogg", "opus", "flac", "wav", "m4a"];
/// More than an hour of music at a high bitrate: past it, it's not a file to keep in memory.
const MUSIC_MAX_BYTES: u64 = 200 * 1024 * 1024;

/// Asks the player for a sound file to play behind the launcher (music.ts), as Quiver Launcher 3 did; null if they
/// cancel. `QUIVER_PICK` answers instead in end-to-end tests.
#[tauri::command]
async fn pick_music(app: tauri::AppHandle, window: tauri::WebviewWindow, title: String, dir: Option<String>) -> Option<String> {
    if let Some(path) = std::env::var_os("QUIVER_PICK") {
        return Some(path.to_string_lossy().into());
    }
    let path = picker::choose(&app, &window, picker::Want::File, &title, dir.as_deref().map(Path::new), Some(("Music", MUSIC_EXTENSIONS))).await?;
    Some(path.to_string_lossy().into())
}

/// The launcher's music file, for the page to play: only a sound file, and not one too large to hold in memory.
#[tauri::command]
async fn read_music(path: String) -> Result<tauri::ipc::Response, String> {
    let path = PathBuf::from(path);
    let kind = path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    if !kind.is_some_and(|k| MUSIC_EXTENSIONS.contains(&k.as_str())) {
        return Err("That isn't a music file Quiver can play.".into());
    }
    let size = tokio::fs::metadata(&path).await.map_err(|e| e.to_string())?.len();
    if size > MUSIC_MAX_BYTES {
        return Err("That music file is too large to play.".into());
    }
    Ok(tauri::ipc::Response::new(tokio::fs::read(&path).await.map_err(|e| e.to_string())?))
}

/// The kinds of picture the library's background can be, as in Quiver Launcher 3: what WebView2, Chromium (CEF) and a Mac's WebKit all show.
const BACKGROUND_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "gif", "bmp", "webp"];
/// A long animated GIF or a very large photo: past it, it's not a file to keep in memory.
const BACKGROUND_MAX_BYTES: u64 = 100 * 1024 * 1024;

/// Asks the player for a picture to show behind the library's grid (library-background.tsx), as Quiver Launcher 3 did;
/// null if they cancel. `QUIVER_PICK` answers instead in end-to-end tests.
#[tauri::command]
async fn pick_background(app: tauri::AppHandle, window: tauri::WebviewWindow, title: String, dir: Option<String>) -> Option<String> {
    if let Some(path) = std::env::var_os("QUIVER_PICK") {
        return Some(path.to_string_lossy().into());
    }
    let path = picker::choose(&app, &window, picker::Want::File, &title, dir.as_deref().map(Path::new), Some(("Pictures", BACKGROUND_EXTENSIONS))).await?;
    Some(path.to_string_lossy().into())
}

/// The library's background picture, for the page to show: only a picture, and not one too large to hold in memory.
#[tauri::command]
async fn read_background(path: String) -> Result<tauri::ipc::Response, String> {
    let path = PathBuf::from(path);
    let kind = path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    if !kind.is_some_and(|k| BACKGROUND_EXTENSIONS.contains(&k.as_str())) {
        return Err("That isn't a picture Quiver can show.".into());
    }
    let size = tokio::fs::metadata(&path).await.map_err(|e| e.to_string())?.len();
    if size > BACKGROUND_MAX_BYTES {
        return Err("That picture is too large to show.".into());
    }
    Ok(tauri::ipc::Response::new(tokio::fs::read(&path).await.map_err(|e| e.to_string())?))
}

/// Asks the player for a picture of an app and keeps a copy sized for `slot` (custom_art.rs): the copy's name, null
/// if they cancel. `QUIVER_PICK` answers instead in end-to-end tests.
#[tauri::command]
async fn pick_artwork(app: tauri::AppHandle, window: tauri::WebviewWindow, title: String, slot: String) -> Result<Option<String>, String> {
    let path = match std::env::var_os("QUIVER_PICK") {
        Some(path) => Some(PathBuf::from(path)),
        None => picker::choose(&app, &window, picker::Want::File, &title, None, Some(("Pictures", custom_art::EXTENSIONS))).await,
    };
    let Some(path) = path else { return Ok(None) };
    let data = app.state::<Data>().0.clone();
    tauri::async_runtime::spawn_blocking(move || custom_art::import(&path, &data, &slot)).await.map_err(|e| e.to_string())?.map(Some)
}

/// Keeps a copy of a picture already on the computer, sized for `slot`: the one the player chose for an app in
/// Quiver Launcher 3, brought over with it (v3.rs). Its copy's name (custom_art.rs).
#[tauri::command]
async fn import_artwork(app: tauri::AppHandle, path: String, slot: String) -> Result<String, String> {
    let data = app.state::<Data>().0.clone();
    tauri::async_runtime::spawn_blocking(move || custom_art::import(Path::new(&path), &data, &slot)).await.map_err(|e| e.to_string())?
}

/// Deletes the kept pictures other than `files`.
#[tauri::command]
fn keep_artwork(data: State<Data>, files: Vec<String>) {
    custom_art::keep_only(&data.0, &files);
}

/// A newer Quiver Launcher, if there is one. Debug builds only look when
/// `QUIVER_UPDATE_API` says where; `QUIVER_SKIP_UPDATES` turns checking off.
#[tauri::command]
async fn check_update(app: tauri::AppHandle, preview: bool) -> Result<Option<update::Available>, String> {
    if std::env::var_os("QUIVER_SKIP_UPDATES").is_some() || (cfg!(debug_assertions) && std::env::var_os("QUIVER_UPDATE_API").is_none()) {
        return Ok(None);
    }
    let releases = update::releases().await?;
    let current = app.package_info().version.to_string();
    Ok(update::newest(&releases, &current, preview).map(|r| update::available(r, &update::kind())))
}

#[derive(Serialize, Clone)]
struct UpdateProgress {
    done: u64,
    total: Option<u64>,
}

/// Downloads `version`, checks its signature, backs up the saved files, puts
/// it in place and starts it; this copy then closes.
#[tauri::command]
async fn install_update(app: tauri::AppHandle, version: String) -> Result<(), String> {
    let kind = update::kind();
    let releases = update::releases().await?;
    let release = releases.iter().find(|r| r.tag_name.trim_start_matches('v') == version).ok_or("That update isn't available any more.")?;
    let key = update::public_key().ok_or("This copy of Quiver Launcher can't check an update's signature.")?;
    let asset = update::asset(release, &kind).ok_or("This release has no download for this computer.")?;
    let signature = asset_url(&format!("{}.sig", asset.name), release).ok_or("The update isn't signed, so it wasn't installed.")?;
    let signature = String::from_utf8(update::download(&signature, |_, _| {}).await?).map_err(|_| "The update's signature can't be read.")?;
    let bytes = update::download(&asset.browser_download_url, |done, total| {
        let _ = app.emit("update-progress", UpdateProgress { done, total });
    })
    .await?;
    update::verify(&key, &bytes, &signature)?;
    let data = app.state::<Data>().0.clone();
    update::back_up(&data, &app.package_info().version.to_string(), &version).map_err(|e| format!("Couldn't back up your library before updating: {e}"))?;
    let failed = |e: std::io::Error| format!("Couldn't put the update in place: {e}");
    let mut start = match &kind {
        update::Kind::AppImage(image) => {
            update::swap(image, &bytes).map_err(failed)?;
            Command::new(image)
        }
        update::Kind::Portable(exe) => {
            update::swap(exe, &update::exe_from_zip(&bytes)?).map_err(failed)?;
            Command::new(exe)
        }
        update::Kind::Installer => {
            let installer = std::env::temp_dir().join(&asset.name);
            std::fs::write(&installer, &bytes).map_err(failed)?;
            // Passive, then start the launcher again when it's done.
            let mut command = Command::new(installer);
            command.args(["/P", "/R"]);
            command
        }
        update::Kind::Apk => {
            let apk = app.path().app_cache_dir().map_err(|e| e.to_string())?.join(&asset.name);
            std::fs::create_dir_all(apk.parent().unwrap_or(Path::new("."))).and_then(|_| std::fs::write(&apk, &bytes)).map_err(failed)?;
            // Android closes this copy as it installs the new one, once the player confirms it.
            #[cfg(target_os = "android")]
            return tauri::async_runtime::spawn_blocking(move || android::install(&apk).map(|_| ())).await.map_err(|e| e.to_string())?;
            #[cfg(not(target_os = "android"))]
            return Err("Only Android installs an APK.".into());
        }
        update::Kind::Flatpak => {
            // Where the system's flatpak can read it: the cache folder is the same path outside the sandbox.
            let bundle = app.path().app_cache_dir().map_err(|e| e.to_string())?.join(&asset.name);
            std::fs::create_dir_all(bundle.parent().unwrap_or(Path::new("."))).and_then(|_| std::fs::write(&bundle, &bytes)).map_err(failed)?;
            let installed = tauri::async_runtime::spawn_blocking({
                let bundle = bundle.clone();
                move || flatpak::update(&bundle)
            })
            .await
            .map_err(|e| e.to_string())?;
            let _ = std::fs::remove_file(&bundle);
            installed?;
            sandbox::relaunch(&[]).ok_or("Quiver Launcher isn't running as a Flatpak.")?
        }
        update::Kind::MacApp(bundle) => {
            update::mac_replaceable(bundle)?;
            let current = bundle.clone();
            tauri::async_runtime::spawn_blocking(move || {
                update::swap_app(&current, &bytes, |new| {
                    #[cfg(target_os = "macos")]
                    return update::mac_check(&current, new);
                    #[cfg(not(target_os = "macos"))]
                    return { let _ = new; Ok(()) };
                })
            })
            .await
            .map_err(|e| e.to_string())??;
            // Opened once this copy has closed, the way Finder opens an app, so macOS sees the new one start.
            let mut command = Command::new("/bin/sh");
            command.args(["-c", "while kill -0 \"$0\" 2>/dev/null; do sleep 0.2; done; exec /usr/bin/open \"$1\""]).arg(std::process::id().to_string()).arg(bundle);
            command
        }
        update::Kind::Elsewhere => return Err("Update Quiver Launcher the way you installed it.".into()),
    };
    start.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    start.spawn().map_err(|e| format!("Couldn't start the new version: {e}"))?;
    app.exit(0);
    Ok(())
}

/// A file attached to a release, by name.
fn asset_url(name: &str, release: &update::Release) -> Option<String> {
    release.assets.iter().find(|a| a.name == name).map(|a| a.browser_download_url.clone())
}

/// A prefix Quiver Launcher 3 kept in an app's folder (launch.rs), for Launch options to offer: where it is, and
/// whether it's Wine's own and not a Proton's. Only Linux runs apps in one.
#[tauri::command(async)]
fn old_prefix(data: State<'_, Data>, folder: String, dir: Option<String>) -> Option<(String, bool)> {
    let dir = app_dir(&data, &folder, dir).ok().filter(|d| OS == "linux" && d.is_dir())?;
    launch::v3_prefix(&dir, None)
}

/// The executable Play starts when the player hasn't chosen one, as `target`
/// finds it, for Launch options to name: relative to the app's folder when
/// it's inside, else its full path (one a setup script installed). None when
/// there's none, or it isn't a file Quiver picks (a Windows installer's or a
/// Flatpak's).
/// Off the window's thread, as the commands below that look through an app's folder are: a big one takes a while.
#[tauri::command(async)]
fn found_program(data: State<'_, Data>, folder: String, dir: Option<String>, preferred: Vec<String>, wine: bool) -> Result<Option<String>, String> {
    let Some(dir) = app_dir(&data, &folder, dir).ok().filter(|d| d.is_dir()) else { return Ok(None) };
    if msi::installed(&dir) || setup::elsewhere(&dir) || flatpak::installed(&dir).is_some() {
        return Ok(None);
    }
    let found = install::find_executable(&dir, &preferred, if wine { "windows" } else { OS }).or_else(|| (OS == "linux" && !wine).then(|| install::find_executable(&dir, &preferred, "windows")).flatten());
    let Some(exe) = found else { return Ok(None) };
    let exe = if cfg!(windows) && script::installs(&dir, &exe) { script::installed(&dir).unwrap_or(exe) } else { exe };
    Ok(Some(exe.strip_prefix(&dir).unwrap_or(&exe).to_string_lossy().into_owned()))
}

/// The programs in an installed app's folder, relative to it, for the player
/// to pick which ones Play starts.
#[tauri::command(async)]
fn list_programs(data: State<'_, Data>, folder: String, dir: Option<String>) -> Result<Vec<String>, String> {
    let root = app_dir(&data, &folder, dir)?;
    Ok(install::programs(&root, OS)
        .iter()
        .filter_map(|p| p.strip_prefix(&root).ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect())
}

/// The kinds of file in an installed app's folder, for an error report (`install::file_kinds`).
#[tauri::command(async)]
fn file_kinds(data: State<'_, Data>, folder: String, dir: Option<String>) -> Result<Vec<String>, String> {
    Ok(install::file_kinds(&app_dir(&data, &folder, dir)?))
}

/// The programs in an installed app's folder when none is one the catalog prefers, for the catalog to learn which
/// starts it (`install::preferred_missed`); None when the catalog prefers none, or one is there. A Windows build run
/// through Wine is looked at as Windows'.
#[tauri::command(async)]
fn missed_programs(data: State<'_, Data>, folder: String, dir: Option<String>, preferred: Vec<String>, wine: bool) -> Result<Option<Vec<String>>, String> {
    let os = if wine { "windows" } else { OS };
    Ok(install::preferred_missed(&app_dir(&data, &folder, dir)?, &preferred, os))
}

/// Asks which program starts an installed app, starting in its folder: one
/// inside it is kept relative to it, so it survives the folder moving; one
/// anywhere else by its full path (`launch::chosen_program`), such as a game
/// the app's own installer put on another drive. An app the player added from
/// elsewhere (`program`) keeps the full path either way.
/// `QUIVER_PICK` answers instead in end-to-end tests.
#[tauri::command]
async fn pick_executable(app: tauri::AppHandle, window: tauri::WebviewWindow, folder: String, dir: Option<String>, program: Option<String>) -> Result<Option<String>, String> {
    let data = app.state::<Data>();
    let root = match &program {
        Some(program) => Path::new(program).parent().map(Path::to_path_buf).unwrap_or_default(),
        None => app_dir(&data, &folder, dir)?,
    };
    let picked = match std::env::var_os("QUIVER_PICK") {
        Some(path) => Some(PathBuf::from(path)),
        None => picker::choose(&app, &window, picker::Want::File, "Choose the executable that starts the app", Some(&root), None).await,
    };
    let Some(picked) = picked else { return Ok(None) };
    if program.is_some() {
        return Ok(Some(picked.to_string_lossy().into()));
    }
    launch::chosen_program(&picked, &root).map(Some)
}

/// The Protons on this computer, newest name first.
#[tauri::command]
fn list_protons() -> Vec<launch::Proton> {
    dirs::home_dir().map(|home| launch::protons(&home)).unwrap_or_default()
}

/// The Proton that Automatic runs a Windows app with, if Steam has one.
fn automatic_proton() -> Option<launch::Proton> {
    dirs::home_dir().and_then(|home| launch::automatic_proton(launch::protons(&home)))
}

/// What Automatic runs a Windows app with on Linux, by name: a Proton, else Wine, else nothing (None). Looked for
/// off the window's thread, as it reads Steam's folders and asks the shell; never on another system, where looking
/// for Wine through a shell would flash a console window.
#[tauri::command]
async fn automatic_runner() -> Option<String> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    tauri::async_runtime::spawn_blocking(|| automatic_proton().map(|p| p.name).or_else(|| sandbox::which("wine").map(|_| "Wine".into())))
        .await
        .ok()
        .flatten()
}

/// Asks for a Proton the launcher didn't find: its folder.
#[tauri::command]
async fn pick_proton(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    let picked = match std::env::var_os("QUIVER_PICK_FOLDER") {
        Some(path) => Some(PathBuf::from(path)),
        None => picker::choose(&app, &window, picker::Want::Folder, "Choose a Proton folder", None, None).await,
    };
    let Some(picked) = picked else { return Ok(None) };
    launch::proton_script(&picked.to_string_lossy()).map_err(|_| "That folder isn't a Proton: it has no proton script in it.".to_string())?;
    Ok(Some(picked.to_string_lossy().into()))
}

/// How far reading or putting in place the player's copy has got (own_copy.rs).
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CopyProgress {
    id: String,
    /// "check" or "place".
    step: &'static str,
    done: u64,
    total: u64,
}

/// Copies of the game that could be the player's, in `folders`: the ones they keep its console's copies in (their
/// settings). Nowhere else, so Quiver only looks where the player said; and never in Quiver's apps folder.
#[tauri::command]
async fn find_copies(app: tauri::AppHandle, file: own_copy::SetupFile, folders: Option<Vec<String>>) -> Vec<own_copy::Found> {
    let skip = vec![app.state::<Data>().apps()];
    let own: Vec<PathBuf> = folders.unwrap_or_default().into_iter().map(PathBuf::from).filter(|p| p.is_absolute()).collect();
    tauri::async_runtime::spawn_blocking(move || own_copy::find(&file, &own, &[], &skip)).await.unwrap_or_default()
}

/// Asks the player for their copy: a file of the kinds it can be, or a folder. `QUIVER_PICK` (a file) and
/// `QUIVER_PICK_FOLDER` answer instead in end-to-end tests.
#[tauri::command]
async fn pick_copy(app: tauri::AppHandle, window: tauri::WebviewWindow, file: own_copy::SetupFile, dir: Option<String>) -> Option<String> {
    let folder = file.kind.as_deref() == Some("folder");
    if let Some(path) = std::env::var_os(if folder { "QUIVER_PICK_FOLDER" } else { "QUIVER_PICK" }) {
        return Some(path.to_string_lossy().into());
    }
    let title = format!("Choose your copy: {}", file.label);
    let extensions: Vec<String> = file.extensions.iter().map(|e| e.to_ascii_lowercase()).collect();
    let mut wanted: Vec<&str> = extensions.iter().map(String::as_str).collect();
    if wanted.iter().any(|e| ["z64", "n64", "v64"].contains(e)) {
        wanted.extend(["z64", "n64", "v64"]);
        wanted.dedup();
    }
    // A copy packed in an archive too: Quiver unpacks it (unpack_copy).
    if !wanted.is_empty() && !file.as_given {
        for archive in ["zip", "7z", "rar"] {
            if !wanted.contains(&archive) {
                wanted.push(archive);
            }
        }
    }
    let filter = (!folder && !wanted.is_empty()).then_some(("Your copy", wanted.as_slice()));
    let want = if folder { picker::Want::Folder } else { picker::Want::File };
    let path = picker::choose(&app, &window, want, &title, dir.as_deref().map(Path::new), filter).await?;
    Some(path.to_string_lossy().into())
}

/// A copy the player picked packed in an archive (a .zip, .7z or .rar the app doesn't read itself), unpacked into the
/// app's folder: the files in it that could be the copy, for the launcher to check (one) or ask which (several).
/// Null when `path` isn't packed, and is checked as it is.
#[tauri::command]
async fn unpack_copy(app: tauri::AppHandle, folder: String, dir: Option<String>, file: own_copy::SetupFile, path: String) -> Result<Option<Vec<own_copy::Found>>, String> {
    let app_dir = present_app_dir(&app.state::<Data>(), &folder, dir)?;
    tauri::async_runtime::spawn_blocking(move || {
        let archive = Path::new(&path);
        if !own_copy::packed(&file, archive) {
            return Ok(None);
        }
        let into = own_copy::unpacked_dir(&file, &app_dir)?;
        own_copy::unpack(&file, archive, &into).map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Takes away what unpack_copy unpacked for a copy the player didn't go on with, unless `keep` (the copy the game has
/// now) is in it. The archive the player chose is theirs and is never touched.
#[tauri::command]
async fn drop_unpacked_copy(app: tauri::AppHandle, folder: String, dir: Option<String>, file: own_copy::SetupFile, keep: Option<String>) -> Result<(), String> {
    let app_dir = present_app_dir(&app.state::<Data>(), &folder, dir)?;
    tauri::async_runtime::spawn_blocking(move || own_copy::drop_unpacked(&file, &app_dir, keep.as_deref().map(Path::new)))
        .await
        .map_err(|e| e.to_string())?
}

/// Whether `path` is a copy the app takes, reading it through once.
#[tauri::command]
async fn check_copy(app: tauri::AppHandle, file: own_copy::SetupFile, path: String) -> Result<own_copy::Checked, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let id = file.id.clone();
        let progress = |done, total| {
            let _ = app.emit("copy-progress", CopyProgress { id: id.clone(), step: "check", done, total });
        };
        own_copy::check(&file, Path::new(&path), &progress)
    })
    .await
    .map_err(|e| e.to_string())
}

/// Reads a file or folder the player names in a setup they share (share-setup.ts): its name, size and hash, and
/// where it is in the app's folder when it's in there. Nothing of what's in it leaves the computer.
#[tauri::command]
async fn shared_copy(app: tauri::AppHandle, folder: String, dir: Option<String>, path: String) -> Result<own_copy::Shared, String> {
    let app_dir = present_app_dir(&app.state::<Data>(), &folder, dir).ok();
    tauri::async_runtime::spawn_blocking(move || {
        let progress = |done, total| {
            let _ = app.emit("copy-progress", CopyProgress { id: "shared".into(), step: "check", done, total });
        };
        own_copy::shared(app_dir.as_deref(), Path::new(&path), &progress)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Puts a checked copy where the app reads it, when the catalog says where: the path it went to, or null when the
/// app is only told where it is (by flag or environment variable). `wine`: a Windows build run through Wine or Proton.
/// A copy unpacked from an archive (unpack_copy) is placed where it was unpacked, when it goes nowhere else.
#[tauri::command]
async fn place_copy(app: tauri::AppHandle, folder: String, dir: Option<String>, wine: bool, file: own_copy::SetupFile, path: String) -> Result<Option<String>, String> {
    let app_dir = present_app_dir(&app.state::<Data>(), &folder, dir)?;
    tauri::async_runtime::spawn_blocking(move || {
        let id = file.id.clone();
        let progress = |done, total| {
            let _ = app.emit("copy-progress", CopyProgress { id: id.clone(), step: "place", done, total });
        };
        let copy = Path::new(&path);
        let placed = own_copy::place(&file, copy, &app_dir, wine, &progress)?;
        Ok(own_copy::settle(&file, copy, &app_dir, placed).map(|p| p.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The port's own setup step, when Play should run it first (port_prepare.rs): what it makes, for the player.
#[derive(Serialize)]
struct PrepareAsk {
    label: Option<String>,
}

#[tauri::command]
async fn port_prepare_needed(data: State<'_, Data>, folder: String, dir: Option<String>, launch: launch::LaunchOptions) -> Result<Option<PrepareAsk>, String> {
    let Ok(app_dir) = present_app_dir(&data, &folder, dir) else { return Ok(None) };
    let Some(m) = port_setup::read(&app_dir, launch.setup_file.as_deref()) else { return Ok(None) };
    Ok(port_prepare::needed(&data.0, &m, &app_dir, &port_inputs::passed(&m, launch::port_inputs(&launch.copies))).map(|step| PrepareAsk { label: step.label }))
}

/// The files the port's own setup step needs that the player hasn't given (port_prepare.rs), for Play to ask for first.
#[tauri::command]
async fn port_prepare_missing(data: State<'_, Data>, folder: String, dir: Option<String>, launch: launch::LaunchOptions) -> Result<Vec<port_inputs::Ask>, String> {
    let Ok(app_dir) = present_app_dir(&data, &folder, dir) else { return Ok(Vec::new()) };
    let Some(m) = port_setup::read(&app_dir, launch.setup_file.as_deref()) else { return Ok(Vec::new()) };
    Ok(port_prepare::missing(&data.0, &m, &app_dir, &port_inputs::passed(&m, launch::port_inputs(&launch.copies))))
}

/// Setup steps running, by app id: set to stop one.
#[derive(Default)]
struct Preparing(std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<std::sync::atomic::AtomicBool>>>);

#[derive(Clone, Serialize)]
struct PrepareProgress {
    id: String,
    fraction: Option<f64>,
    text: String,
}

/// Runs the port's own setup step, as Play runs the game (the same Wine or Proton on Linux), and tells the page how
/// far it has got ("port-prepare-progress"). Recorded once it works, so it doesn't run again for this release.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn port_prepare(app: tauri::AppHandle, data: State<'_, Data>, preparing: State<'_, Preparing>, id: String, folder: String, dir: Option<String>, preferred: Vec<String>, wine: bool, launch: launch::LaunchOptions) -> Result<(), port_prepare::Failed> {
    let problem = |text: String| port_prepare::Failed::problem(text);
    let app_dir = present_app_dir(&data, &folder, dir.clone()).map_err(problem)?;
    let m = port_setup::read(&app_dir, launch.setup_file.as_deref()).ok_or_else(|| problem("This app's setup file is gone.".into()))?;
    let step = port_prepare::step(&m).ok_or_else(|| problem("This app has no setup step.".into()))?;
    let exe = port_prepare::program(&step, &app_dir, wine).ok_or_else(|| problem("Couldn't find the program for its setup step in the app's folder.".into()))?;
    if apps_folder::free_space(&app_dir).is_some_and(|free| free < port_prepare::MIN_FREE) {
        return Err(problem("Its setup step needs at least 1 GB free on the drive the app is on. Free some up, then press Play again.".into()));
    }
    // Only the program, run as Play runs the game, without the game's own start words or the player's options.
    let only = launch::LaunchOptions { executable: Some(exe.to_string_lossy().into_owned()), runner: launch.runner.clone(), windows_runner: launch.windows_runner.clone(), prefix: launch.prefix.clone(), plain: true, ..Default::default() };
    let target = target(&data, &folder, dir, &preferred, wine, None, &only).map_err(problem)?;
    let windows = OS == "linux" && (target.program != target.exe || target.steam_proton);
    let inputs = port_inputs::passed(&m, launch::port_inputs(&launch.copies));
    let (program, mut args, mut env) = target.command();
    let (step_args, step_env) = port_prepare::words(&step, &app_dir, &inputs, windows);
    args.extend(step_args);
    let temp = app_dir.join(port_prepare::TEMP);
    let _ = std::fs::remove_dir_all(&temp);
    std::fs::create_dir_all(&temp).map_err(|e| problem(format!("Couldn't make a temp folder for its setup step: {e}")))?;
    let temp_text = port_setup::for_game(&temp, windows);
    env.extend([("TMPDIR", temp_text.clone()), ("TEMP", temp_text.clone()), ("TMP", temp_text)].map(|(k, v)| (k.to_string(), v)));
    env.extend(port_setup::launcher_env(&app_dir, windows));
    env.extend(step_env);
    sandbox::check(&program).map_err(|e| problem(match e.kind() {
        std::io::ErrorKind::NotFound if program == Path::new("wine") => "Wine isn't installed. Install it, or choose a Proton under Run with, in Settings or the app's launch options.".to_string(),
        _ => format!("Couldn't start its setup step: {e}"),
    }))?;
    let mut command = host::command(&program);
    command.args(&args).envs(env).current_dir(&target.dir);
    let command = sandbox::game(command);
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    {
        let mut running = preparing.0.lock().unwrap();
        if running.contains_key(&id) {
            return Err(problem("Its setup step is already running.".into()));
        }
        running.insert(id.clone(), stop.clone());
    }
    let log = game_log::setup_path(&data.0, &id);
    let data_dir = data.0.clone();
    let (emit_app, emit_id) = (app.clone(), id.clone());
    let result = tauri::async_runtime::spawn_blocking(move || {
        let result = port_prepare::run(command, &log, &stop, |p| {
            let _ = emit_app.emit("port-prepare-progress", PrepareProgress { id: emit_id.clone(), fraction: p.fraction, text: p.text });
        });
        let _ = std::fs::remove_dir_all(&temp);
        if result.is_ok() {
            port_prepare::record(&data_dir, &m, &app_dir, &inputs);
        }
        result.map_err(|mut failed| {
            failed.wrong = failed.wrong.and_then(|w| port_inputs::ask_again(&m, w));
            failed
        })
    })
    .await
    .unwrap_or_else(|e| Err(port_prepare::Failed::problem(e.to_string())));
    preparing.0.lock().unwrap().remove(&id);
    result
}

/// Stops the app's setup step, if it's running.
#[tauri::command]
fn port_prepare_stop(preparing: State<'_, Preparing>, id: String) {
    if let Some(stop) = preparing.0.lock().unwrap().get(&id) {
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}

/// Opens all the app's setup step printed on its last run.
#[tauri::command]
fn open_setup_log(data: State<'_, Data>, id: String) -> Result<(), String> {
    let path = game_log::setup_path(&data.0, &id);
    if !path.is_file() {
        return Err("There's no log of its setup step.".into());
    }
    open::that_detached(&path).map_err(|e| e.to_string())
}

/// What the Settings tab shows for a port whose own setup file has settings (port_config.rs): None when it has none
/// Quiver can show. `setup_file` is the catalog's copy of the file, for an app folder without one.
#[tauri::command]
async fn port_settings(data: State<'_, Data>, folder: String, dir: Option<String>, wine: bool, setup_file: Option<String>) -> Result<Option<port_config::View>, String> {
    let app = app_dir(&data, &folder, dir)?;
    let Some(m) = port_setup::read(&app, setup_file.as_deref()) else { return Ok(None) };
    Ok(port_config::view(&m, &app, wine, &port_config::picks(&data.0, &app)))
}

/// The player changed a setting on the Settings tab: written to the port's settings file, or kept for Play's
/// command line. What the tab shows after it.
#[tauri::command]
async fn set_port_setting(data: State<'_, Data>, folder: String, dir: Option<String>, wine: bool, setup_file: Option<String>, id: String, pick: port_config::Pick) -> Result<Option<port_config::View>, String> {
    let app = app_dir(&data, &folder, dir)?;
    let m = port_setup::read(&app, setup_file.as_deref()).ok_or("This app's setup file is gone.")?;
    let mut picks = port_config::picks(&data.0, &app);
    port_config::set(&m, &app, wine, &mut picks, &id, pick)?;
    port_config::save_picks(&data.0, &app, picks.clone())?;
    Ok(port_config::view(&m, &app, wine, &picks))
}

/// Whether the player's copy is still where the app reads it.
#[tauri::command]
fn copy_present(data: State<'_, Data>, folder: String, dir: Option<String>, wine: bool, file: own_copy::SetupFile, path: String) -> bool {
    present_app_dir(&data, &folder, dir).is_ok_and(|d| own_copy::present(&file, Path::new(&path), &d, wine))
}

/// What's already where the app reads its copy (`destination`), put there by the player before Quiver knew of it,
/// if anything: the path, for the launcher to check and keep as the copy. Null when the copy only goes by flag or
/// environment variable, or nothing's there.
#[tauri::command]
fn copy_in_place(data: State<'_, Data>, folder: String, dir: Option<String>, wine: bool, file: own_copy::SetupFile) -> Option<String> {
    let app_dir = present_app_dir(&data, &folder, dir).ok()?;
    own_copy::in_place(&file, &app_dir, wine).map(|p| p.to_string_lossy().into_owned())
}

/// Asks the player for a folder on this computer, opening in `dir` when it's
/// one; null if they cancel. `QUIVER_PICK_FOLDER` answers instead in
/// end-to-end tests.
#[tauri::command]
async fn pick_folder(app: tauri::AppHandle, window: tauri::WebviewWindow, title: String, dir: Option<String>) -> Option<String> {
    if let Some(path) = std::env::var_os("QUIVER_PICK_FOLDER") {
        return Some(path.to_string_lossy().into());
    }
    let path = picker::choose(&app, &window, picker::Want::Folder, &title, dir.as_deref().map(Path::new), None).await?;
    Some(path.to_string_lossy().into())
}

/// How each apps folder is now: there or not, and the room on its drive. Off the window's thread, as a drive that
/// isn't plugged in, or one on the network, can take a while to answer.
#[tauri::command]
async fn apps_folder_states(paths: Vec<PathBuf>) -> Vec<apps_folder::FolderState> {
    tauri::async_runtime::spawn_blocking(move || apps_folder::states(&paths)).await.unwrap_or_default()
}

/// Removes a console folder the player's apps all moved out of, once nothing's left in it (`apps_folder::remove_empty`).
#[tauri::command]
fn remove_empty_console_folder(data: State<Data>, path: String) {
    apps_folder::remove_empty(Path::new(&path), &data.apps());
}

/// Removes the default apps folder's system folders that are empty (`apps_folder::remove_empty_system_folders`).
#[tauri::command]
fn remove_empty_system_folders(data: State<Data>) {
    apps_folder::remove_empty_system_folders(&data.apps());
}

/// Why the installed apps can't move to `to`, if they can't: those in the
/// apps folder, and those kept elsewhere (with a `dir`), as 3.x's are.
#[tauri::command]
fn apps_folder_refusal(data: State<Data>, running: State<Running>, to: String, apps: Vec<apps_folder::App>) -> Option<String> {
    in_use(&running, &apps).or_else(|| apps_folder::refuse(&data.apps(), Path::new(&to), &apps))
}

/// Why apps can't move while one of them is running, if one is.
fn in_use(running: &Running, apps: &[apps_folder::App]) -> Option<String> {
    apps.iter().find(|a| running.has(&a.id)).map(|a| format!("Close {} first, then move your apps.", a.folder))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppsMoved {
    apps_dir: String,
    #[serde(flatten)]
    done: apps_folder::Done,
}

/// Moves the installed apps to `to` and installs there from now on: those in
/// the apps folder, and those kept elsewhere, as 3.x's are. Reports how far
/// it's got ("apps-moving") and each app once it's in its new folder
/// ("app-moved"), so the page records it then and there.
#[tauri::command]
async fn move_apps_folder(app: tauri::AppHandle, to: String, apps: Vec<apps_folder::App>) -> Result<AppsMoved, String> {
    if let Some(why) = in_use(&app.state::<Running>(), &apps) {
        return Err(why);
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let data = handle.state::<Data>();
        let from = data.apps();
        let to = PathBuf::from(&to);
        let done = apps_folder::move_apps(
            &data.0,
            &from,
            &to,
            &apps,
            |m| {
                let _ = handle.emit("apps-moving", m);
            },
            |m| {
                let _ = handle.emit("app-moved", m);
            },
        )?;
        *data.1.lock().unwrap() = to.clone();
        Ok(AppsMoved { apps_dir: to.to_string_lossy().into(), done })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize, Clone)]
struct AppMoving {
    id: String,
    copied: u64,
    size: u64,
}

/// Moves one app's folder into `to`, the safe way the apps folder moves (apps_folder::move_app), reporting how far
/// it's got ("app-moving") when it's copied to another drive.
#[tauri::command]
async fn move_app(app: tauri::AppHandle, id: String, folder: String, dir: Option<String>, to: String, in_apps: bool, group: Option<String>) -> Result<apps_folder::AppMoved, String> {
    if app.state::<Running>().has(&id) {
        return Err("Close it first, then move it.".into());
    }
    let from = present_app_dir(&app.state::<Data>(), &folder, dir)?;
    let name = from.file_name().and_then(|n| n.to_str()).unwrap_or(&folder).to_string();
    let handle = app.clone();
    let data = app.state::<Data>().0.clone();
    let record = apps_folder::Record { in_apps, group };
    tauri::async_runtime::spawn_blocking(move || {
        apps_folder::move_app(&data, &id, &from, Path::new(&to), &name, &record, |copied, size| {
            let _ = handle.emit("app-moving", AppMoving { id: id.clone(), copied, size });
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Opens a web page in the browser.
#[tauri::command]
async fn open_url(window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only web addresses can be opened.".into());
    }
    browser::open_from(&window, &url)
}

/// Android's Back with nothing left to go back from (main.tsx): the launcher goes behind the other apps, not away.
/// Not on the window's thread, which the system answers on.
#[tauri::command]
async fn to_background() -> Result<(), String> {
    #[cfg(target_os = "android")]
    return android::to_background();
    #[cfg(not(target_os = "android"))]
    Ok(())
}

/// Discord's Rich Presence on or off (discord.rs), and its words in the player's language.
#[tauri::command]
fn set_discord_presence(presence: State<discord::Presence>, enabled: bool, texts: discord::Texts) {
    presence.set(enabled, texts);
}

/// Close to tray on or off (tray.rs), and its menu's words in the player's language. Windows only: elsewhere, nothing.
#[tauri::command]
fn set_tray(app: tauri::AppHandle, close_to_tray: bool, open: String, quit: String) -> Result<(), String> {
    #[cfg(windows)]
    return tray::set(&app, close_to_tray, open, quit).map_err(|e| e.to_string());
    #[cfg(not(windows))]
    {
        let _ = (app, close_to_tray, open, quit);
        Ok(())
    }
}

/// Whether Windows starts the launcher, in the tray, as the player signs in.
#[tauri::command]
fn start_with_windows() -> bool {
    #[cfg(windows)]
    return tray::starts_with_windows();
    #[cfg(not(windows))]
    false
}

#[tauri::command]
fn set_start_with_windows(on: bool) -> Result<(), String> {
    #[cfg(windows)]
    return tray::set_start_with_windows(on);
    #[cfg(not(windows))]
    {
        let _ = on;
        Err("Only Windows starts the launcher as you sign in.".into())
    }
}

/// The data folder beside a portable copy of the launcher (one with `portable.txt` next to it).
fn portable_data() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
        .filter(|dir| dir.join("portable.txt").exists())
        .map(|dir| dir.join("data"))
}

fn has_fuse2() -> bool {
    // Without ldconfig, extracting still works, just more slowly. The system's, where the AppImage runs.
    let mut ldconfig = Command::new("/sbin/ldconfig");
    ldconfig.arg("-p");
    sandbox::host(ldconfig)
        .output()
        .is_ok_and(|o| String::from_utf8_lossy(&o.stdout).contains("libfuse.so.2"))
}

/// Shows Steam's on-screen keyboard while a text field is being edited, and hides it after.
#[tauri::command]
fn steam_keyboard(open: bool) -> bool {
    keyboard::request(open)
}

#[tauri::command]
async fn mod_packages(source: mods::Source) -> Result<Vec<mods::Package>, String> {
    mods::packages(&source).await
}

#[tauri::command]
async fn mod_files(package: mods::Package) -> Result<Vec<mods::ModFile>, String> {
    mods::files(&package).await
}

#[tauri::command]
fn installed_mods(data: State<'_, Data>, folder: String, dir: Option<String>) -> Result<Vec<mods::Installed>, String> {
    Ok(mods::installed(&app_dir(&data, &folder, dir)?))
}

#[tauri::command]
async fn install_mod(
    data: State<'_, Data>,
    folder: String,
    dir: Option<String>,
    config: mods::Config,
    package: mods::Package,
    file: mods::ModFile,
) -> Result<mods::Installed, String> {
    let app = app_dir(&data, &folder, dir)?;
    mods::download_and_install(&app, &config, &package, &file).await
}

#[tauri::command]
fn uninstall_mod(data: State<'_, Data>, folder: String, dir: Option<String>, config: mods::Config, key: String) -> Result<(), String> {
    mods::uninstall(&app_dir(&data, &folder, dir)?, &config, &key)
}

/// Records the release the player says an app's folder holds, nothing downloaded (`install::mark_version`).
#[tauri::command]
fn mark_version(data: State<'_, Data>, folder: String, dir: Option<String>, version: String) -> Result<(), String> {
    install::mark_version(&present_app_dir(&data, &folder, dir)?, &version)
}

/// Removes an installed app; fails with "cancelled" when the player says no to Windows uninstalling it.
#[tauri::command]
async fn uninstall(app: tauri::AppHandle, folder: String, dir: Option<String>) -> Result<(), String> {
    let dir = app_dir(&app.state::<Data>(), &folder, dir)?;
    // Windows' uninstaller waits for the player, so not on the window's thread.
    tauri::async_runtime::spawn_blocking(move || {
        // Windows removes what its installer put on the computer, first.
        if msi::installed(&dir) {
            msi::uninstall(&dir)?;
        }
        // An app its own setup program installed has its own uninstaller, which goes first too.
        if setup::installed(&dir) {
            setup::uninstall(&dir)?;
        }
        // Android removes an app installed from an APK, once the player confirms it.
        #[cfg(target_os = "android")]
        if let Some(package) = android::package(&dir) {
            android::uninstall(&package)?;
        }
        // Only a folder that still looks like an install is removed: one Quiver
        // installed into, or a 3.x install. Never a folder of the player's own.
        if dir.exists() && install::may_remove(&dir) {
            if let Some(id) = flatpak::installed(&dir) {
                flatpak::uninstall(&id);
            }
            #[cfg(not(target_os = "android"))]
            install::remove_install(&dir, |d| trash::delete(d).or_else(|_| std::fs::remove_dir_all(d))).map_err(|e| e.to_string())?;
            #[cfg(target_os = "android")]
            install::remove_install(&dir, |d| std::fs::remove_dir_all(d)).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Sign-in tokens: in the OS keychain or the data folder (secrets.rs).
#[tauri::command]
fn secret_get(data: State<Data>, key: String) -> Option<String> {
    secrets::get(&data.0, &secrets::OsKeychain, secrets::store(), &key)
}

#[tauri::command]
fn secret_set(data: State<Data>, key: String, value: Option<String>) -> Result<(), String> {
    secrets::set(&data.0, &secrets::OsKeychain, secrets::store(), &key, value.as_deref())
}

/// What GitLab says about the player's request limit. A page can't read GitLab's
/// rate-limit headers (GitLab doesn't expose them to pages), so the Rust side
/// asks instead: `/user` with a token, which also checks it, or a public project
/// list without one. It also says when a refused request may be tried again.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitlabLimit {
    status: u16,
    limit: Option<u64>,
    remaining: Option<u64>,
    reset: Option<u64>,
    retry_after: Option<u64>,
}

/// GitLab's API, for custom apps (overridden in end-to-end tests).
fn gitlab_api() -> String {
    std::env::var("QUIVER_GITLAB_API").unwrap_or_else(|_| "https://gitlab.com/api/v4".into())
}

/// Whether `url` is on GitLab's API, the only place the player's GitLab token may go.
fn on_gitlab_api(url: &str, api: &str) -> bool {
    url.strip_prefix(api.trim_end_matches('/')).is_some_and(|rest| rest.starts_with('/'))
}

#[tauri::command]
async fn gitlab_limit(url: String, token: Option<String>) -> Result<GitlabLimit, String> {
    if !on_gitlab_api(&url, &gitlab_api()) {
        return Err("Only GitLab's API can be asked about its limit.".into());
    }
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    let client = match CLIENT.get() {
        Some(client) => client,
        None => {
            let client = crate::net::client_builder().user_agent("QuiverLauncher/4").build().map_err(|e| e.to_string())?;
            CLIENT.get_or_init(|| client)
        }
    };
    let mut request = client.get(&url);
    if let Some(token) = token.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        request = request.header("PRIVATE-TOKEN", token);
    }
    let response = request.send().await.map_err(|_| "Couldn't reach GitLab. Check your connection and try again.".to_string())?;
    let status = response.status().as_u16();
    let header = |name: &str| response.headers().get(name).and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok());
    Ok(GitlabLimit {
        status,
        limit: header("ratelimit-limit"),
        remaining: header("ratelimit-remaining"),
        reset: header("ratelimit-reset"),
        retry_after: header("retry-after"),
    })
}

#[cfg(test)]
mod gitlab_limit_tests {
    use super::on_gitlab_api;

    #[test]
    fn the_token_only_goes_to_gitlabs_api() {
        let api = "https://gitlab.com/api/v4";
        assert!(on_gitlab_api("https://gitlab.com/api/v4/user", api));
        assert!(on_gitlab_api("https://gitlab.com/api/v4/projects?per_page=1", "https://gitlab.com/api/v4/"));
        assert!(!on_gitlab_api("https://gitlab.com/api/v4.evil.test/user", api));
        assert!(!on_gitlab_api("https://evil.test/user", api));
        assert!(!on_gitlab_api("https://gitlab.com/api/v4", api));
    }
}

/// Opens a GitHub or Discord sign-in page and waits for it to come back,
/// then brings the launcher back in front of the browser.
#[tauri::command]
async fn browser_sign_in(window: tauri::WebviewWindow, url: String) -> Result<browser::Callback, String> {
    let opener = window.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        // Android would pause Quiver behind the browser, and the sign-in would never get back.
        #[cfg(target_os = "android")]
        let _awake = android::stay_awake();
        browser::sign_in(&url, |url| browser::open_from(&opener, url))
    })
    .await
    .map_err(|e| e.to_string())?;
    // Not for one let go of: the player is still choosing, in Quiver or another sign-in's page.
    if result.is_ok() && !matches!(&result, Ok(browser::Callback::Error(e)) if e == "cancelled") {
        #[cfg(desktop)]
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    result
}

/// Stops waiting for a GitHub or Discord sign-in: its dialog closed.
#[tauri::command]
fn browser_sign_in_cancel() {
    browser::cancel();
}

fn append_log(path: &Path, line: &str) {
    use std::io::Write;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        // In one write, so lines from Quiver and a shortcut's helper at once don't run into each other.
        let _ = file.write_all(format!("{stamp} {line}\n").as_bytes());
    }
}

#[tauri::command]
fn log_error(data: State<Data>, message: String) {
    append_log(&data.0.join("quiver.log"), &message.chars().take(4000).collect::<String>());
}

/// Whether the page should measure its frame rate (fps-probe.ts): QUIVER_FPS_LOG names the file.
#[tauri::command]
fn fps_probe() -> bool {
    std::env::var_os("QUIVER_FPS_LOG").is_some()
}

#[tauri::command]
fn fps_report(line: String) {
    use std::io::Write;
    if let Some(path) = std::env::var_os("QUIVER_FPS_LOG") {
        if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(file, "{line}");
        }
    }
}

#[tauri::command]
fn set_fullscreen(window: tauri::WebviewWindow, on: bool, title_bar: bool) -> Result<(), String> {
    fullscreen(&window, on, title_bar).map_err(|e| e.to_string())
}

/// The system's title bar, or none and the launcher's own buttons in its top
/// bar (the default). A Mac keeps its own, with its buttons where Mac players
/// look for them.
/// Running in Steam's Game Mode (gamescope), which shows one app at a time on the whole screen. A window there fills
/// it: gamescope shrinks a larger one to fit, and a size kept from Desktop Mode (docked to a bigger screen, say) put
/// the whole interface at a fraction of its size.
fn in_game_mode() -> bool {
    keyboard::game_mode(|name| std::env::var(name).ok())
}

#[cfg_attr(mobile, allow(dead_code))]
fn system_title_bar(on: bool) -> bool {
    on || OS == "macos"
}

/// On Windows a maximized window without the system's title bar is kept off
/// the taskbar (tao's WM_NCCALCSIZE), and full screen kept that too: the
/// taskbar went, and an empty strip stayed where it was. So full screen there
/// has the title bar's frame, which full screen takes off anyway.
///
/// In Steam's Game Mode it's always full screen (`in_game_mode`), whatever leaves it.
#[cfg(desktop)]
fn fullscreen(window: &tauri::WebviewWindow, on: bool, title_bar: bool) -> tauri::Result<()> {
    let on = on || in_game_mode();
    if OS == "windows" && !system_title_bar(title_bar) {
        if on {
            window.set_fullscreen(true)?;
            return window.set_decorations(true);
        }
        window.set_decorations(false)?;
    }
    window.set_fullscreen(on)
}

/// A phone's app is always full screen.
#[cfg(mobile)]
fn fullscreen(_window: &tauri::WebviewWindow, _on: bool, _title_bar: bool) -> tauri::Result<()> {
    Ok(())
}

#[tauri::command]
fn set_system_title_bar(window: tauri::WebviewWindow, on: bool) -> Result<(), String> {
    // Full screen on Windows keeps the frame (see `fullscreen`); leaving it puts this one on.
    if OS == "windows" && window.is_fullscreen().unwrap_or(false) {
        return Ok(());
    }
    #[cfg(mobile)]
    {
        let _ = on;
        Ok(())
    }
    #[cfg(desktop)]
    window.set_decorations(system_title_bar(on)).map_err(|e| e.to_string())
}

/// "light", "dark", or anything else to follow the system.
fn theme_of(name: Option<&str>) -> Option<tauri::Theme> {
    match name {
        Some("light") => Some(tauri::Theme::Light),
        Some("dark") => Some(tauri::Theme::Dark),
        _ => None,
    }
}

/// The page's background, shown before it draws (no white flash in dark, or dark flash in light).
fn backdrop(theme: tauri::Theme) -> tauri::window::Color {
    match theme {
        tauri::Theme::Light => tauri::window::Color(0xf4, 0xf5, 0xf7, 0xff),
        _ => tauri::window::Color(0x0e, 0x0e, 0x10, 0xff),
    }
}

/// The title bar, scrollbars and the page's colour scheme follow the launcher's theme.
#[tauri::command]
fn set_theme(window: tauri::WebviewWindow, theme: Option<String>) -> Result<(), String> {
    let theme = theme_of(theme.as_deref());
    window.set_theme(theme).map_err(|e| e.to_string())?;
    let shown = theme.or_else(|| window.theme().ok()).unwrap_or(tauri::Theme::Dark);
    let _ = window.set_background_color(Some(backdrop(shown)));
    Ok(())
}

/// The window's place and size in the screen's pixels, and the smallest it goes, for resizing it from the page's edges
/// (`ResizeEdges` in window-bar.tsx).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowRect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    min_width: u32,
    min_height: u32,
}

#[tauri::command]
fn window_rect(window: tauri::WebviewWindow) -> Result<WindowRect, String> {
    let position = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.inner_size().map_err(|e| e.to_string())?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let config = window.config().app.windows.first();
    let min = |v: Option<f64>| (v.unwrap_or(0.0) * scale).round() as u32;
    Ok(WindowRect {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
        min_width: min(config.and_then(|c| c.min_width)),
        min_height: min(config.and_then(|c| c.min_height)),
    })
}

/// Puts the window at a place and size together, as an edge of the page is pulled. Linux's Chromium window has no
/// resize borders of its own, and the window manager can't take over the pointer to resize it on X11.
#[tauri::command]
fn set_window_rect(window: tauri::WebviewWindow, x: i32, y: i32, width: u32, height: u32) -> Result<(), String> {
    window.set_size(tauri::PhysicalSize::new(width, height)).map_err(|e| e.to_string())?;
    window.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|e| e.to_string())
}

/// Puts the window somewhere, as the top bar is dragged on an X11 desktop (`moveWindow` in window-bar.tsx).
#[tauri::command]
fn set_window_position(window: tauri::WebviewWindow, x: i32, y: i32) -> Result<(), String> {
    window.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|e| e.to_string())
}

/// The desktop is X11, not Wayland. There a window manager moves a window by taking the pointer, and it can't: the
/// press that started the drag gave the pointer to Chromium's own connection to the X server, which only Chromium can
/// let go of (Tauri lets go on its own connection, to no effect). Wayland's compositors move the window themselves.
fn x11_session(var: impl Fn(&str) -> Option<String>) -> bool {
    let wayland = var("XDG_SESSION_TYPE").is_some_and(|v| v.trim().eq_ignore_ascii_case("wayland"))
        || var("WAYLAND_DISPLAY").is_some_and(|v| !v.trim().is_empty());
    !wayland
}

#[tauri::command]
fn find_v3_library() -> Option<v3::Library> {
    v3::find()
}

/// Every Quiver Launcher 3 apps folder on this computer, whichever library is brought over.
#[tauri::command]
async fn v3_apps_folders() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(v3::apps_folders).await.unwrap_or_default()
}

/// The 3.x library in a folder the player picked, or the folder around it;
/// with `apps`, its installs in those Apps folders too.
#[tauri::command]
fn find_v3_library_in(path: String, apps: Option<Vec<PathBuf>>) -> Option<v3::Library> {
    v3::find_in(Path::new(&path), &apps.unwrap_or_default())
}

/// The install in a folder the player says holds an app; null when it doesn't.
#[tauri::command]
fn find_existing_install(path: String) -> Option<v3::Existing> {
    v3::existing(Path::new(&path))
}

/// The window from tauri.conf.json. End-to-end tests on Windows set
/// QUIVER_DEBUG_PORT on a debug build and attach to WebView2 there, since its
/// runtime no longer takes the debugging port WebDriver passes it.
/// The launcher's window, back where it was: on screen unless `shown` is false (started in the tray), when it's
/// whether to maximize it as it shows.
fn main_window(app: &tauri::App, dir: &Path, theme: Option<tauri::Theme>, title_bar: bool, shown: bool) -> tauri::Result<bool> {
    let builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?.theme(theme);
    #[cfg(desktop)]
    let builder = builder.decorations(system_title_bar(title_bar));
    #[cfg(mobile)]
    let _ = title_bar;
    #[cfg(all(windows, debug_assertions))]
    let builder = match std::env::var("QUIVER_DEBUG_PORT") {
        Ok(port) => builder
            .additional_browser_args(&format!(
                "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"
            ))
            .data_directory(dir.join("webview")),
        Err(_) => builder,
    };
    // Hidden until it's back where it was, so it doesn't jump.
    let window = builder.visible(false).build()?;
    #[cfg(windows)]
    no_link_to_highlight(&window);
    // Game Mode's window fills the screen (run below), and keeps Desktop Mode's size and place as they were.
    let game_mode = in_game_mode();
    let maximize = !game_mode && window_state::restore(&window, dir);
    if !game_mode {
        window_state::track(&window, dir.to_path_buf());
        window_state::keep_on_screen(&window);
    }
    #[cfg(windows)]
    tray::watch(&window);
    if !shown {
        return Ok(maximize);
    }
    window.show()?;
    #[cfg(desktop)]
    if maximize {
        let _ = window.maximize();
    }
    // However it was placed (where it was saved, or where the desktop put it), it may still be off every connected
    // screen: brought onto one.
    if !game_mode {
        window_state::bring_on_screen(&window);
    }
    Ok(maximize)
}

/// WebView2's menu for selected text (main.tsx) without "Copy link to highlight", which WebView2 158 added: it copies a
/// link to the launcher's own page (tauri.localhost), which opens nothing anywhere else. Copy stays.
#[cfg(windows)]
fn no_link_to_highlight(window: &tauri::WebviewWindow<AppRuntime>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_11;
    use webview2_com::{take_pwstr, ContextMenuRequestedEventHandler};
    use windows_core::{Interface, PWSTR};
    let _ = window.with_webview(|webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_11>()) else { return };
        let handler = ContextMenuRequestedEventHandler::create(Box::new(|_, args| {
            let Some(items) = args.map(|args| args.MenuItems()).transpose()? else { return Ok(()) };
            let mut count = 0;
            items.Count(&mut count)?;
            for i in (0..count).rev() {
                let mut name = PWSTR::null();
                items.GetValueAtIndex(i)?.Name(&mut name)?;
                if take_pwstr(name) == "copyLinkToHighlight" {
                    items.RemoveValueAtIndex(i)?;
                }
            }
            Ok(())
        }));
        let mut token = Default::default();
        let _ = core.add_ContextMenuRequested(&handler, &mut token);
    });
}

/// What `tauri::AppHandle` and the rest mean without a runtime named: wry, or on
/// Tauri's feat/cef branch (the Linux CEF build) the type-erased runtime that
/// run() hands CEF.
#[cfg(not(all(feature = "cef", target_os = "linux")))]
type AppRuntime = tauri::Wry;
#[cfg(all(feature = "cef", target_os = "linux"))]
type AppRuntime = tauri::DynRuntime;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
// CEF starts its helper processes from this binary; this sends them off to CEF before anything below runs.
#[cfg_attr(all(feature = "cef", target_os = "linux"), tauri_runtime_cef::cef_entry_point)]
pub fn run() {
    // WebKitGTK 2.50 paints its GPU tiles on threads of their own, and on a Steam Deck some were drawn from an earlier
    // frame: a shelf of Browse's showed one app's art and name in another's place, the same app twice, in 4 of 40
    // screenshots as the d-pad was held along it. Painted without those threads (0), none in 40, at the same frame
    // rate. Set before WebKit starts, and not over a value the player set.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_SKIA_GPU_PAINTING_THREADS").is_none() {
        std::env::set_var("WEBKIT_SKIA_GPU_PAINTING_THREADS", "0");
    }
    let args: Vec<String> = std::env::args().collect();
    if let [_, flag, file] = args.as_slice() {
        if flag == "--add-to-steam" {
            return steam::wait_and_apply(Path::new(file));
        }
    }
    // A data folder a shortcut was given, for the Quiver it was made by (shortcut_play.rs): as QUIVER_DATA, which the
    // Quivers it starts get too.
    if let Some(data) = shortcut_play::data_arg(&args) {
        std::env::set_var("QUIVER_DATA", data);
    }
    // The middleman a shortcut starts its Quiver through on Windows (shortcut_play.rs).
    #[cfg(desktop)]
    if args.iter().any(|a| a == shortcut_play::HOP) {
        std::process::exit(shortcut_play::hop());
    }
    // A shortcut starting a game through Quiver: no window, and none of the launcher (shortcut_play.rs).
    #[cfg(desktop)]
    if args.iter().any(|a| a == shortcut_play::LAUNCH) {
        std::process::exit(shortcut_play::helper(&args));
    }
    // Started by a link to one of its pages (links.rs): the Quiver that's open takes it, if one is.
    let link = links::from_args(&args);
    #[cfg(desktop)]
    if link.as_deref().is_some_and(links::forward) {
        return;
    }
    let builder = tauri::Builder::default().manage(links::Links::new(link.as_deref().and_then(links::parse)));
    // Chromium without its sandbox, as WebKitGTK ran here: with it, CEF aborts at start where unprivileged user
    // namespaces are restricted (Ubuntu 24.04 on) unless a setuid chrome-sandbox is installed, which only a deb
    // can do. QUIVER_CDP_PORT opens the DevTools protocol on 127.0.0.1, for tests and debugging.
    #[cfg(all(feature = "cef", target_os = "linux"))]
    let builder = {
        // Scrollbars over the page, as WebKitGTK draws them (Chromium's take 15 pixels: a column fewer in the
        // library). No extensions: Chromium took up KDE's Plasma browser integration and started its two helpers.
        // No Safe Browsing: the page is only ever Quiver's own. No text fragments (#:~:text=), which the launcher
        // never links to: without them Chromium's menu for selected text has no "Copy link to highlight", a link to
        // the launcher's own page.
        let cef = tauri_runtime_cef::Cef::default()
            .sandbox(tauri_runtime_cef::SandboxPolicy::Disabled)
            .enable_features(["OverlayScrollbar"])
            .command_line_arg("--disable-extensions", None::<String>)
            .profile_preference("safebrowsing.enabled", false)
            .profile_preference("scroll_to_text_fragment_enabled", false);
        // The proxy variables, which Chromium ignores on a GNOME-type desktop (issue 637).
        let cef = net::chromium_proxy_args(|name| std::env::var(name).ok())
            .into_iter()
            .fold(cef, |cef, (name, value)| cef.command_line_arg(name, Some(value)));
        let cef = match std::env::var("QUIVER_CDP_PORT").map(|port| port.parse::<u16>()) {
            Ok(Ok(port)) => cef.remote_debugging(tauri_runtime_cef::RemoteDebugging::Port { port, allowed_origins: Vec::new() }),
            _ => cef,
        };
        builder.runtime(cef)
    };
    // One launcher at a time on its data: starting it again, as one hidden in the tray can be, opens the one running
    // (unless that's Windows starting it as the player signs in). A portable copy keeps its own data, and so do tests.
    #[cfg(windows)]
    let builder = if std::env::var_os("QUIVER_DATA").is_none() && portable_data().is_none() {
        builder.plugin(tauri_plugin_single_instance::init(|app, args, _| {
            // A link that started a Quiver as this one was starting, before it listened (links.rs).
            if let Some(target) = links::from_args(&args).as_deref().and_then(links::parse) {
                return links::arrived(app, target);
            }
            // One a shortcut started with no window finds this one answering already.
            let unseen = [tray::ARG, shortcut_play::HOST, shortcut_play::UPLOAD];
            if !args.iter().any(|a| unseen.contains(&a.as_str())) {
                tray::open_window(app);
            }
        }))
    } else {
        builder
    };
    let builder = builder.plugin(tauri_plugin_dialog::init());
    // The player's own pictures, off the page's thread: a library shows many at once.
    let builder = builder.register_asynchronous_uri_scheme_protocol(custom_art::PROTOCOL, |context, request, responder| {
        let data = context.app_handle().try_state::<Data>().map(|data| data.0.clone());
        let path = request.uri().path().to_string();
        tauri::async_runtime::spawn_blocking(move || {
            let response = data.map_or_else(|| tauri::http::Response::builder().status(503).body(Vec::new()).unwrap(), |data| custom_art::respond(&data, &path));
            responder.respond(response);
        });
    });
    #[cfg(target_os = "android")]
    let builder = builder.plugin(android::init()).plugin(android::saves_init());
    builder
        .setup(|app| {
            let portable = portable_data();
            // What an earlier update moved aside.
            match update::kind() {
                update::Kind::AppImage(image) => update::clean_up(&image),
                update::Kind::MacApp(bundle) => update::clean_up_app(&bundle),
                _ => {
                    if let Ok(exe) = std::env::current_exe() {
                        update::clean_up(&exe);
                    }
                }
            }
            let dir = std::env::var_os("QUIVER_DATA")
                .map(PathBuf::from)
                .or(portable)
                .or_else(|| sandbox::data_dir(&app.config().identifier))
                .unwrap_or(app.path().app_data_dir()?);
            // Earlier versions queued a change of old shortcuts to start through Quiver. Players can choose either
            // kind now, so a change left waiting by an earlier version mustn't run.
            let _ = std::fs::remove_file(dir.join("steam-upgrade.json"));
            // Shortcuts Add to Steam queued before Quiver last closed, still waiting for Steam to close.
            #[cfg(windows)]
            if !steam::queued_files(&dir).is_empty() {
                steam::wait_in_background(dir.clone());
            }
            // Crashes and UI errors go to quiver.log in the data folder, for bug reports.
            let log = dir.join("quiver.log");
            let previous = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                append_log(&log, &format!("crash: {info}"));
                previous(info);
            }));
            let settings: serde_json::Value = std::fs::read(dir.join("settings.json"))
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();
            let title_bar = settings["systemTitleBar"] == true;
            let full = settings["fullscreen"] == true || std::env::args().any(|a| a == "--fullscreen") || in_game_mode();
            // Started by Windows as the player signs in: in the tray, the window unseen till they open it.
            #[cfg(windows)]
            let unseen = std::env::args().any(|a| a == tray::ARG);
            #[cfg(not(windows))]
            let unseen = false;
            // Started by a shortcut: no window, unless there's a question to ask (shortcut_play.rs).
            let for_shortcut = shortcut_play::started(&std::env::args().collect::<Vec<_>>()).host;
            #[cfg(windows)]
            app.manage(tray::Tray::new(settings["closeToTray"] == true, unseen));
            let maximize = main_window(app, &dir, theme_of(settings["theme"].as_str()), title_bar, !unseen && !for_shortcut)?;
            #[cfg(not(windows))]
            let _ = maximize;
            // Paint behind the page in the theme it will draw in.
            if let Some(window) = app.get_webview_window("main") {
                if let Ok(theme) = window.theme() {
                    let _ = window.set_background_color(Some(backdrop(theme)));
                }
            }
            #[cfg(windows)]
            if unseen {
                app.state::<tray::Tray>().wait_to_show(tray::OnShow { maximize, fullscreen: full.then_some(title_bar) });
            }
            #[cfg(windows)]
            if let Err(e) = tray::refresh(app.handle()) {
                append_log(&dir.join("quiver.log"), &format!("Couldn't show the tray icon: {e}"));
            }
            if full && !unseen && !for_shortcut {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = fullscreen(&window, true, title_bar);
                }
            }
            let apps = apps_folder::current(&dir);
            // The data folder's own apps folder is there from the start, so Settings never takes it for a drive
            // that's gone before the first app installs. One the player chose is never made: if it's gone, they hear.
            if apps == dir.join("apps") {
                let _ = std::fs::create_dir_all(&apps);
            }
            // A move the launcher stopped during is finished before it reads where its apps are.
            let (old, said) = move_journal::recover(&dir, &apps);
            for line in said {
                append_log(&dir.join("quiver.log"), &line);
            }
            delete_moved(None, &dir, old);
            app.manage(shortcut_play::Host::default());
            #[cfg(desktop)]
            shortcut_play::listen(app.handle(), &dir, for_shortcut);
            // The games' own logs, kept from growing without end (game_log.rs).
            #[cfg(desktop)]
            game_log::keep_small(&dir);
            app.manage(Data(dir, std::sync::Mutex::new(apps)));
            app.manage(Snapshotted(Default::default()));
            app.manage(gamepad::Pads::default());
            app.manage(Installing::default());
            app.manage(CacheFetching::default());
            app.manage(Running::default());
            app.manage(Preparing::default());
            app.manage(Watching::default());
            app.manage(discord::Presence::new());
            #[cfg(target_os = "android")]
            app.manage(Playing::default());
            app.manage(picker::Picks::default());
            gamepad::start(app.handle().clone());
            // A portable copy or an AppImage opens Quiver's links, when no installed copy does. Never a debug build (a dev
            // build or the tests'): it would keep the links from then on, and a dev build's page needs its dev server.
            #[cfg(any(windows, target_os = "linux"))]
            if !cfg!(debug_assertions) {
                std::thread::spawn(links::register);
            }
            #[cfg(all(feature = "cef", target_os = "linux"))]
            x11_wheel::start(app.handle().clone());
            #[cfg(target_os = "linux")]
            {
                keyboard::kwin::listen(app.handle().clone());
                keyboard::kwin::load();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            session::close_combo,
            game_log::game_log,
            config,
            pc_specs,
            cancel_install,
            cache_fetch,
            cache_fetch_cancel,
            cache_status,
            cache_clean,
            cache_readme_save,
            cache_readme_read,
            cache_has,
            cache_trim,
            cache_remove,
            cache_open,
            cache_open_app,
            read_state,
            write_state,
            state_problems,
            list_snapshots,
            restore_snapshot,
            start_empty_library,
            install,
            launch,
            uninstall,
            find_v3_library,
            v3_apps_folders,
            find_v3_library_in,
            find_existing_install,
            pick_folder,
            picker::picked,
            picker::browse,
            apps_folder_refusal,
            apps_folder_states,
            remove_empty_console_folder,
            remove_empty_system_folders,
            move_app,
            open_apps_folder,
            move_apps_folder,
            secret_get,
            secret_set,
            gitlab_limit,
            provider_http::provider_http,
            browser_sign_in,
            browser_sign_in_cancel,
            log_error,
            fps_probe,
            fps_report,
            set_fullscreen,
            set_system_title_bar,
            set_theme,
            window_rect,
            set_window_rect,
            set_window_position,
            create_shortcut,
            add_to_steam,
            add_selected_to_steam,
            add_quiver_to_steam,
            shortcut_play::shortcut_requests,
            shortcut_play::shortcut_start,
            shortcut_play::shortcut_refuse,
            shortcut_play::shortcut_done,
            shortcut_play::shortcut_window,
            open_url,
            to_background,
            set_tray,
            set_discord_presence,
            start_with_windows,
            set_start_with_windows,
            check_update,
            install_update,
            open_folder,
            saves_info,
            saves_backup,
            saves_restore,
            saves_restore_plan,
            saves_remove,
            saves_choose,
            saves_files_ask,
            saves_pick,
            saves_open,
            saves_watch,
            saves_played,
            saves_to_report,
            saves_reported,
            saves_fine,
            saves_warning,
            saves_warned,
            saves_cloud,
            saves_synced,
            saves_cloud_off,
            saves_anywhere,
            saves_upload,
            saves_download,
            saves_folder_choose,
            saves_folder_summary,
            saves_folder_open,
            saves_folder_state,
            saves_folder_synced,
            saves_folder_put,
            saves_folder_take,
            create_app_folder,
            rename_app_folder,
            app_files,
            set_app_files,
            pick_program,
            pick_music,
            read_music,
            pick_background,
            read_background,
            pick_artwork,
            import_artwork,
            keep_artwork,
            mod_packages,
            mod_files,
            installed_mods,
            install_mod,
            uninstall_mod,
            mark_version,
            steam_keyboard,
            pick_executable,
            list_programs,
            found_program,
            old_prefix,
            find_copies,
            port_prepare_needed,
            port_prepare_missing,
            port_prepare,
            port_prepare_stop,
            open_setup_log,
            pick_copy,
            unpack_copy,
            drop_unpacked_copy,
            check_copy,
            shared_copy,
            place_copy,
            copy_present,
            port_settings,
            set_port_setting,
            copy_in_place,
            android_app_gone,
            file_kinds,
            missed_programs,
            list_protons,
            automatic_runner,
            pick_proton,
            gamepad::controllers,
            gamepad::page_focus,
            gamepad::controller_labels,
            links::take_links,
            played_while_closed
        ])
        .build(tauri::generate_context!())
        .expect("error while running Quiver Launcher")
        .run(|_app, _event| {
            #[cfg(target_os = "linux")]
            if let tauri::RunEvent::Exit = _event {
                keyboard::kwin::unload_now();
            }
            if let tauri::RunEvent::Exit = _event {
                shortcut_play::stop_listening(_app);
            }
            // macOS hands a link to the Quiver that's open, or to the one it starts for it (links.rs).
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &_event {
                for target in urls.iter().filter_map(|url| links::parse(url.as_str())) {
                    links::arrived(_app, target);
                }
            }
            // Back from an app started from Quiver: that's its play time. Android tells it as the window's event:
            // RunEvent::Resumed only follows a poll of the event loop, which Quiver's never is.
            #[cfg(target_os = "android")]
            if let tauri::RunEvent::Resumed | tauri::RunEvent::WindowEvent { event: tauri::WindowEvent::Resumed, .. } = _event {
                if let Some((id, started)) = _app.state::<Playing>().0.lock().unwrap().take() {
                    let _ = std::fs::remove_file(playing_file(&_app.state::<Data>()));
                    let _ = _app.emit("app-closed", Played { id, seconds: started.elapsed().as_secs() });
                }
            }
        });
}
