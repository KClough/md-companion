// SPDX-License-Identifier: GPL-3.0-only
//! The WebView's storage in SQLite: IndexedDB in databases created with Chromium 150 or later, and localStorage where
//! that is switched on. A store that was in LevelDB may also have been moved.
//!
//! The tables are defined in Chromium's `content/browser/indexed_db/instance/sqlite/database_connection.cc`, the names
//! of the files in `content/browser/indexed_db/file_path_util.cc`, the encoding of keys in
//! `content/browser/indexed_db/indexed_db_leveldb_coding.cc`; those of localStorage in
//! `components/services/storage/dom_storage/sqlite`.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use crate::bytes::Bytes;
use crate::kept::{self, Kept};
use crate::sqlite::{Field, Row, Sqlite};
use crate::web_store::{self, Value};
use crate::{damaged, read_file, snappy, Refusal, Result};

/// The file name of the app's database: the SHA-256 of the database's name, in Base32.
pub const FILE: &str = "KTFW5R5RUZJEHV7SWEEWDBJMFSHP62NZ2EJ2CWBAZPXGK6AMLYPQ";
/// The newest known schema versions of IndexedDB's database and of localStorage's.
const INDEXED_DB_VERSION: u64 = 2;
const LOCAL_STORAGE_VERSION: u64 = 1;
const WHAT: &str = "the web view's store";

pub struct Files {
    db: Sqlite,
    path: PathBuf,
    table: i64,
}

fn check_version(db: &Sqlite, known: u64, what: &'static str) -> Result<()> {
    match db.meta("last_compatible_version")?.and_then(|n| n.parse().ok()) {
        Some(version) if version <= known => Ok(()),
        Some(version) => Err(Refusal::OtherVersion(what, version)),
        None => damaged(format!("{what} does not say its version")),
    }
}

/// Decompresses a value. Both databases use the same numbers for their compression types.
fn unpack(kind: i64, bytes: &[u8]) -> Result<Vec<u8>> {
    match kind {
        0 => Ok(bytes.to_vec()),
        2 => snappy::unpack(bytes, kept::LARGEST),
        // Zstandard, which only Chromium on desktop uses.
        other => Err(Refusal::OtherVersion("the packing of a value", other as u64)),
    }
}

impl Files {
    pub fn open(path: &Path, database: &str, table: &str) -> Result<Files> {
        let db = Sqlite::open(path)?;
        check_version(&db, INDEXED_DB_VERSION, WHAT)?;
        if let Some(version) = db.meta("idb_version")?.filter(|version| version != "1") {
            return Err(Refusal::OtherVersion("the app's store", version.parse().unwrap_or(0)));
        }
        let utf16 = |text: &str| text.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<u8>>();
        let mut found = Vec::new();
        db.each("object_stores", |row| {
            let row = row?;
            if row.bytes("name")? == utf16(table) {
                found.push(row.int("id")?);
            }
            Ok(())
        })?;
        match found[..] {
            [table] => Ok(Files { db, path: path.into(), table }),
            _ => damaged(format!("the database {database} has no table of files")),
        }
    }

    /// Calls `give` with each key and its row. What cannot be read has an empty key.
    fn entries(&self, mut give: impl FnMut(&str, Result<Row>) -> Result<()>) -> Result<()> {
        self.db.each("records", |row| {
            let read = |row: &Row| Ok::<_, Refusal>((row.int("object_store_id")?, name(row.bytes("key")?)?));
            match row.and_then(|row| read(&row).map(|(table, name)| (table, name, row))) {
                Ok((table, name, row)) if table == self.table => give(&name, Ok(row)),
                Ok(_) => Ok(()),
                Err(why) => give("", Err(why)),
            }
        })
    }

    pub fn keys(&self) -> Result<Vec<String>> {
        let mut out = Vec::new();
        self.entries(|name, row| Ok(if row.is_ok() { out.push(name.into()) }))?;
        Ok(out)
    }

    pub fn each(&self, wanted: &dyn Fn(&str) -> bool, give: &mut dyn FnMut(&str, Result<Kept>) -> Result<()>) -> Result<()> {
        // Values stored outside their row, as in a store moved from LevelDB, by rowid.
        let mut outside = HashMap::new();
        self.entries(|name, row| {
            let row = match row {
                Ok(row) if wanted(name) => row,
                Ok(_) => return Ok(()),
                Err(why) => return give(name, Err(why)),
            };
            let value = (|| web_store::open_value(&unpack(row.int("compression_type")?, row.bytes("value")?)?))();
            match value {
                Ok(Value::Here(bytes, saved_at)) => give(name, Ok(Kept { key: name.into(), saved_at, bytes })),
                Ok(Value::Outside { size, index }) => {
                    outside.insert(row.int("row_id")?, (name.to_string(), size, index as usize));
                    Ok(())
                }
                Err(why) => give(name, Err(why)),
            }
        })?;
        if outside.is_empty() {
            return Ok(());
        }
        let mut places: HashMap<i64, Vec<(i64, i64)>> = HashMap::new();
        self.db.each("blob_references", |row| {
            let read = |row: Row| Ok((row.int("record_row_id")?, (row.int("row_id")?, row.int("blob_row_id")?)));
            if let Some((entry, place)) = readable(row.and_then(read))? {
                places.entry(entry).or_default().push(place);
            }
            Ok(())
        })?;
        let mut asked = HashMap::new();
        for (entry, (name, size, index)) in outside {
            let mut places = places.remove(&entry).unwrap_or_default();
            places.sort_unstable();
            match places.get(index) {
                Some((_, blob)) => drop(asked.insert(*blob, (name, size))),
                None => give(&name, damaged("a large value has no place"))?,
            }
        }
        self.large(asked, give)
    }

