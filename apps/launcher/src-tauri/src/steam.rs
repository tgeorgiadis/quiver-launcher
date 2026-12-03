//! Add to Steam: a non-Steam game in Steam's shortcuts.vdf (binary VDF),
//! with the app's catalog artwork in Steam's grid folder. On Linux a Windows
//! game is set to run with Proton.
//!
//! Steam rewrites shortcuts.vdf from memory when it exits, so a write while
//! Steam is running is lost. On Linux the running client can add a shortcut
//! itself, at once: `steam://addnonsteamgame/<path>` (add_now), which is what
//! a Steam Deck's own Add to Steam uses. The path is a small `.desktop` naming
//! the app; a shortcut made that way survives Steam's exit, because Steam is
//! the one that wrote it. A shortcut that launches through Quiver names Quiver
//! (shortcut_play.rs); one that bypasses it names the app's own program
//! (Launcher::write), so Steam stores it as the shortcut's program and starts
//! it in the game's folder; a game that needs environment variables is named
//! through a script instead, since an `Exec` Steam reads can't carry them. A
//! Windows game on Linux keeps Steam's own Proton (Launcher::write_proton).
//! Where the live add isn't available (Windows, or a Steam without the handler), the write still
//! waits in a separate copy of the launcher (`--add-to-steam <file>`) until
//! Steam closes.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

pub const TAG: &str = "QuiverLauncher";

#[derive(Debug, Clone, PartialEq)]
pub enum Vdf {
    Map(Vec<(String, Vdf)>),
    Str(String),
    Int(u32),
    U64(u64),
}

fn cstr(b: &[u8], i: &mut usize) -> Option<String> {
    let end = b[*i..].iter().position(|&c| c == 0)? + *i;
    let s = String::from_utf8_lossy(&b[*i..end]).into_owned();
    *i = end + 1;
    Some(s)
}

fn parse_map(b: &[u8], i: &mut usize) -> Option<Vec<(String, Vdf)>> {
    let mut items = Vec::new();
    loop {
        let kind = *b.get(*i)?;
        *i += 1;
        if kind == 8 {
            return Some(items);
        }
        let key = cstr(b, i)?;
        let value = match kind {
            0 => Vdf::Map(parse_map(b, i)?),
            1 => Vdf::Str(cstr(b, i)?),
            2 => {
                let v = u32::from_le_bytes(b.get(*i..*i + 4)?.try_into().ok()?);
                *i += 4;
                Vdf::Int(v)
            }
            7 => {
                let v = u64::from_le_bytes(b.get(*i..*i + 8)?.try_into().ok()?);
                *i += 8;
                Vdf::U64(v)
            }
            _ => return None,
        };
        items.push((key, value));
    }
}

pub fn parse(b: &[u8]) -> Option<Vec<(String, Vdf)>> {
    let mut i = 0;
    parse_map(b, &mut i)
}

fn write_map(items: &[(String, Vdf)], out: &mut Vec<u8>) {
    for (key, value) in items {
        let kind = match value {
            Vdf::Map(_) => 0,
            Vdf::Str(_) => 1,
            Vdf::Int(_) => 2,
            Vdf::U64(_) => 7,
        };
        out.push(kind);
        out.extend(key.as_bytes());
        out.push(0);
        match value {
            Vdf::Map(m) => write_map(m, out),
            Vdf::Str(s) => {
                out.extend(s.as_bytes());
                out.push(0);
            }
            Vdf::Int(v) => out.extend(v.to_le_bytes()),
            Vdf::U64(v) => out.extend(v.to_le_bytes()),
        }
    }
    out.push(8);
}

pub fn write(items: &[(String, Vdf)]) -> Vec<u8> {
    let mut out = Vec::new();
    write_map(items, &mut out);
    out
}

/// Steam's id for a non-Steam game: CRC-32 of its quoted program and name, top bit set.
pub fn app_id(exe: &str, name: &str) -> u32 {
    let crc = crc32fast::hash(format!("{exe}{name}").as_bytes()) | 0x8000_0000;
    if crc == 0x8000_0000 { 0x8000_0001 } else { crc }
}

/// What gets written, worked out up front so a waiting copy needs nothing else.
#[derive(Clone, Serialize, Deserialize)]
pub struct Shortcut {
    pub name: String,
    /// Quoted, as Steam stores it.
    pub exe: String,
    pub start_dir: String,
    pub launch_options: String,
    /// Steam's `ShortcutPath`: the launcher file a Linux shortcut came from.
    #[serde(default)]
    pub shortcut_path: String,
    pub icon: String,
    /// Run with Proton (a Windows game on Linux).
    pub proton: bool,
    /// Downloaded artwork: grid file suffix ("", "p", "_hero", "_logo", "_icon") to a PNG.
    pub art: Vec<(String, PathBuf)>,
    /// The shortcut already in Steam to change, by its app id: one the player asked to make in the other way.
    /// Only that one is changed, its name and the rest left as the player has them, and none is added if it's gone.
    #[serde(default)]
    pub appid: Option<u32>,
    /// Takes away a compat tool Steam has for the shortcut: one that runs Quiver, not a Windows game, mustn't run
    /// through Proton.
    #[serde(default)]
    pub drop_proton: bool,
}

fn quoted(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy())
}

/// A program's arguments as Steam stores a desktop's launch options: each quoted.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn options_of(args: &[String]) -> String {
    args.iter().map(|a| format!("\"{a}\"")).collect::<Vec<_>>().join(" ")
}

impl Shortcut {
    /// Where Steam's live add isn't used: on Linux, shortcuts come from a `.desktop` (Launcher::shortcut).
    #[cfg_attr(target_os = "linux", allow(dead_code))]
    pub fn new(name: &str, target: &crate::shortcut::Target, icon: Option<&Path>) -> Shortcut {
        let proton = cfg!(target_os = "linux") && target.steam_proton;
        let program = if proton { &target.exe } else { &target.program };
        // The game starts as itself; anything else goes in launch options,
        // written as Steam reads them.
        let word = |w: &str| if !w.is_empty() && w.chars().all(|c| c.is_ascii_alphanumeric() || "_=./:,+-%".contains(c)) { w.to_string() } else { format!("\"{}\"", w.replace('\\', "\\\\").replace('"', "\\\"")) };
        let mut env: Vec<(String, String)> = Vec::new();
        if target.extract_appimage {
            env.push(("APPIMAGE_EXTRACT_AND_RUN".into(), "1".into()));
        }
        if !proton {
            env.extend(target.env.iter().cloned());
        }
        env.extend(target.options.env.iter().cloned());
        let mut before: Vec<String> = env.iter().map(|(k, v)| format!("{k}={}", word(v))).collect();
        before.extend(target.options.before.iter().map(|w| word(w)));
        let mut after: Vec<String> = if proton { vec![] } else { target.args.iter().map(|a| format!("\"{a}\"")).collect() };
        after.extend(target.options.after.iter().map(|w| word(w)));
        let mut options = before;
        if !options.is_empty() {
            options.push("%command%".into());
        }
        options.extend(after);
        Shortcut {
            name: name.into(),
            exe: quoted(program),
            start_dir: quoted(&target.dir),
            launch_options: options.join(" "),
            shortcut_path: String::new(),
            icon: icon.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
            proton,
            art: Vec::new(),
            appid: None,
            drop_proton: false,
        }
    }
}

/// A Linux shortcut's launcher: a `.desktop` naming the app, which Steam reads
/// for the shortcut's `Name` and program. A native game's own program is named
/// directly, so Steam stores the program and starts it in the game's folder;
/// a game that needs environment variables is named through a script instead.
/// A game Steam runs with its own Proton names the game the same way, so Steam
/// stores it and sets a compat tool for it.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct Launcher {
    desktop: PathBuf,
    /// What Steam stores as the shortcut's program.
    exe: String,
    /// The script a wrapper runs; none when Steam runs the game itself.
    script: Option<PathBuf>,
    /// What Steam stores as the shortcut's launch options: whatever follows
    /// the program in the desktop's `Exec`.
    launch_options: String,
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
impl Launcher {
    /// The launcher file a shortcut for `folder` uses, which `write` and `write_proton` fill in.
    pub fn desktop_at(data: &Path, folder: &str) -> PathBuf {
        data.join("steam").join(format!("{folder}.desktop"))
    }

