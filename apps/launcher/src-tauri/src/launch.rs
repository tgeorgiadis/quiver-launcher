//! How the player wants an app started, when the launcher's own choice isn't
//! right: which of its programs, run directly, through Wine or through a
//! Proton they have, and launch options written the way Steam takes them.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LaunchOptions {
    /// The program to start: inside the app's folder (relative), or anywhere else (a full path), such as a game the
    /// app's own installer put on another drive (`chosen_program`).
    #[serde(default)]
    pub executable: Option<String>,
    #[serde(default)]
    pub runner: Option<Runner>,
    /// What Settings runs every Windows program with on Linux, where the app has no runner of its own.
    #[serde(default)]
    pub windows_runner: Option<Runner>,
    /// The Wine prefix (for a Proton, its compatdata folder) the player wants this app run in, in place of the one
    /// Quiver keeps: inside the app's folder (relative), as 3.x kept each app's, or anywhere else (a full path).
    #[serde(default)]
    pub prefix: Option<String>,
    /// Steam-style: `NAME=value` words first set the environment, `%command%`
    /// marks where the game goes, and without it everything is arguments.
    #[serde(default)]
    pub command: Option<String>,
    /// The player's own copies of the game that it's given on the command line or in its environment, as the
    /// catalog says (own_copy.rs): before the player's own launch options.
    #[serde(default)]
    pub copies: Vec<LaunchCopy>,
    /// The port's own setup file as the catalog has it (port_setup.rs), for an app whose folder doesn't hold one.
    #[serde(default)]
    pub setup_file: Option<String>,
    /// Only the program, as for the port's own setup step (port_prepare.rs): none of what its setup file starts the
    /// game with.
    #[serde(skip)]
    pub plain: bool,
}

/// One copy of the game, and how the game is told where it is.
#[derive(Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LaunchCopy {
    /// Its path follows this flag ("--iso"), or joins it when it ends in "=" ("--iso=").
    #[serde(default)]
    pub flag: Option<String>,
    /// Or its path is an argument of its own, with no flag, before the flags ("game /roms/game.z64"). A flag wins.
    #[serde(default)]
    pub positional: bool,
    /// Or this environment variable holds it.
    #[serde(default)]
    pub env: Option<String>,
    /// Or (as well) the port's own setup file names it `{input:<this>}`, for its setup step and settings file.
    #[serde(default)]
    pub port_input: Option<String>,
    pub path: String,
}

/// The copies the port's own setup file names, by its names for them.
pub fn port_inputs(copies: &[LaunchCopy]) -> std::collections::BTreeMap<String, PathBuf> {
    copies.iter().filter_map(|c| Some((c.port_input.clone()?, PathBuf::from(&c.path)))).filter(|(_, p)| !p.as_os_str().is_empty()).collect()
}

/// Flags and variables the catalog may give a game a copy's path in; never ones the system, Wine or Quiver reads.
fn flag_ok(flag: &str) -> bool {
    let name = flag.trim_end_matches('=').trim_start_matches('-');
    flag.starts_with('-') && flag.len() <= 43 && !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))
}
pub fn env_ok(name: &str) -> bool {
    const RESERVED: [&str; 16] = ["PATH", "HOME", "USER", "SHELL", "TEMP", "TMP", "TMPDIR", "PWD", "LANG", "DISPLAY", "SYSTEMROOT", "WINDIR", "COMSPEC", "APPDATA", "LOCALAPPDATA", "USERPROFILE"];
    const PREFIXES: [&str; 7] = ["XDG_", "LD_", "DYLD_", "WINE", "PROTON_", "STEAM_", "QUIVER_"];
    name.len() >= 2
        && name.len() <= 64
        && name.starts_with(|c: char| c.is_ascii_uppercase())
        && name.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
        && !RESERVED.contains(&name)
        && !PREFIXES.iter().any(|p| name.starts_with(p))
}

