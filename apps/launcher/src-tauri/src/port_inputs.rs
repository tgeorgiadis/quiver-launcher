//! What a port's setup file asks the player for (`inputs`): each one's kinds of file or folder, which of them go with
//! the copy the player chose (a format's `requires`), and which a Switch .nup package already holds.
use crate::port_setup::Manifest;
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

/// What the player gave, by input.
pub type Given = BTreeMap<String, PathBuf>;

/// One kind of file or folder an input takes.
#[derive(Debug, Clone, Default, PartialEq)]
struct Format {
    folder: bool,
    /// Lowercase, without a dot. None: any file.
    extensions: Vec<String>,
    /// The inputs asked for only while one of this kind is chosen.
    requires: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Input {
    pub id: String,
    label: String,
    help: Option<String>,
    /// A `game` when the file gives none.
    pub role: String,
    pub optional: bool,
    formats: Vec<Format>,
    /// The game reads this one file, so one inside a .nup won't do.
    exact: bool,
    nup_check: bool,
}

/// An input to ask the player for, as the launcher's page asks.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ask {
    pub id: String,
    pub label: String,
    pub help: Option<String>,
    /// Only a folder will do.
    pub folder: bool,
    /// A folder will do as well as a file.
    pub or_folder: bool,
    /// Handed to the port as the player chose it: not unpacked, and only its kind checked.
    pub as_given: bool,
    pub extensions: Vec<String>,
    /// The step names the files it leaves, and they aren't there: the port isn't set up where Quiver starts it,
    /// whatever was set up in its own window.
    pub not_set_up: bool,
}

fn strings(v: Option<&Value>) -> Vec<String> {
    v.and_then(Value::as_array).into_iter().flatten().filter_map(|s| s.as_str().map(str::to_string)).collect()
}