    /// Writes the launcher's `.desktop` under `data/steam`, returning it. A
    /// native game's own program is named in the `Exec`, so Steam stores the
    /// game as the shortcut's program and starts it in the game's folder. When
    /// the app needs environment variables — which an `Exec` Steam parses can't
    /// carry, since it would take `env` for the program — a script carries them
    /// instead and the desktop runs that.
    pub fn write(data: &Path, folder: &str, name: &str, target: &crate::shortcut::Target, icon: Option<&Path>) -> Result<Launcher, String> {
        let dir = data.join("steam");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let desktop = Self::desktop_at(data, folder);
        let (program, args, env) = target.command();
        if env.is_empty() {
            // The desktop names the game itself: Steam reads its Exec's first
            // word as the program and the rest as the launch options.
            let runs = crate::shortcut::Target {
                exe: program.clone(),
                program: program.clone(),
                args: args.clone(),
                env: Vec::new(),
                dir: target.dir.clone(),
                extract_appimage: false,
                steam_proton: false,
                options: Default::default(),
            };
            std::fs::write(&desktop, crate::shortcut::desktop_entry(&runs, name, icon)).map_err(|e| e.to_string())?;
            return Ok(Launcher { desktop, exe: quoted(&program), script: None, launch_options: options_of(&args) });
        }
        let script = dir.join(format!("{folder}.sh"));
        std::fs::write(&script, script_text(target, name)).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
        }
        // The desktop runs only the script: desktop_entry's quoting and its Name,
        // Path and Icon fields are exactly what Steam reads.
        let runs = crate::shortcut::Target {
            exe: script.clone(),
            program: script.clone(),
            args: Vec::new(),
            env: Vec::new(),
            dir: target.dir.clone(),
            extract_appimage: false,
            steam_proton: false,
            options: Default::default(),
        };
        std::fs::write(&desktop, crate::shortcut::desktop_entry(&runs, name, icon)).map_err(|e| e.to_string())?;
        Ok(Launcher { desktop, exe: quoted(&script), script: Some(script), launch_options: String::new() })
    }

    /// Writes a `.desktop` naming the game itself, under `data/steam`: Steam
    /// stores the game as the shortcut's program and runs it with its own
    /// Proton. The player's launch options follow the game in the `Exec`, as
    /// Steam reads them for its LaunchOptions.
    pub fn write_proton(data: &Path, folder: &str, name: &str, target: &crate::shortcut::Target, icon: Option<&Path>) -> Result<Launcher, String> {
        let dir = data.join("steam");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        // Steam only keeps a shortcut's program when it can be executed, so a
        // game whose archive never marked it runnable is made so here, whether
        // it was installed before or after Quiver started doing it (install.rs).
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = std::fs::metadata(&target.exe) {
                let mode = meta.permissions().mode();
                if mode & 0o111 == 0 {
                    let _ = std::fs::set_permissions(&target.exe, std::fs::Permissions::from_mode(mode | 0o755));
                }
            }
        }
        let shortcut = Shortcut::new(name, target, icon);
        let desktop = Self::desktop_at(data, folder);
        std::fs::write(&desktop, proton_desktop(&shortcut, &target.dir, icon)).map_err(|e| e.to_string())?;
        Ok(Launcher { desktop, exe: shortcut.exe, script: None, launch_options: shortcut.launch_options })
    }

    pub fn desktop(&self) -> &Path {
        &self.desktop
    }

    /// What Steam stores as the shortcut's program: the quoted script or game.
    pub fn exe(&self) -> String {
        self.exe.clone()
    }

    /// The app id of a shortcut that runs this script: what its artwork is named for.
    pub fn app_id(&self, name: &str) -> u32 {
        app_id(&self.exe(), name)
    }

    /// Every app id this shortcut might get. Steam quotes the program it stores,
    /// so the quoted form is the likely one; the plain and resolved paths cost
    /// nothing and cover the rest, so the artwork lands whichever way it wrote it.
    pub fn app_ids(&self, name: &str) -> Vec<u32> {
        let mut ids = vec![self.app_id(name)];
        let mut programs = vec![self.exe.clone()];
        // The same program without the quotes Steam may or may not have kept.
        if let Some(bare) = self.exe.strip_prefix('"').and_then(|p| p.strip_suffix('"')) {
            programs.push(bare.to_string());
            if let Ok(real) = std::fs::canonicalize(bare) {
                programs.push(real.to_string_lossy().into_owned());
            }
        }
        if let Some(script) = &self.script {
            if let Ok(real) = std::fs::canonicalize(script) {
                programs.push(quoted(&real));
            }
        }
        for program in programs {
            let id = app_id(&program, name);
            if !ids.contains(&id) {
                ids.push(id);
            }
        }
        ids
    }

    /// The shortcut to write directly, when Steam is closed.
    pub fn shortcut(&self, name: &str, target: &crate::shortcut::Target, icon: Option<&Path>, art: Vec<(String, PathBuf)>) -> Shortcut {
        Shortcut {
            name: name.into(),
            exe: self.exe(),
            start_dir: quoted(&target.dir),
            launch_options: self.launch_options.clone(),
            shortcut_path: self.desktop.to_string_lossy().into_owned(),
            icon: icon.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(),
            proton: false,
            art,
            appid: None,
            // Quiver or a native game mustn't run under a Proton Steam had for a shortcut of the app before; a Windows
            // game Steam runs with its own Proton keeps it.
            drop_proton: !target.steam_proton,
        }
    }
}

/// A `.desktop` for Steam to run with its own Proton: the `Exec` is the game,
/// so Steam stores it as the program and applies a compat tool; the player's
/// launch options follow, as Steam reads them for its LaunchOptions.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn proton_desktop(s: &Shortcut, dir: &Path, icon: Option<&Path>) -> String {
    let value = |x: &str| x.replace('\\', "\\\\").replace('\n', "\\n").replace('\r', "\\r").replace('\t', "\\t");
    let exec = if s.launch_options.is_empty() { s.exe.clone() } else { format!("{} {}", s.exe, s.launch_options) };
    format!(
        "[Desktop Entry]\nType=Application\nName={}\nExec={}\nPath={}\nIcon={}\nTerminal=false\nCategories=Game;\nComment=Play {}\n",
        value(&s.name),
        value(&exec),
        value(&dir.to_string_lossy()),
        value(&icon.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default()),
        value(&s.name),
    )
}

/// The shell script a Linux shortcut runs: its folder, environment and command.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn script_text(target: &crate::shortcut::Target, name: &str) -> String {
    let (program, args, env) = target.command();
    let mut out = format!("#!/bin/sh\n# Quiver Launcher: {}\n", name.replace(['\n', '\r'], " "));
    out.push_str(&format!("cd {} || exit 1\n", shell_word(&target.dir.to_string_lossy())));
    out.push_str("exec");
    if !env.is_empty() {
        out.push_str(" env");
        for (key, value) in &env {
            out.push(' ');
            out.push_str(&shell_word(&format!("{key}={value}")));
        }
    }
    out.push(' ');
    out.push_str(&shell_word(&program.to_string_lossy()));
    for arg in &args {
        out.push(' ');
        out.push_str(&shell_word(arg));
    }
    out.push('\n');
    out
}

/// One word of an `sh` command: bare when it's plainly safe, quoted otherwise.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn shell_word(word: &str) -> String {
    if !word.is_empty() && word.chars().all(|c| c.is_ascii_alphanumeric() || "_=./:,+-%@".contains(c)) {
        word.to_string()
    } else {
        format!("'{}'", word.replace('\'', "'\\''"))
    }
}