/// The arguments and environment that give the game its copies. `windows`: it runs through Wine or Proton, which
/// read a Linux path as `Z:` and backslashes. Copies passed on their own come first, so a game that reads its copy
/// from its first argument finds it there.
pub fn copy_words(copies: &[LaunchCopy], windows: bool) -> (Vec<String>, Vec<(String, String)>) {
    let (mut bare, mut args, mut env) = (Vec::new(), Vec::new(), Vec::new());
    for copy in copies {
        let path = if windows && copy.path.starts_with('/') { format!("Z:{}", copy.path.replace('/', "\\")) } else { copy.path.clone() };
        match copy.flag.as_deref() {
            Some(flag) if flag_ok(flag) && flag.ends_with('=') => args.push(format!("{flag}{path}")),
            Some(flag) if flag_ok(flag) => args.extend([flag.to_string(), path.clone()]),
            // Never a path the game would read as a flag.
            None if copy.positional && !path.is_empty() && !path.starts_with('-') => bare.push(path.clone()),
            _ => {}
        }
        if let Some(name) = copy.env.as_deref().filter(|n| env_ok(n)) {
            env.push((name.to_string(), path));
        }
    }
    bare.extend(args);
    (bare, env)
}

/// The prefix the player chose for an app whose folder is `app`, if any (`LaunchOptions::prefix`).
pub fn chosen_prefix(prefix: Option<&str>, app: Option<&Path>) -> Option<PathBuf> {
    let prefix = Path::new(prefix.map(str::trim).filter(|p| !p.is_empty())?);
    if prefix.is_absolute() {
        return Some(prefix.to_path_buf());
    }
    // Never out of the app's folder by a relative path.
    let inside = prefix.components().all(|c| matches!(c, std::path::Component::Normal(_)));
    app.filter(|_| inside).map(|app| app.join(prefix))
}

/// The folders 3.x kept an app's prefix in, in the app's folder, unless the player named another: Proton's
/// compatdata, and Wine's prefix (its WindowsRunnerService).
pub const V3_PREFIXES: [&str; 2] = [".steam-compat-data", ".wine-prefix"];

/// The prefix 3.x ran an app in, to keep running it in: the one its entry names (`linuxPrefixPath`), else one 3.x
/// made in the app's folder. Relative when it's in the app's folder, so it follows a folder that moves. With it,
/// whether it's Wine's own (a `drive_c` right in it) and not a Proton's, which keeps its prefix in `pfx`.
pub fn v3_prefix(app: &Path, named: Option<&str>) -> Option<(String, bool)> {
    let made = |p: &PathBuf| p.join("drive_c").is_dir() || p.join("pfx").is_dir();
    let named = named.map(str::trim).filter(|p| !p.is_empty()).map(|p| app.join(p)).filter(made);
    let prefix = named.or_else(|| V3_PREFIXES.iter().map(|p| app.join(p)).find(made))?;
    let wine = !prefix.join("pfx").is_dir();
    let kept = prefix.strip_prefix(app).ok().filter(|p| !p.as_os_str().is_empty()).unwrap_or(&prefix);
    Some((kept.to_string_lossy().into_owned(), wine))
}

#[derive(Deserialize, Clone, PartialEq, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Runner {
    /// The program itself, even a Windows one.
    Direct,
    Wine,
    /// A Proton: its folder, or its `proton` script.
    Proton { path: String },
}

/// The player's launch options, read.
#[derive(Default, Clone, Debug, PartialEq)]
pub struct Command {
    pub env: Vec<(String, String)>,
    /// What goes before the game (a wrapper such as gamemoderun), when `%command%` is used.
    pub before: Vec<String>,
    /// Arguments after the game.
    pub after: Vec<String>,
}

pub fn parse(text: &str) -> Result<Command, String> {
    let words = split(text)?;
    let named = |w: &str| {
        w.split_once('=').is_some_and(|(name, _)| {
            !name.is_empty() && !name.starts_with(|c: char| c.is_ascii_digit()) && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        })
    };
    let first = words.iter().position(|w| !named(w)).unwrap_or(words.len());
    let env = words[..first].iter().map(|w| w.split_once('=').map(|(k, v)| (k.to_string(), v.to_string())).unwrap()).collect();
    let rest = &words[first..];
    Ok(match rest.iter().position(|w| w == "%command%") {
        Some(at) => Command { env, before: rest[..at].to_vec(), after: rest[at + 1..].to_vec() },
        None => Command { env, before: vec![], after: rest.to_vec() },
    })
}