fn text(v: &Value, name: &str) -> Option<String> {
    v.get(name).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

fn extensions(v: &Value) -> Vec<String> {
    let mut out = Vec::new();
    for e in strings(v.get("extensions")) {
        let e = e.trim_start_matches('.').to_lowercase();
        if !out.contains(&e) {
            out.push(e);
        }
    }
    out
}

fn format(v: &Value) -> Format {
    Format { folder: v.get("type").and_then(Value::as_str) == Some("folder"), extensions: extensions(v), requires: strings(v.get("requires")) }
}

fn input(v: &Value) -> Option<Input> {
    let id = text(v, "id")?;
    let mut formats: Vec<Format> = v.get("formats").and_then(Value::as_array).into_iter().flatten().map(format).collect();
    // Older files name Switch keys as kept for every game. They're a file the player chooses for this one.
    let shared = text(v, "shared");
    if matches!(shared.as_deref(), Some("switch.prod-keys" | "switch.title-keys")) {
        formats = vec![Format { extensions: vec!["keys".into()], ..Default::default() }];
    }
    // Something shared is never the game, whatever role the file gives it: keys, or what a launcher gets itself.
    let role = match shared.as_deref() {
        None => text(v, "role").unwrap_or_else(|| "game".into()),
        Some(kind) if kind.ends_with("-keys") || kind.ends_with("-key") => "key".into(),
        Some(_) => "runtime".into(),
    };
    Some(Input {
        label: text(v, "label").unwrap_or_else(|| id.clone()).chars().take(200).collect(),
        help: text(v, "help").map(|h| h.chars().take(400).collect()),
        role,
        optional: v.get("optional").and_then(Value::as_bool) == Some(true),
        formats,
        exact: ["into", "destination", "name", "sha256"].iter().any(|f| v.get(f).is_some_and(|x| !x.is_null())),
        nup_check: text(v.get("check").unwrap_or(&Value::Null), "nup_build_id").is_some(),
        id,
    })
}

/// The copy as older files write it: `game` at the top, with the game's update inside it.
fn old_game(v: &Value, id: &str, role: &str) -> Option<Input> {
    let mut named = v.clone();
    named["id"] = id.into();
    named["role"] = role.into();
    let mut found = input(&named)?;
    let file = Format { extensions: extensions(v), ..Default::default() };
    let folder = Format { folder: true, ..Default::default() };
    found.formats = match v.get("kind").and_then(Value::as_str) {
        Some("folder") => vec![folder],
        Some(kind) if kind.contains("folder") => vec![file, folder],
        _ => vec![file],
    };
    Some(found)
}

/// Every input the file lists.
pub fn list(m: &Manifest) -> Vec<Input> {
    let mut all: Vec<Input> = m.inputs.as_array().into_iter().flatten().filter_map(input).collect();
    if m.game.is_object() {
        let update = m.game.get("update").filter(|u| u.is_object()).and_then(|u| old_game(u, "update", "update"));
        for old in old_game(&m.game, "game", "game").into_iter().chain(update) {
            if !all.iter().any(|i| i.id == old.id) {
                all.push(old);
            }
        }
    }
    all
}

impl Input {
    /// Whether the player chooses it: not one a launcher gets itself (`runtime`), nor one of a kind unknown here.
    pub fn asked(&self) -> bool {
        matches!(self.role.as_str(), "game" | "disc" | "update" | "dlc" | "key" | "other")
    }

    pub fn ask(&self) -> Ask {
        let folders = self.formats.iter().any(|f| f.folder);
        let files = self.formats.iter().any(|f| !f.folder) || self.formats.is_empty();
        let any = self.formats.iter().any(|f| !f.folder && f.extensions.is_empty());
        let mut extensions: Vec<String> = Vec::new();
        for e in self.formats.iter().filter(|f| !f.folder && !any).flat_map(|f| &f.extensions) {
            if !extensions.contains(e) {
                extensions.push(e.clone());
            }
        }
        Ask { id: self.id.clone(), label: self.label.clone(), help: self.help.clone(), folder: !files, or_folder: files && folders, as_given: self.role == "other", extensions, not_set_up: false }
    }

    fn takes_nup(&self) -> bool {
        self.nup_check || self.formats.iter().any(|f| !f.folder && f.extensions.iter().any(|e| e == "nup"))
    }

    /// Whether a .nup can hold it, so it needn't be chosen.
    fn in_nup(&self) -> bool {
        !self.exact && matches!(self.role.as_str(), "update" | "dlc")
    }
}

fn is_of(format: &Format, path: &Path) -> bool {
    if path.is_dir() || format.folder {
        return format.folder && path.is_dir();
    }
    format.extensions.is_empty() || path.extension().is_some_and(|e| format.extensions.contains(&e.to_string_lossy().to_lowercase()))
}

/// Whether input `id` goes with what was chosen: one that formats name in `requires` only while a file of such a
/// format is chosen, in an input that goes with the rest itself.
fn goes(all: &[Input], id: &str, given: &Given, depth: usize) -> bool {
    let mut named = false;
    for i in all {
        for f in i.formats.iter().filter(|f| f.requires.iter().any(|r| r == id)) {
            named = true;
            // Ones that need each other never come to an end.
            if depth < 32 && given.get(&i.id).is_some_and(|p| is_of(f, p)) && goes(all, &i.id, given, depth + 1) {
                return true;
            }
        }
    }
    !named
}

/// What was chosen, without what doesn't go with it: keys chosen for an .xci aren't passed with a .nup.
pub fn passed(m: &Manifest, given: Given) -> Given {
    let all = list(m);
    given.iter().filter(|(id, _)| goes(&all, id, &given, 0)).map(|(id, p)| (id.clone(), p.clone())).collect()
}

/// The inputs in `used` the player must still choose. An update or DLC waits for a game that may be a .nup, and isn't
/// asked for when that .nup holds it.
pub fn missing(m: &Manifest, used: &[String], given: &Given) -> Vec<Ask> {
    let all = list(m);
    let game = all.iter().find(|i| i.id == "game").or_else(|| all.iter().find(|i| i.role == "game")).filter(|i| i.takes_nup());
    let waits = game.is_some_and(|g| used.contains(&g.id) && !given.contains_key(&g.id));
    let held = game.and_then(|g| given.get(&g.id)).and_then(|p| holds(p));
    let dlc = all.iter().filter(|i| i.role == "dlc").count();
    let included = |i: &Input| i.in_nup() && (waits || held.as_ref().is_some_and(|h| if i.role == "dlc" { h.dlc >= dlc } else { h.update }));
    all.iter()
        .filter(|i| i.asked() && !i.optional && used.contains(&i.id) && !given.contains_key(&i.id) && goes(&all, &i.id, given, 0) && !included(i))
        .map(Input::ask)
        .collect()
}

/// What a Switch .nup holds beside the base game.
#[derive(Debug, PartialEq)]
struct Held {
    update: bool,
    dlc: usize,
}

/// Read from the package's list of titles alone. The base game is the program (an id ending in 000) of the lowest
/// version; an update is the same id at a higher version, or the id with 0x800; DLC are the ids from 0x1000 above it.
fn holds(path: &Path) -> Option<Held> {
    const TITLES: usize = 0xb0;
    const TITLE: usize = 0x40;
    let mut file = std::fs::File::open(path).ok()?;
    let mut head = [0u8; TITLES];
    file.read_exact(&mut head).ok()?;
    let count = u32::from_le_bytes(head[0x84..0x88].try_into().ok()?) as usize;
    if &head[..4] != b"NUP\x01" || &head[0x80..0x84] != b"TOC\x01" || count == 0 || count > 64 {
        return None;
    }
    file.seek(SeekFrom::Start(TITLES as u64)).ok()?;
    let mut table = vec![0u8; count * TITLE];
    file.read_exact(&mut table).ok()?;
    let titles: Vec<(u64, u32)> =
        table.chunks_exact(TITLE).filter_map(|t| Some((u64::from_le_bytes(t[..8].try_into().ok()?), u32::from_le_bytes(t[20..24].try_into().ok()?)))).collect();
    let (base, version) = titles.iter().filter(|(id, _)| id & 0xfff == 0).min_by_key(|(_, v)| *v).copied()?;
    let update = titles.iter().any(|&(id, v)| (id == base && v > version) || id == base | 0x800);
    let dlc = titles.iter().filter(|(id, _)| id & 0xfff != 0 && Some(id & !0xfff) == base.checked_add(0x1000)).count();
    Some(Held { update, dlc })
}

/// What a setup step says is wrong with a file it was given (`wrong-input <id> <reason>`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Wrong {
    pub id: String,
    /// The port's words for the player; empty when it gave none.
    pub reason: String,
    /// What to ask for again.
    pub input: Option<Ask>,
}

