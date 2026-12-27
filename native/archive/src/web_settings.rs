// SPDX-License-Identifier: GPL-3.0-only
//! The WebView's localStorage, where the Android app kept its settings.
//!
//! One LevelDB holds all origins. A setting's key is `_`, the origin, a zero byte and the name; names and values begin
//! with a byte that gives their encoding. A newer WebView may have a SQLite database (`web_sqlite`); if there is one, it
//! is used.

use std::path::Path;

use crate::leveldb::{LevelDb, Tail};
use crate::{damaged, sqlite, web_sqlite, Refusal, Result};

pub const ANDROID: &str = "https://appassets.androidplatform.net";

/// Every setting of one origin, sorted by name. `profile` is the folder with the WebView's storage.
pub fn read(profile: &Path, origin: &str, tail: Tail) -> Result<Vec<(String, String)>> {
    let newer = profile.join("LocalStorage");
    if !sqlite::is_sqlite(&newer)? {
        return in_leveldb(&profile.join("Local Storage/leveldb"), origin, tail);
    }
    let stored = web_sqlite::settings(&newer, origin)?;
    let mut out = stored.iter().map(|(name, value)| Ok((text(name)?, text(value)?))).collect::<Result<Vec<_>>>()?;
    out.sort();
    Ok(out)
}

fn in_leveldb(folder: &Path, origin: &str, tail: Tail) -> Result<Vec<(String, String)>> {
    let store = LevelDb::open(folder, "leveldb.BytewiseComparator", tail)?;
    let start = [b"_", origin.as_bytes(), b"\0"].concat();
    let mut version = None;
    let mut out = Vec::new();
    store.each(
        |key| key == b"VERSION" || key.starts_with(&start),
        |key, value| {
            match key.strip_prefix(&start[..]) {
                Some(name) => out.push((text(name)?, text(value)?)),
                None => version = Some(value.to_vec()),
            }
            Ok(())
        },
    )?;
    match version.as_deref() {
        Some(b"1") => {}
        // A WebView that never stored a setting leaves the store empty.
        None if out.is_empty() => {}
        None => return damaged("the settings store does not say its version"),
        Some(other) => {
            let number = std::str::from_utf8(other).ok().and_then(|text| text.parse().ok());
            return Err(Refusal::OtherVersion("the settings store", number.unwrap_or(0)));
        }
    }
    out.sort();
    Ok(out)
}

fn text(stored: &[u8]) -> Result<String> {
    match stored.split_first() {
        Some((0, rest)) if rest.len() % 2 == 0 => {
            let units: Vec<u16> = rest.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
            String::from_utf16(&units).or_else(|_| damaged("broken text in the settings store"))
        }
        // Latin-1: the first 256 code points of Unicode.
        Some((1, rest)) => Ok(rest.iter().map(|byte| char::from(*byte)).collect()),
        _ => damaged("a setting is written in no known way"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::made;

    #[test]
    fn both_ways_of_writing_text() {
        let profile = made::folder("settings");
        let folder = made::folder("settings/Local Storage/leveldb");
        let order = "leveldb.BytewiseComparator";
        made::store(
            &folder,
            order,
            &[(b"VERSION", Some(b"1")), (b"_https://a\0\x01zoom", Some(b"\x01\x34")), (b"_https://ab\0\x01zoom", Some(b"\x01\x39"))],
            &[&[(b"_https://a\0\0n\0", Some(b"\0\xe9\0\x3d\xd8\x00\xde")), (b"_https://a\0\x01m", Some(b"\x01\xe9"))]],
        );
        let wanted = [("m", "é"), ("n", "é😀"), ("zoom", "4")].map(|(name, value)| (name.to_owned(), value.to_owned()));
        assert_eq!(read(&profile, "https://a", Tail::Refuse).unwrap(), wanted);
        made::store(&folder, order, &[(b"VERSION", Some(b"2"))], &[]);
        assert!(matches!(read(&profile, "https://a", Tail::Refuse), Err(Refusal::OtherVersion(_, 2))));
    }

    #[test]
    fn a_store_in_sqlite() {
        let profile = made::folder("settings-sqlite");
        let path = profile.join("LocalStorage");
        let _ = std::fs::remove_file(&path);
        let db = rusqlite::Connection::open(&path).unwrap();
        db.execute_batch(
            "CREATE TABLE meta(key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY, value LONGVARCHAR);
             INSERT INTO meta VALUES('version', 1), ('last_compatible_version', 1);
             CREATE TABLE maps(row_id INTEGER PRIMARY KEY AUTOINCREMENT, storage_key BLOB NOT NULL, last_accessed INTEGER,
               last_modified INTEGER, total_size INTEGER);
             INSERT INTO maps(storage_key) VALUES(CAST('https://other/' AS BLOB)), (CAST('https://a/' AS BLOB));
             CREATE TABLE map_entries(map_id INTEGER NOT NULL, value_compression_type INTEGER NOT NULL, key BLOB NOT NULL,
               value BLOB NOT NULL, PRIMARY KEY(map_id, key)) WITHOUT ROWID;
             INSERT INTO map_entries VALUES(1, 0, x'017a', x'0139'), (2, 0, x'017a', x'0134'), (2, 2, x'016d', x'020401e9');",
        )
        .unwrap();
        drop(db);
        let wanted = [("m", "é"), ("z", "4")].map(|(name, value)| (name.to_owned(), value.to_owned()));
        assert_eq!(read(&profile, "https://a", Tail::Refuse).unwrap(), wanted);
    }
}
