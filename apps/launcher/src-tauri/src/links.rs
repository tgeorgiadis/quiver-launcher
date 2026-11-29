//! Links that open one of Quiver's pages from elsewhere, such as the Open in Quiver Launcher button on an app's page
//! on quiverlauncher.com: `quiverlauncher://app/<slug>`.
//!
//! - Windows and Linux start Quiver with the link as its argument. When a Quiver is open already, the one just started
//!   hands it the link over shortcut_play's port (`forward`) and exits, so a portable copy and a Flatpak do too.
//! - macOS hands the link to the Quiver that's open, starting it first if it isn't (RunEvent::Opened, lib.rs run).
//! - The installer, the deb, the Flatpak and the Mac app register the scheme as they're installed (tauri.conf.json's
//!   plugins > deep-link, which the bundler reads). A portable copy and an AppImage register themselves (`register`),
//!   but a debug build doesn't: a dev build's page needs its dev server, so links it took would open an error.
//!
//! The page takes the links that came while it loaded with `take_links`, and hears of the rest by `open-links`.
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

pub const SCHEME: &str = "quiverlauncher";

/// Where a link goes.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Target {
    /// An app's page, by its slug on quiverlauncher.com.
    App { slug: String },
    /// A link of ours that names no page this Quiver knows (from a newer website, say): Quiver opens as it is.
    Home,
}

/// Where a link of ours goes; None for anything else.
pub fn parse(link: &str) -> Option<Target> {
    let link = link.trim();
    let prefix = format!("{SCHEME}:");
    if link.len() < prefix.len() || !link[..prefix.len()].eq_ignore_ascii_case(&prefix) {
        return None;
    }
    let path = link[prefix.len()..].split(['?', '#']).next().unwrap_or_default();
    let mut parts = path.split('/').filter(|p| !p.is_empty());
    Some(match (parts.next(), parts.next(), parts.next()) {
        (Some(kind), Some(slug), None) if kind.eq_ignore_ascii_case("app") && slug_like(slug) => Target::App { slug: slug.to_string() },
        _ => Target::Home,
    })
}

/// What a catalog slug can be: nothing that reads as a path or an address.
fn slug_like(s: &str) -> bool {
    !s.is_empty() && s.len() <= 200 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.') && !s.starts_with('.')
}

/// The link Quiver was started with, if it was started by one.
pub fn from_args(args: &[String]) -> Option<String> {
    args.iter().skip(1).find(|a| parse(a).is_some()).cloned()
}

/// The links the page hasn't taken yet.
#[derive(Default)]
pub struct Links(Mutex<Vec<Target>>);

impl Links {
    pub fn new(first: Option<Target>) -> Self {
        Links(Mutex::new(first.into_iter().collect()))
    }
}

/// A link for this Quiver: its window comes to the front, and the page hears of it.
pub fn arrived(app: &AppHandle, target: Target) {
    if let Some(links) = app.try_state::<Links>() {
        links.0.lock().unwrap().push(target);
    }
    show(app);
    let _ = app.emit("open-links", ());
}

/// The window on screen and in front, as when the player opens it from the tray.
fn show(app: &AppHandle) {
    #[cfg(windows)]
    if app.try_state::<crate::tray::Tray>().is_some() {
        crate::gamepad::unseen(false);
        crate::tray::open_window(app);
        return;
    }
    let Some(window) = app.get_webview_window("main") else { return };
    crate::gamepad::unseen(false);
    let _ = window.show();
    #[cfg(desktop)]
    let _ = window.unminimize();
    let _ = window.set_focus();
}

/// The links that came since the page last asked, oldest first.
#[tauri::command]
pub fn take_links(links: tauri::State<'_, Links>) -> Vec<Target> {
    std::mem::take(&mut *links.0.lock().unwrap())
}

/// Hands the link to the Quiver that's open on this data folder, if one is and it answers: true when it took it.
#[cfg(desktop)]
pub fn forward(link: &str) -> bool {
    crate::shortcut_play::hand_link(link).unwrap_or(false)
}

