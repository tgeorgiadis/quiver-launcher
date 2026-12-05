//! Android apps: installing, starting and removing APKs through the system's
//! package installer (ApkPlugin.kt in gen/android). An app installed from an
//! APK keeps only its package name in its folder; Android holds the app.
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::plugin::mobile::PluginInvokeError;
use tauri::plugin::{PluginHandle, TauriPlugin};
use tauri::Wry;

/// Written into an installed app's folder; holds its package name.
pub const FILE: &str = ".quiver-package";

static PLUGIN: OnceLock<PluginHandle<Wry>> = OnceLock::new();

static SAVES: OnceLock<PluginHandle<Wry>> = OnceLock::new();

/// The plugin that reaches apps' saves (SavesPlugin.kt in gen/android).
pub fn saves_init() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::new("saves")
        .setup(|_, api| {
            let _ = SAVES.set(api.register_android_plugin("com.quiverlauncher.app", "SavesPlugin")?);
            Ok(())
        })
        .build()
}

fn saves_run<T: DeserializeOwned>(command: &str, payload: impl Serialize) -> Result<T, String> {
    let plugin = SAVES.get().ok_or("Android's storage isn't ready yet.")?;
    plugin.run_mobile_plugin(command, payload).map_err(|e| match e {
        PluginInvokeError::InvokeRejected(e) => e.message.unwrap_or_else(|| "Android refused.".into()),
        e => e.to_string(),
    })
}

/// Whether Quiver may read the device's shared storage (all files access), and where that is.
#[derive(Deserialize)]
pub struct FilesAccess {
    pub granted: bool,
    pub storage: String,
    /// The device's name, as the player set it or its model.
    #[serde(default)]
    pub device: String,
}

pub fn files_access() -> Result<FilesAccess, String> {
    saves_run("filesAccess", serde_json::json!({}))
}

/// Opens Android's switch for it and waits for the player to come back.
pub fn ask_files_access() -> Result<FilesAccess, String> {
    saves_run("askFilesAccess", serde_json::json!({}))
}

pub use crate::saves::Tree;

/// Android's folder picker; fails with "cancelled" when the player backs out.
pub fn pick_tree() -> Result<Tree, String> {
    saves_run("pickTree", serde_json::json!({}))
}

pub fn tree_held(uri: &str) -> bool {
    #[derive(Deserialize)]
    struct Answer {
        held: bool,
    }
    saves_run::<Answer>("treeHeld", serde_json::json!({ "uri": uri })).is_ok_and(|a| a.held)
}

pub fn drop_tree(uri: &str) {
    let _ = saves_run::<()>("dropTree", serde_json::json!({ "uri": uri }));
}

/// A picked folder and Quiver's copy of its saves, with what counts as a save there (saves::tree_rules).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mirror<'a> {
    pub uri: &'a str,
    pub dir: String,
    pub paths: Vec<String>,
    #[serde(flatten)]
    pub rules: crate::saves::TreeRules,
}

/// Makes Quiver's copy the same as the picked folder's save files. `false`: the folder holds more than saves.
pub fn pull(mirror: &Mirror) -> Result<bool, String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Answer {
        too_big: bool,
    }
    saves_run::<Answer>("pull", mirror).map(|a| !a.too_big)
}

/// Makes the picked folder's save files the same as Quiver's copy.
pub fn push(mirror: &Mirror) -> Result<(), String> {
    saves_run::<serde_json::Value>("push", mirror).map(|_| ())
}

pub fn init() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::new("apk")
        .setup(|_, api| {
            let _ = PLUGIN.set(api.register_android_plugin("com.quiverlauncher.app", "ApkPlugin")?);
            Ok(())
        })
        .build()
}

/// Runs one of the plugin's commands; blocks until it answers, which can
/// wait on the player (installing and uninstalling ask them first).
fn run<T: DeserializeOwned>(command: &str, payload: impl Serialize) -> Result<T, String> {
    let plugin = PLUGIN.get().ok_or("Android's package installer isn't ready yet.")?;
    plugin.run_mobile_plugin(command, payload).map_err(|e| match e {
        PluginInvokeError::InvokeRejected(e) => e.message.unwrap_or_else(|| "Android refused.".into()),
        e => e.to_string(),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Package<'a> {
    package_name: &'a str,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct App {
    pub package_name: String,
}

/// Installs an APK, once the player allows it; fails with "cancelled" when they don't.
pub fn install(apk: &Path) -> Result<App, String> {
    #[derive(Serialize)]
    struct Apk {
        path: String,
    }
    run("install", Apk { path: apk.to_string_lossy().into_owned() })
}

/// Whether a package is still on this device.
pub fn is_installed(package: &str) -> Result<bool, String> {
    #[derive(Deserialize)]
    struct Answer {
        installed: bool,
    }
    run::<Answer>("isInstalled", Package { package_name: package }).map(|a| a.installed)
}

pub fn launch(package: &str) -> Result<(), String> {
    run("launch", Package { package_name: package })
}

/// Asks Android to uninstall the app; fails with "cancelled" when the player says no.
pub fn uninstall(package: &str) -> Result<(), String> {
    run("uninstall", Package { package_name: package })
}

pub fn open_url(url: &str) -> Result<(), String> {
    #[derive(Serialize)]
    struct Url<'a> {
        url: &'a str,
    }
    run("openUrl", Url { url })
}

/// How many GitHub or Discord sign-ins are waiting on the browser. A new one
/// starts before the one it replaces has ended, so the service stops only
/// when none is left. Held while calling Android, so a start and a stop can't
/// arrive out of order.
static WAITING: Mutex<usize> = Mutex::new(0);

/// Keeps Quiver running while a sign-in waits on the browser (SignInService.kt),
/// until this is dropped. Android pauses an app in the background within
/// seconds, and the browser's return then goes unanswered.
pub struct StayAwake;

pub fn stay_awake() -> StayAwake {
    let mut waiting = WAITING.lock().unwrap_or_else(|e| e.into_inner());
    *waiting += 1;
    // Without it the sign-in can still finish when the player is quick, so it goes ahead either way.
    let _ = run::<()>("signInWaiting", serde_json::json!({}));
    StayAwake
}

impl Drop for StayAwake {
    fn drop(&mut self) {
        let mut waiting = WAITING.lock().unwrap_or_else(|e| e.into_inner());
        *waiting = waiting.saturating_sub(1);
        if *waiting == 0 {
            let _ = run::<()>("signInDone", serde_json::json!({}));
        }
    }
}

/// Puts Quiver behind the other apps, as Home does: still running.
pub fn to_background() -> Result<(), String> {
    run("toBackground", serde_json::json!({}))
}

/// The package an app's folder was installed as, if it was installed from an APK.
pub fn package(dir: &Path) -> Option<String> {
    fs::read_to_string(dir.join(FILE)).ok().map(|p| p.trim().to_string()).filter(|p| !p.is_empty())
}

/// The APK among an install's files.
pub fn apk_in(dir: &Path) -> Option<PathBuf> {
    fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .find(|p| p.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("apk")))
}