/// Splits launch options into words as a shell would: quotes group, backslash escapes.
pub fn split(text: &str) -> Result<Vec<String>, String> {
    let (mut words, mut word, mut started) = (Vec::new(), String::new(), false);
    let mut chars = text.chars();
    let mut quote: Option<char> = None;
    while let Some(c) = chars.next() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some('"'), '\\') => match chars.next() {
                Some(n @ ('"' | '\\' | '$' | '`')) => word.push(n),
                Some(n) => {
                    word.push('\\');
                    word.push(n);
                }
                None => word.push('\\'),
            },
            (Some(_), c) => word.push(c),
            (None, '"' | '\'') => {
                quote = Some(c);
                started = true;
            }
            (None, '\\') => {
                if let Some(n) = chars.next() {
                    word.push(n);
                }
                started = true;
            }
            (None, c) if c.is_whitespace() => {
                if started || !word.is_empty() {
                    words.push(std::mem::take(&mut word));
                }
                started = false;
            }
            (None, c) => word.push(c),
        }
    }
    if quote.is_some() {
        return Err("The launch options have a quote that isn't closed.".into());
    }
    if started || !word.is_empty() {
        words.push(word);
    }
    Ok(words)
}

/// A Proton's script, from its folder or the script itself.
pub fn proton_script(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    let script = if path.is_dir() { path.join("proton") } else { path };
    if script.is_file() {
        Ok(script)
    } else {
        Err(format!("There's no Proton at {} any more. Choose another in Launch options.", script.display()))
    }
}

/// Where Steam keeps itself, for Proton (it wants to know, though games run without Steam open).
pub fn steam_client() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_default();
    [home.join(".steam/steam"), home.join(".local/share/Steam")]
        .into_iter()
        .find(|p| p.is_dir())
        .unwrap_or_else(|| home.join(".steam/steam"))
}

#[derive(Serialize, PartialEq, Debug)]
pub struct Proton {
    pub name: String,
    pub path: String,
}

/// The Protons on this computer: Valve's from Steam libraries, and custom
/// builds (such as GE-Proton) in compatibilitytools.d.
pub fn protons(home: &Path) -> Vec<Proton> {
    let mut steams: Vec<PathBuf> = vec![home.join(".steam/steam"), home.join(".local/share/Steam"), home.join(".var/app/com.valvesoftware.Steam/.local/share/Steam")];
    steams.retain(|p| p.is_dir());
    let mut places: Vec<(PathBuf, bool)> = Vec::new();
    for steam in &steams {
        places.push((steam.join("compatibilitytools.d"), false));
        places.push((steam.join("steamapps/common"), true));
        for library in libraries(steam) {
            places.push((library.join("steamapps/common"), true));
        }
    }
    places.push((PathBuf::from("/usr/share/steam/compatibilitytools.d"), false));
    let mut found: Vec<(PathBuf, Proton)> = Vec::new();
    for (place, valve) in places {
        let Ok(entries) = std::fs::read_dir(&place) else { continue };
        for entry in entries.flatten() {
            let dir = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            if (valve && !name.starts_with("Proton")) || !dir.join("proton").is_file() {
                continue;
            }
            let real = dir.canonicalize().unwrap_or(dir.clone());
            if !found.iter().any(|(r, _)| *r == real) {
                found.push((real, Proton { name, path: dir.to_string_lossy().into_owned() }));
            }
        }
    }
    let mut list: Vec<Proton> = found.into_iter().map(|(_, p)| p).collect();
    list.sort_by(|a, b| b.name.cmp(&a.name));
    list
}