/// Adds or updates the shortcut in a shortcuts.vdf's contents; returns its app id.
#[cfg_attr(not(test), allow(dead_code))]
pub fn upsert(file: Option<&[u8]>, s: &Shortcut) -> Result<(Vec<u8>, u32), String> {
    let (bytes, ids) = upsert_all(file, std::slice::from_ref(s))?;
    Ok((bytes, ids[0].ok_or(GONE)?))
}

const GONE: &str = "That shortcut isn't in Steam any more.";

/// A shortcuts.vdf entry is one that starts its game through Quiver (`--launch`, shortcut_play.rs).
pub fn through_quiver(m: &[(String, Vdf)]) -> bool {
    let get = |key: &str| m.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v);
    ["exe", "LaunchOptions"]
        .iter()
        .any(|key| matches!(get(key), Some(Vdf::Str(s)) if s.split_whitespace().any(|w| w.trim_matches('"') == crate::shortcut_play::LAUNCH)))
}

/// Adds or updates each shortcut in a shortcuts.vdf's contents; returns their app ids, none for one to change by its
/// id that isn't there.
pub fn upsert_all(file: Option<&[u8]>, all: &[Shortcut]) -> Result<(Vec<u8>, Vec<Option<u32>>), String> {
    let mut root = match file {
        Some(bytes) => parse(bytes).ok_or("Steam's shortcuts file couldn't be read.")?,
        None => vec![("shortcuts".into(), Vdf::Map(Vec::new()))],
    };
    let Some((_, Vdf::Map(list))) = root.iter_mut().find(|(k, _)| k.eq_ignore_ascii_case("shortcuts")) else {
        return Err("Steam's shortcuts file couldn't be read.".into());
    };
    let ids = all.iter().map(|s| upsert_one(list, s)).collect();
    // Steam numbers its shortcuts 0, 1, 2…
    for (n, (key, _)) in list.iter_mut().enumerate() {
        *key = n.to_string();
    }
    Ok((write(&root), ids))
}

fn upsert_one(list: &mut Vec<(String, Vdf)>, s: &Shortcut) -> Option<u32> {
    let get = |m: &[(String, Vdf)], key: &str| m.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v.clone());
    let ours = |m: &[(String, Vdf)]| {
        if let Some(id) = s.appid {
            return get(m, "appid") == Some(Vdf::Int(id));
        }
        let tagged = matches!(get(m, "tags"), Some(Vdf::Map(t)) if t.iter().any(|(_, v)| *v == Vdf::Str(TAG.into())));
        // One Steam added from this launcher's desktop itself, which it doesn't tag.
        let from_desktop = !s.shortcut_path.is_empty() && get(m, "ShortcutPath") == Some(Vdf::Str(s.shortcut_path.clone()));
        from_desktop || get(m, "appname") == Some(Vdf::Str(s.name.clone())) && (get(m, "exe") == Some(Vdf::Str(s.exe.clone())) || tagged)
    };
    let existing = list.iter_mut().find_map(|(_, v)| match v {
        Vdf::Map(m) if ours(m) => Some(m),
        _ => None,
    });
    let id = match existing {
        Some(m) => {
            // Keep its id, so Steam keeps its artwork, settings and play time.
            let id = match get(m, "appid") {
                Some(Vdf::Int(id)) => id,
                _ => app_id(&s.exe, &s.name),
            };
            set(m, "appid", Vdf::Int(id));
            set(m, "exe", Vdf::Str(s.exe.clone()));
            set(m, "StartDir", Vdf::Str(s.start_dir.clone()));
            set(m, "LaunchOptions", Vdf::Str(s.launch_options.clone()));
            if !s.shortcut_path.is_empty() {
                set(m, "ShortcutPath", Vdf::Str(s.shortcut_path.clone()));
            }
            if !s.icon.is_empty() {
                set(m, "icon", Vdf::Str(s.icon.clone()));
            }
            id
        }
        // One to change that the player has taken out of Steam since stays out.
        None if s.appid.is_some() => return None,
        None => {
            let id = app_id(&s.exe, &s.name);
            let str = |v: &str| Vdf::Str(v.into());
            list.push((
                String::new(),
                Vdf::Map(vec![
                    ("appid".into(), Vdf::Int(id)),
                    ("appname".into(), str(&s.name)),
                    ("exe".into(), str(&s.exe)),
                    ("StartDir".into(), str(&s.start_dir)),
                    ("icon".into(), str(&s.icon)),
                    ("ShortcutPath".into(), str(&s.shortcut_path)),
                    ("LaunchOptions".into(), str(&s.launch_options)),
                    ("IsHidden".into(), Vdf::Int(0)),
                    ("AllowDesktopConfig".into(), Vdf::Int(1)),
                    ("AllowOverlay".into(), Vdf::Int(1)),
                    ("OpenVR".into(), Vdf::Int(0)),
                    ("Devkit".into(), Vdf::Int(0)),
                    ("DevkitGameID".into(), str("")),
                    ("DevkitOverrideAppID".into(), Vdf::Int(0)),
                    ("LastPlayTime".into(), Vdf::Int(0)),
                    ("FlatpakAppID".into(), str("")),
                    ("sortas".into(), str("")),
                    ("tags".into(), Vdf::Map(vec![("0".into(), str(TAG))])),
                ]),
            ));
            id
        }
    };
    Some(id)
}

fn set(m: &mut Vec<(String, Vdf)>, key: &str, value: Vdf) {
    match m.iter_mut().find(|(k, _)| k.eq_ignore_ascii_case(key)) {
        Some((_, v)) => *v = value,
        None => m.push((key.into(), value)),
    }
}

/// Steam's install folders on this computer.
fn steam_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    // End-to-end tests give Quiver a Steam folder of their own, and only that: never the computer's own Steam.
    if let Some(root) = std::env::var_os("QUIVER_STEAM_ROOT") {
        return PathBuf::from(root).canonicalize().into_iter().filter(|r| r.join("userdata").is_dir()).collect();
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if let Ok(out) = std::process::Command::new("reg")
            .args(["query", r"HKCU\Software\Valve\Steam", "/v", "SteamPath"])
            .creation_flags(0x0800_0000)
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some(path) = text.lines().find_map(|l| l.split("REG_SZ").nth(1)) {
                roots.push(PathBuf::from(path.trim()));
            }
        }
        for var in ["ProgramFiles(x86)", "ProgramFiles"] {
            if let Some(dir) = std::env::var_os(var) {
                roots.push(PathBuf::from(dir).join("Steam"));
            }
        }
    }
    #[cfg(not(windows))]
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join(".steam/steam"));
        roots.push(home.join(".local/share/Steam"));
        roots.push(home.join(".var/app/com.valvesoftware.Steam/.local/share/Steam"));
    }
    let mut seen = Vec::new();
    roots.into_iter().filter_map(|r| r.canonicalize().ok()).filter(|r| r.join("userdata").is_dir() && !seen.contains(r) && {
        seen.push(r.clone());
        true
    }).collect()
}

/// The Steam account last used here: its userdata folder and Steam's own folder.
pub fn account() -> Result<(PathBuf, PathBuf), String> {
    let mut best: Option<(std::time::SystemTime, PathBuf, PathBuf)> = None;
    for root in steam_roots() {
        let Ok(users) = std::fs::read_dir(root.join("userdata")) else { continue };
        for user in users.flatten() {
            let name = user.file_name();
            if name == "0" || !name.to_string_lossy().chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let config = user.path().join("config");
            let seen = std::fs::metadata(config.join("shortcuts.vdf"))
                .or_else(|_| std::fs::metadata(&config))
                .and_then(|m| m.modified());
            if let Ok(at) = seen {
                if best.as_ref().is_none_or(|(b, _, _)| at > *b) {
                    best = Some((at, user.path(), root.clone()));
                }
            }
        }
    }
    best.map(|(_, user, root)| (user, root))
        .ok_or_else(|| "Couldn't find Steam on this computer. Open Steam once and sign in, then try again.".into())
}