/// Makes this copy the one the scheme opens, when no other copy is: a portable copy and an AppImage, which nothing
/// installed. One that's registered and still there (the installed one, or the deb or Flatpak) is left as it is, and
/// so is one whose program is gone replaced.
#[cfg(windows)]
pub fn register() {
    use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER};
    use winreg::RegKey;
    let Ok(exe) = std::env::current_exe() else { return };
    let current: Option<String> = RegKey::predef(HKEY_CLASSES_ROOT).open_subkey(format!(r"{SCHEME}\shell\open\command")).and_then(|k| k.get_value("")).ok();
    if current.as_deref().and_then(program_of).is_some_and(|p| std::path::Path::new(&p).is_file()) {
        return;
    }
    let classes = RegKey::predef(HKEY_CURRENT_USER);
    let Ok((key, _)) = classes.create_subkey(format!(r"Software\Classes\{SCHEME}")) else { return };
    let _ = key.set_value("", &"URL:Quiver Launcher");
    let _ = key.set_value("URL Protocol", &"");
    if let Ok((command, _)) = classes.create_subkey(format!(r"Software\Classes\{SCHEME}\shell\open\command")) {
        let _ = command.set_value("", &format!("{} \"%1\"", crate::shortcut::windows_quote(&exe.to_string_lossy())));
    }
    // Programs already running (the browser a link is clicked in) keep the program they last found for the scheme
    // until Windows says it changed.
    use windows_sys::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED as i32, SHCNF_IDLIST, std::ptr::null(), std::ptr::null()) };
}

/// The program a registered command starts: its first word, or the quoted part.
#[cfg_attr(not(windows), allow(dead_code))]
fn program_of(command: &str) -> Option<String> {
    let command = command.trim();
    let program = match command.strip_prefix('"') {
        Some(rest) => rest.split('"').next()?,
        None => command.split(' ').next()?,
    };
    (!program.is_empty()).then(|| program.to_string())
}

/// The desktop file an AppImage registers itself by.
#[cfg(target_os = "linux")]
const HANDLER: &str = "com.quiverlauncher.app-links.desktop";

#[cfg(target_os = "linux")]
pub fn register() {
    // The Flatpak's desktop file says it, and so does the deb's; only an AppImage has none.
    if crate::sandbox::id().is_some() {
        return;
    }
    let crate::update::Kind::AppImage(image) = crate::update::kind() else { return };
    let mime = format!("x-scheme-handler/{SCHEME}");
    let query = std::process::Command::new("xdg-mime").args(["query", "default", &mime]).output();
    let current = query.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default();
    if !current.is_empty() && current != HANDLER {
        return;
    }
    let Some(dir) = dirs::data_dir().map(|d| d.join("applications")) else { return };
    let entry = handler_entry(&image, !crate::has_fuse2());
    let file = dir.join(HANDLER);
    if std::fs::read_to_string(&file).ok().as_deref() != Some(entry.as_str()) {
        if std::fs::create_dir_all(&dir).is_err() || std::fs::write(&file, &entry).is_err() {
            return;
        }
        let _ = std::process::Command::new("update-desktop-database").arg(&dir).output();
    }
    if current.is_empty() {
        let _ = std::process::Command::new("xdg-mime").args(["default", HANDLER, &mime]).output();
    }
}

/// A desktop file that opens the scheme's links in this AppImage, and isn't shown in the menu. Its program is quoted
/// only when it must be: xdg-open without a desktop of its own (Chromium's way to open a link) reads Exec's words as
/// they are, quotes and all.
#[cfg(target_os = "linux")]
fn handler_entry(image: &std::path::Path, extract: bool) -> String {
    let word = |s: &str| {
        if !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "/._-+,:=".contains(c)) {
            return s.to_string();
        }
        let escaped = s.replace('\\', "\\\\").replace('"', "\\\"").replace('$', "\\$").replace('`', "\\`");
        format!("\"{escaped}\"").replace('%', "%%").replace('\\', "\\\\")
    };
    let env = if extract { "env APPIMAGE_EXTRACT_AND_RUN=1 " } else { "" };
    format!(
        "[Desktop Entry]\nType=Application\nName=Quiver Launcher\nExec={env}{} %u\nTerminal=false\nNoDisplay=true\nMimeType=x-scheme-handler/{SCHEME};\n",
        word(&image.to_string_lossy())
    )
}