/// The Proton a Windows app runs through when the player chose none and there's no Wine, as on a Steam Deck: Valve's
/// newest numbered Proton, else Experimental, else the newest of the rest (such as GE-Proton), Hotfix last, as it's
/// for particular games.
pub fn automatic_proton(mut list: Vec<Proton>) -> Option<Proton> {
    let numbers = |name: &str| name.split(|c: char| !c.is_ascii_digit()).filter_map(|n| n.parse::<u32>().ok()).collect::<Vec<_>>();
    let rank = |p: &Proton| match p.name.strip_prefix("Proton ") {
        Some(rest) if rest.starts_with(|c: char| c.is_ascii_digit()) => 0,
        _ if p.name.contains("Experimental") => 1,
        _ if p.name.contains("Hotfix") => 3,
        _ => 2,
    };
    list.sort_by(|a, b| rank(a).cmp(&rank(b)).then_with(|| numbers(&b.name).cmp(&numbers(&a.name))));
    list.into_iter().next()
}

/// The other Steam libraries listed in a Steam folder's libraryfolders.vdf.
fn libraries(steam: &Path) -> Vec<PathBuf> {
    let Ok(text) = std::fs::read_to_string(steam.join("steamapps/libraryfolders.vdf")) else { return vec![] };
    text.lines()
        .filter_map(|line| {
            let words = split(line).ok()?;
            (words.len() == 2 && words[0] == "path").then(|| PathBuf::from(&words[1]))
        })
        .collect()
}

/// What Launch options keeps for a program the player chose: its path inside the app's folder (`root`), relative, so it
/// follows the folder when it moves or is renamed; else its full path, wherever it is, such as a game an installer in
/// the app's folder put on another drive to save space. Moving, renaming, updating and uninstalling only ever touch
/// the app's folder, so a program outside it stays where it is. Never a canonical path, which on Windows reads `\\?\`.
pub fn chosen_program(picked: &Path, root: &Path) -> Result<String, String> {
    let inside = picked.canonicalize().ok().zip(root.canonicalize().ok()).and_then(|(p, r)| p.strip_prefix(r).ok().map(Path::to_path_buf));
    match inside {
        Some(relative) if relative.as_os_str().is_empty() => Err("That's a folder. Choose the file that starts the app.".into()),
        Some(relative) => Ok(relative.to_string_lossy().into()),
        None if picked.is_absolute() => Ok(picked.to_string_lossy().into()),
        None => Err("Choose an executable on this computer.".into()),
    }
}

/// The drive a program is on, by name, when that drive isn't connected: a Windows drive ("E:"), or a removable one
/// that macOS or Linux mounts in /Volumes, /media (or /media/`user`) or /run/media/user. None when it's there, or when
/// there's no telling, as with a drive in /mnt, which leaves its empty folder behind.
pub fn missing_drive(path: &Path, user: Option<&str>, exists: impl Fn(&Path) -> bool) -> Option<String> {
    let text = path.to_string_lossy();
    let bytes = text.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let drive = text[..2].to_uppercase();
        return (!exists(Path::new(&format!("{drive}\\")))).then_some(drive);
    }
    let names = |base: &str| text.strip_prefix(base).map(|rest| rest.split('/').filter(|n| !n.is_empty()).map(String::from).collect::<Vec<_>>());
    let gone = |volume: String, name: &str| (!exists(Path::new(&volume))).then(|| name.to_string());
    if let Some(names) = names("/Volumes/") {
        return gone(format!("/Volumes/{}", names.first()?), names.first()?);
    }
    if let Some(names) = names("/run/media/") {
        return gone(format!("/run/media/{}/{}", names.first()?, names.get(1)?), names.get(1)?);
    }
    let names = names("/media/")?;
    let first = names.first()?;
    if !exists(&Path::new("/media").join(first)) {
        return Some(first.clone());
    }
    // Ubuntu's: /media/<user>/<drive>.
    (Some(first.as_str()) == user).then(|| gone(format!("/media/{first}/{}", names.get(1)?), names.get(1)?)).flatten()
}