/// Steam started the launcher (as a game of its own, or a non-Steam game).
pub fn started_us(var: impl Fn(&str) -> Option<String>) -> bool {
    ["SteamGameId", "SteamAppId", "SteamOverlayGameId"].into_iter().any(|name| var(name).is_some_and(|v| !v.trim().is_empty()))
}

pub fn running() -> bool {
    // End-to-end tests run a Steam of their own under another name (QUIVER_STEAM_PROCESS), so the computer's own Steam
    // being open doesn't count.
    let test = std::env::var("QUIVER_STEAM_PROCESS").ok();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let name = test.unwrap_or_else(|| "steam.exe".into()).to_lowercase();
        std::process::Command::new("tasklist")
            .args(["/FI", &format!("IMAGENAME eq {name}"), "/NH"])
            .creation_flags(0x0800_0000)
            .output()
            .is_ok_and(|o| String::from_utf8_lossy(&o.stdout).to_lowercase().contains(&name))
    }
    #[cfg(not(windows))]
    {
        // A Flatpak's /proc has only its own sandbox's processes: the host's are looked through there.
        if crate::sandbox::id().is_some() {
            let mut look = std::process::Command::new("sh");
            look.args(["-c", "for f in /proc/[0-9]*/comm; do read -r c < \"$f\" 2> /dev/null && [ \"$c\" = steam ] && exit 0; done; exit 1"]);
            return crate::sandbox::host(look).output().is_ok_and(|o| o.status.success());
        }
        let name = test.unwrap_or_else(|| "steam".into());
        std::fs::read_dir("/proc").is_ok_and(|procs| {
            procs.flatten().any(|p| std::fs::read_to_string(p.path().join("comm")).is_ok_and(|c| c.trim() == name))
        })
    }
}

/// Writes the shortcut, its artwork and Proton choice. Steam must be closed.
pub fn apply(s: &Shortcut) -> Result<(), String> {
    apply_all(std::slice::from_ref(s))
}

/// How long a copy waits for another to finish writing Steam's files before giving up.
const LOCK_WAIT: Duration = Duration::from_secs(60);
/// A lock file this old was left by a copy that ended without removing it: no write takes this long.
const LOCK_STALE: Duration = Duration::from_secs(30);

/// Keeps two copies of the launcher from writing Steam's files at once: one takes the lock, the other waits. It's
/// removed when dropped; one left behind by a copy that ended is taken over once it's old enough.
struct Lock(PathBuf);

impl Lock {
    /// Takes the lock beside `file`, waiting a while for any other copy to finish with it.
    fn take(file: &Path) -> Result<Self, String> {
        Self::take_for(file, LOCK_WAIT)
    }

    fn take_for(file: &Path, wait: Duration) -> Result<Self, String> {
        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "steam".into());
        let lock = file.with_file_name(format!("{name}.quiver.lock"));
        let start = Instant::now();
        loop {
            match std::fs::OpenOptions::new().write(true).create_new(true).open(&lock) {
                Ok(_) => return Ok(Self(lock)),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    let stale = std::fs::metadata(&lock)
                        .and_then(|m| m.modified())
                        .ok()
                        .and_then(|at| std::time::SystemTime::now().duration_since(at).ok())
                        .is_some_and(|age| age > LOCK_STALE);
                    if stale {
                        match std::fs::remove_file(&lock) {
                            Ok(()) => continue,
                            // Another copy took it over first: wait for that one.
                            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                            Err(_) => {}
                        }
                    }
                    if start.elapsed() >= wait {
                        return Err("Another copy of Quiver is still writing to Steam's files. Try again in a moment.".into());
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(e) => return Err(format!("Couldn't lock Steam's files: {e}")),
            }
        }
    }
}

impl Drop for Lock {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Writes the shortcuts in one guarded write of Steam's file, with their artwork and Proton choices. Steam must be
/// closed.
pub fn apply_all(all: &[Shortcut]) -> Result<(), String> {
    if running() {
        return Err("Steam is open. Close Steam, then try again.".into());
    }
    let (user, root) = account()?;
    let shortcuts = user.join("config/shortcuts.vdf");
    // Two waiting copies could otherwise read the same file and write over each other, losing one's shortcuts.
    let _lock = Lock::take(&shortcuts)?;
    let ids = write_all(&shortcuts, all)?;
    let config = root.join("config/config.vdf");
    for (s, id) in all.iter().zip(ids) {
        let Some(id) = id else { continue };
        let _ = place_art(&user, id, &s.art);
        if s.proton {
            let _ = use_proton(&config, id);
        } else if s.drop_proton {
            let _ = drop_proton(&config, id);
        }
    }
    Ok(())
}

/// How many backups of shortcuts.vdf are kept beside it.
const BACKUPS: usize = 5;

/// Adds or updates the shortcut in Steam's shortcuts.vdf at `file`; returns its
/// app id. The player's other shortcuts are never put at risk: a file that's
/// there but can't be read stops the write instead of being started over, the
/// file is backed up beside itself first, and a result that would hold fewer
/// shortcuts than before isn't written.
#[cfg_attr(not(test), allow(dead_code))]
pub fn write_shortcuts(file: &Path, s: &Shortcut) -> Result<u32, String> {
    write_all(file, std::slice::from_ref(s))?[0].ok_or_else(|| GONE.into())
}

/// write_shortcuts for several at once, in one write and one backup. A file this leaves as it was isn't written.
pub fn write_all(file: &Path, all: &[Shortcut]) -> Result<Vec<Option<u32>>, String> {
    let current = match std::fs::read(file) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(format!("Steam's shortcuts file couldn't be read, so it was left as it is: {e}")),
    };
    let before = current.as_deref().map(count).transpose()?.unwrap_or(0);
    let (bytes, ids) = upsert_all(current.as_deref(), all)?;
    if count(&bytes)? < before {
        return Err("Adding to Steam would have lost other shortcuts, so Steam's file was left as it is.".into());
    }
    if current.as_deref() == Some(bytes.as_slice()) {
        return Ok(ids);
    }
    if let Some(old) = &current {
        backup(file, old)?;
    }
    let temp = file.with_extension("vdf.quiver.tmp");
    std::fs::write(&temp, bytes).and_then(|_| std::fs::rename(&temp, file)).map_err(|e| e.to_string())?;
    Ok(ids)
}

/// The number of shortcuts in a shortcuts.vdf's contents.
fn count(bytes: &[u8]) -> Result<usize, String> {
    match parse(bytes).as_deref().and_then(|root| root.iter().find(|(k, _)| k.eq_ignore_ascii_case("shortcuts"))) {
        Some((_, Vdf::Map(list))) => Ok(list.len()),
        _ => Err("Steam's shortcuts file couldn't be read, so it was left as it is.".into()),
    }
}

/// Copies shortcuts.vdf's current contents to `shortcuts.vdf.quiver-backup-<time>`
/// beside it, keeping the newest few.
fn backup(file: &Path, bytes: &[u8]) -> Result<(), String> {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "shortcuts.vdf".into());
    let prefix = format!("{name}.quiver-backup-");
    std::fs::write(file.with_file_name(format!("{prefix}{stamp:013}")), bytes)
        .map_err(|e| format!("Steam's shortcuts file couldn't be backed up, so it was left as it is: {e}"))?;
    let Some(dir) = file.parent() else { return Ok(()) };
    let mut old: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| entries.flatten().map(|e| e.path()).filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with(&prefix))).collect())
        .unwrap_or_default();
    // The stamps are zero-padded, so the names sort oldest first.
    old.sort();
    for path in old.iter().take(old.len().saturating_sub(BACKUPS)) {
        let _ = std::fs::remove_file(path);
    }
    Ok(())
}

