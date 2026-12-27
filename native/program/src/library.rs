// SPDX-License-Identifier: GPL-3.0-only
//! The player's games, found in the files of the ROM folder. The files are only read, never changed, copied or unpacked
//! to disk. The results are stored, so that only new files are opened.

use crate::packed;
use crate::rom::{self, Copy, Facts};
use crate::store::{beside, Store, Trouble};
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, Read};
use std::ops::Bound;
use std::path::PathBuf;
use std::fs;

/// The key of the stored library. If it is lost, every file is read again.
pub const FILE: &str = "library.json";

const ENDINGS: [&str; 6] = [".md", ".gen", ".bin", ".smd", ".sgd", ".68k"];
const ARCHIVES: [&str; 2] = [".zip", ".7z"];
const MOST_FILES: usize = 50_000;
/// Folders found and not yet read.
pub const MOST_FOLDERS: usize = 10_000;
const MOST_DEEP: usize = 8;
const MOST_PATH: usize = 600;
pub const MOST_ROM: u64 = 32 << 20;
/// Limits for one archive: how many ROMs and how many bytes are examined.
const MOST_LOOKED: usize = 32;
const MOST_LOOKED_BYTES: u64 = 128 << 20;

#[derive(Clone, Debug, PartialEq)]
pub struct RomFile {
    /// Relative to the ROM folder, with forward slashes.
    pub path: String,
    pub size: u64,
}

pub trait RomFolder {
    /// Files that may hold a game, by name and size, without opening any.
    fn list(&self) -> io::Result<Vec<RomFile>>;
    fn read(&self, path: &str) -> io::Result<Vec<u8>>;
}

fn ends(name: &str, endings: &[&str]) -> bool {
    let name = name.to_ascii_lowercase();
    endings.iter().any(|e| name.ends_with(e))
}

/// Whether a file of this name and size can be a ROM or an archive.
pub fn may_hold_game(path: &str, size: u64) -> bool {
    path.len() <= MOST_PATH && (1..=MOST_ROM).contains(&size) && (ends(path, &ENDINGS) || ends(path, &ARCHIVES))
}

/// A ROM folder reached through the standard library.
pub struct Folder(pub PathBuf);