/// What the player is told when a program they chose by its full path isn't there: the drive it's on isn't
/// connected, or it's gone.
pub fn program_gone(path: &Path) -> String {
    let user = std::env::var("USER").or_else(|_| std::env::var("LOGNAME")).ok();
    match missing_drive(path, user.as_deref(), Path::exists) {
        Some(drive) => drive_gone(path, &drive),
        None => format!("Can't find {}. Choose the executable again in Launch options.", path.display()),
    }
}

/// A program on a drive that isn't connected.
pub fn drive_gone(path: &Path, drive: &str) -> String {
    format!("{} is on drive {drive}, which isn't connected. Connect the drive and try again.", path.display())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Only Linux runs apps in a prefix, and "/…" is a full path only there.
    #[test]
    #[cfg(unix)]
    fn a_chosen_prefix_is_in_the_apps_folder_or_anywhere_by_its_full_path() {
        let app = Path::new("/apps/Game");
        assert_eq!(chosen_prefix(Some(".wine-prefix"), Some(app)), Some(app.join(".wine-prefix")));
        assert_eq!(chosen_prefix(Some(" /prefixes/game "), Some(app)), Some(PathBuf::from("/prefixes/game")));
        assert_eq!(chosen_prefix(Some("/prefixes/game"), None), Some(PathBuf::from("/prefixes/game")));
        // None chosen, or one that isn't anywhere: Quiver's own.
        assert_eq!(chosen_prefix(None, Some(app)), None);
        assert_eq!(chosen_prefix(Some("  "), Some(app)), None);
        assert_eq!(chosen_prefix(Some("../other"), Some(app)), None);
        assert_eq!(chosen_prefix(Some(".wine-prefix"), None), None);
    }

    #[test]
    fn finds_the_prefix_3x_ran_an_app_in() {
        let root = tempfile::tempdir().unwrap();
        let app = root.path().join("Game");
        std::fs::create_dir_all(&app).unwrap();
        assert_eq!(v3_prefix(&app, None), None);
        // Wine's own, made in the app's folder: kept by its place in the folder.
        std::fs::create_dir_all(app.join(".wine-prefix/drive_c")).unwrap();
        assert_eq!(v3_prefix(&app, None), Some((".wine-prefix".into(), true)));
        // A Proton's comes first, as 3.x ran it with a Proton when it could.
        std::fs::create_dir_all(app.join(".steam-compat-data/pfx/drive_c")).unwrap();
        assert_eq!(v3_prefix(&app, None), Some((".steam-compat-data".into(), false)));
        // One the player named, anywhere: by its full path. Not one that was never made.
        let own = root.path().join("prefixes/game");
        assert_eq!(v3_prefix(&app, Some(&own.to_string_lossy())), Some((".steam-compat-data".into(), false)));
        std::fs::create_dir_all(own.join("drive_c")).unwrap();
        assert_eq!(v3_prefix(&app, Some(&own.to_string_lossy())), Some((own.to_string_lossy().into_owned(), true)));
        let inside = app.join("my prefix");
        std::fs::create_dir_all(inside.join("pfx")).unwrap();
        assert_eq!(v3_prefix(&app, Some(&inside.to_string_lossy())), Some(("my prefix".into(), false)));
    }

    #[test]
    fn reads_launch_options_as_steam_does() {
        let s = |v: &[&str]| v.iter().map(|w| w.to_string()).collect::<Vec<_>>();
        assert_eq!(parse("--fullscreen -w 2").unwrap(), Command { after: s(&["--fullscreen", "-w", "2"]), ..Default::default() });
        assert_eq!(
            parse(r#"DXVK_HUD=1 MY_DIR="/a b" gamemoderun %command% --x 'y z'"#).unwrap(),
            Command { env: vec![("DXVK_HUD".into(), "1".into()), ("MY_DIR".into(), "/a b".into())], before: s(&["gamemoderun"]), after: s(&["--x", "y z"]) }
        );
        // A word with = that isn't first, or isn't a name, is an argument.
        assert_eq!(parse("--size=2 A=1").unwrap().after, s(&["--size=2", "A=1"]));
        assert_eq!(parse("").unwrap(), Command::default());
        assert_eq!(split(r#"a\ b "" "c\"d""#).unwrap(), s(&["a b", "", "c\"d"]));
        assert!(parse("\"open").is_err());
    }

    #[test]
    fn gives_the_game_its_copies() {
        let copy = |flag: Option<&str>, env: Option<&str>, path: &str| LaunchCopy { flag: flag.map(String::from), env: env.map(String::from), path: path.into(), ..Default::default() };
        let (args, env) = copy_words(
            &[copy(Some("--iso"), None, "/games/disc.iso"), copy(Some("--root="), None, "/games/x"), copy(None, Some("GAME_DATA"), "/games/data")],
            false,
        );
        assert_eq!(args, ["--iso", "/games/disc.iso", "--root=/games/x"]);
        assert_eq!(env, [("GAME_DATA".to_string(), "/games/data".to_string())]);
        // Through Wine or Proton, a Linux path is Z: and backslashes.
        assert_eq!(copy_words(&[copy(Some("--iso"), None, "/home/deck/disc.iso")], true).0, ["--iso", "Z:\\home\\deck\\disc.iso"]);
        // Never a flag that isn't one, or a variable the system or Quiver reads.
        let (args, env) = copy_words(&[copy(Some("iso"), Some("LD_PRELOAD"), "/x"), copy(Some("--a b"), Some("PATH"), "/x")], false);
        assert!(args.is_empty() && env.is_empty());
    }

    #[test]
    fn gives_the_game_a_copy_on_its_own_first() {
        let bare = |path: &str| LaunchCopy { positional: true, path: path.into(), ..Default::default() };
        let flagged = LaunchCopy { flag: Some("--iso".into()), path: "/games/disc.iso".into(), ..Default::default() };
        // "game.exe C:\roms\wdc.z64": the copy is the first argument, before any flag.
        let (args, env) = copy_words(&[flagged.clone(), bare(r"C:\roms\wdc.z64")], false);
        assert_eq!(args, ["C:\\roms\\wdc.z64", "--iso", "/games/disc.iso"]);
        assert!(env.is_empty());
        // Through Wine or Proton, a Linux path is Z: and backslashes, with spaces kept in the one argument.
        assert_eq!(copy_words(&[bare("/home/deck/My Roms/wdc.z64")], true).0, ["Z:\\home\\deck\\My Roms\\wdc.z64"]);
        // A flag wins, as it does in launchers from before `positional`.
        assert_eq!(copy_words(&[LaunchCopy { positional: true, ..flagged }], false).0, ["--iso", "/games/disc.iso"]);
        // Never a path the game would read as a flag, nor an empty one.
        assert!(copy_words(&[bare("-rom"), bare("")], false).0.is_empty());
        // What Play sends.
        let sent: LaunchCopy = serde_json::from_str(r#"{"positional":true,"path":"/roms/wdc.z64"}"#).unwrap();
        assert_eq!(sent, bare("/roms/wdc.z64"));
    }

    #[test]
    fn finds_protons_in_steam_and_compatibility_tools() {
        let home = tempfile::tempdir().unwrap();
        let steam = home.path().join(".steam/steam");
        let library = home.path().join("Games/SteamLibrary");
        for dir in [steam.join("steamapps/common/Proton 9.0"), steam.join("compatibilitytools.d/GE-Proton9-20"), library.join("steamapps/common/Proton - Experimental")] {
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("proton"), "").unwrap();
        }
        // Not Protons: a game, and a tool folder without the script.
        std::fs::create_dir_all(steam.join("steamapps/common/Celeste")).unwrap();
        std::fs::write(steam.join("steamapps/common/Celeste/proton"), "").unwrap();
        std::fs::create_dir_all(steam.join("compatibilitytools.d/Empty")).unwrap();
        std::fs::write(steam.join("steamapps/libraryfolders.vdf"), format!("\"libraryfolders\"\n{{\n\t\"1\"\n\t{{\n\t\t\"path\"\t\t\"{}\"\n\t}}\n}}\n", library.display())).unwrap();
        let names: Vec<String> = protons(home.path()).into_iter().map(|p| p.name).collect();
        assert_eq!(names, ["Proton 9.0", "Proton - Experimental", "GE-Proton9-20"]);
        assert!(proton_script(&steam.join("steamapps/common/Proton 9.0").to_string_lossy()).is_ok());
        assert!(proton_script(&steam.join("nothing").to_string_lossy()).is_err());
    }

    #[test]
    fn without_wine_a_windows_app_runs_through_valves_newest_proton() {
        let list = |names: &[&str]| names.iter().map(|n| Proton { name: n.to_string(), path: format!("/p/{n}") }).collect::<Vec<_>>();
        let pick = |names: &[&str]| automatic_proton(list(names)).map(|p| p.name);
        // A Steam Deck's.
        assert_eq!(pick(&["Proton - Experimental", "Proton 9.0 (Beta)", "Proton Hotfix", "GE-Proton9-26"]).as_deref(), Some("Proton 9.0 (Beta)"));
        assert_eq!(pick(&["Proton 9.0", "Proton 10.0", "Proton 8.0"]).as_deref(), Some("Proton 10.0"));
        assert_eq!(pick(&["Proton Hotfix", "GE-Proton9-26", "Proton - Experimental"]).as_deref(), Some("Proton - Experimental"));
        assert_eq!(pick(&["Proton Hotfix", "GE-Proton9-26", "GE-Proton10-3"]).as_deref(), Some("GE-Proton10-3"));
        assert_eq!(pick(&["Proton Hotfix"]).as_deref(), Some("Proton Hotfix"));
        assert_eq!(pick(&[]), None);
    }

    #[test]
    fn keeps_a_program_inside_the_apps_folder_relative_and_one_outside_it_whole() {
        let root = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join("bin")).unwrap();
        std::fs::write(root.path().join("bin/game.exe"), "").unwrap();
        std::fs::write(elsewhere.path().join("game.exe"), "").unwrap();
        assert_eq!(chosen_program(&root.path().join("bin/game.exe"), root.path()).unwrap(), Path::new("bin").join("game.exe").to_string_lossy());
        // Installed on another drive by the setup in its folder: the path as it was picked, never a canonical one.
        let outside = elsewhere.path().join("game.exe");
        assert_eq!(chosen_program(&outside, root.path()).unwrap(), outside.to_string_lossy());
        assert!(chosen_program(root.path(), root.path()).is_err());
        assert!(chosen_program(Path::new("game.exe"), root.path()).is_err());
    }

    #[test]
    fn tells_a_drive_that_isnt_connected() {
        let only = |there: &'static [&'static str]| move |p: &Path| there.iter().any(|t| Path::new(t) == p);
        assert_eq!(missing_drive(Path::new(r"E:\Games\Game.exe"), None, only(&[r"C:\"])).as_deref(), Some("E:"));
        assert_eq!(missing_drive(Path::new(r"e:\Games\Game.exe"), None, only(&[r"C:\", r"E:\"])), None);
        assert_eq!(missing_drive(Path::new("/Volumes/Games/Game.app"), None, only(&[])).as_deref(), Some("Games"));
        assert_eq!(missing_drive(Path::new("/Volumes/Games/Game.app"), None, only(&["/Volumes/Games"])), None);
        assert_eq!(missing_drive(Path::new("/run/media/deck/SD/game.sh"), None, only(&["/run/media/deck"])).as_deref(), Some("SD"));
        assert_eq!(missing_drive(Path::new("/media/Games/game.sh"), None, only(&[])).as_deref(), Some("Games"));
        assert_eq!(missing_drive(Path::new("/media/tom/Games/game.sh"), Some("tom"), only(&["/media/tom"])).as_deref(), Some("Games"));
        // A folder on a drive that's there, or one in /mnt, which can't tell: only that it's gone.
        assert_eq!(missing_drive(Path::new("/media/Games/old/game.sh"), Some("tom"), only(&["/media/Games"])), None);
        assert_eq!(missing_drive(Path::new("/mnt/games/game.sh"), None, only(&[])), None);
        assert_eq!(missing_drive(Path::new("/home/tom/game.sh"), None, only(&[])), None);
    }
}
