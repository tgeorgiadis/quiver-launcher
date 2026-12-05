//! The player's own copy of a game, for an app that plays it (a port of a console game): a ROM, a disc image or a
//! folder of the game's files. The catalog says what the copy is and how the app gets it (`setupFiles`, from
//! quiverlauncher.com): put somewhere in the app's folder or the system's folders for apps' data, passed after a
//! command-line flag or on its own, or named in an environment variable (launch.rs adds those at every start). Here it's
//! found where players keep copies, checked (by the dumps the catalog lists, else by its kind), and put in place. One
//! packed in a .zip, .7z or .rar the app doesn't read is unpacked into the app's own folder first.
//! Quiver never downloads or ships game files: it reads the player's, and writes them nowhere but where the app
//! they're for reads them.
use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

/// One thing the player provides, as the catalog describes it (`SetupFile` in packages/api).
#[derive(Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SetupFile {
    pub id: String,
    pub label: String,
    /// "file" (unset) or "folder".
    #[serde(default)]
    pub kind: Option<String>,
    /// Where the copy goes, under `root`.
    #[serde(default)]
    pub destination: Option<String>,
    /// "app" (unset), "data", "config" or "localData".
    #[serde(default)]
    pub root: Option<String>,
    #[serde(default)]
    pub flag: Option<String>,
    /// Its path is passed as an argument of its own, with no flag.
    #[serde(default)]
    pub positional: bool,
    #[serde(default)]
    pub env: Option<String>,
    /// For a folder: names it must hold.
    #[serde(default)]
    pub contains: Vec<String>,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub accepted: Vec<Dump>,
    /// Known good dumps by CRC32, from a port's own setup file. A match verifies the copy; no match doesn't refuse
    /// it, as these list one file of a game kept as several (a .cue sheet's .bin) and its kind decides.
    #[serde(default)]
    pub crc32: Vec<CrcDump>,
    /// A folder will do as well as a file. From a port's own setup file, as is `as_given`.
    #[serde(default)]
    pub or_folder: bool,
    /// Handed to the port as the player chose it: never unpacked, and only its kind checked.
    #[serde(default)]
    pub as_given: bool,
}

/// A known good dump by CRC32 (lowercase hex) and, when the list gives it, its size.
#[derive(Deserialize, Clone, Debug)]
pub struct CrcDump {
    pub value: String,
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub label: Option<String>,
}

/// A dump the app takes: its hash, as No-Intro, Redump or the app's own list gives it.
#[derive(Deserialize, Clone, Debug)]
pub struct Dump {
    /// "sha1" or "sha256".
    pub algo: String,
    /// Lowercase hex.
    pub value: String,
    #[serde(default)]
    pub label: Option<String>,
}

impl SetupFile {
    fn folder(&self) -> bool {
        self.kind.as_deref() == Some("folder")
    }
    /// The extensions it can be, lowercase. An N64 ROM's three byte orders are all one ROM.
    fn wanted(&self) -> Vec<String> {
        let mut out: Vec<String> = self.extensions.iter().map(|e| e.trim_start_matches('.').to_ascii_lowercase()).collect();
        if out.iter().any(|e| N64.contains(&e.as_str())) {
            out.extend(N64.iter().map(|e| e.to_string()));
        }
        let mut seen = HashSet::new();
        out.retain(|e| seen.insert(e.clone()));
        out
    }
    fn n64(&self) -> bool {
        self.wanted().iter().any(|e| N64.contains(&e.as_str()))
    }
}

const N64: [&str; 3] = ["z64", "n64", "v64"];
/// Archives a copy can be packed in: unpacked first, unless the app reads them.
const ARCHIVES: [&str; 3] = ["zip", "7z", "rar"];
/// Compressed disc images, which apps that read plain ones can't.
const COMPRESSED: [&str; 9] = ["rvz", "wia", "gcz", "wbfs", "chd", "cso", "zso", "ciso", "nkit"];
/// Never anyone's game: pictures, documents, videos, shortcuts.
const NOT_A_GAME: [&str; 16] = ["jpg", "jpeg", "png", "gif", "bmp", "webp", "txt", "pdf", "doc", "docx", "html", "url", "lnk", "mp4", "mkv", "mov"];

/// How an N64 ROM's bytes are ordered. No-Intro hashes them big-endian (.z64), as the cartridge holds them; a .v64
/// has each pair swapped, an .n64 each four reversed.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Order {
    Big,
    Swapped,
    Little,
}
impl Order {
    pub fn of(head: &[u8]) -> Option<Order> {
        match head.get(..4)? {
            [0x80, 0x37, 0x12, 0x40] => Some(Order::Big),
            [0x37, 0x80, 0x40, 0x12] => Some(Order::Swapped),
            [0x40, 0x12, 0x37, 0x80] => Some(Order::Little),
            _ => None,
        }
    }
    /// Puts a piece (a multiple of four bytes long) in big-endian order.
    pub fn to_big(self, piece: &mut [u8]) {
        match self {
            Order::Big => {}
            Order::Swapped => piece.chunks_exact_mut(2).for_each(|c| c.swap(0, 1)),
            Order::Little => piece.chunks_exact_mut(4).for_each(|c| c.reverse()),
        }
    }
}

/// Read a mebibyte at a time: a multiple of four, as N64 byte orders swap in fours.
const PIECE: usize = 1 << 20;
/// How often a long read says how far it's got.
const EVERY: u64 = 16 << 20;

/// Fills `buf` from `reader` as far as it goes: short only at the end.
fn fill(reader: &mut impl Read, buf: &mut [u8]) -> io::Result<usize> {
    let mut n = 0;
    while n < buf.len() {
        match reader.read(&mut buf[n..]) {
            Ok(0) => break,
            Ok(k) => n += k,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
    Ok(n)
}

/// A read that stopped partway, said for a player: a disc, SD card or drive going bad shows here.
fn unreadable(at: u64, e: io::Error) -> String {
    format!("Couldn't read the whole copy: it stopped {} MB in ({e}). It may be on a drive that's failing, or still being copied.", at >> 20)
}

/// The copy's hashes: as it is, and (for an N64 ROM not in big-endian order) as No-Intro lists it.
struct Hashes {
    size: u64,
    crc32: u32,
    sha1: String,
    sha256: String,
    big: Option<(String, String)>,
}
impl Hashes {
    fn matches(&self, dump: &Dump) -> bool {
        let value = dump.value.to_ascii_lowercase();
        let (own, big) = match dump.algo.as_str() {
            "sha1" => (&self.sha1, self.big.as_ref().map(|b| &b.0)),
            "sha256" => (&self.sha256, self.big.as_ref().map(|b| &b.1)),
            _ => return false,
        };
        *own == value || big.is_some_and(|b| *b == value)
    }
    fn matches_crc(&self, dump: &CrcDump) -> bool {
        u32::from_str_radix(&dump.value, 16).is_ok_and(|v| v == self.crc32) && dump.size.is_none_or(|s| s == self.size)
    }
}

fn hash(path: &Path, n64: bool, progress: &dyn Fn(u64, u64)) -> Result<Hashes, String> {
    let mut f = fs::File::open(path).map_err(|e| format!("Couldn't open the copy: {e}"))?;
    let total = f.metadata().map(|m| m.len()).unwrap_or(0);
    let mut buf = vec![0u8; PIECE];
    let (mut s1, mut s256) = (Sha1::new(), Sha256::new());
    let mut crc = crc32fast::Hasher::new();
    let (mut b1, mut b256) = (Sha1::new(), Sha256::new());
    let mut order = None;
    let mut read = 0u64;
    let mut said = 0u64;
    loop {
        let n = fill(&mut f, &mut buf).map_err(|e| unreadable(read, e))?;
        if n == 0 {
            break;
        }
        let piece = &mut buf[..n];
        s1.update(&*piece);
        s256.update(&*piece);
        crc.update(&*piece);
        if n64 {
            if read == 0 {
                order = Order::of(piece).filter(|o| *o != Order::Big);
            }
            if let Some(o) = order {
                o.to_big(piece);
                b1.update(&*piece);
                b256.update(&*piece);
            }
        }
        read += n as u64;
        if read - said >= EVERY {
            said = read;
            progress(read, total);
        }
    }
    progress(read, total);
    Ok(Hashes {
        size: read,
        crc32: crc.finalize(),
        sha1: hex::encode(s1.finalize()),
        sha256: hex::encode(s256.finalize()),
        big: order.map(|_| (hex::encode(b1.finalize()), hex::encode(b256.finalize()))),
    })
}

/// What checking a copy found.
#[derive(Serialize, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Checked {
    /// It's one the app takes.
    pub ok: bool,
    /// It matched one of the dumps the catalog lists (not only its kind of file).
    pub verified: bool,
    /// That dump's name ("US 1.0"), when it has one.
    pub dump: Option<String>,
    /// Why not, for the player.
    pub problem: Option<String>,
    pub size: u64,
    /// Its SHA-1, when it was read through: shown when it isn't a dump the app takes.
    pub sha1: Option<String>,
}
fn problem(text: impl Into<String>) -> Checked {
    Checked { problem: Some(text.into()), ..Default::default() }
}

/// The file names in a folder, lowercase.
fn names_in(dir: &Path) -> HashSet<String> {
    fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().to_lowercase()).collect()
}
/// Whether `dir` holds `path` (a name, or names with / between), ignoring case.
fn holds(dir: &Path, path: &str) -> bool {
    let mut at = dir.to_path_buf();
    for part in path.split('/').filter(|p| !p.is_empty()) {
        let want = part.to_lowercase();
        let Some(found) = fs::read_dir(&at).into_iter().flatten().flatten().find(|e| e.file_name().to_string_lossy().to_lowercase() == want) else {
            return false;
        };
        at = found.path();
    }
    true
}