    /// Large values: in a row of `blobs`, continued in `overflow_blob_chunks`, or still in a file.
    fn large(&self, mut asked: HashMap<i64, (String, u64)>, give: &mut dyn FnMut(&str, Result<Kept>) -> Result<()>) -> Result<()> {
        let mut finish = |(name, size): (String, u64), bytes: Result<Vec<u8>>| {
            let read = |bytes: Vec<u8>| match web_store::open_value(&bytes)? {
                _ if bytes.len() as u64 != size => damaged("a large value has the wrong size"),
                Value::Here(bytes, saved_at) => Ok(Kept { key: name.clone(), saved_at, bytes }),
                Value::Outside { .. } => damaged("a large value says that it lies elsewhere"),
            };
            give(&name, bytes.and_then(read))
        };
        let mut begun = HashMap::new();
        self.db.each("blobs", |row| {
            let Some((number, row)) = readable(row.and_then(|row| Ok((row.int("row_id")?, row))))? else { return Ok(()) };
            let Some((name, size)) = asked.remove(&number) else { return Ok(()) };
            match row.get("bytes") {
                Some(Field::Bytes(bytes)) if bytes.len() as u64 >= size => finish((name, size), Ok(bytes.clone())),
                Some(Field::Bytes(bytes)) => Ok(drop(begun.insert(number, (name, size, vec![(0, bytes.clone())])))),
                _ => finish((name, size), self.file(number)),
            }
        })?;
        let mut room = HashMap::new();
        if !begun.is_empty() {
            self.db.each("overflow_blob_chunks", |row| {
                let read = |row: Row| Ok((row.int("blob_row_id")?, (row.int("chunk_index")?, row.bytes("bytes")?.to_vec())));
                if let Some((number, part)) = readable(row.and_then(read))? {
                    let room = room.entry(number).or_insert(kept::LARGEST as usize);
                    // Without the rest it is refused as damaged.
                    if let Some(left) = room.checked_sub(part.1.len() + 64) {
                        *room = left;
                        begun.entry(number).and_modify(|(_, _, parts)| parts.push(part));
                    }
                }
                Ok(())
            })?;
        }
        for (_, (name, size, mut parts)) in begun {
            parts.sort();
            finish((name, size), Ok(parts.into_iter().flat_map(|part| part.1).collect()))?;
        }
        for (_, asked) in asked {
            finish(asked, damaged("a large value is gone"))?;
        }
        Ok(())
    }

    fn file(&self, number: i64) -> Result<Vec<u8>> {
        let mut folder = self.path.as_os_str().to_owned();
        folder.push("_");
        read_file(&PathBuf::from(folder).join(format!("{number:x}")), kept::LARGEST, "a large value")
    }
}

/// Leaves out a damaged row: the value that needed it is then reported by its name. An I/O error ends the read, because
/// it may be temporary.
fn readable<T>(row: Result<T>) -> Result<Option<T>> {
    match row {
        Ok(row) => Ok(Some(row)),
        Err(why @ Refusal::Io(_)) => Err(why),
        Err(_) => Ok(None),
    }
}

/// Decodes a string key: a type byte, one to three bytes for each UTF-16 unit, and a zero.
fn name(key: &[u8]) -> Result<String> {
    const TEXT: u8 = 0x30;
    let mut from = Bytes::new(key, WHAT);
    if from.u8()? != TEXT {
        return damaged("a name in the app's store is no text");
    }
    let mut out = Vec::new();
    loop {
        out.push(match from.u8()? {
            0 => break,
            one @ 1..=0x7f => u16::from(one) - 1,
            high @ 0x80..=0xbf => u16::from(high & 0x3f) << 8 | u16::from(from.u8()?),
            0xff => u16::from(from.u8()?) << 8 | u16::from(from.u8()?),
            _ => return damaged("broken text in the web view's store"),
        });
    }
    match String::from_utf16(&out) {
        Ok(name) if from.left() == 0 => Ok(name),
        _ => damaged("broken text in the web view's store"),
    }
}

/// Every setting of one origin, names and values still encoded.
pub fn settings(path: &Path, origin: &str) -> Result<Vec<(Vec<u8>, Vec<u8>)>> {
    let db = Sqlite::open(path)?;
    check_version(&db, LOCAL_STORAGE_VERSION, "the settings store")?;
    let mut maps = HashSet::new();
    db.each("maps", |row| {
        let row = row?;
        if row.bytes("storage_key")?.strip_suffix(b"/").unwrap_or(row.bytes("storage_key")?) == origin.as_bytes() {
            maps.insert(row.int("row_id")?);
        }
        Ok(())
    })?;
    let mut out = Vec::new();
    db.each("map_entries", |row| {
        let row = row?;
        if maps.contains(&row.int("map_id")?) {
            out.push((row.bytes("key")?.to_vec(), unpack(row.int("value_compression_type")?, row.bytes("value")?)?));
        }
        Ok(())
    })?;
    Ok(out)
}