pub fn wrong(line: &str) -> Option<Wrong> {
    let rest = line.trim().strip_prefix("wrong-input")?;
    if !rest.starts_with([' ', '\t']) {
        return None;
    }
    let rest = rest.trim_start();
    let (id, reason) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
    (!id.is_empty()).then(|| Wrong { id: id.into(), reason: reason.trim().chars().take(400).collect(), input: None })
}

/// `wrong` with what to ask for again; None when it isn't something the player chooses, as the failure then shows as
/// any other.
pub fn ask_again(m: &Manifest, wrong: Wrong) -> Option<Wrong> {
    let input = list(m).into_iter().find(|i| i.id == wrong.id && i.asked())?;
    Some(Wrong { input: Some(input.ask()), ..wrong })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(inputs: &str) -> Manifest {
        serde_json::from_str(&format!(r#"{{"format":1,"inputs":{inputs}}}"#)).unwrap()
    }

    fn given(list: &[(&str, &Path)]) -> Given {
        list.iter().map(|(k, v)| (k.to_string(), v.to_path_buf())).collect()
    }

    fn ids(m: &Manifest, used: &[&str], chosen: &Given) -> Vec<String> {
        missing(m, &used.iter().map(|s| s.to_string()).collect::<Vec<_>>(), chosen).into_iter().map(|a| a.id).collect()
    }

    /// A .nup with these titles (id, version) and nothing else.
    fn nup(path: &Path, titles: &[(u64, u32)]) {
        let mut b = vec![0u8; 0xb0];
        b[..4].copy_from_slice(b"NUP\x01");
        b[0x80..0x84].copy_from_slice(b"TOC\x01");
        b[0x84..0x88].copy_from_slice(&(titles.len() as u32).to_le_bytes());
        for (id, version) in titles {
            let mut t = [0u8; 0x40];
            t[..8].copy_from_slice(&id.to_le_bytes());
            t[20..24].copy_from_slice(&version.to_le_bytes());
            b.extend(t);
        }
        std::fs::write(path, b).unwrap();
    }

    const SWITCH: &str = r#"[
        {"id":"game","label":"Your game","formats":[{"type":"file","extensions":["nup"]},{"type":"file","extensions":[".XCI","nsp"],"requires":["prod","title"]},{"type":"folder"}]},
        {"id":"update","role":"update","formats":[{"type":"file","extensions":["nsp"]}]},
        {"id":"dlc1","role":"dlc","optional":true,"formats":[{"type":"file","extensions":["nsp"]}]},
        {"id":"prod","label":"prod.keys","role":"key","formats":[{"type":"file","extensions":["keys"]}]},
        {"id":"title","label":"title.keys","role":"key","formats":[{"type":"file","extensions":["keys"]}]}]"#;
    const USED: [&str; 5] = ["game", "update", "dlc1", "prod", "title"];
    const BASE: u64 = 0x0100_A3D0_08C5_C000;

    #[test]
    fn keys_go_with_the_formats_that_require_them() {
        let dir = tempfile::tempdir().unwrap();
        let m = manifest(SWITCH);
        let (xci, plain, folder) = (dir.path().join("g.XCI"), dir.path().join("g.nup"), dir.path().join("extracted.xci"));
        nup(&plain, &[(BASE, 0)]);
        std::fs::create_dir(&folder).unwrap();
        assert_eq!(ids(&m, &USED, &given(&[("game", &xci)])), ["update", "prod", "title"]);
        assert_eq!(ids(&m, &USED, &given(&[("game", &plain)])), ["update"]);
        // A folder isn't an .xci, whatever its name.
        assert_eq!(ids(&m, &USED, &given(&[("game", &folder)])), ["update"]);
        // Keys chosen for an .xci stay chosen, and aren't passed with a .nup.
        let keys = Path::new("prod.keys");
        assert!(passed(&m, given(&[("game", &xci), ("prod", keys)])).contains_key("prod"));
        assert!(!passed(&m, given(&[("game", &plain), ("prod", keys)])).contains_key("prod"));
    }

    #[test]
    fn a_nup_is_asked_before_its_update_and_stands_for_what_it_holds() {
        let dir = tempfile::tempdir().unwrap();
        let m = manifest(SWITCH);
        let path = dir.path().join("g.nup");
        assert_eq!(ids(&m, &USED, &Given::new()), ["game"]);
        let holding = |titles: &[(u64, u32)]| {
            nup(&path, titles);
            ids(&m, &USED, &given(&[("game", &path)]))
        };
        assert_eq!(holding(&[(BASE, 0)]), ["update"]);
        assert!(holding(&[(BASE, 0), (BASE, 393216)]).is_empty());
        assert!(holding(&[(BASE, 0), (BASE | 0x800, 65536)]).is_empty());
        // Not one it can't read.
        std::fs::write(&path, "nup").unwrap();
        assert_eq!(ids(&m, &USED, &given(&[("game", &path)])), ["update"]);
        // DLC, only when it holds as many as are asked for; and never a file that's put in place by its name.
        let many = manifest(r#"[{"id":"game","formats":[{"type":"file","extensions":["nup"]}]},{"id":"a","role":"dlc"},{"id":"b","role":"dlc"},{"id":"u","role":"update","name":"tu.bin"}]"#);
        let used = ["game", "a", "b", "u"];
        nup(&path, &[(BASE, 0), (BASE, 1), (BASE + 0x1001, 0)]);
        assert_eq!(ids(&many, &used, &given(&[("game", &path)])), ["a", "b", "u"]);
        nup(&path, &[(BASE, 0), (BASE, 1), (BASE + 0x1001, 0), (BASE + 0x1002, 0)]);
        assert_eq!(ids(&many, &used, &given(&[("game", &path)])), ["u"]);
        // A game that takes no .nup: nothing waits for it.
        let xci = manifest(r#"[{"id":"game","formats":[{"type":"file","extensions":["xci"]}]},{"id":"u","role":"update"}]"#);
        assert_eq!(ids(&xci, &["game", "u"], &Given::new()), ["game", "u"]);
    }

    #[test]
    fn requires_names_any_input_and_goes_through_others() {
        let m = manifest(
            r#"[{"id":"game","formats":[{"type":"file","extensions":["nup"]},{"type":"file","extensions":["xci"],"requires":["firmware","update"]}]},
                {"id":"update","role":"update","formats":[{"type":"file","extensions":["nsp"],"requires":["prod"]}]},
                {"id":"firmware","label":"Your firmware folder","help":"A folder of .nca files.","role":"other","formats":[{"type":"folder"}]},
                {"id":"prod","role":"key","shared":"switch.prod-keys"},
                {"id":"x","role":"key","formats":[{"type":"file","requires":["y"]}]},{"id":"y","role":"key","formats":[{"type":"file","requires":["x"]}]},
                {"id":"dlss","role":"runtime"},{"id":"new","role":"hologram"}]"#,
        );
        let used = ["game", "update", "firmware", "prod", "x", "y", "dlss", "new"];
        let (xci, up) = (Path::new("g.xci"), Path::new("u.nsp"));
        assert_eq!(ids(&m, &used, &given(&[("game", xci)])), ["update", "firmware"]);
        assert_eq!(ids(&m, &used, &given(&[("game", xci), ("update", up)])), ["firmware", "prod"]);
        // With a .nup the update isn't asked for, so one chosen before asks for no keys and isn't passed.
        let before = given(&[("game", Path::new("g.nup")), ("update", up), ("prod", Path::new("p.keys"))]);
        assert!(ids(&m, &used, &before).is_empty());
        assert_eq!(passed(&m, before).keys().collect::<Vec<_>>(), ["game"]);
        // Two that need each other never come to an end: neither is asked for.
        assert!(passed(&m, given(&[("x", Path::new("a")), ("y", Path::new("b"))])).is_empty());
        let all = list(&m);
        let ask = |id: &str| all.iter().find(|i| i.id == id).unwrap().ask();
        assert_eq!(ask("firmware"), Ask { id: "firmware".into(), label: "Your firmware folder".into(), help: Some("A folder of .nca files.".into()), folder: true, as_given: true, ..Default::default() });
        // Older files' shared keys are a .keys file of this game's.
        assert_eq!(ask("prod").extensions, ["keys"]);
    }

    #[test]
    fn says_whether_a_file_a_folder_or_either_will_do() {
        let m = manifest(
            r#"[{"id":"either","formats":[{"type":"folder"},{"type":"file","extensions":["nsp","xci"]},{"type":"file","extensions":["nsp"]}]},
                {"id":"folder","formats":[{"type":"folder"}]},{"id":"any"},{"id":"loose","formats":[{"type":"file"},{"type":"file","extensions":["iso"]}]}]"#,
        );
        let asks: Vec<(bool, bool, Vec<String>)> = list(&m).iter().map(Input::ask).map(|a| (a.folder, a.or_folder, a.extensions)).collect();
        assert_eq!(asks, [(false, true, vec!["nsp".into(), "xci".into()]), (true, false, vec![]), (false, false, vec![]), (false, false, vec![])]);
    }

    #[test]
    fn reads_the_game_older_files_write_at_the_top() {
        let m: Manifest = serde_json::from_str(r#"{"format":1,"game":{"kind":"iso_or_folder","label":"Your disc","update":{"label":"TU 1","optional":true}}}"#).unwrap();
        let all = list(&m);
        assert_eq!(all.iter().map(|i| (i.id.as_str(), i.role.as_str(), i.optional)).collect::<Vec<_>>(), [("game", "game", false), ("update", "update", true)]);
        assert!(all[0].ask().or_folder);
        assert_eq!(all[0].ask().label, "Your disc");
        assert_eq!(ids(&m, &["game", "update"], &Given::new()), ["game"]);
        let m: Manifest = serde_json::from_str(r#"{"format":1,"game":{"kind":"folder"}}"#).unwrap();
        assert!(list(&m)[0].ask().folder);
        // One that lists its inputs goes by those.
        let m: Manifest = serde_json::from_str(r#"{"format":1,"game":{"label":"Old"},"inputs":[{"id":"game","label":"New"}]}"#).unwrap();
        assert_eq!(list(&m).len(), 1);
        assert_eq!(list(&m)[0].label, "New");
    }

    /// The standard's own cases (easy-setup-cases.json): whether a file starts a program and takes the player's copy.
    #[test]
    fn knows_the_players_copy_as_the_standards_cases_do() {
        const CASES: [(&str, bool, &str); 11] = [
            ("start and a game block", true, r#"{"start":{"program":["Game.exe"]},"game":{"kind":"iso","label":"Your disc"}}"#),
            ("a game block, no start", false, r#"{"game":{"kind":"iso","label":"Your disc"}}"#),
            ("start alone", false, r#"{"start":{"program":["Game.exe"]}}"#),
            ("start and a required disc", true, r#"{"start":{"program":["Game.exe"]},"inputs":[{"id":"disc1","label":"Disc 1","role":"disc","formats":[{"type":"file"}]}]}"#),
            ("start and a required input with no role", true, r#"{"start":{"program":["Game.exe"]},"inputs":[{"id":"game","label":"Your game","formats":[{"type":"file"}]}]}"#),
            ("a required game, no start", false, r#"{"inputs":[{"id":"game","label":"Your game","role":"game","formats":[{"type":"file"}]}]}"#),
            ("start and only an optional game", false, r#"{"start":{"program":["Game.exe"]},"inputs":[{"id":"game","label":"Your game","role":"game","optional":true,"formats":[{"type":"file"}]}]}"#),
            ("start and only a shared key", false, r#"{"start":{"program":["Game.exe"]},"inputs":[{"id":"keys","label":"Keys","role":"key","shared":"switch.prod-keys"}]}"#),
            ("start and a shared input marked as a game", false, r#"{"start":{"program":["Game.exe"]},"inputs":[{"id":"g","label":"Game","role":"game","shared":"switch.title-keys","formats":[{"type":"file"}]}]}"#),
            ("start, a shared key and a required game", true, r#"{"start":{"program":["Game.exe"]},"inputs":[{"id":"keys","label":"Keys","role":"key","shared":"switch.prod-keys"},{"id":"game","label":"Your game","role":"game","formats":[{"type":"file"}]}]}"#),
            ("start and only an update", false, r#"{"start":{"program":["Game.exe"]},"inputs":[{"id":"update","label":"Update","role":"update","formats":[{"type":"file"}]}]}"#),
        ];
        for (name, takes, json) in CASES {
            let m: Manifest = serde_json::from_str(json).unwrap();
            let copy = list(&m).iter().any(|i| !i.optional && matches!(i.role.as_str(), "game" | "disc"));
            assert_eq!(copy && json.contains("\"start\""), takes, "{name}");
        }
    }

    #[test]
    fn reads_which_file_a_step_says_is_wrong() {
        assert_eq!(wrong("wrong-input update bad  file"), Some(Wrong { id: "update".into(), reason: "bad  file".into(), input: None }));
        assert_eq!(wrong(" wrong-input update").unwrap().reason, "");
        assert_eq!(wrong("wrong-input"), None);
        assert_eq!(wrong("wrong-inputs update x"), None);
        assert_eq!(wrong("a wrong-input update x"), None);
        let m = manifest(r#"[{"id":"update","label":"The update","role":"update"},{"id":"dlss","role":"runtime"}]"#);
        assert_eq!(ask_again(&m, wrong("wrong-input update x").unwrap()).unwrap().input.unwrap().label, "The update");
        // Not one the player chooses, nor one the file doesn't list.
        assert!(ask_again(&m, wrong("wrong-input dlss x").unwrap()).is_none());
        assert!(ask_again(&m, wrong("wrong-input typo x").unwrap()).is_none());
    }
}