/// A file the Flatpak's file dialog handed over through its document portal: the launcher can read it, but a game
/// started outside the sandbox can't see that path.
fn portal_path(path: &Path) -> bool {
    let p = path.to_string_lossy();
    p.starts_with("/run/user/") && p.contains("/doc/")
}

/// Whether `path` is a copy the app takes: the right kind of file or folder, and one of the dumps it lists, when
/// the catalog lists any. Reads it through once (`progress`: read, of how much).
pub fn check(file: &SetupFile, path: &Path, progress: &dyn Fn(u64, u64)) -> Checked {
    if !path.exists() {
        return problem("That copy isn't there any more.");
    }
    if (file.flag.is_some() || file.positional || file.env.is_some()) && file.destination.is_none() && portal_path(path) {
        return problem("The game can't see files picked from there. Pick it from your home folder, a game drive or an SD card.");
    }
    if file.folder() || (file.or_folder && path.is_dir()) {
        if !path.is_dir() {
            return problem("It needs the game's folder, not a file. Pick the folder your copy is in.");
        }
        if let Some(missing) = file.contains.iter().find(|name| !holds(path, name)) {
            return problem(format!("That folder doesn't have {missing} in it. Pick the folder with your copy of the game."));
        }
        if file.contains.is_empty() && !file.as_given && names_in(path).is_empty() {
            return problem("That folder is empty. Pick the folder with your copy of the game.");
        }
        return Checked { ok: true, ..Default::default() };
    }
    if path.is_dir() {
        return problem("It needs the file itself, not a folder.");
    }
    let ext = path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let wanted = file.wanted();
    let takes = |e: &str| wanted.iter().any(|w| w == e);
    if file.as_given {
        return if wanted.is_empty() || takes(&ext) { Checked { ok: true, ..Default::default() } } else { problem(format!("It needs a {} file.", kinds(&wanted))) };
    }
    if ARCHIVES.contains(&ext.as_str()) && !takes(&ext) {
        return problem(format!("That's a compressed file (.{ext}). Unpack it first, then pick the game file inside it."));
    }
    if COMPRESSED.contains(&ext.as_str()) && !takes(&ext) {
        return problem(format!("That's a compressed .{ext} disc image, and this game reads plain ones. Convert it to .iso first (Dolphin can: right-click the game, Convert File)."));
    }
    if NOT_A_GAME.contains(&ext.as_str()) {
        return problem("That's a picture, document or video, not your copy of the game.");
    }
    if !wanted.is_empty() && !takes(&ext) {
        return problem(format!("It needs a {} file.", kinds(&wanted)));
    }
    let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if size == 0 {
        return problem("That file is empty.");
    }
    // Only CRC32 dumps: read through only when one is this size, and taken either way.
    if file.accepted.is_empty() {
        let might = file.crc32.iter().any(|d| d.size.is_none_or(|s| s == size));
        if !might {
            return Checked { ok: true, size, ..Default::default() };
        }
        let hashes = match hash(path, file.n64(), progress) {
            Ok(h) => h,
            Err(e) => return problem(e),
        };
        let dump = file.crc32.iter().find(|d| hashes.matches_crc(d));
        return Checked { ok: true, verified: dump.is_some(), dump: dump.and_then(|d| d.label.clone()), size: hashes.size, sha1: None, problem: None };
    }
    let hashes = match hash(path, file.n64(), progress) {
        Ok(h) => h,
        Err(e) => return problem(e),
    };
    match file.accepted.iter().find(|d| hashes.matches(d)) {
        Some(dump) => Checked { ok: true, verified: true, dump: dump.label.clone(), size: hashes.size, sha1: Some(hashes.sha1), problem: None },
        None => Checked {
            problem: Some("This isn't a copy this game takes. It may be another region or version, or a changed or damaged copy.".into()),
            size: hashes.size,
            sha1: Some(hashes.big.map(|b| b.0).unwrap_or(hashes.sha1)),
            ..Default::default()
        },
    }
}

/// A file or folder of the player's as a setup they share names it (share-setup.ts): what tells it apart, never
/// what's in it.
#[derive(Serialize, Debug, PartialEq, Default)]
pub struct Shared {
    pub name: String,
    pub folder: bool,
    /// For a file: its size and SHA-1, an N64 ROM's as No-Intro lists it.
    pub size: u64,
    pub sha1: Option<String>,
    /// Where it is in the app's folder, with / between, when it's in there.
    pub inside: Option<String>,
    /// For a folder: a few of the names in it, to tell the right one by.
    pub contains: Vec<String>,
}

/// Names in a shared folder: enough to tell it by, without listing what the player keeps.
const SHARED_NAMES: usize = 4;

/// Reads the player's file or folder for a setup they share. A file is read through once (`progress`: read, of how
/// much); a folder is only listed.
pub fn shared(app: Option<&Path>, path: &Path, progress: &dyn Fn(u64, u64)) -> Result<Shared, String> {
    if !path.exists() {
        return Err("That file isn't there any more.".into());
    }
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).ok_or("Pick a file or a folder, not a whole drive.")?;
    let real = |p: &Path| fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let inside = app.and_then(|dir| {
        let rest = real(path).strip_prefix(real(dir)).ok()?.to_path_buf();
        let parts: Vec<String> = rest.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
        (!parts.is_empty()).then(|| parts.join("/"))
    });
    if path.is_dir() {
        let mut names: Vec<String> = fs::read_dir(path).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| !n.starts_with('.')).collect();
        names.sort_by_key(|n| n.to_lowercase());
        names.truncate(SHARED_NAMES);
        return Ok(Shared { name, folder: true, inside, contains: names, ..Default::default() });
    }
    let ext = path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let hashes = hash(path, N64.contains(&ext.as_str()), progress)?;
    if hashes.size == 0 {
        return Err("That file is empty.".into());
    }
    Ok(Shared { name, folder: false, size: hashes.size, sha1: Some(hashes.big.map(|b| b.0).unwrap_or(hashes.sha1)), inside, contains: vec![] })
}

/// The kinds of file a copy can be, for a player: ".z64, .n64 or .v64".
fn kinds(wanted: &[String]) -> String {
    let list = wanted.iter().map(|e| format!(".{e}")).collect::<Vec<_>>();
    match list.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} or {last}", rest.join(", ")),
        _ => list.join(""),
    }
}

/// The folder in an app's folder that copies picked packed in an archive are unpacked into, one folder for each copy
/// the app takes. In the app's own folder, as the unpacked copy is for that app alone: it goes when the app does, moves
/// with it, and a game that reads it from where it is (by flag, variable or its own dialog) can see it there.
pub const UNPACKED: &str = "Unpacked copies";

