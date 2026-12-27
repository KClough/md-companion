// SPDX-License-Identifier: GPL-3.0-only
//! `mdcompanion.cfg`, the text file beside the PC program: the folders of ROMs, saves and settings, and default values for
//! some settings. A change rewrites only its own line; notes, order and unknown lines stay.

use crate::settings::setting;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

pub const NAME: &str = "mdcompanion.cfg";
/// The key and default name of each folder: ROMs, saves, settings.
pub const FOLDERS: [(&str, &str); 3] = [("roms", "ROMs"), ("saves", "Saves"), ("settings", "Settings")];
/// The settings whose default the file can change, with a note for each.
const STARTING: [(&str, &str); 9] = [
    ("volume", "sound: 0 (off), 0.25, 0.5, 1 (full)"),
    ("scaling", "fit (as big as fits) or whole (whole pixels only)"),
    ("filter", "picture filter: sharp, sharp-bilinear, bilinear, scale2x, xbr"),
    ("effect", "screen effect: none, scanlines, crt"),
    ("console", "console: auto, 60 (60 Hz), 50 (50 Hz), japan"),
    ("rewind", "minutes of rewind kept: 0 (off), 0.25, 0.5, 1, 2, 5"),
    ("autosave", "autosave every 0 (off), 1, 5 or 10 minutes"),
    ("exitsave", "save a state when a game is left: off, on"),
    ("exitload", "load that state when the game starts again: off, on"),
];

/// The file written on the first start.
pub fn first_text() -> String {
    let mut out = String::from(
        "# MD Companion settings. Plain text: edit it with any text editor while the program is closed.\n\
         # A line is \"key = value\"; a line starting with # is a note. The program reads this file at every\n\
         # start and changes only the line it means to: notes, order and lines it does not know stay.\n\n\
         # Where the program keeps things: a path is relative to this file's folder, or absolute.\n\
         # A missing folder is made at the start.\n\
         #   roms      the game files (ROMs) the game list is made from\n\
         #   saves     the games' saves, saved states, autosaves and the companions' records\n\
         #   settings  settings, the window's place and layouts\n[folders]\n",
    );
    for (key, folder) in FOLDERS {
        out += &format!("{key} = {folder}\n");
    }
    out += "\n# Each game starts with these until one is changed in the program's own menu (that choice is kept\n\
            # in the Settings folder). Delete a line to go back to the program's own default.\n[defaults]\n";
    for (key, note) in STARTING {
        out += &format!("# {note}\n{key} = {}\n", setting(key).normal);
    }
    out
}

#[derive(Debug, Default, PartialEq)]
pub struct Portable {
    /// In the order of `FOLDERS`.
    pub folders: [PathBuf; 3],
    /// For `Settings::start_with`, by their stored names.
    pub starting: BTreeMap<String, String>,
    /// Lines that were not understood, to be shown in one short message.
    pub skipped: Vec<String>,
}

fn section(line: &str) -> Option<String> {
    Some(line.strip_prefix('[')?.strip_suffix(']')?.trim().to_lowercase())
}

fn key_value(line: &str) -> Option<(String, &str)> {
    let (key, value) = line.split_once('=')?;
    let key = key.trim();
    let good = key.starts_with(|c: char| c.is_ascii_alphabetic()) && key.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c));
    good.then(|| (key.to_lowercase(), value.trim()))
}

/// Parses the file's text; `beside` is the folder it is in.
pub fn read(text: &str, beside: &Path) -> Portable {
    let mut out = Portable { folders: FOLDERS.map(|(_, folder)| beside.join(folder)), ..Default::default() };
    let mut current = String::new();
    for (n, line) in text.lines().map(str::trim).enumerate() {
        if line.is_empty() || line.starts_with(['#', ';']) {
            continue;
        }
        if let Some(name) = section(line) {
            current = name;
            continue;
        }
        let understood = key_value(line).is_some_and(|(key, value)| match current.as_str() {
            "folders" => {
                let folder = FOLDERS.iter().position(|(k, _)| *k == key).filter(|_| !value.is_empty());
                if let Some(folder) = folder {
                    out.folders[folder] = beside.join(value);
                }
                folder.is_some()
            }
            "defaults" => {
                let known = STARTING.iter().any(|(k, _)| *k == key) && setting(&key).choices.iter().any(|(v, _)| *v == value);
                if known {
                    out.starting.insert(format!("sfp.{key}"), value.into());
                }
                known
            }
            // Another version may know the section.
            _ => true,
        });
        if !understood {
            out.skipped.push(format!("line {}: {line}", n + 1));
        }
    }
    out
}

/// The text with one line changed, or added at the end of its section.
pub fn with_line(text: &str, name: &str, key: &str, value: &str) -> String {
    let mut lines: Vec<String> = text.lines().map(String::from).collect();
    let new = format!("{key} = {value}");
    let mut current = String::new();
    let mut after = None;
    for n in 0..lines.len() {
        let line = lines[n].trim();
        if let Some(found) = section(line) {
            current = found;
            if current == name {
                after = Some(n);
            }
        } else if current == name && !line.starts_with(['#', ';']) {
            if let Some((found, _)) = key_value(line) {
                if found == key {
                    lines[n] = new;
                    return lines.join("\n") + "\n";
                }
                after = Some(n);
            }
        }
    }
    match after {
        Some(n) => lines.insert(n + 1, new),
        None => lines.extend([String::new(), format!("[{name}]"), new]),
    }
    lines.join("\n") + "\n"
}