#[cfg(test)]
mod tests {
    use super::{from_args, parse, program_of, Target};

    fn app(slug: &str) -> Option<Target> {
        Some(Target::App { slug: slug.into() })
    }

    #[test]
    fn reads_an_apps_page_from_a_link() {
        assert_eq!(parse("quiverlauncher://app/2-ship-2-harkinian"), app("2-ship-2-harkinian"));
        assert_eq!(parse("QuiverLauncher://App/ghostship/"), app("ghostship"));
        assert_eq!(parse("quiverlauncher://app/ghostship?from=site#top"), app("ghostship"));
        // As some browsers hand it over, without the slashes.
        assert_eq!(parse("quiverlauncher:app/ghostship"), app("ghostship"));
    }

    #[test]
    fn opens_quiver_for_a_link_of_ours_it_cant_read() {
        assert_eq!(parse("quiverlauncher://"), Some(Target::Home));
        assert_eq!(parse("quiverlauncher://discussion/abc"), Some(Target::Home));
        assert_eq!(parse("quiverlauncher://app/../settings"), Some(Target::Home));
        assert_eq!(parse("quiverlauncher://app/a/b"), Some(Target::Home));
        assert_eq!(parse("quiverlauncher://app/a%2Fb"), Some(Target::Home));
    }

    #[test]
    fn leaves_other_arguments_alone() {
        assert_eq!(parse("https://quiverlauncher.com/apps/ghostship"), None);
        assert_eq!(parse("--tray"), None);
        assert_eq!(parse("quiver://app/x"), None);
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(from_args(&args(&["quiver", "--fullscreen"])), None);
        assert_eq!(from_args(&args(&["quiver", "quiverlauncher://app/x"])).as_deref(), Some("quiverlauncher://app/x"));
        // The program's own name is never the link.
        assert_eq!(from_args(&args(&["quiverlauncher://app/x"])), None);
    }

    #[test]
    fn finds_the_program_a_command_starts() {
        assert_eq!(program_of(r#""C:\Program Files\Quiver Launcher\quiver-launcher.exe" "%1""#).as_deref(), Some(r"C:\Program Files\Quiver Launcher\quiver-launcher.exe"));
        assert_eq!(program_of(r"C:\Q\quiver.exe %1").as_deref(), Some(r"C:\Q\quiver.exe"));
        assert_eq!(program_of(""), None);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn an_appimage_opens_links_from_a_hidden_desktop_file() {
        let entry = super::handler_entry(std::path::Path::new("/home/deck/Apps/Quiver Launcher.AppImage"), false);
        assert!(entry.contains("Exec=\"/home/deck/Apps/Quiver Launcher.AppImage\" %u\n"), "{entry}");
        let plain = super::handler_entry(std::path::Path::new("/home/deck/Apps/QuiverLauncher_4.0.0_amd64.AppImage"), false);
        assert!(plain.contains("Exec=/home/deck/Apps/QuiverLauncher_4.0.0_amd64.AppImage %u\n"), "{plain}");
        assert!(entry.contains("MimeType=x-scheme-handler/quiverlauncher;\n") && entry.contains("NoDisplay=true\n"), "{entry}");
        let without_fuse = super::handler_entry(std::path::Path::new("/a/Q.AppImage"), true);
        assert!(without_fuse.contains("Exec=env APPIMAGE_EXTRACT_AND_RUN=1 /a/Q.AppImage %u\n"), "{without_fuse}");
    }
}