/// Where the copy `file` is unpacked to for the app in `app`.
pub fn unpacked_dir(file: &SetupFile, app: &Path) -> Result<PathBuf, String> {
    if file.id.is_empty() || file.id.contains(['/', '\\', ':']) || file.id.starts_with('.') || !plain(&file.id) {
        return Err(format!("The catalog's name for this copy ({}) isn't one Quiver can use.", file.id));
    }
    Ok(app.join(UNPACKED).join(&file.id))
}

/// Whether `path` is an archive the copy is packed in, for Quiver to unpack first: a .zip, .7z or .rar the app
/// doesn't read itself.
pub fn packed(file: &SetupFile, path: &Path) -> bool {
    if file.folder() || file.as_given || !path.is_file() {
        return false;
    }
    let ext = path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    ARCHIVES.contains(&ext.as_str()) && !file.wanted().contains(&ext)
}

/// Unpacks an archive the player picked into `into` (emptied first: what was unpacked for this copy before goes), and
/// returns the files in it that could be the copy (of its kinds), in order of name. Everything in it is unpacked, not
/// only those: a disc image's .cue needs the .bin files beside it. When none could be, or the archive can't be read,
/// the error says so for the player, and nothing is left unpacked.
pub fn unpack(file: &SetupFile, archive: &Path, into: &Path) -> Result<Vec<Found>, String> {
    if into.symlink_metadata().is_ok() {
        clear_away(into).map_err(|e| format!("Couldn't clear away the copy unpacked before: {e}"))?;
    }
    let name = archive.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let failed = |text: String| {
        let _ = clear_away(into);
        text
    };
    crate::install::extract(archive, &name, into).map_err(|e| failed(format!("Couldn't unpack that compressed file: {e}")))?;
    let wanted = file.wanted();
    let mut found = Vec::new();
    inside(&wanted, into, 0, &mut found);
    if found.is_empty() {
        let what = if wanted.is_empty() { "your copy of the game".to_string() } else { format!("{} file", kinds(&wanted)) };
        return Err(failed(format!("There's no {what} in that compressed file.")));
    }
    found.sort_by_key(|f| f.path.to_lowercase());
    Ok(found)
}

/// The files unpacked into `dir` that could be the copy: of its kinds, or (when it has none) any that isn't a picture,
/// document or another archive. Not a Mac's `__MACOSX` details or anything hidden.
fn inside(wanted: &[String], dir: &Path, depth: usize, found: &mut Vec<Found>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name == "__MACOSX" {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(entry.path()) else { continue };
        if meta.is_dir() {
            if depth + 1 < DEPTH {
                inside(wanted, &entry.path(), depth + 1, found);
            }
            continue;
        }
        let ext = Path::new(&name).extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        let kind = if wanted.is_empty() { !NOT_A_GAME.contains(&ext.as_str()) && !ARCHIVES.contains(&ext.as_str()) } else { wanted.contains(&ext) };
        if meta.is_file() && meta.len() > 0 && kind {
            found.push(Found { path: entry.path().to_string_lossy().into_owned(), size: meta.len(), mine: false });
        }
    }
}

/// After `place`: a copy unpacked from an archive (in `unpacked_dir`) that went where the app reads it is there now,
/// a hard link or a copy of its own, so the unpacked one goes, and with it the folder of unpacked copies when no other
/// copy is in it. One the app is only told of (by flag or variable), or picks itself, stays where it was unpacked, and
/// that's where it's placed. A copy from anywhere else takes the place of one unpacked for it before, which goes too.
pub fn settle(file: &SetupFile, copy: &Path, app: &Path, placed: Option<PathBuf>) -> Option<PathBuf> {
    let Ok(dir) = unpacked_dir(file, app) else { return placed };
    let placed = match placed {
        None if copy.starts_with(&dir) => return Some(copy.to_path_buf()),
        Some(to) if to.starts_with(&dir) => return Some(to),
        placed => placed,
    };
    // Nothing the copy is read from is in it now: what it was placed from is a hard link or a copy away from it.
    let _ = clear_away(&dir);
    placed
}

/// What was unpacked for a copy, taken away when the player doesn't go on with it (closes Quiver's questions about the
/// copy without one placed, or says it's set up their own way): unless `keep`, the copy the game has now, is in it.
pub fn drop_unpacked(file: &SetupFile, app: &Path, keep: Option<&Path>) -> Result<(), String> {
    let dir = unpacked_dir(file, app)?;
    if keep.is_some_and(|k| !k.as_os_str().is_empty() && k.starts_with(&dir)) {
        return Ok(());
    }
    clear_away(&dir).map_err(|e| format!("Couldn't clear away the copy unpacked from its compressed file: {e}"))
}

/// Takes away `dir`, a folder in the folder of unpacked copies (`UNPACKED`), and that folder too when it's left empty.
/// Read-only files in it go as well (a RAR unpacks some read-only, which Windows won't remove otherwise). Links in it
/// go as links: what they lead to is never touched. Nothing at all goes outside the folder of unpacked copies.
fn clear_away(dir: &Path) -> io::Result<()> {
    let Some(parent) = dir.parent().filter(|p| p.file_name().is_some_and(|n| n == UNPACKED)) else {
        return Err(io::Error::other("not an unpacked copy"));
    };
    let result = match dir.symlink_metadata() {
        Ok(_) if is_link(dir) => remove_link(dir).map_err(io::Error::other),
        Ok(_) => {
            unlock(dir);
            fs::remove_dir_all(dir)
        }
        Err(_) => Ok(()),
    };
    // Only when empty: another copy the app takes may still be unpacked there.
    if !is_link(parent) {
        let _ = fs::remove_dir(parent);
    }
    result
}

/// Clears the read-only flag on everything in `dir`, without following links out of it.
fn unlock(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if is_link(&path) {
            continue;
        }
        if path.is_dir() {
            unlock(&path);
        } else {
            crate::install::writable(&path);
        }
    }
}

/// A destination as the catalog writes it: a relative path, / between its parts, never climbing out.
fn relative(destination: &str) -> Result<PathBuf, String> {
    let parts: Vec<&str> = destination.split('/').collect();
    let bad = destination.is_empty()
        || destination.contains('\\')
        || destination.starts_with('/')
        || destination.contains(':')
        || parts.len() > 4
        || parts.iter().any(|p| p.is_empty() || *p == "." || *p == ".." || !plain(p));
    if bad {
        return Err(format!("The catalog's place for this copy ({destination}) isn't one Quiver can use."));
    }
    Ok(parts.iter().collect())
}

/// Whether a part of a destination is a plain file name on every system: none of the characters a command line or
/// Windows reads as more than a name, no space or dot at its end (which Windows drops), and none of Windows's device
/// names (CON, NUL, COM1, and those with any extension: "nul.z64" is the device too). Anything else is a name on
/// Windows, Linux, macOS and Android, "+", brackets and other languages included. The website checks the same.
fn plain(part: &str) -> bool {
    !part.chars().any(|c| c.is_control() || "<>\"|?*%&^!`$;".contains(c))
        && !part.ends_with([' ', '.'])
        && !part.starts_with(' ')
        && !device_name(part)
}

fn device_name(part: &str) -> bool {
    let stem = part.split('.').next().unwrap_or(part).to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.len() > 3
            && stem[3..].chars().count() == 1
            && stem[3..].chars().all(|c| c.is_ascii_digit() || "¹²³".contains(c)))
}

/// The home folder games see: in the Flatpak, the host's (games start outside the sandbox), not the sandbox's.
pub fn host_home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from).filter(|h| h.is_absolute()).or_else(dirs::home_dir)
}
/// The system's folders for apps' data, as the game reads them. `XDG_*` is the sandbox's own in the Flatpak, so
/// there it's the usual place under the host's home.
fn linux_dir(xdg: &str, under_home: &str) -> Option<PathBuf> {
    if crate::sandbox::id().is_none() {
        if let Some(dir) = std::env::var_os(xdg).map(PathBuf::from).filter(|d| d.is_absolute()) {
            return Some(dir);
        }
    }
    host_home().map(|h| h.join(under_home))
}