/// Copies downloaded artwork into Steam's grid folder, named for the app id.
pub fn place_art(user: &Path, id: u32, art: &[(String, PathBuf)]) -> Result<(), String> {
    if art.is_empty() {
        return Ok(());
    }
    let grid = user.join("config/grid");
    std::fs::create_dir_all(&grid).map_err(|e| e.to_string())?;
    for (suffix, path) in art {
        std::fs::copy(path, grid.join(format!("{id}{suffix}.png"))).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The shortcuts in Steam's file for the account at `user`, each a map of its fields.
pub fn shortcuts_in(user: &Path) -> Option<Vec<Vec<(String, Vdf)>>> {
    let bytes = std::fs::read(user.join("config/shortcuts.vdf")).ok()?;
    let root = parse(&bytes)?;
    let (_, Vdf::Map(list)) = root.into_iter().find(|(k, _)| k.eq_ignore_ascii_case("shortcuts"))? else { return None };
    Some(list.into_iter().filter_map(|(_, v)| if let Vdf::Map(m) = v { Some(m) } else { None }).collect())
}

/// A shortcut's app id.
pub fn id_in(m: &[(String, Vdf)]) -> Option<u32> {
    m.iter().find_map(|(k, v)| match (k.to_ascii_lowercase().as_str(), v) {
        ("appid", Vdf::Int(id)) => Some(*id),
        _ => None,
    })
}

/// The first shortcut in Steam's file that `pick` accepts.
fn shortcut_where(user: &Path, pick: impl Fn(&[(String, Vdf)]) -> bool) -> Option<Vec<(String, Vdf)>> {
    shortcuts_in(user)?.into_iter().find(|m| pick(m))
}

/// The app id of the first shortcut in Steam's file that `pick` accepts.
fn id_where(user: &Path, pick: impl Fn(&[(String, Vdf)]) -> bool) -> Option<u32> {
    id_in(&shortcut_where(user, pick)?)
}

/// The app id Steam already gave this launcher's shortcut, if it's there: a
/// live add shouldn't be asked for twice.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn existing_id(launcher: &Launcher) -> Option<u32> {
    existing(launcher).map(|(id, _)| id)
}

/// The app id Steam already gave the shortcut for the launcher file at `desktop`, and whether it starts the game
/// through Quiver: Add to Steam needs to know when the same kind is already there, or the player asked for the
/// other one.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn existing_desktop(desktop: &Path) -> Option<(u32, bool)> {
    let (user, _) = account().ok()?;
    let path = desktop.to_string_lossy().into_owned();
    let m = shortcut_where(&user, |m| {
        m.iter().any(|(k, v)| k.eq_ignore_ascii_case("ShortcutPath") && matches!(v, Vdf::Str(p) if *p == path))
    })?;
    Some((id_in(&m)?, through_quiver(&m)))
}

/// The app id Steam already gave this launcher's shortcut, and whether it starts the game through Quiver.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn existing(launcher: &Launcher) -> Option<(u32, bool)> {
    existing_desktop(launcher.desktop())
}

/// The app id of the shortcut this launcher made for `name`, and whether it starts the game through Quiver: on
/// Windows there's no launcher file to look for, so its Quiver tag and name find it.
#[cfg_attr(target_os = "linux", allow(dead_code))]
pub fn existing_named(name: &str) -> Option<(u32, bool)> {
    let (user, _) = account().ok()?;
    let m = shortcut_where(&user, |m| {
        let get = |key: &str| m.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v);
        let tagged = matches!(get("tags"), Some(Vdf::Map(t)) if t.iter().any(|(_, v)| *v == Vdf::Str(TAG.into())));
        tagged && matches!(get("appname"), Some(Vdf::Str(n)) if n == name)
    })?;
    Some((id_in(&m)?, through_quiver(&m)))
}

/// The app id Steam gave a shortcut it added itself, found by the name and
/// program it stored. Steam assigns the id when it adds a shortcut, and it
/// need not be the CRC of the program and name, so it's read back rather than
/// guessed: the artwork must be named for the id Steam chose.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn id_of(name: &str, exe: &str) -> Option<u32> {
    let (user, _) = account().ok()?;
    id_where(&user, |m| {
        let get = |key: &str| m.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v);
        matches!(get("appname"), Some(Vdf::Str(n)) if n == name) && matches!(get("exe"), Some(Vdf::Str(e)) if e == exe)
    })
}

/// Adds a shortcut to the running Steam at once, through its URL handler. The
/// path is the `.desktop`: Steam reads its Name and Exec itself, and its own
/// write is what lasts. Steam's handler needs its sentinel file first.
#[cfg(target_os = "linux")]
pub fn add_now(desktop: &Path) -> Result<(), String> {
    let mut touch = std::process::Command::new("touch");
    touch.arg("/tmp/addnonsteamgamefile");
    let touched = crate::sandbox::host(touch).status().map_err(|e| e.to_string())?;
    if !touched.success() {
        return Err("Steam's add file couldn't be made.".into());
    }
    let url = format!("steam://addnonsteamgame/{}", percent_encode(&desktop.to_string_lossy()));
    let command = match crate::sandbox::which("steam") {
        Some(steam) => {
            let mut command = std::process::Command::new(steam);
            command.arg(url);
            command
        }
        None => {
            let mut command = std::process::Command::new("flatpak");
            command.args(["run", "com.valvesoftware.Steam"]).arg(url);
            command
        }
    };
    crate::sandbox::host(command).status().map_err(|e| e.to_string())?.success().then_some(()).ok_or_else(|| "Steam didn't take the shortcut.".into())
}

/// Percent-encodes a path for a `steam://` URL: everything but `A-Za-z0-9-._~`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn percent_encode(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// Sets Proton for a shortcut in Steam's text config, unless it already has a choice.
fn use_proton(config: &Path, id: u32) -> Result<(), String> {
    let text = std::fs::read_to_string(config).map_err(|e| e.to_string())?;
    let Some(start) = text.find("\"CompatToolMapping\"") else { return Ok(()) };
    let Some(brace) = text[start..].find('{').map(|b| start + b + 1) else { return Ok(()) };
    if text[brace..].contains(&format!("\"{id}\"")) {
        return Ok(());
    }
    let entry = format!(
        "\n\t\t\t\t\t\"{id}\"\n\t\t\t\t\t{{\n\t\t\t\t\t\t\"name\"\t\t\"proton_experimental\"\n\t\t\t\t\t\t\"config\"\t\t\"\"\n\t\t\t\t\t\t\"priority\"\t\t\"250\"\n\t\t\t\t\t}}"
    );
    let updated = format!("{}{entry}{}", &text[..brace], &text[brace..]);
    let temp = config.with_extension("vdf.quiver.tmp");
    std::fs::write(&temp, updated).and_then(|_| std::fs::rename(&temp, config)).map_err(|e| e.to_string())
}

/// Takes away the compat tool Steam's text config has for a shortcut, if it has one.
fn drop_proton(config: &Path, id: u32) -> Result<(), String> {
    let text = std::fs::read_to_string(config).map_err(|e| e.to_string())?;
    let Some(updated) = without_tool(&text, id) else { return Ok(()) };
    let temp = config.with_extension("vdf.quiver.tmp");
    std::fs::write(&temp, updated).and_then(|_| std::fs::rename(&temp, config)).map_err(|e| e.to_string())
}

/// Past the quoted string whose opening quote is at `at`: Steam's text VDF escapes with a backslash.
fn past_string(b: &[u8], mut at: usize) -> usize {
    at += 1;
    while at < b.len() && b[at] != b'"' {
        at += if b[at] == b'\\' { 2 } else { 1 };
    }
    at + 1
}

/// Past the block whose `{` is at `at`.
fn past_block(b: &[u8], mut at: usize) -> Option<usize> {
    let mut depth = 0;
    while at < b.len() {
        match b[at] {
            b'"' => {
                at = past_string(b, at);
                continue;
            }
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(at + 1);
                }
            }
            _ => {}
        }
        at += 1;
    }
    None
}

