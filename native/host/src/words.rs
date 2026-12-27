// SPDX-License-Identifier: GPL-3.0-only
//! Removes personal data from text about a player's device.

use std::fmt::Write;

const ENDS: [&str; 24] = [
    "md", "gen", "bin", "smd", "sgd", "68k", "zip", "7z", "mdc", "json", "txt", "png", "cfg", "log", "rs", "java", "so", "apk", "tmp", "partial",
    "kept1", "kept2", "before", "damaged",
];

/// Shortens every path to its file name, or to nothing if it does not clearly end in a file: a folder can bear a person's
/// name. Folder names can contain spaces, so everything up to the last slash goes.
pub fn without_folders(text: &str) -> String {
    let mut out = String::new();
    let mut before = None;
    for (at, c) in text.char_indices() {
        let rest = &text[at..];
        let fresh = !before.is_some_and(|b: char| b.is_ascii_alphanumeric() || "/\\.…".contains(b));
        let mut signs = rest.chars();
        let begins = match (signs.next(), signs.next(), signs.next()) {
            (Some('/'), Some(next), _) => next != '/' && !next.is_whitespace(),
            (Some('\\'), Some('\\'), _) => true,
            (Some(drive), Some(':'), Some('/' | '\\')) => drive.is_ascii_alphabetic(),
            _ => rest.starts_with("content://") || rest.starts_with("file://"),
        };
        if !(fresh && begins) {
            out.push(c);
            before = Some(c);
            continue;
        }
        let end = rest.find(['"', '|', '<', '>']).unwrap_or(rest.len());
        let (path, after) = rest.split_at(end);
        let name = &path[path.rfind(['/', '\\']).map_or(0, |slash| slash + 1)..];
        let length = name.find(|c: char| c.is_whitespace() || "'(),:%".contains(c)).unwrap_or(name.len());
        let (file, more) = name.split_at(length);
        // Only what the program reads or writes: a folder can be named "jo.doe".
        let is_file = file.rsplit_once('.').is_some_and(|(stem, end)| !stem.is_empty() && ENDS.contains(&end.to_ascii_lowercase().as_str()));
        out.push('…');
        if is_file {
            let _ = write!(out, "/{file}{more}");
        }
        return out + &without_folders(after);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_folder_is_named() {
        let place = concat!("could not read C", r":\Users\Jo Doe\Rom.md: gone");
        assert_eq!(without_folders(place), "could not read …/Rom.md: gone");
        assert_eq!(without_folders("content://x/tree/primary%3AJo | 16/9 and a/b"), "…| 16/9 and a/b");
        assert_eq!(without_folders("/storage/Jo Doe/saves"), "…");
        assert_eq!(without_folders("/storage/jo.doe"), "…");
    }
}