/// Where a destination's `root` is. `wine`: the app is a Windows build run through Wine or Proton here, whose
/// %APPDATA% is inside its Wine prefix, which Quiver doesn't reach into.
pub fn root_dir(root: Option<&str>, app: &Path, wine: bool) -> Result<PathBuf, String> {
    let root = root.unwrap_or("app");
    if root == "app" {
        return Ok(app.to_path_buf());
    }
    if wine {
        return Err("This copy goes in a folder Windows keeps, and this app runs through Wine or Proton here. Pick it in the game's own setup instead.".into());
    }
    let dir = match (crate::OS, root) {
        ("windows", "data" | "config") => dirs::config_dir(),
        ("windows", "localData") => dirs::data_local_dir(),
        ("macos", "data" | "config" | "localData") => dirs::data_dir(),
        ("linux", "data" | "localData") => linux_dir("XDG_DATA_HOME", ".local/share"),
        ("linux", "config") => linux_dir("XDG_CONFIG_HOME", ".config"),
        _ => None,
    };
    dir.ok_or_else(|| format!("Quiver doesn't know where {root} is on this computer."))
}

/// Where the copy goes for this app, if it goes anywhere (it may only be passed by flag or environment variable).
pub fn target(file: &SetupFile, app: &Path, wine: bool) -> Result<Option<PathBuf>, String> {
    let Some(destination) = file.destination.as_deref() else { return Ok(None) };
    let base = root_dir(file.root.as_deref(), app, wine)?;
    let path = relative(destination)?;
    // A folder in the system's folders is inside a folder of the app's there, never loose among other programs' own. A
    // single file may be (a ROM some apps read from there), and one already there is kept beside it.
    if file.root.as_deref().is_some_and(|r| r != "app") && file.folder() && path.components().count() < 2 {
        return Err(format!("The catalog's place for this copy ({destination}) isn't one Quiver can use."));
    }
    Ok(Some(base.join(path)))
}

/// Whether `b` is surely `a`, put in place before (in big-endian order, with `order`), without reading either
/// through: the same size, beginning and end.
fn same_copy(a: &Path, b: &Path, order: Option<Order>) -> bool {
    let (Ok(ma), Ok(mb)) = (fs::metadata(a), fs::metadata(b)) else { return false };
    if ma.len() != mb.len() || !ma.is_file() || !mb.is_file() {
        return false;
    }
    if a.canonicalize().ok().is_some_and(|ca| b.canonicalize().ok().is_some_and(|cb| ca == cb)) {
        return true;
    }
    // Both edges start at a multiple of four, so a byte order turns them as it turns the whole file.
    let edge = |p: &Path| -> Option<Vec<u8>> {
        let mut f = fs::File::open(p).ok()?;
        let mut head = vec![0u8; 1 << 16];
        let n = fill(&mut f, &mut head).ok()?;
        head.truncate(n);
        if ma.len() > (1 << 17) {
            use io::Seek;
            f.seek(io::SeekFrom::End(-(1 << 16))).ok()?;
            let mut tail = vec![0u8; 1 << 16];
            let k = fill(&mut f, &mut tail).ok()?;
            head.extend_from_slice(&tail[..k]);
        }
        Some(head)
    };
    let Some(mut x) = edge(a) else { return false };
    if let Some(o) = order {
        if ma.len() % 4 != 0 {
            return false;
        }
        let n = x.len() - x.len() % 4;
        o.to_big(&mut x[..n]);
    }
    edge(b).is_some_and(|y| x == y)
}

/// `path`, or `path (before Quiver)`, ` 2`… when that's taken: where a file already at the destination is kept.
fn aside(path: &Path) -> PathBuf {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mut n = 1;
    loop {
        let candidate = path.with_file_name(if n == 1 { format!("{name} (before Quiver)") } else { format!("{name} (before Quiver {n})") });
        if candidate.symlink_metadata().is_err() {
            return candidate;
        }
        n += 1;
    }
}

/// A folder linked into place: a junction on Windows (no administrator rights or Developer Mode needed), a symbolic
/// link elsewhere.
fn link_dir(from: &Path, to: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        // Made by the system call, never through a command line: neither path is ever read as a command.
        junction::create(from, to).map_err(|e| format!("Couldn't link the game's folder into place: {e}"))
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(from, to).map_err(|e| format!("Couldn't link the game's folder into place: {e}"))
    }
}

/// Copies `from` to `to`, an N64 ROM in big-endian order when `order` says it isn't, saying how far it's got.
fn write_copy(from: &Path, to: &Path, order: Option<Order>, progress: &dyn Fn(u64, u64)) -> Result<(), String> {
    let mut f = fs::File::open(from).map_err(|e| format!("Couldn't open the copy: {e}"))?;
    let total = f.metadata().map(|m| m.len()).unwrap_or(0);
    let part = to.with_file_name(format!("{}.quiver-part", to.file_name().unwrap_or_default().to_string_lossy()));
    let mut out = fs::File::create(&part).map_err(|e| format!("Couldn't write the copy into place: {e}"))?;
    let mut buf = vec![0u8; PIECE];
    let (mut done, mut said) = (0u64, 0u64);
    let result = (|| {
        loop {
            let n = fill(&mut f, &mut buf).map_err(|e| unreadable(done, e))?;
            if n == 0 {
                break;
            }
            if let Some(o) = order {
                o.to_big(&mut buf[..n]);
            }
            out.write_all(&buf[..n]).map_err(|e| format!("Couldn't write the copy into place: {e}"))?;
            done += n as u64;
            if done - said >= EVERY {
                said = done;
                progress(done, total);
            }
        }
        out.sync_all().map_err(|e| format!("Couldn't write the copy into place: {e}"))?;
        fs::rename(&part, to).map_err(|e| format!("Couldn't write the copy into place: {e}"))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    progress(done, total);
    result
}

/// Puts a checked copy where the app reads it, if the catalog says where: a file as a hard link (no space taken),
/// or a copy when it's on another drive; an N64 ROM going in as .z64 written big-endian; a folder linked. Anything
/// already there that isn't this copy is kept beside it, never deleted. Returns where it went.
pub fn place(file: &SetupFile, copy: &Path, app: &Path, wine: bool, progress: &dyn Fn(u64, u64)) -> Result<Option<PathBuf>, String> {
    let Some(to) = target(file, app, wine)? else { return Ok(None) };
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Couldn't make the folder it goes in: {e}"))?;
    }
    let wants_z64 = to.extension().is_some_and(|e| e.eq_ignore_ascii_case("z64"));
    let order = if wants_z64 && !file.folder() {
        let mut head = [0u8; 4];
        fs::File::open(copy).and_then(|mut f| f.read_exact(&mut head)).ok().and_then(|_| Order::of(&head)).filter(|o| *o != Order::Big)
    } else {
        None
    };
    if file.folder() {
        if to.canonicalize().ok().is_some_and(|t| copy.canonicalize().ok().is_some_and(|c| c == t)) {
            return Ok(Some(to));
        }
        // A folder in the place it's linked to, or around it, can't be linked there: moving what's there aside
        // would take the copy with it, or the link would lead to itself.
        let (mine, place) = (crate::apps_folder::resolved(copy), crate::apps_folder::resolved(&to));
        if mine.starts_with(&place) || place.starts_with(&mine) {
            return Err(format!("That folder is where the app keeps its own files ({}). Choose the folder your copy of the game is in.", to.display()));
        }
    } else if same_copy(copy, &to, order) {
        return Ok(Some(to));
    }
    if to.symlink_metadata().is_ok() {
        // A link Quiver made for an earlier copy goes; anything else is kept.
        if is_link(&to) {
            remove_link(&to)?;
        } else if file.root.as_deref().is_some_and(|r| r != "app") && to.is_dir() {
            // Outside the app's folder no folder is moved: it may be another program's. A file (a copy put there
            // before) is kept beside the new one, as in the app's folder.
            return Err(format!("There's already something at {}. Move it somewhere else, then try again.", to.display()));
        } else {
            fs::rename(&to, aside(&to)).map_err(|e| format!("Couldn't move aside what's already at {}: {e}", to.display()))?;
        }
    }
    if file.folder() {
        link_dir(copy, &to)?;
        return Ok(Some(to));
    }
    if order.is_none() && fs::hard_link(copy, &to).is_ok() {
        return Ok(Some(to));
    }
    write_copy(copy, &to, order, progress)?;
    Ok(Some(to))
}

#[cfg(windows)]
fn is_junction(path: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    // FILE_ATTRIBUTE_DIRECTORY and FILE_ATTRIBUTE_REPARSE_POINT: Rust calls a junction a symbolic link, not a folder.
    fs::symlink_metadata(path).map(|m| m.file_attributes() & 0x410 == 0x410).unwrap_or(false)
}
#[cfg(not(windows))]
fn is_junction(_: &Path) -> bool {
    false
}
/// Takes away a link, never what it points at.
/// Whether something at `path` is a link (a symbolic link, or a junction on Windows), not a file or folder itself.
pub fn is_link(path: &Path) -> bool {
    fs::symlink_metadata(path).map(|m| m.file_type().is_symlink()).unwrap_or(false) || is_junction(path)
}

fn remove_link(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    // A junction (or a folder link) on Windows is removed as a folder; that removes the link only.
    let result = if meta.is_dir() || is_junction(path) { fs::remove_dir(path) } else { fs::remove_file(path) };
    result.map_err(|e| format!("Couldn't replace the link at {}: {e}", path.display()))
}

/// Whether the copy is still where the app reads it (or, passed by flag or variable, where the player keeps it).
pub fn present(file: &SetupFile, copy: &Path, app: &Path, wine: bool) -> bool {
    match target(file, app, wine) {
        Ok(Some(to)) => to.exists(),
        Ok(None) => copy.exists(),
        Err(_) => false,
    }
}

/// What's already at the copy's place in the app's folders, when the catalog gives one: a copy the player put there
/// themselves, following the game's own instructions. For a folder, only one with something in it.
pub fn in_place(file: &SetupFile, app: &Path, wine: bool) -> Option<PathBuf> {
    let to = target(file, app, wine).ok()??;
    let meta = fs::metadata(&to).ok()?;
    let there = if file.folder() { meta.is_dir() && fs::read_dir(&to).ok()?.next().is_some() } else { meta.is_file() && meta.len() > 0 };
    there.then_some(to)
}

/// A copy found where players keep them, before it's checked.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub path: String,
    pub size: u64,
    /// Found in a folder the player keeps this console's copies in (their settings).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub mine: bool,
}