/// Steam's text config without the shortcut's entry in CompatToolMapping; none when it has none.
fn without_tool(text: &str, id: u32) -> Option<String> {
    let b = text.as_bytes();
    let name = "\"CompatToolMapping\"";
    let mut at = text.find(name)? + name.len();
    while b.get(at)?.is_ascii_whitespace() {
        at += 1;
    }
    if b[at] != b'{' {
        return None;
    }
    let end = past_block(b, at)?;
    let key = format!("\"{id}\"");
    at += 1;
    while at < end {
        if b[at] != b'"' {
            at += 1;
            continue;
        }
        // A key, and the block or value after it.
        let start = at;
        at = past_string(b, at);
        let mut next = at;
        while next < end && b[next].is_ascii_whitespace() {
            next += 1;
        }
        if next >= end || b[next] != b'{' {
            // A value: past it too.
            at = if next < end && b[next] == b'"' { past_string(b, next) } else { next };
            continue;
        }
        let close = past_block(b, next)?;
        if text.get(start..at) == Some(key.as_str()) {
            // From the end of the line before, so no empty line is left.
            let line = text[..start].rfind('\n').filter(|&n| text[n..start].trim().is_empty()).unwrap_or(start);
            return Some(format!("{}{}", &text[..line], &text[close..]));
        }
        at = close;
    }
    None
}

/// The shortcuts in a file Add to Steam queued: one, or a batch's several.
pub fn queued(bytes: &[u8]) -> Option<Vec<Shortcut>> {
    serde_json::from_slice::<Vec<Shortcut>>(bytes).ok().or_else(|| serde_json::from_slice::<Shortcut>(bytes).ok().map(|s| vec![s]))
}

/// The files Add to Steam left in the data folder for when Steam closes (`steam-<folder>.json`,
/// `steam-selected-<time>.json`), oldest first, so a later change to the same shortcut wins.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn queued_files(data: &Path) -> Vec<PathBuf> {
    let mut found: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(data)
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| {
                    let name = e.file_name().to_string_lossy().into_owned();
                    name.starts_with("steam-") && name.ends_with(".json") && name != "steam-upgrade.json"
                })
                .map(|e| (e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), e.path()))
                .collect()
        })
        .unwrap_or_default();
    found.sort();
    found.into_iter().map(|(_, path)| path).collect()
}

/// Whether this Quiver is already waiting for Steam to close (wait_in_background).
#[cfg(windows)]
static WAITING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Waits, on a thread of this Quiver's, for Steam to close, then writes every shortcut queued in the data folder `data`.
/// One wait at a time takes them all, however many games or batches were queued.
#[cfg(windows)]
pub fn wait_in_background(data: PathBuf) {
    use std::sync::atomic::Ordering::SeqCst;
    if WAITING.swap(true, SeqCst) {
        return;
    }
    std::thread::spawn(move || loop {
        apply_queued(&data, || std::thread::sleep(Duration::from_secs(1)));
        WAITING.store(false, SeqCst);
        // One queued just as this wait ended: wait for it too, unless another wait has started.
        if queued_files(&data).is_empty() || WAITING.swap(true, SeqCst) {
            return;
        }
    });
}

/// Waits until nothing is queued in `data`: once Steam has stayed closed a few seconds, everything queued so far goes
/// in one write. Steam saves its own copy of shortcuts.vdf as it exits, and may start again at once (a Steam Deck
/// switching to Game Mode), so it has to stay closed for a while first. `tick` waits a second between looks.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn apply_queued(data: &Path, tick: impl Fn()) {
    let mut closed = 0;
    loop {
        let files = queued_files(data);
        if files.is_empty() {
            return;
        }
        closed = if running() { 0 } else { closed + 1 };
        if closed >= 5 {
            let mut all = Vec::new();
            let mut read = Vec::new();
            for file in files {
                let Ok(bytes) = std::fs::read(&file) else {
                    read.push(file);
                    continue;
                };
                all.extend(queued(&bytes).unwrap_or_default());
                read.push(file);
            }
            // Written, or not writable with Steam closed (its file can't be read, say): either way not tried again.
            // Steam started again meanwhile: they wait for it to close.
            if all.is_empty() || apply_all(&all).is_ok() || !running() {
                for file in read {
                    let _ = std::fs::remove_file(file);
                }
            }
        }
        tick();
    }
}