impl RomFolder for Folder {
    fn list(&self) -> io::Result<Vec<RomFile>> {
        let mut out = Vec::new();
        let (mut folders, mut seen) = (vec![(self.0.clone(), String::new(), 0)], 0);
        while let Some((at, prefix, deep)) = folders.pop().filter(|_| out.len() < MOST_FILES) {
            let entries = match fs::read_dir(&at) {
                // An unreadable subfolder does not hide the others.
                Err(_) if deep > 0 => continue,
                entries => entries?,
            };
            for entry in entries.flatten() {
                let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else { continue };
                let path = format!("{prefix}{name}");
                if kind.is_dir() && deep < MOST_DEEP && seen < MOST_FOLDERS {
                    seen += 1;
                    folders.push((entry.path(), format!("{path}/"), deep + 1));
                } else if kind.is_file() && out.len() < MOST_FILES {
                    let size = entry.metadata().map_or(0, |m| m.len());
                    if may_hold_game(&path, size) {
                        out.push(RomFile { path, size });
                    }
                }
            }
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    }

    fn read(&self, path: &str) -> io::Result<Vec<u8>> {
        if path.split('/').any(|part| part.is_empty() || part.starts_with("..") || part.contains(['\\', ':', '\0'])) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let path = self.0.join(path);
        if !fs::symlink_metadata(&path)?.is_file() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let mut bytes = Vec::new();
        fs::File::open(path)?.take(MOST_ROM + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > MOST_ROM {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        Ok(bytes)
    }
}

/// One copy of a game in one file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Held {
    pub game: String,
    pub plain: bool,
    pub title: String,
    pub version: String,
    pub note: String,
    pub extras: bool,
    pub rank: f64,
    /// SHA-1 of the ROM.
    pub mark: String,
    /// The id it had, or would have had, while the program did not know the game.
    #[serde(default)]
    pub unknown: String,
    /// Its name within the archive.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inside: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Looked {
    size: u64,
    held: Vec<Held>,
    /// Why the file holds no game, for the player.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    reason: String,
    /// Removed from the list by the player.
    #[serde(default)]
    left_out: bool,
}

/// Raised when files are recognised differently within one version of the app.
const RULES: u32 = 2;

#[derive(Default, Serialize, Deserialize)]
pub struct Library {
    /// The version of the app that examined the files, and `RULES`. Another version may know more games.
    looked_by: String,
    files: BTreeMap<String, Looked>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Game {
    pub id: String,
    pub title: String,
    pub plain: bool,
    /// The file's path and what it holds, best copy first. The first is played unless the player picks another.
    pub copies: Vec<(String, Held)>,
    pub left_out: bool,
}

impl Library {
    pub fn load(store: &Store) -> Library {
        let kept = store.get(FILE).ok().flatten();
        kept.and_then(|k| serde_json::from_slice(&k.bytes).ok()).unwrap_or_default()
    }

    /// A library of these files, none examined yet: `refresh` returns all that exist.
    pub fn of(paths: impl IntoIterator<Item = String>) -> Library {
        Library { files: paths.into_iter().map(|path| (path, Looked::default())).collect(), ..Default::default() }
    }

    pub fn to_write(&self) -> Vec<u8> {
        serde_json::to_vec(self).unwrap_or_default()
    }

    /// Takes the folder's listing, sorted by path, and returns the files to open: new and changed ones, or all of them after
    /// an update of the app. The list keeps its old entries until then.
    pub fn refresh(&mut self, listing: &[RomFile], version: &str) -> Vec<RomFile> {
        let version = format!("{version} {RULES}");
        if self.looked_by != version {
            self.looked_by = version;
            // No file in a listing has size 0, so one that cannot be read now is returned again the next time.
            self.files.values_mut().for_each(|looked| looked.size = 0);
        }
        self.files.retain(|path, _| listing.binary_search_by(|f| f.path.as_str().cmp(path)).is_ok());
        listing.iter().filter(|f| self.files.get(&f.path).is_none_or(|l| l.size != f.size)).cloned().collect()
    }

    /// Marks the files that hold this ROM as unchecked, so that `refresh` returns them even at the same size.
    pub fn doubt(&mut self, mark: &str) {
        for looked in self.files.values_mut().filter(|l| l.held.iter().any(|h| h.mark == mark)) {
            looked.size = 0;
        }
    }

    /// Every file that holds this ROM.
    pub fn with_mark(&self, mark: &str) -> Vec<(String, Held)> {
        let of = |(path, looked): (&String, &Looked)| {
            let held = looked.held.iter().find(|held| held.mark == mark)?;
            Some((path.clone(), held.clone()))
        };
        self.files.iter().filter_map(of).collect()
    }

    /// Identifies the games in one file and stores the result.
    pub fn look(&mut self, file: &RomFile, bytes: &[u8], games: &[Facts]) {
        let looked = look(file, bytes, games);
        let left_out = self.files.get(&file.path).is_some_and(|l| l.left_out);
        self.files.insert(file.path.clone(), Looked { left_out, ..looked });
    }

    /// The files whose paths begin with this, as they were last listed.
    pub fn under(&self, folder: &str) -> Vec<RomFile> {
        let below = self.files.iter().filter(|(path, _)| path.starts_with(folder));
        below.map(|(path, looked)| RomFile { path: path.clone(), size: looked.size }).collect()
    }

    /// Every file in the library.
    pub fn paths(&self) -> impl Iterator<Item = &str> {
        self.files.keys().map(String::as_str)
    }

    /// Files with nothing to play, and the reason.
    pub fn refused(&self) -> impl Iterator<Item = (&str, &str)> {
        self.files.iter().filter(|(_, l)| l.held.is_empty()).map(|(path, l)| (path.as_str(), l.reason.as_str()))
    }

    /// The games sorted by title, the best copy of each first.
    pub fn games(&self) -> Vec<Game> {
        let mut games: BTreeMap<&str, Game> = BTreeMap::new();
        for (path, looked) in &self.files {
            for held in &looked.held {
                let game = games.entry(&held.game).or_insert_with(|| Game {
                    id: held.game.clone(),
                    title: if held.plain { title_case(&held.title) } else { held.title.clone() },
                    plain: held.plain,
                    copies: Vec::new(),
                    left_out: true,
                });
                game.left_out &= looked.left_out;
                if !game.copies.iter().any(|(_, other)| other.mark == held.mark) {
                    game.copies.push((path.clone(), held.clone()));
                }
            }
        }
        let mut games: Vec<Game> = games.into_values().collect();
        for game in &mut games {
            game.copies.sort_by(|a, b| b.1.rank.total_cmp(&a.1.rank).then_with(|| dump_score(&b.0).cmp(&dump_score(&a.0))));
        }
        games.sort_by(|a, b| natural(title_key(&a.title), title_key(&b.title)));
        games
    }

    /// The ids of the games in a file, without those of which another file listed before it holds the same copy.
    pub fn games_of(&self, path: &str) -> Vec<String> {
        let Some(looked) = self.files.get(path) else { return Vec::new() };
        let first = |held: &&Held| {
            let mut before = self.files.range::<str, _>((Bound::Unbounded, Bound::Excluded(path)));
            !before.any(|(_, other)| other.held.iter().any(|h| h.mark == held.mark && h.game == held.game))
        };
        let games: BTreeSet<&String> = looked.held.iter().filter(first).map(|held| &held.game).collect();
        games.into_iter().cloned().collect()
    }

    /// Removes a game from the list, or puts it back. Its files and its saves stay.
    pub fn leave_out(&mut self, game: &str, out: bool) {
        for looked in self.files.values_mut().filter(|l| l.held.iter().any(|h| h.game == game)) {
            looked.left_out = out;
        }
    }
}

/// Reads a copy's ROM from its file. An error if the file no longer holds exactly that ROM.
pub fn open(held: &Held, file: &[u8]) -> Result<Vec<u8>, String> {
    let unpacked = held.inside.as_ref().map(|name| packed::read(file, name)).transpose()?;
    let rom = rom::cartridge(unpacked.as_deref().unwrap_or(file));
    if rom::sha1(&rom) != held.mark {
        return Err("it holds another cartridge now".into());
    }
    Ok(rom.into_owned())
}

fn held(copy: Copy, rom: &[u8], inside: Option<String>) -> Held {
    Held {
        plain: copy.known.is_none(),
        game: copy.id,
        title: copy.title,
        version: copy.version,
        note: copy.note,
        extras: copy.extras,
        rank: copy.rank,
        mark: rom::sha1(rom),
        unknown: rom::unknown_id(rom),
        inside,
    }
}

fn look(file: &RomFile, bytes: &[u8], games: &[Facts]) -> Looked {
    let mut looked = Looked { size: file.size, ..Default::default() };
    if !packed::is_archive(bytes) {
        let rom = rom::cartridge(bytes);
        match rom::classify(games, &rom) {
            Ok(copy) => looked.held.push(held(copy, &rom, None)),
            Err(reason) => looked.reason = reason,
        }
        return looked;
    }
    let mut entries = match packed::list(bytes) {
        Ok(entries) => entries,
        Err(reason) => return Looked { reason, ..looked },
    };
    entries.retain(|e| ends(&e.name, &ENDINGS) && !clutter(&e.name) && e.size <= MOST_ROM);
    entries.sort_by_key(|e| Reverse(dump_score(&e.name)));
    let mut work = 0;
    let fits = entries.iter().take(MOST_LOOKED).take_while(|entry| {
        work += entry.size;
        work <= MOST_LOOKED_BYTES
    });
    entries.truncate(fits.count());
    packed::read_each(bytes, &entries, &mut |entry, data| match data {
        Ok(data) => {
            let rom = rom::cartridge(&data);
            if let Ok(copy) = rom::classify(games, &rom) {
                looked.held.push(held(copy, &rom, Some(entry.name.clone())));
            }
        }
        Err(reason) => looked.reason = reason,
    });
    looked.held = best_of_each(std::mem::take(&mut looked.held), &file.path);
    if looked.held.is_empty() && looked.reason.is_empty() {
        looked.reason = "no Mega Drive ROM inside".into();
    }
    looked
}

/// True for files that macOS or a download tool leaves in archives.
fn clutter(name: &str) -> bool {
    name.split('/').any(|part| part.starts_with('.') || part == "__MACOSX")
}

/// The best copy of each known game among an archive's ROMs. Without a known game, the best-named ROM of each title,
/// limited to titles that match the archive's name if there are any, which leaves out hacks packed beside them.
fn best_of_each(mut all: Vec<Held>, archive: &str) -> Vec<Held> {
    let name = |h: &Held| h.inside.clone().unwrap_or_default();
    if all.iter().any(|h| !h.plain) {
        all.retain(|h| !h.plain);
    } else if all.iter().any(|h| title_part(&name(h)) == title_part(archive)) {
        all.retain(|h| title_part(&name(h)) == title_part(archive));
    }
    all.sort_by(|a, b| b.rank.total_cmp(&a.rank).then_with(|| dump_score(&name(b)).cmp(&dump_score(&name(a)))));
    let mut out: Vec<Held> = Vec::new();
    for held in all {
        let same = |o: &Held| if held.plain { title_part(&name(o)) == title_part(&name(&held)) } else { o.game == held.game };
        if !out.iter().any(same) {
            out.push(held);
        }
    }
    out
}

/// The title in a file name, without folder, extension and bracketed tags. All versions of a game share it.
fn title_part(name: &str) -> String {
    let file = name.rsplit('/').next().unwrap_or(name);
    let file = file.rsplit_once('.').filter(|(_, e)| (1..=4).contains(&e.len())).map_or(file, |(stem, _)| stem);
    file.split(['(', '[']).next().unwrap_or(file).trim().to_lowercase()
}

/// Scores a dump by the tags that ROM collections put in names: "[!]" is a good dump, "[b]" a bad one.
fn dump_score(name: &str) -> i32 {
    let file = name.rsplit('/').next().unwrap_or(name);
    let marks = |open: char, close: char| {
        let mut out = Vec::new();
        for part in file.split(open).skip(1) {
            out.extend(part.split_once(close).map(|(mark, _)| mark));
        }
        out
    };
    let mut score = 0;
    let (mut bad, mut translated, mut other) = (false, false, false);
    for mark in marks('[', ']') {
        let after = mark.get(1..).unwrap_or("");
        match mark.chars().next().map(|c| c.to_ascii_lowercase()) {
            Some('!') if mark.len() == 1 => score += 100,
            Some('t') if after.starts_with(['+', '-']) => translated = true,
            Some('b' | 'h' | 't' | 'f' | 'p' | 'o') => bad = true,
            Some('a') if after.bytes().all(|b| b.is_ascii_digit()) => other = true,
            _ => {}
        }
    }
    score -= if bad || translated { 200 } else { 0 };
    score -= if other { 20 } else { 0 };
    let round = marks('(', ')');
    let unfinished = ["beta", "proto", "demo", "sample"];
    if round.iter().any(|m| unfinished.iter().any(|u| m.to_ascii_lowercase().starts_with(u))) {
        score -= 120;
    }
    score + match round.first().copied().unwrap_or("") {
        "U" | "UE" | "JU" | "JUE" | "W" | "UEB" | "4" | "F" => 30,
        r if r.contains("USA") || r.contains("World") => 30,
        r if r == "E" || r.contains("Europe") => 20,
        r if r == "J" || r.contains("Japan") => 10,
        _ => 0,
    }
}

/// The title without a leading "The", for sorting.
pub fn title_key(title: &str) -> &str {
    title.get(..4).filter(|t| t.eq_ignore_ascii_case("the ")).map_or(title, |_| title[4..].trim_start())
}

/// Compares titles: numbers by value, letters ignoring case.
pub fn natural(a: &str, b: &str) -> std::cmp::Ordering {
    let parts = |s: &str| {
        let mut out: Vec<(u64, String)> = Vec::new();
        let mut in_number = false;
        for c in s.chars() {
            if let Some(digit) = c.to_digit(10) {
                if !in_number {
                    out.push((0, String::new()));
                }
                let last = out.last_mut().unwrap();
                last.0 = last.0.saturating_mul(10).saturating_add(digit as u64);
                in_number = true;
            } else {
                if in_number || out.is_empty() {
                    out.push((u64::MAX, String::new()));
                }
                out.last_mut().unwrap().1.extend(c.to_lowercase());
                in_number = false;
            }
        }
        out
    };
    parts(a).cmp(&parts(b)).then_with(|| a.cmp(b))
}

const SMALL: [&str; 17] = ["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "vs", "with", "&", ""];
const LETTERS: [&str; 28] = [
    "ATP", "BC", "DJ", "EA", "F1", "FIFA", "GP", "IMG", "MLB", "MLBPA", "MTV", "NBA", "NCAA", "NFL", "NHL", "PGA", "RBI", "TV", "TNT",
    "UFO", "UK", "US", "USA", "WCW", "WWF", "II", "III", "IV",
];

/// Converts a ROM header's title from capitals: "ECCO JUNIOR" becomes "Ecco Junior".
pub fn title_case(title: &str) -> String {
    if title.chars().any(char::is_lowercase) {
        return title.into();
    }
    let words: Vec<&str> = title.split(' ').collect();
    let roman = |w: &str| !w.is_empty() && w.chars().all(|c| "IVX".contains(c));
    let mut out = Vec::new();
    for (n, word) in words.iter().enumerate() {
        let small = word.to_lowercase();
        let after_break = n == 0 || words[n - 1].ends_with([':', '.', '-', '/']);
        let bare = word.trim_matches(|c: char| !c.is_alphanumeric());
        out.push(if LETTERS.contains(&bare) || roman(bare) {
            word.to_string()
        } else if SMALL.contains(&small.as_str()) && !after_break && n + 1 < words.len() {
            small
        } else {
            let mut capital = true;
            let written = word.chars().map(|c| {
                let shown = if capital { c.to_string() } else { c.to_lowercase().to_string() };
                capital = !(c.is_alphanumeric() || c == '\'' || c == '’');
                shown
            });
            written.collect()
        });
    }
    out.join(" ")
}

/// Result of `become_known`.
#[derive(Debug, Default, PartialEq)]
pub struct Moved {
    pub any: bool,
    /// Some of the saves are damaged or of a newer version, and stay where they are.
    pub unread: bool,
}

fn old_names_key(game: &str) -> String {
    format!("meta/old-names/{game}")
}

/// The ids under which a game's saves were kept before the program knew it (`become_known`).
pub fn old_names(store: &Store, game: &str) -> Vec<String> {
    let kept = store.get(&old_names_key(game)).ok().flatten();
    kept.map_or(Vec::new(), |kept| String::from_utf8_lossy(&kept.bytes).lines().map(str::to_string).collect())
}

/// Needed only to remove a game with its saves, so a failure does not stop the game.
fn note_old_name(store: &mut Store, old: &str, game: &str) {
    let mut names = old_names(store, game);
    if !names.iter().any(|name| name == old) {
        names.push(old.into());
        let _ = store.set(&old_names_key(game), names.join("\n").as_bytes());
    }
}

/// Puts the saves under a game's old names aside when the player removes the game with its saves: they are no longer read,
/// synced or exported, and do not come back with the game.
pub fn put_old_names_by(store: &mut Store, game: &str) -> Result<(), Trouble> {
    for old in old_names(store, game).iter().filter(|old| old.starts_with("rom-")) {
        for kind in ["save", "companion"] {
            for key in store.keys(&format!("{kind}/{old}/"))? {
                store.put_by(&key)?;
            }
        }
    }
    Ok(())
}

/// A device that did not know the game yet may have played on under its checksum id. What it saved after the game's newest
/// save here is laid beside that game's saves, and waits for a free slot (`Saves::place_earlier`).
fn lay_beside(store: &mut Store, old: &str, game: &str) -> Result<Moved, Trouble> {
    let (from, to) = (format!("save/{old}/"), format!("save/{game}/"));
    let mut newest = 0;
    for key in store.keys(&to)? {
        if let Ok(Some(kept)) = store.get(&key) {
            newest = newest.max(kept.time);
        }
    }
    for key in store.keys(&from)? {
        let name = &key[from.len()..];
        if !(name == "battery.bin" || name.starts_with("exit") || name.starts_with("state")) {
            continue;
        }
        if let Some(kept) = store.get(&key).ok().flatten().filter(|kept| kept.time > newest) {
            // If there is no room, the originals are still there for the next start.
            let _ = store.bring(&beside(&format!("{to}{name}")), &kept.bytes, Some(kept.time));
        }
    }
    Ok(Moved::default())
}

/// When a later version of the app recognises a ROM, copies the saves made under its checksum id to the game's id. The
/// originals stay. If the game already has other saves, these stay too (`lay_beside`). An interrupted copy is completed the
/// next time.
pub fn become_known(store: &mut Store, rom: &[u8], game: &str) -> Result<Moved, Trouble> {
    let old = rom::unknown_id(rom);
    if !store.keys(&format!("save/{old}/"))?.is_empty() {
        note_old_name(store, &old, game);
    }
    let mut moves = Vec::new();
    let (mut unread, mut done) = (false, false);
    for kind in ["save", "companion"] {
        let (from, to) = (format!("{kind}/{old}/"), format!("{kind}/{game}/"));
        let mut there = store.keys(&to)?;
        for key in store.keys(&from)? {
            let kept = match store.get(&key) {
                Err(Trouble::Damaged | Trouble::Newer) => {
                    unread = true;
                    continue;
                }
                kept => kept?,
            };
            let Some(kept) = kept else { continue };
            let to = format!("{to}{}", &key[from.len()..]);
            if let Some(at) = there.iter().position(|k| *k == to) {
                there.remove(at);
                done = true;
                let same = match store.get(&to) {
                    Err(Trouble::Damaged | Trouble::Newer) => false,
                    here => here?.is_some_and(|here| here.bytes == kept.bytes),
                };
                if !same {
                    return lay_beside(store, &old, game);
                }
            } else {
                moves.push((to, kept));
            }
        }
        if !there.is_empty() {
            return lay_beside(store, &old, game);
        }
    }
    // In the order they were made, so that the newest also gets the highest number.
    moves.sort_by_key(|(_, kept)| (kept.number, kept.time));
    for (to, kept) in &moves {
        store.set_proved(to, &kept.bytes, None, Some(kept.time))?;
    }
    let any = !moves.is_empty();
    // Reported once: not again when everything readable has been copied already.
    Ok(Moved { any, unread: unread && (any || !done) })
}