/// How deep under a place copies are looked for: an SD card's Emulation/roms/n64 is three down.
const DEPTH: usize = 4;
/// How many files and folders are looked at in all, so a huge drive can't keep it looking.
const BUDGET: usize = 50_000;
const MOST: usize = 20;
/// In the player's own folders for a console: deeper, longer and more, as everything there is likely a copy. All of
/// a big ROM set, not its first few hundred files in the order the drive lists them: the launcher ranks them by name,
/// and a set's _All folder with a thousand ROMs has the one wanted anywhere in it.
const OWN_DEPTH: usize = 6;
const OWN_BUDGET: usize = 100_000;
const OWN_MOST: usize = 5_000;
/// Folders that hold no game copies, only a lot of other files.
const PASS_OVER: [&str; 14] = [
    "node_modules", "steamapps", "windows", "program files", "program files (x86)", "programdata", "$recycle.bin",
    "system volume information", "appdata", "compatdata", "pfx", "library", "proc", "quiver launcher",
];

/// How far one search goes: how deep, and how many it finds.
#[derive(Clone, Copy)]
struct Reach {
    deepest: usize,
    most: usize,
}

/// Copies that could be the one wanted, by name, without reading them: first in `own`, the folders the player keeps
/// this game's console's copies in, then in the usual `places`. `skip`: folders not to look in (Quiver's apps folder,
/// where copies already put in place are).
pub fn find(file: &SetupFile, own: &[PathBuf], places: &[PathBuf], skip: &[PathBuf]) -> Vec<Found> {
    let wanted = file.wanted();
    if !file.folder() && wanted.is_empty() {
        return vec![];
    }
    if file.folder() && file.contains.is_empty() {
        return vec![];
    }
    let mut found = Vec::new();
    let mut seen = HashSet::new();
    let mut budget = OWN_BUDGET;
    let reach = Reach { deepest: OWN_DEPTH, most: OWN_MOST };
    for place in own {
        look(file, &wanted, place, 0, reach, &mut budget, &mut seen, skip, &mut found);
    }
    for f in &mut found {
        f.mine = true;
    }
    let mut budget = BUDGET;
    let reach = Reach { deepest: DEPTH, most: found.len() + MOST };
    for place in places {
        look(file, &wanted, place, 0, reach, &mut budget, &mut seen, skip, &mut found);
        if found.len() >= reach.most || budget == 0 {
            break;
        }
    }
    found
}