/// `--add-to-steam <file>`: waits for Steam to close, then writes the shortcut, or the shortcuts queued by Add to Steam.
pub fn wait_and_apply(file: &Path) {
    let Ok(bytes) = std::fs::read(file) else { return };
    let Some(all) = queued(&bytes) else {
        let _ = std::fs::remove_file(file);
        return;
    };
    // A day at most; the player may leave Steam open for a while. Steam saves
    // its own copy of shortcuts.vdf as it exits, and may start again at once (a
    // Steam Deck switching to Game Mode), so it has to stay closed for a few
    // seconds first.
    let mut closed = 0;
    for _ in 0..86_400 {
        closed = if running() { 0 } else { closed + 1 };
        if closed >= 5 && (apply_all(&all).is_ok() || !running()) {
            break;
        }
        std::thread::sleep(Duration::from_secs(1));
    }
    let _ = std::fs::remove_file(file);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_options_go_in_steams_launch_options() {
        let target = |steam_proton, options: &str| crate::shortcut::Target {
            exe: "/games/G/game.exe".into(),
            program: "/protons/GE/proton".into(),
            args: vec!["run".into(), "/games/G/game.exe".into()],
            env: vec![("STEAM_COMPAT_DATA_PATH".into(), "/data/proton/G".into())],
            dir: "/games/G".into(),
            extract_appimage: false,
            steam_proton,
            options: crate::launch::parse(options).unwrap(),
        };
        let s = Shortcut::new("G", &target(false, "DXVK_HUD=\"fps,gpu load\" gamemoderun %command% -w"), None);
        assert_eq!(s.exe, "\"/protons/GE/proton\"");
        assert_eq!(s.launch_options, "STEAM_COMPAT_DATA_PATH=/data/proton/G DXVK_HUD=\"fps,gpu load\" gamemoderun %command% \"run\" \"/games/G/game.exe\" -w");
        if cfg!(target_os = "linux") {
            // Steam's own Proton runs it: the game itself, with only the player's options.
            let s = Shortcut::new("G", &target(true, "-w"), None);
            assert_eq!((s.exe.as_str(), s.launch_options.as_str(), s.proton), ("\"/games/G/game.exe\"", "-w", true));
        }
    }

    #[test]
    fn one_copy_writes_steams_files_at_a_time() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("shortcuts.vdf");
        let held = Lock::take(&file).unwrap();
        assert!(file.with_file_name("shortcuts.vdf.quiver.lock").exists());
        // Another copy waits, and gives up rather than writing over the first.
        assert!(Lock::take_for(&file, Duration::from_millis(20)).is_err());
        drop(held);
        // Let go, the next copy takes it, and lets go of it again.
        let next = Lock::take_for(&file, Duration::from_millis(20)).unwrap();
        drop(next);
        assert!(!file.with_file_name("shortcuts.vdf.quiver.lock").exists());
    }

    #[test]
    fn a_lock_left_by_a_copy_that_ended_is_taken_over() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("shortcuts.vdf");
        let lock = file.with_file_name("shortcuts.vdf.quiver.lock");
        std::fs::write(&lock, b"").unwrap();
        let old = std::time::SystemTime::now() - LOCK_STALE - Duration::from_secs(1);
        std::fs::File::options().write(true).open(&lock).unwrap().set_modified(old).unwrap();
        let taken = Lock::take_for(&file, Duration::from_millis(20)).unwrap();
        drop(taken);
    }

    fn shortcut(name: &str) -> Shortcut {
        Shortcut {
            name: name.into(),
            exe: "\"/games/a/run\"".into(),
            start_dir: "\"/games/a\"".into(),
            launch_options: String::new(),
            shortcut_path: String::new(),
            icon: String::new(),
            proton: false,
            art: vec![],
            appid: None,
            drop_proton: false,
        }
    }

    fn target() -> crate::shortcut::Target {
        crate::shortcut::Target {
            exe: "/games/G/game.exe".into(),
            program: "/protons/GE/proton".into(),
            args: vec!["run".into(), "/games/G/game.exe".into()],
            env: vec![("STEAM_COMPAT_DATA_PATH".into(), "/data/proton/G".into())],
            dir: "/games/G".into(),
            extract_appimage: false,
            steam_proton: false,
            options: crate::launch::parse("DXVK_HUD=1 %command% -w").unwrap(),
        }
    }

    #[test]
    fn a_linux_shortcut_runs_a_script_the_desktop_names() {
        let text = script_text(&target(), "G");
        assert!(text.starts_with("#!/bin/sh\n"), "{text}");
        assert!(text.contains("\ncd /games/G || exit 1\n"), "{text}");
        assert!(text.contains("\nexec env STEAM_COMPAT_DATA_PATH=/data/proton/G DXVK_HUD=1 /protons/GE/proton run /games/G/game.exe -w\n"), "{text}");
        assert_eq!(shell_word("My Game's"), "'My Game'\\''s'");

        let dir = tempfile::tempdir().unwrap();
        let launcher = Launcher::write(dir.path(), "G", "G", &target(), None).unwrap();
        assert_eq!(launcher.app_id("G"), app_id(&launcher.exe(), "G"));
        // The plain script path is covered too, whichever way Steam stored it.
        let ids = launcher.app_ids("G");
        assert!(ids.contains(&launcher.app_id("G")));
        assert!(ids.contains(&app_id(launcher.exe().trim_matches('"'), "G")));
        let desktop = std::fs::read_to_string(launcher.desktop()).unwrap();
        assert!(desktop.contains("Name=G\n"), "{desktop}");
        assert!(desktop.contains("Exec=\"") && desktop.contains("G.sh"), "{desktop}");
        assert!(desktop.contains("Path=/games/G\n"), "{desktop}");
    }

    #[test]
    fn a_native_shortcut_names_the_game_in_the_desktop() {
        let target = crate::shortcut::Target {
            exe: "/games/G/Game".into(),
            program: "/games/G/Game".into(),
            args: vec!["--fullscreen".into()],
            env: vec![],
            dir: "/games/G".into(),
            extract_appimage: false,
            steam_proton: false,
            options: Default::default(),
        };
        let dir = tempfile::tempdir().unwrap();
        let launcher = Launcher::write(dir.path(), "G", "G", &target, None).unwrap();
        // Steam stores the game itself, so it starts it in the game's folder.
        assert_eq!(launcher.exe(), "\"/games/G/Game\"");
        let desktop = std::fs::read_to_string(launcher.desktop()).unwrap();
        assert!(desktop.contains("Exec=\"/games/G/Game\" \"--fullscreen\"\n"), "{desktop}");
        assert!(!desktop.contains(".sh"), "{desktop}");
        // Written directly, the program and the arguments are what Steam would
        // read from the desktop's Exec.
        let s = launcher.shortcut("G", &target, None, vec![]);
        assert_eq!((s.exe.as_str(), s.launch_options.as_str()), ("\"/games/G/Game\"", "\"--fullscreen\""));
    }

    #[test]
    fn a_shortcut_that_bypasses_quiver_names_the_game() {
        let target = crate::shortcut::Target {
            exe: "/games/G/Game".into(),
            program: "/games/G/Game".into(),
            args: vec!["--fullscreen".into()],
            env: vec![],
            dir: "/games/G".into(),
            extract_appimage: false,
            steam_proton: false,
            options: Default::default(),
        };
        let s = Shortcut::new("G", &target, None);
        assert_eq!((s.exe.as_str(), s.launch_options.as_str(), s.proton), ("\"/games/G/Game\"", "\"--fullscreen\"", false));
        // Not one that starts through Quiver (shortcut_play.rs).
        assert!(!through_quiver(&[("exe".into(), Vdf::Str(s.exe))]));
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn a_shortcut_steam_runs_with_proton_names_the_game_not_quiver() {
        let target = crate::shortcut::Target {
            exe: "/games/G/game.exe".into(),
            program: "/protons/GE/proton".into(),
            args: vec!["run".into(), "/games/G/game.exe".into()],
            env: vec![("STEAM_COMPAT_DATA_PATH".into(), "/data/proton/G".into())],
            dir: "/games/G".into(),
            extract_appimage: false,
            steam_proton: true,
            options: Default::default(),
        };
        let dir = tempfile::tempdir().unwrap();
        let launcher = Launcher::write_proton(dir.path(), "G", "G", &target, None).unwrap();
        let desktop = std::fs::read_to_string(launcher.desktop()).unwrap();
        assert!(desktop.contains("Exec=\"/games/G/game.exe\""), "{desktop}");
        let s = Shortcut::new("G", &target, None);
        assert_eq!(s.exe, "\"/games/G/game.exe\"");
        assert!(s.proton, "Steam applies its own compat tool");
        assert!(!s.drop_proton, "the game needs that Proton");
        // A native or through-Quiver shortcut of the same app must not keep one.
        let native = crate::shortcut::Target { steam_proton: false, ..target };
        assert!(launcher.shortcut("G", &native, None, vec![]).drop_proton);
    }

    #[test]
    fn a_path_is_percent_encoded_for_the_steam_url() {
        assert_eq!(percent_encode("/home/deck/Games/My Game/run.sh"), "%2Fhome%2Fdeck%2FGames%2FMy%20Game%2Frun.sh");
        assert_eq!(percent_encode("/home/deck/a+b~c.d-e_f"), "%2Fhome%2Fdeck%2Fa%2Bb~c.d-e_f");
        assert_eq!(percent_encode("/home/deck/café"), "%2Fhome%2Fdeck%2Fcaf%C3%A9");
    }

    #[test]
    fn a_shortcut_records_the_desktop_it_came_from() {
        let mut s = shortcut("Game");
        s.shortcut_path = "/data/steam/Game.desktop".into();
        let (bytes, _) = upsert(None, &s).unwrap();
        let root = parse(&bytes).unwrap();
        let Vdf::Map(list) = &root[0].1 else { panic!() };
        assert!(matches!(&list[0].1, Vdf::Map(m) if m.contains(&("ShortcutPath".into(), Vdf::Str("/data/steam/Game.desktop".into())))));
        // An update keeps it too.
        let (bytes, _) = upsert(Some(&bytes), &s).unwrap();
        let root = parse(&bytes).unwrap();
        let Vdf::Map(list) = &root[0].1 else { panic!() };
        assert!(matches!(&list[0].1, Vdf::Map(m) if m.contains(&("ShortcutPath".into(), Vdf::Str("/data/steam/Game.desktop".into())))));
    }

    #[test]
    fn adds_then_updates_a_shortcut_in_place() {
        let other = write(&[("shortcuts".into(), Vdf::Map(vec![("0".into(), Vdf::Map(vec![("appname".into(), Vdf::Str("Other".into())), ("LastPlayTime".into(), Vdf::Int(5))]))]))]);
        let (once, id) = upsert(Some(&other), &shortcut("Game")).unwrap();
        assert_eq!(id, app_id("\"/games/a/run\"", "Game"));
        assert!(id & 0x8000_0000 != 0);
        let mut moved = shortcut("Game");
        moved.exe = "\"/elsewhere/run\"".into();
        let (twice, same) = upsert(Some(&once), &moved).unwrap();
        assert_eq!(same, id, "found by its tag, it keeps its id");
        let root = parse(&twice).unwrap();
        let Vdf::Map(list) = &root[0].1 else { panic!() };
        assert_eq!(list.len(), 2);
        assert_eq!(list[1].0, "1");
        assert!(matches!(&list[1].1, Vdf::Map(m) if m.contains(&("exe".into(), Vdf::Str("\"/elsewhere/run\"".into())))));
        assert_eq!(parse(&write(&root)).unwrap(), root, "round trip");
    }

    fn others(n: usize) -> Vec<u8> {
        let list = (0..n).map(|i| (i.to_string(), Vdf::Map(vec![("appname".into(), Vdf::Str(format!("Other {i}")))]))).collect();
        write(&[("shortcuts".into(), Vdf::Map(list))])
    }

    fn backups(dir: &Path) -> Vec<PathBuf> {
        let mut found: Vec<PathBuf> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.path()).filter(|p| p.to_string_lossy().contains(".quiver-backup-")).collect();
        found.sort();
        found
    }

    #[test]
    fn a_shortcuts_file_that_cant_be_read_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        // A folder where the file should be: there, but not readable as a file.
        let file = dir.path().join("shortcuts.vdf");
        std::fs::create_dir(&file).unwrap();
        assert!(write_shortcuts(&file, &shortcut("Game")).is_err());
        assert!(file.is_dir(), "not replaced");
        assert!(!dir.path().join("shortcuts.vdf.quiver.tmp").exists());
    }

    #[test]
    fn a_shortcuts_file_that_cant_be_parsed_is_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("shortcuts.vdf");
        let mut torn = others(3);
        torn.truncate(torn.len() / 2);
        std::fs::write(&file, &torn).unwrap();
        assert!(write_shortcuts(&file, &shortcut("Game")).is_err());
        assert_eq!(std::fs::read(&file).unwrap(), torn);
        assert!(backups(dir.path()).is_empty());
    }

    #[test]
    fn a_missing_shortcuts_file_is_started() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("shortcuts.vdf");
        write_shortcuts(&file, &shortcut("Game")).unwrap();
        assert_eq!(count(&std::fs::read(&file).unwrap()).unwrap(), 1);
        assert!(backups(dir.path()).is_empty(), "nothing to back up");
    }

    #[test]
    fn the_other_shortcuts_stay_and_the_old_file_is_backed_up() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("shortcuts.vdf");
        let before = others(60);
        std::fs::write(&file, &before).unwrap();
        write_shortcuts(&file, &shortcut("Game")).unwrap();
        assert_eq!(count(&std::fs::read(&file).unwrap()).unwrap(), 61);
        let saved = backups(dir.path());
        assert_eq!(saved.len(), 1);
        assert_eq!(std::fs::read(&saved[0]).unwrap(), before);
    }

    #[test]
    fn a_shortcut_steam_added_from_the_desktop_is_updated_not_added_again() {
        // Steam's own add doesn't tag it, and it names the game Quiver used to.
        let live = vec![
            ("appid".into(), Vdf::Int(77)),
            ("appname".into(), Vdf::Str("Game".into())),
            ("exe".into(), Vdf::Str("\"/games/a/old\"".into())),
            ("ShortcutPath".into(), Vdf::Str("/data/steam/Game.desktop".into())),
        ];
        let file = write(&[("shortcuts".into(), Vdf::Map(vec![("0".into(), Vdf::Map(live))]))]);
        let mut s = shortcut("Game");
        s.shortcut_path = "/data/steam/Game.desktop".into();
        let (bytes, id) = upsert(Some(&file), &s).unwrap();
        assert_eq!(id, 77);
        assert_eq!(count(&bytes).unwrap(), 1);
    }

    #[test]
    fn a_file_left_as_it_was_isnt_written_or_backed_up() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("shortcuts.vdf");
        write_shortcuts(&file, &shortcut("Game")).unwrap();
        let mut gone = shortcut("Gone");
        gone.appid = Some(1);
        assert_eq!(write_all(&file, &[gone]).unwrap(), [None]);
        write_shortcuts(&file, &shortcut("Game")).unwrap();
        assert!(backups(dir.path()).is_empty());
    }

    #[test]
    fn a_shortcuts_proton_is_taken_away_and_nothing_else() {
        let config = "\"InstallConfigStore\"\n{\n\t\"Software\"\n\t{\n\t\t\"CompatToolMapping\"\n\t\t{\n\t\t\t\"0\"\n\t\t\t{\n\t\t\t\t\"name\"\t\t\"\"\n\t\t\t}\n\t\t\t\"2914560721\"\n\t\t\t{\n\t\t\t\t\"name\"\t\t\"proton_experimental\"\n\t\t\t\t\"config\"\t\t\"a{b\\\"}\"\n\t\t\t\t\"priority\"\t\t\"250\"\n\t\t\t}\n\t\t\t\"12\"\n\t\t\t{\n\t\t\t\t\"name\"\t\t\"GE\"\n\t\t\t}\n\t\t}\n\t\t\"2914560721\"\t\t\"elsewhere\"\n\t}\n}\n";
        let without = without_tool(config, 2914560721).unwrap();
        assert!(!without.contains("proton_experimental"), "{without}");
        assert!(without.contains("\t\t\t\"0\"\n") && without.contains("\t\t\t\"12\"\n\t\t\t{\n\t\t\t\t\"name\"\t\t\"GE\""), "{without}");
        assert!(without.contains("\"2914560721\"\t\t\"elsewhere\""), "outside the mapping, left: {without}");
        assert!(!without.contains("\n\n"), "{without}");
        assert_eq!(without_tool(&without, 2914560721), None);
        assert_eq!(without_tool(config, 5), None);
        // Its own add: taken away again as it was put.
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("config.vdf");
        std::fs::write(&file, &without).unwrap();
        use_proton(&file, 99).unwrap();
        drop_proton(&file, 99).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), without);
    }

    #[test]
    fn a_waiting_copy_reads_one_shortcut_or_several() {
        let one = serde_json::to_vec(&shortcut("A")).unwrap();
        let several = serde_json::to_vec(&[shortcut("A"), shortcut("B")]).unwrap();
        assert!(serde_json::from_slice::<Vec<Shortcut>>(&one).is_err());
        assert!(serde_json::from_slice::<Shortcut>(&one).is_ok_and(|s| s.appid.is_none() && !s.drop_proton));
        assert_eq!(serde_json::from_slice::<Vec<Shortcut>>(&several).unwrap().len(), 2);
    }

    #[test]
    fn what_add_to_steam_queued_is_found_oldest_first() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str, secs: u64| {
            let path = dir.path().join(name);
            std::fs::write(&path, b"[]").unwrap();
            let when = std::time::SystemTime::now() - Duration::from_secs(secs);
            std::fs::File::options().write(true).open(&path).unwrap().set_modified(when).unwrap();
        };
        at("steam-selected-2.json", 10);
        at("steam-game.json", 20);
        at("steam-upgrade.json", 30);
        at("steam-art.png", 40);
        at("settings.json", 50);
        let names: Vec<String> = queued_files(dir.path()).iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["steam-game.json", "steam-selected-2.json"]);
        assert_eq!(queued(&serde_json::to_vec(&shortcut("A")).unwrap()).map(|all| all.len()), Some(1));
        assert_eq!(queued(&serde_json::to_vec(&[shortcut("A"), shortcut("B")]).unwrap()).map(|all| all.len()), Some(2));
        assert!(queued(b"not json").is_none());
    }

    #[test]
    fn only_the_newest_backups_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("shortcuts.vdf");
        std::fs::write(&file, others(1)).unwrap();
        for n in 0..BACKUPS + 3 {
            // Stamps are in milliseconds: keep each backup's name its own.
            std::thread::sleep(Duration::from_millis(2));
            write_shortcuts(&file, &shortcut(&format!("Game {n}"))).unwrap();
        }
        let saved = backups(dir.path());
        assert_eq!(saved.len(), BACKUPS);
        // The newest backup is the file as it was before the last write.
        assert_eq!(count(&std::fs::read(saved.last().unwrap()).unwrap()).unwrap(), BACKUPS + 3);
    }
}