#[allow(clippy::too_many_arguments)]
fn look(file: &SetupFile, wanted: &[String], dir: &Path, depth: usize, reach: Reach, budget: &mut usize, seen: &mut HashSet<PathBuf>, skip: &[PathBuf], found: &mut Vec<Found>) {
    if *budget == 0 || found.len() >= reach.most || skip.iter().any(|s| dir.starts_with(s)) {
        return;
    }
    let Ok(real) = dir.canonicalize() else { return };
    if !seen.insert(real) {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    let entries: Vec<_> = entries.flatten().collect();
    if file.folder() {
        let names: HashSet<String> = entries.iter().map(|e| e.file_name().to_string_lossy().to_lowercase()).collect();
        let first = |p: &str| p.split('/').next().unwrap_or("").to_lowercase();
        if file.contains.iter().all(|c| names.contains(&first(c))) && file.contains.iter().all(|c| holds(dir, c)) {
            found.push(Found { path: dir.to_string_lossy().into_owned(), size: 0, mine: false });
            return;
        }
    }
    let mut folders = Vec::new();
    for entry in entries {
        if *budget == 0 || found.len() >= reach.most {
            return;
        }
        *budget -= 1;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if kind.is_dir() || (kind.is_symlink() && path.is_dir()) {
            if !PASS_OVER.contains(&name.to_lowercase().as_str()) {
                folders.push(path);
            }
        } else if !file.folder() {
            let ext = path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
            // An archive too, as many keep their copies zipped: Quiver unpacks it when it's chosen.
            if wanted.contains(&ext) || ARCHIVES.contains(&ext.as_str()) {
                let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                if size > 0 {
                    found.push(Found { path: path.to_string_lossy().into_owned(), size, mine: false });
                }
            }
        }
    }
    if depth + 1 < reach.deepest {
        for folder in folders {
            look(file, wanted, &folder, depth + 1, reach, budget, seen, skip, found);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("quiver-own-copy-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }
    /// A tiny N64 ROM in big-endian order: its header's first word, then bytes 0..252.
    fn rom() -> Vec<u8> {
        let mut b = vec![0x80, 0x37, 0x12, 0x40];
        b.extend((0..252u32).map(|i| i as u8));
        b
    }
    fn sha1_of(b: &[u8]) -> String {
        hex::encode(Sha1::digest(b))
    }
    fn rom_file(sha1: &str) -> SetupFile {
        SetupFile {
            id: "rom".into(),
            label: "ROM".into(),
            destination: Some("baserom.us.z64".into()),
            extensions: vec!["z64".into()],
            accepted: vec![Dump { algo: "sha1".into(), value: sha1.into(), label: Some("US".into()) }],
            ..Default::default()
        }
    }
    fn none(_: u64, _: u64) {}

    #[test]
    fn a_shared_file_is_named_by_its_hash_and_where_it_is_in_the_app() {
        let dir = tempfile::tempdir().unwrap();
        let app = dir.path().join("app");
        fs::create_dir_all(app.join("roms")).unwrap();
        // A ROM in another byte order is shared by the hash No-Intro lists.
        let mut swapped = rom();
        for pair in swapped.chunks_mut(2) {
            pair.swap(0, 1);
        }
        let inside = app.join("roms").join("game.v64");
        fs::write(&inside, &swapped).unwrap();
        let got = shared(Some(&app), &inside, &none).unwrap();
        assert_eq!(got, Shared { name: "game.v64".into(), folder: false, size: 256, sha1: Some(sha1_of(&rom())), inside: Some("roms/game.v64".into()), contains: vec![] });
        // Kept elsewhere: no place in the app.
        let outside = dir.path().join("disc.iso");
        fs::write(&outside, b"a disc image").unwrap();
        let got = shared(Some(&app), &outside, &none).unwrap();
        assert_eq!((got.inside, got.sha1), (None, Some(sha1_of(b"a disc image"))));
        // A folder is listed, not read: a few names, hidden ones left out.
        for name in ["e", "d", "c", "b", "a", ".hidden"] {
            fs::write(app.join("roms").join(name), "x").unwrap();
        }
        let got = shared(Some(&app), &app.join("roms"), &none).unwrap();
        assert_eq!((got.folder, got.sha1, got.inside.as_deref(), got.contains), (true, None, Some("roms"), vec!["a".to_string(), "b".into(), "c".into(), "d".into()]));
        fs::write(&outside, b"").unwrap();
        assert!(shared(None, &outside, &none).is_err());
        assert!(shared(None, &dir.path().join("gone"), &none).is_err());
    }

    #[test]
    fn takes_a_folder_or_a_file_where_either_will_do_and_some_as_given() {
        let dir = tempfile::tempdir().unwrap();
        let (folder, nsp, zip) = (dir.path().join("extracted"), dir.path().join("g.nsp"), dir.path().join("f.zip"));
        std::fs::create_dir(&folder).unwrap();
        std::fs::write(&nsp, "x").unwrap();
        std::fs::write(&zip, "").unwrap();
        let ok = |f: &SetupFile, p: &Path| check(f, p, &|_, _| {}).ok;
        let either = SetupFile { extensions: vec!["nsp".into()], or_folder: true, ..Default::default() };
        assert!(ok(&either, &nsp));
        assert!(!ok(&either, &folder));
        std::fs::write(folder.join("main"), "x").unwrap();
        assert!(ok(&either, &folder));
        assert!(!ok(&SetupFile { or_folder: false, ..either.clone() }, &folder));
        // As given: an empty file, a .zip and an empty folder are the port's to judge; another kind isn't.
        let given = SetupFile { extensions: vec!["zip".into()], as_given: true, ..Default::default() };
        assert!(ok(&given, &zip));
        assert!(!ok(&given, &nsp));
        assert!(!ok(&given, &folder));
        assert!(!packed(&SetupFile { as_given: true, ..Default::default() }, &zip));
        std::fs::remove_file(folder.join("main")).unwrap();
        assert!(ok(&SetupFile { kind: Some("folder".into()), as_given: true, ..Default::default() }, &folder));
    }

    #[test]
    fn crc32_dumps_verify_a_copy_but_never_refuse_one() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("game.iso");
        std::fs::write(&path, b"a disc image").unwrap();
        let crc = format!("{:08x}", crc32fast::hash(b"a disc image"));
        let file = |value: &str, size: Option<u64>| SetupFile {
            id: "game".into(),
            label: "Game".into(),
            flag: Some("--iso".into()),
            extensions: vec!["iso".into()],
            crc32: vec![CrcDump { value: value.into(), size, label: Some("Game (USA)".into()) }],
            ..Default::default()
        };
        let found = check(&file(&crc, Some(12)), &path, &none);
        assert!(found.ok && found.verified);
        assert_eq!(found.dump.as_deref(), Some("Game (USA)"));
        // Another dump, or another size (not even read through): taken, not verified.
        let other = check(&file("00000000", None), &path, &none);
        assert!(other.ok && !other.verified && other.problem.is_none());
        let sized = check(&file(&crc, Some(99)), &path, &none);
        assert!(sized.ok && !sized.verified);
    }

    #[test]
    fn byte_orders_become_big_endian() {
        let big = rom();
        let mut swapped = big.clone();
        swapped.chunks_exact_mut(2).for_each(|c| c.swap(0, 1));
        let mut little = big.clone();
        little.chunks_exact_mut(4).for_each(|c| c.reverse());
        assert_eq!(Order::of(&big), Some(Order::Big));
        assert_eq!(Order::of(&swapped), Some(Order::Swapped));
        assert_eq!(Order::of(&little), Some(Order::Little));
        Order::Swapped.to_big(&mut swapped);
        Order::Little.to_big(&mut little);
        assert_eq!(swapped, big);
        assert_eq!(little, big);
        assert_eq!(Order::of(b"PK\x03\x04"), None);
    }

    #[test]
    fn a_rom_in_any_byte_order_matches_its_no_intro_hash() {
        let dir = temp("orders");
        let big = rom();
        let file = rom_file(&sha1_of(&big));
        let mut little = big.clone();
        little.chunks_exact_mut(4).for_each(|c| c.reverse());
        fs::write(dir.join("game.n64"), &little).unwrap();
        let checked = check(&file, &dir.join("game.n64"), &none);
        assert!(checked.ok && checked.verified, "{checked:?}");
        assert_eq!(checked.dump.as_deref(), Some("US"));
    }

    #[test]
    fn says_why_a_copy_isnt_one_it_takes() {
        let dir = temp("why");
        let file = rom_file(&"0".repeat(40));
        fs::write(dir.join("other.z64"), rom()).unwrap();
        fs::write(dir.join("game.zip"), b"PK").unwrap();
        fs::write(dir.join("game.rvz"), b"x").unwrap();
        fs::write(dir.join("game.iso"), b"x").unwrap();
        let other = check(&file, &dir.join("other.z64"), &none);
        assert!(!other.ok && other.problem.as_deref().unwrap().contains("another region or version"));
        assert_eq!(other.sha1.as_deref(), Some(sha1_of(&rom()).as_str()));
        assert!(check(&file, &dir.join("game.zip"), &none).problem.unwrap().contains("Unpack it first"));
        assert!(check(&file, &dir.join("game.rvz"), &none).problem.unwrap().contains("Convert it to .iso"));
        assert_eq!(check(&file, &dir.join("game.iso"), &none).problem.as_deref(), Some("It needs a .z64, .n64 or .v64 file."));
        assert!(check(&file, &dir, &none).problem.unwrap().contains("not a folder"));
    }

    #[test]
    fn without_dumps_it_checks_the_kind_of_copy() {
        let dir = temp("kind");
        let disc = SetupFile { id: "disc".into(), label: "Disc".into(), flag: Some("--iso".into()), extensions: vec!["iso".into()], ..Default::default() };
        fs::write(dir.join("SLUS-20651.ISO"), b"disc").unwrap();
        let checked = check(&disc, &dir.join("SLUS-20651.ISO"), &none);
        assert!(checked.ok && !checked.verified);
        let folder = SetupFile { id: "game".into(), label: "Game".into(), kind: Some("folder".into()), env: Some("GAME".into()), contains: vec!["Default.xex".into(), "media/a.bin".into()], ..Default::default() };
        fs::create_dir_all(dir.join("game/Media")).unwrap();
        fs::write(dir.join("game/default.XEX"), b"x").unwrap();
        assert!(check(&folder, &dir.join("game"), &none).problem.unwrap().contains("doesn't have media/a.bin"));
        fs::write(dir.join("game/Media/a.bin"), b"x").unwrap();
        assert!(check(&folder, &dir.join("game"), &none).ok);
    }

    #[test]
    fn places_a_rom_big_endian_and_keeps_what_was_there() {
        let dir = temp("place");
        let app = dir.join("app");
        fs::create_dir_all(&app).unwrap();
        let big = rom();
        let mut swapped = big.clone();
        swapped.chunks_exact_mut(2).for_each(|c| c.swap(0, 1));
        fs::write(dir.join("mine.v64"), &swapped).unwrap();
        fs::write(app.join("baserom.us.z64"), b"someone else's file").unwrap();
        let file = rom_file(&sha1_of(&big));
        let to = place(&file, &dir.join("mine.v64"), &app, false, &none).unwrap().unwrap();
        assert_eq!(to, app.join("baserom.us.z64"));
        assert_eq!(fs::read(&to).unwrap(), big);
        assert_eq!(fs::read(app.join("baserom.us.z64 (before Quiver)")).unwrap(), b"someone else's file");
        // Again: it's that copy already, so nothing moves.
        place(&file, &dir.join("mine.v64"), &app, false, &none).unwrap();
        assert!(!app.join("baserom.us.z64 (before Quiver 2)").exists());
        assert!(present(&file, &dir.join("mine.v64"), &app, false));
    }

    #[test]
    fn finds_a_copy_the_player_put_in_place_themselves() {
        let dir = temp("in-place");
        let app = dir.join("app");
        fs::create_dir_all(&app).unwrap();
        let file = rom_file(&sha1_of(&rom()));
        assert_eq!(in_place(&file, &app, false), None);
        fs::write(app.join("baserom.us.z64"), b"").unwrap();
        assert_eq!(in_place(&file, &app, false), None, "an empty file isn't a copy");
        fs::write(app.join("baserom.us.z64"), rom()).unwrap();
        let found = in_place(&file, &app, false).unwrap();
        assert_eq!(found, app.join("baserom.us.z64"));
        // Checked and kept where it is: placing it there is nothing to do.
        assert!(check(&file, &found, &none).verified);
        place(&file, &found, &app, false, &none).unwrap();
        assert!(!app.join("baserom.us.z64 (before Quiver)").exists());
        // Only passed by flag: nowhere to look.
        let flag = SetupFile { destination: None, flag: Some("--rom".into()), ..rom_file("") };
        assert_eq!(in_place(&flag, &app, false), None);
        // A folder: only one with something in it.
        let folder = SetupFile { id: "game".into(), label: "Game".into(), kind: Some("folder".into()), destination: Some("game".into()), ..Default::default() };
        fs::create_dir_all(app.join("game")).unwrap();
        assert_eq!(in_place(&folder, &app, false), None);
        fs::write(app.join("game/default.xex"), b"x").unwrap();
        assert_eq!(in_place(&folder, &app, false), Some(app.join("game")));
    }

    #[test]
    fn links_a_file_and_a_folder_into_place() {
        let dir = temp("link");
        let app = dir.join("app");
        fs::create_dir_all(&app).unwrap();
        fs::write(dir.join("disc.iso"), b"disc").unwrap();
        let disc = SetupFile { id: "disc".into(), label: "Disc".into(), destination: Some("data/game.iso".into()), extensions: vec!["iso".into()], ..Default::default() };
        let to = place(&disc, &dir.join("disc.iso"), &app, false, &none).unwrap().unwrap();
        assert_eq!(fs::read(to).unwrap(), b"disc");
        fs::create_dir_all(dir.join("extracted")).unwrap();
        fs::write(dir.join("extracted/default.xex"), b"x").unwrap();
        let folder = SetupFile { id: "game".into(), label: "Game".into(), kind: Some("folder".into()), destination: Some("game".into()), contains: vec!["default.xex".into()], ..Default::default() };
        place(&folder, &dir.join("extracted"), &app, false, &none).unwrap();
        assert!(app.join("game/default.xex").is_file());
        // A second copy replaces the link, never the folder it pointed at.
        fs::create_dir_all(dir.join("other")).unwrap();
        place(&folder, &dir.join("other"), &app, false, &none).unwrap();
        assert!(dir.join("extracted/default.xex").is_file());
        assert!(!app.join("game/default.xex").exists());
    }

    #[test]
    fn refuses_places_outside_its_roots() {
        let app = Path::new("/apps/game");
        for bad in ["../x.z64", "/etc/x", "a\\b.z64", "C:/x.z64", "a//b", "a/b/c/d/e.z64", "x\"&calc&\"", "a%PATH%", "a|b", "rom.z64 ", "rom.", "a:b.z64", "CON.z64", "nul/rom.z64", "com1.iso", "LPT9", "COM¹"] {
            let file = SetupFile { destination: Some(bad.into()), ..Default::default() };
            assert!(target(&file, app, false).is_err(), "{bad}");
        }
        // Names as dumps are named: "+", brackets, apostrophes, other languages, and names that only start like a device's.
        for good in ["Doubutsu no Mori e+ (Japan) (Rev 1).ciso", "roms/Zelda, The [v1.0].z64", "Kirby's (USA) #1 @ v1.1.nes", "どうぶつの森e+.ciso", "console.z64", "COM10.iso"] {
            let file = SetupFile { destination: Some(good.into()), ..Default::default() };
            assert!(target(&file, app, false).unwrap().unwrap().ends_with(good), "{good}");
        }
        let data = SetupFile { destination: Some("Game/rom.z64".into()), root: Some("localData".into()), ..Default::default() };
        assert!(target(&data, app, true).unwrap_err().contains("Wine or Proton"));
        assert!(target(&data, app, false).unwrap().unwrap().ends_with("Game/rom.z64"));
        // In the system's folders, only inside a folder of the app's.
        let loose = |kind: &str| SetupFile { destination: Some("autostart".into()), root: Some("config".into()), kind: Some(kind.into()), ..Default::default() };
        assert!(target(&loose("folder"), app, false).is_err());
        // A file may be: one app reads its ROM from there.
        assert!(target(&loose("file"), app, false).unwrap().unwrap().ends_with("autostart"));
    }

    #[test]
    fn never_links_a_folder_to_itself_or_moves_the_copy_aside() {
        let dir = temp("inside");
        let app = dir.join("app");
        fs::create_dir_all(app.join("assets/game")).unwrap();
        fs::write(app.join("assets/game/default.xex"), b"x").unwrap();
        let folder = SetupFile { id: "game".into(), label: "Game".into(), kind: Some("folder".into()), destination: Some("assets".into()), ..Default::default() };
        // The copy inside the place it goes, and the app's own folder around it.
        assert!(place(&folder, &app.join("assets/game"), &app, false, &none).is_err());
        assert!(place(&folder, &app, &app, false, &none).is_err());
        assert!(app.join("assets/game/default.xex").is_file() && !app.join("assets (before Quiver)").exists());
    }

    #[test]
    fn looks_in_the_players_own_folders_first_and_deeper() {
        let dir = temp("own");
        let own = dir.join("Collection");
        let deep = own.join("Nintendo/N64/USA/Shooters/Rare");
        fs::create_dir_all(&deep).unwrap();
        fs::create_dir_all(dir.join("Downloads")).unwrap();
        fs::write(deep.join("GoldenEye 007 (USA).z64"), rom()).unwrap();
        fs::write(dir.join("Downloads/Banjo.z64"), rom()).unwrap();
        // The usual places include the player's folder too: what's in it is listed once, as theirs.
        let found = find(&rom_file("x"), std::slice::from_ref(&own), &[dir.join("Downloads"), dir.clone()], &[]);
        assert_eq!(found.len(), 2, "{found:?}");
        assert!(found[0].path.ends_with("GoldenEye 007 (USA).z64") && found[0].mine);
        assert!(found[1].path.ends_with("Banjo.z64") && !found[1].mine);
        // Five folders down is past where the usual places are looked in.
        assert!(find(&rom_file("x"), &[], &[own], &[]).is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn finds_copies_by_kind_where_players_keep_them() {
        let dir = temp("find");
        fs::create_dir_all(dir.join("Emulation/roms/n64")).unwrap();
        fs::create_dir_all(dir.join(".hidden")).unwrap();
        fs::create_dir_all(dir.join("apps/game")).unwrap();
        fs::write(dir.join("Emulation/roms/n64/Zelda (USA).Z64"), rom()).unwrap();
        fs::write(dir.join(".hidden/x.z64"), rom()).unwrap();
        fs::write(dir.join("apps/game/baserom.z64"), rom()).unwrap();
        fs::write(dir.join("notes.txt"), b"x").unwrap();
        let found = find(&rom_file("x"), &[], std::slice::from_ref(&dir), &[dir.join("apps")]);
        assert_eq!(found.len(), 1);
        assert!(found[0].path.ends_with("Zelda (USA).Z64"));
        fs::create_dir_all(dir.join("ps3/BLUS30443/PS3_GAME")).unwrap();
        fs::write(dir.join("ps3/BLUS30443/PS3_GAME/PARAM.SFO"), b"x").unwrap();
        let folder = SetupFile { kind: Some("folder".into()), contains: vec!["PS3_GAME/PARAM.SFO".into()], ..Default::default() };
        let found = find(&folder, &[], std::slice::from_ref(&dir), &[]);
        assert_eq!(found.len(), 1);
        assert!(found[0].path.ends_with("BLUS30443"));
    }

    /// A zip of `entries` (name, contents) at `path`.
    fn zip_of(path: &Path, entries: &[(&str, &[u8])]) {
        let mut w = zip::ZipWriter::new(fs::File::create(path).unwrap());
        for (name, data) in entries {
            w.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            w.write_all(data).unwrap();
        }
        w.finish().unwrap();
    }

    #[test]
    fn a_zipped_copy_is_unpacked_into_the_apps_folder_checked_and_put_in_place() {
        let dir = tempfile::tempdir().unwrap();
        let (app, kept) = (dir.path().join("app"), dir.path().join("roms"));
        fs::create_dir_all(&app).unwrap();
        fs::create_dir_all(&kept).unwrap();
        let archive = kept.join("Game (USA).zip");
        zip_of(&archive, &[("Game (USA)/Game (USA).z64", &rom()), ("Game (USA)/readme.txt", b"hi")]);
        let file = rom_file(&sha1_of(&rom()));
        assert!(packed(&file, &archive));
        let into = unpacked_dir(&file, &app).unwrap();
        let found = unpack(&file, &archive, &into).unwrap();
        assert_eq!(found.len(), 1, "{found:?}");
        let copy = PathBuf::from(&found[0].path);
        assert!(copy.starts_with(&into) && copy.ends_with("Game (USA).z64"));
        assert!(check(&file, &copy, &none).verified);
        let placed = place(&file, &copy, &app, false, &none).unwrap();
        // In place, the unpacked one goes: the place holds the copy itself.
        let placed = settle(&file, &copy, &app, placed).unwrap();
        assert_eq!(placed, app.join("baserom.us.z64"));
        assert_eq!(fs::read(&placed).unwrap(), rom());
        assert!(!into.exists());
        // No other copy unpacked: the folder they're unpacked into goes too, leaving the game's folder as it was.
        assert!(!app.join(UNPACKED).exists());
        // The player's archive is theirs: never touched.
        assert!(archive.is_file());
    }

    #[test]
    fn what_was_unpacked_goes_when_the_player_doesnt_go_on_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let app = dir.path().join("app");
        fs::create_dir_all(&app).unwrap();
        let archive = dir.path().join("game.zip");
        zip_of(&archive, &[("Game.z64", &rom()), ("docs/readme.txt", b"hi")]);
        let (file, other) = (rom_file(&sha1_of(&rom())), SetupFile { id: "other".into(), ..rom_file("x") });
        let into = unpacked_dir(&file, &app).unwrap();
        unpack(&file, &archive, &into).unwrap();
        // Another copy the app takes, unpacked too, stays.
        let theirs = unpacked_dir(&other, &app).unwrap();
        unpack(&other, &archive, &theirs).unwrap();
        // Read-only, as a RAR can unpack it: it goes all the same.
        let mut ro = fs::metadata(into.join("Game.z64")).unwrap().permissions();
        ro.set_readonly(true);
        fs::set_permissions(into.join("Game.z64"), ro).unwrap();
        // A file outside, linked from what was unpacked: the link goes, never the file.
        let outside = dir.path().join("keep.txt");
        fs::write(&outside, b"mine").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, into.join("docs/link")).unwrap();
        // The game's copy is in it: it stays.
        drop_unpacked(&file, &app, Some(&into.join("Game.z64"))).unwrap();
        assert!(into.join("Game.z64").is_file());
        drop_unpacked(&file, &app, Some(&dir.path().join("elsewhere.z64"))).unwrap();
        assert!(!into.exists());
        assert!(theirs.is_dir() && app.join(UNPACKED).is_dir());
        assert_eq!(fs::read(&outside).unwrap(), b"mine");
        // A copy from elsewhere placed in its stead: the one unpacked before for it goes, and the folder with the last.
        let elsewhere = dir.path().join("Other.z64");
        fs::write(&elsewhere, rom()).unwrap();
        assert_eq!(settle(&other, &elsewhere, &app, Some(app.join("x.z64"))), Some(app.join("x.z64")));
        assert!(!app.join(UNPACKED).exists());
        assert!(archive.is_file() && elsewhere.is_file() && app.is_dir());
        // Nothing unpacked: nothing to do.
        drop_unpacked(&file, &app, None).unwrap();
    }

    #[test]
    fn a_copy_the_game_is_only_told_of_stays_where_it_was_unpacked() {
        let dir = tempfile::tempdir().unwrap();
        let app = dir.path().join("app");
        fs::create_dir_all(&app).unwrap();
        let archive = dir.path().join("game.zip");
        zip_of(&archive, &[("game.iso", b"a disc image"), ("cover.jpg", b"x")]);
        let file = SetupFile { id: "disc".into(), label: "Disc".into(), flag: Some("--iso".into()), extensions: vec!["iso".into()], ..Default::default() };
        let found = unpack(&file, &archive, &unpacked_dir(&file, &app).unwrap()).unwrap();
        let copy = PathBuf::from(&found[0].path);
        let placed = place(&file, &copy, &app, false, &none).unwrap();
        assert_eq!(placed, None);
        assert_eq!(settle(&file, &copy, &app, placed), Some(copy.clone()));
        assert!(copy.is_file() && present(&file, &copy, &app, false));
        // A copy the player keeps unpacked is theirs as it was: placed nowhere.
        assert_eq!(settle(&file, &dir.path().join("game.iso"), &app, None), None);
    }

    #[test]
    fn an_archive_with_several_copies_or_none_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let app = dir.path().join("app");
        let file = rom_file("x");
        let into = unpacked_dir(&file, &app).unwrap();
        let archive = dir.path().join("set.zip");
        zip_of(&archive, &[("b (Europe).v64", &rom()), ("a (USA).z64", &rom()), ("__MACOSX/._a (USA).z64", b"x"), ("empty.z64", b"")]);
        let found = unpack(&file, &archive, &into).unwrap();
        let names: Vec<_> = found.iter().map(|f| Path::new(&f.path).file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["a (USA).z64", "b (Europe).v64"]);
        // Unpacking another clears away the one before; with no copy in it, nothing stays.
        zip_of(&archive, &[("manual.pdf", b"x")]);
        assert_eq!(unpack(&file, &archive, &into).unwrap_err(), "There's no .z64, .n64 or .v64 file in that compressed file.");
        assert!(!into.exists());
        fs::write(&archive, b"not a zip").unwrap();
        assert!(unpack(&file, &archive, &into).unwrap_err().starts_with("Couldn't unpack that compressed file"));
        assert!(!into.exists());
    }

    #[test]
    fn only_an_archive_the_app_doesnt_read_is_unpacked() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("Game.ZIP");
        fs::write(&archive, b"x").unwrap();
        assert!(packed(&rom_file("x"), &archive));
        let reads_zips = SetupFile { extensions: vec!["zip".into()], ..rom_file("x") };
        assert!(!packed(&reads_zips, &archive));
        let folder = SetupFile { kind: Some("folder".into()), ..Default::default() };
        assert!(!packed(&folder, &archive));
        assert!(!packed(&rom_file("x"), &dir.path().join("Game.z64")));
        for bad in ["", "../x", "a/b", ".x", "CON"] {
            assert!(unpacked_dir(&SetupFile { id: bad.into(), ..Default::default() }, dir.path()).is_err(), "{bad}");
        }
    }

    #[test]
    fn finds_zipped_copies_too() {
        let dir = temp("find-zipped");
        fs::write(dir.join("Zelda (USA).zip"), b"x").unwrap();
        fs::write(dir.join("Zelda (USA).7z"), b"x").unwrap();
        fs::write(dir.join("Zelda.txt"), b"x").unwrap();
        let found = find(&rom_file("x"), &[], std::slice::from_ref(&dir), &[]);
        assert_eq!(found.len(), 2, "{found:?}");
        let _ = fs::remove_dir_all(&dir);
    }
}
