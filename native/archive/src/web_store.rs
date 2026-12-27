// SPDX-License-Identifier: GPL-3.0-only
//! The WebView's IndexedDB, where the Android app kept every file. Read a copy, or while the WebView is not running.
//!
//! Chromium's `content/browser/indexed_db/docs/leveldb_coding_scheme.md` describes the keys. A large value is in a file
//! of its own (a blob) beside the store, and any value may be compressed with Snappy. A transaction is several writes to
//! the store, with an undo log until it is committed (`components/services/storage/indexed_db/scopes/README.md`).
//!
//! Newer WebViews create new stores in SQLite (`web_sqlite`). If there is one in LevelDB, it is used, as the WebView
//! itself does.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use crate::bytes::Bytes;
use crate::json::Value as JsonValue;
use crate::kept::{self, Kept};
use crate::leveldb::{LevelDb, Tail};
use crate::{damaged, read_file, read_json, script_value, snappy, sums, web_sqlite, Refusal, Result};

/// The folder names of the Android app's page begin with this.
pub const ANDROID: &str = "https_appassets.androidplatform.net_0";

const WHAT: &str = "the web view's store";
const COMPARATOR: &str = "idb_cmp1";
/// The newest known schema version.
const SCHEMA_VERSION: u64 = 5;
/// Key prefixes: the metadata of the whole store, and the scopes of transactions in progress.
const METADATA: [u8; 4] = [0, 0, 0, 0];
const SCOPES: [u8; 5] = [0, 0, 0, 0, 50];
const DATABASE: &str = "psc-standalone";
const DATABASE_VERSION: u64 = 1;
const TABLE: &str = "files";
/// Index numbers with a meaning of their own: an object store's values, and the blobs of its large values.
const VALUES: u8 = 1;
const BLOBS: u8 = 3;

pub struct WebStore {
    files: Files,
    keys: Vec<String>,
    /// What an interrupted import had replaced: by key, the key of the old save's copy and its time.
    replaced: HashMap<String, (String, Option<u64>)>,
    /// What it had added.
    added: HashSet<String>,
    /// Settings of an import whose saves were all written, still to be applied.
    pub settings: Vec<(String, String)>,
}

enum Files {
    LevelDb(InLevelDb),
    Sqlite(web_sqlite::Files),
}

struct InLevelDb {
    store: LevelDb,
    blobs: PathBuf,
    database: u64,
    table: u64,
}

impl WebStore {
    /// Opens the store of one origin (`ANDROID`) in the WebView's `IndexedDB` folder. The blobs are not checked yet.
    pub fn open(folder: &Path, origin: &str, tail: Tail) -> Result<WebStore> {
        let older = folder.join(format!("{origin}.indexeddb.leveldb"));
        let newer = folder.join(origin).join(web_sqlite::FILE);
        let (files, mut keys) = match older.is_dir().then(|| InLevelDb::open(&older, folder, origin, tail)) {
            Some(Err(Refusal::NotThis(_))) | None if newer.is_file() => {
                let files = web_sqlite::Files::open(&newer, DATABASE, TABLE)?;
                let keys = files.keys()?;
                (Files::Sqlite(files), keys)
            }
            Some(opened) => opened.map(|(files, keys)| (Files::LevelDb(files), keys))?,
            None => return Err(Refusal::NotThis("a web view's store of the app")),
        };
        keys.sort();
        let mut out = WebStore { files, keys, replaced: HashMap::new(), added: HashSet::new(), settings: Vec::new() };
        out.undo_import()?;
        Ok(out)
    }

    /// Every key, sorted: the player's (`kept::PARTS`) and the device's (`rom/`, `game/`, `meta/`).
    pub fn keys(&self) -> &[String] {
        &self.keys
    }

    /// Calls `give` with the wanted files and their keys, in no particular order. The bytes are as the app stored them;
    /// `kept::check` tells whether a save can be whole. A damaged part of the store has an empty key.
    pub fn each(&self, wanted: impl Fn(&str) -> bool, mut give: impl FnMut(&str, Result<Kept>) -> Result<()>) -> Result<()> {
        let copies: HashMap<&str, (&str, Option<u64>)> =
            self.replaced.iter().map(|(key, (copy, at))| (copy.as_str(), (key.as_str(), *at))).collect();
        let taken = |key: &str| match copies.get(key) {
            Some((of, _)) => wanted(of),
            None => wanted(key) && !self.replaced.contains_key(key) && !self.added.contains(key),
        };
        self.files.each(&taken, &mut |key, kept| match copies.get(key) {
            Some((of, at)) => give(of, kept.map(|kept| Kept { key: of.to_string(), saved_at: *at, ..kept })),
            None => give(key, kept),
        })
    }

    /// The app wrote a journal before an import touched a save, and removed it at the end. The state "undo" means that
    /// the import was interrupted: the old saves count, except for a game that was played since. "done" means that all
    /// saves were written and only the settings may be missing.
    fn undo_import(&mut self) -> Result<()> {
        const LIST: &str = "import/list";
        let mut list = None;
        self.files.each(&|key| key == LIST, &mut |key, kept| Ok(if key == LIST { list = Some(kept) }))?;
        let Some(list) = list else { return Ok(()) };
        let list = list.and_then(|list| read_json(&list.bytes)).map_err(|why| match why {
            Refusal::Io(_) => why,
            _ => Refusal::StoppedImport,
        })?;
        if list.get("state").and_then(JsonValue::text) == Some("done") {
            if let Some(JsonValue::Record(settings)) = list.get("settings") {
                let text = |(name, value): &(String, JsonValue)| Some((name.clone(), value.text()?.to_string()));
                self.settings = settings.iter().filter_map(text).collect();
            }
        }
        if list.get("state").and_then(JsonValue::text) != Some("undo") {
            return Ok(());
        }
        let Some(JsonValue::List(items)) = list.get("items") else { return Err(Refusal::StoppedImport) };
        let items: Vec<Item> = items.iter().map(Item::read).collect::<Option<_>>().ok_or(Refusal::StoppedImport)?;
        let named: HashSet<&str> = items.iter().flat_map(|item| [Some(item.key), item.old.map(|old| old.0)]).flatten().collect();
        let mut there: HashMap<String, (String, Option<u64>)> = HashMap::new();
        self.files.each(&|key| named.contains(key), &mut |key, kept| {
            let mark = |kept: Kept| (format!("{}:{}", kept.bytes.len(), sums::crc32(&kept.bytes)), kept.saved_at);
            Ok(kept.map_or((), |kept| drop(there.insert(key.into(), mark(kept)))))
        })?;
        let owners: HashSet<&str> = items.iter().map(Item::owner).collect();
        for owner in owners {
            let mut undo = Vec::new();
            let mut safe = true;
            for item in items.iter().filter(|item| item.owner() == owner) {
                let now = there.get(item.key);
                let is = |mark: &str| now.is_some_and(|now| now.0 == mark);
                match item.old {
                    None if now.is_none() => continue,
                    Some((_, at, mark)) if is(mark) && now.is_some_and(|now| now.1 == at) => continue,
                    None => safe &= is(item.mark),
                    Some((copy, _, mark)) => {
                        safe &= (is(item.mark) || is(mark)) && there.get(copy).is_some_and(|copy| copy.0 == mark);
                    }
                }
                undo.push(item);
            }
            for item in undo.iter().filter(|_| safe) {
                match item.old {
                    Some((copy, at, _)) => drop(self.replaced.insert(item.key.into(), (copy.into(), at))),
                    None => drop(self.added.insert(item.key.into())),
                }
            }
        }
        self.keys.retain(|key| !self.added.contains(key));
        Ok(())
    }
}

/// A save in an import's journal: its key and the mark (size and checksum) of the new file; of the old file the copy's
/// key, its time and its mark.
struct Item<'a> {
    key: &'a str,
    mark: &'a str,
    old: Option<(&'a str, Option<u64>, &'a str)>,
}

impl<'a> Item<'a> {
    fn read(item: &'a JsonValue) -> Option<Item<'a>> {
        let text = |of: &'a JsonValue, name: &str| of.get(name)?.text();
        let old = match item.get("old") {
            None | Some(JsonValue::Null) => None,
            Some(old) => Some((text(old, "copy")?, kept::time(old.get("savedAt")?.number()), text(old, "mark")?)),
        };
        Some(Item { key: text(item, "key")?, mark: text(item, "mark")?, old })
    }

    /// The game it belongs to; a log stands for itself.
    fn owner(&self) -> &'a str {
        let end = self.key.match_indices('/').nth(1).map_or(self.key.len(), |(at, _)| at);
        let start = if self.key.starts_with("log/") { 0 } else { self.key.find('/').map_or(0, |at| at + 1) };
        &self.key[start..end]
    }
}

impl Files {
    fn each(&self, wanted: &dyn Fn(&str) -> bool, give: &mut dyn FnMut(&str, Result<Kept>) -> Result<()>) -> Result<()> {
        match self {
            Files::LevelDb(files) => files.each(wanted, give),
            Files::Sqlite(files) => files.each(wanted, give),
        }
    }
}

/// A stored value: the file itself, or the number of the blob that holds it.
pub(crate) enum Value {
    Here(Vec<u8>, Option<u64>),
    Outside { size: u64, index: u64 },
}

/// Removes Blink's wrapper around a value (`idb_value_wrapping.cc`).
pub(crate) fn open_value(value: &[u8]) -> Result<Value> {
    const SNAPPY: &[u8] = &[0xff, 0x11, 0x02];
    const IN_BLOB: &[u8] = &[0xff, 0x11, 0x01];
    if let Some(rest) = value.strip_prefix(IN_BLOB) {
        let mut from = Bytes::new(rest, WHAT);
        let (size, index) = (from.varint()?, from.varint()?);
        if from.left() > 0 {
            return damaged("a large value does not say properly where it lies");
        }
        return Ok(Value::Outside { size, index });
    }
    let (bytes, saved_at) = match value.strip_prefix(SNAPPY) {
        Some(rest) => script_value::read(&snappy::unpack(rest, kept::LARGEST)?)?,
        None => script_value::read(value)?,
    };
    Ok(Value::Here(bytes, saved_at))
}

impl InLevelDb {
    fn open(path: &Path, folder: &Path, origin: &str, tail: Tail) -> Result<(InLevelDb, Vec<String>)> {
        let mut store = LevelDb::open(path, COMPARATOR, tail)?;
        undo_uncommitted(&mut store, tail)?;
        let mut names = Vec::new();
        let mut schema = None;
        // 0 is the schema version, 201 the number of a database by its origin and name.
        store.each(
            |key| key.strip_prefix(&METADATA).is_some_and(|rest| matches!(rest, [0] | [201, ..])),
            |key, value| {
                if key.len() == METADATA.len() + 1 {
                    schema = Some(int(value)?);
                    return Ok(());
                }
                let mut from = Bytes::new(&key[METADATA.len() + 1..], WHAT);
                let _origin = text(&mut from)?;
                if text(&mut from)? == DATABASE {
                    names.push(int(value)?);
                }
                Ok(())
            },
        )?;
        match schema {
            Some(schema) if schema <= SCHEMA_VERSION => {}
            Some(schema) => return Err(Refusal::OtherVersion(WHAT, schema)),
            None => return damaged("the web view's store does not say its version"),
        }
        let database = match names[..] {
            [database] => database,
            [] => return Err(Refusal::NotThis("a store of the app")),
            _ => return damaged("the web view's store holds the app's files twice"),
        };
        let metadata = prefix(database, 0, 0);
        let mut tables = Vec::new();
        let mut version = None;
        // 4 is the database's version, 50 the metadata of an object store.
        store.each(
            |key| key.starts_with(&metadata) && matches!(key[metadata.len()..], [4] | [50, .., 0]),
            |key, value| {
                let rest = &key[metadata.len()..];
                if rest == [4] {
                    version = Some(Bytes::new(value, WHAT).varint()?);
                    return Ok(());
                }
                let mut from = Bytes::new(&rest[1..], WHAT);
                let table = from.varint()?;
                // Entry 0 of an object store is its name; longer keys that end in 0 are something else.
                if from.rest() == [0] && utf16(value)? == TABLE {
                    tables.push(table);
                }
                Ok(())
            },
        )?;
        match version {
            Some(DATABASE_VERSION) => {}
            Some(other) => return Err(Refusal::OtherVersion("the app's store", other)),
            None => return damaged("the app's store does not say its version"),
        }
        let [table] = tables[..] else {
            return damaged("the app's store has no table of files");
        };
        let values = prefix(database, table, VALUES);
        let mut keys = Vec::new();
        for key in store.keys().filter(|key| key.starts_with(&values)) {
            keys.push(name(&key[values.len()..])?);
        }
        Ok((InLevelDb { store, blobs: folder.join(format!("{origin}.indexeddb.blob")), database, table }, keys))
    }

    fn each(&self, wanted: &dyn Fn(&str) -> bool, give: &mut dyn FnMut(&str, Result<Kept>) -> Result<()>) -> Result<()> {
        let values = prefix(self.database, self.table, VALUES);
        let blobs = prefix(self.database, self.table, BLOBS);
        // The blob lists are read first, because the store gives its entries in the order of its files, not of its keys.
        let chosen = |key: &[u8], list: &[u8]| key.strip_prefix(list).and_then(|rest| name(rest).ok()).filter(|key| wanted(key));
        let mut places = HashMap::new();
        self.store.each(
            |key| chosen(key, &blobs).is_some(),
            |key, value| {
                places.insert(key[blobs.len()..].to_vec(), value.to_vec());
                Ok(())
            },
        )?;
        self.store.each(
            |key| chosen(key, &values).is_some(),
            |key, value| {
                let rest = &key[values.len()..];
                let key = name(rest)?;
                let kept = self.value(value, places.get(rest).map(Vec::as_slice));
                give(&key, kept.map(|(bytes, saved_at)| Kept { key: key.clone(), saved_at, bytes }))
            },
        )
    }

    fn value(&self, stored: &[u8], places: Option<&[u8]>) -> Result<(Vec<u8>, Option<u64>)> {
        let mut from = Bytes::new(stored, WHAT);
        let _version = from.varint()?;
        let mut value = open_value(from.rest())?;
        if let Value::Outside { size, index } = value {
            value = open_value(&self.blob(places.unwrap_or_default(), size, index)?)?;
        }
        match value {
            Value::Here(bytes, saved_at) => Ok((bytes, saved_at)),
            Value::Outside { .. } => damaged("a large value says that it lies elsewhere"),
        }
    }

    /// Reads blob number `index` of the list `places` that belongs to a key.
    fn blob(&self, places: &[u8], size: u64, index: u64) -> Result<Vec<u8>> {
        const BLOB: u8 = 0;
        let mut from = Bytes::new(places, WHAT);
        let mut at = 0;
        while from.left() > 0 {
            if from.u8()? != BLOB {
                return damaged("a large value lies in something that is no plain file");
            }
            let number = from.varint()?;
            let _mime_type = text(&mut from)?;
            let listed = from.varint()?;
            if at == index {
                let path = self.blobs.join(format!("{:x}", self.database));
                let path = path.join(format!("{:02x}", number >> 8 & 0xff)).join(format!("{number:x}"));
                let bytes = read_file(&path, kept::LARGEST, "a large value")?;
                if listed != size || bytes.len() as u64 != size {
                    return damaged("the file of a large value has the wrong size");
                }
                return Ok(bytes);
            }
            at += 1;
        }
        damaged("a large value has no file")
    }
}

/// Reverts the writes of uncommitted transactions, as the WebView does when it opens the store. The scope of an
/// uncommitted transaction has a list of locks; its undo entries sort with the last write first.
fn undo_uncommitted(store: &mut LevelDb, tail: Tail) -> Result<()> {
    let mut version = None;
    let mut open = Vec::new();
    store.each(
        |key| matches!(key.strip_prefix(&SCOPES), Some([0] | [1, ..])),
        |key, value| {
            if key[SCOPES.len()] == 0 {
                version = protobuf(value)?.first().map(|field| field.number);
            } else if protobuf(value)?.iter().any(|field| field.id == 1) {
                open.push([&SCOPES[..], &[2], &key[SCOPES.len() + 1..], &[0]].concat());
            }
            Ok(())
        },
    )?;
    if version != Some(1) {
        return Err(Refusal::OtherVersion("the web view's list of changes", version.unwrap_or(0)));
    }
    if open.is_empty() {
        return Ok(());
    }
    if tail == Tail::Refuse {
        return Err(Refusal::Unfinished);
    }
    let mut undo = std::collections::BTreeMap::new();
    store.each(
        |key| open.iter().any(|start| key.starts_with(start)),
        |key, value| {
            undo.insert(key.to_vec(), value.to_vec());
            Ok(())
        },
    )?;
    for task in undo.values() {
        let task = protobuf(task)?;
        let [Field { id, bytes, .. }] = task[..] else {
            return damaged("a change under way cannot be undone");
        };
        let parts = protobuf(bytes)?;
        match (id, &parts[..]) {
            (1, [key]) if key.id == 1 => store.put_back(key.bytes, Some(&[])),
            (1, [key, value]) if key.id == 1 && value.id == 2 => store.put_back(key.bytes, Some(value.bytes)),
            (2, [key]) if key.id == 1 => store.put_back(key.bytes, None),
            // Ranges are only undone while the object store is first created: no save is there yet.
            _ => return Err(Refusal::Unfinished),
        }
    }
    Ok(())
}

/// A field of a Protocol Buffers message: a varint, or bytes.
struct Field<'a> {
    id: u64,
    number: u64,
    bytes: &'a [u8],
}

fn protobuf(data: &[u8]) -> Result<Vec<Field<'_>>> {
    let mut from = Bytes::new(data, WHAT);
    let mut out = Vec::new();
    while from.left() > 0 {
        let tag = from.varint()?;
        let (number, bytes) = match tag & 7 {
            0 => (from.varint()?, &[][..]),
            2 => (0, from.sized()?),
            _ => return damaged("a change in the web view's store is of no known kind"),
        };
        out.push(Field { id: tag >> 3, number, bytes });
    }
    Ok(out)
}

/// A key's prefix: one byte with the lengths of three numbers, then the numbers: database, object store and index.
fn prefix(database: u64, table: u64, index: u8) -> Vec<u8> {
    let length = |number: u64| (8 - number.leading_zeros() as usize / 8).max(1);
    let (d, t) = (length(database), length(table));
    let mut out = vec![((d - 1) << 5 | (t - 1) << 2) as u8];
    out.extend(&database.to_le_bytes()[..d]);
    out.extend(&table.to_le_bytes()[..t]);
    out.push(index);
    out
}

/// Decodes a key of the app's object store; all are strings.
fn name(key: &[u8]) -> Result<String> {
    let mut from = Bytes::new(key, WHAT);
    if from.u8()? != 1 {
        return damaged("a name in the app's store is no text");
    }
    let name = text(&mut from)?;
    if from.left() > 0 {
        return damaged("a name in the app's store has more after its end");
    }
    Ok(name)
}

/// A length in UTF-16 units, then the text.
fn text(from: &mut Bytes) -> Result<String> {
    let length = from.varint()?;
    utf16(from.take(length.saturating_mul(2))?)
}

/// Big-endian UTF-16.
fn utf16(bytes: &[u8]) -> Result<String> {
    let units: Vec<u16> = bytes.chunks_exact(2).map(|pair| u16::from_be_bytes([pair[0], pair[1]])).collect();
    match String::from_utf16(&units) {
        Ok(text) if bytes.len() % 2 == 0 => Ok(text),
        _ => damaged("broken text in the web view's store"),
    }
}

/// A little-endian number without its high zero bytes.
fn int(bytes: &[u8]) -> Result<u64> {
    if bytes.is_empty() || bytes.len() > 8 {
        return damaged("a number in the web view's store");
    }
    Ok(bytes.iter().rev().fold(0, |value, byte| value << 8 | u64::from(*byte)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::made::{self, sized, varint, Change};
    use std::fs;

    const DB: u64 = 1;
    const FILES: u64 = 1;

    fn wide(text: &str) -> Vec<u8> {
        let mut out = Vec::new();
        varint(&mut out, text.encode_utf16().count() as u64);
        out.extend(text.encode_utf16().flat_map(u16::to_be_bytes));
        out
    }

    fn key(list: u8, name: &str) -> Vec<u8> {
        [prefix(DB, FILES, list), vec![1], wide(name)].concat()
    }

    /// The value of a file, with its version number before it.
    fn stored(bytes: &[u8]) -> Vec<u8> {
        let mut out = vec![9, 0xff, 21, 0xfe, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 16];
        out.extend(b"o\"\x05bytesB");
        sized(&mut out, bytes);
        out.extend(b"VB\0");
        varint(&mut out, bytes.len() as u64);
        out.extend(b"\0\"\x07savedAtU\x05{\x02");
        out
    }

    /// Snappy data of one literal.
    fn packed(value: &[u8]) -> Vec<u8> {
        let mut out = vec![0xff, 0x11, 2];
        varint(&mut out, value.len() as u64);
        out.push(61 << 2);
        out.extend((value.len() as u16 - 1).to_le_bytes());
        out.extend(value);
        out
    }

    fn make(name: &str, more: &[Change]) -> (PathBuf, Vec<u8>) {
        let folder = made::folder(name);
        let state: Vec<u8> = (0..5000u32).map(|n| (n * 7) as u8).collect();
        let outside = packed(&stored(&state)[1..]);
        let mut elsewhere = vec![9, 0xff, 0x11, 1];
        varint(&mut elsewhere, outside.len() as u64);
        elsewhere.push(0);
        let mut place = vec![0];
        varint(&mut place, 0x102);
        place.extend(wide("application/vnd.blink-idb-value-wrapper"));
        varint(&mut place, outside.len() as u64);
        let blob = folder.join("page_0.indexeddb.blob/1/01");
        fs::create_dir_all(&blob).unwrap();
        fs::write(blob.join("102"), &outside).unwrap();

        let database = [&[0, 0, 0, 0, 201][..], &wide("page_0@1"), &wide(DATABASE)].concat();
        let files: Vec<u8> = TABLE.encode_utf16().flat_map(u16::to_be_bytes).collect();
        let (small, large, note) = (key(VALUES, "save/a/battery.bin"), key(VALUES, "save/a/state0.bin"), key(VALUES, "companion/a/é"));
        let (packed_note, plain) = ([&[9][..], &packed(&stored(b"{}")[1..])].concat(), stored(&[1, 2]));
        let place_key = key(BLOBS, "save/a/state0.bin");
        let store = folder.join("page_0.indexeddb.leveldb");
        fs::create_dir_all(&store).unwrap();
        let facts: &[Change] = &[
            (&[0, 0, 0, 0, 0], Some(&[5])),
            (&[0, 0, 0, 0, 50, 0], Some(&[8, 1])),
            (&database, Some(&[1])),
            (&[0, 1, 0, 0, 4], Some(&[1])),
            (&[0, 1, 0, 0, 50, 1, 0], Some(&files)),
            (&[0, 1, 0, 0, 50, 1, 5], Some(&[30])),
        ];
        let written: &[Change] =
            &[(&small, Some(&plain)), (&large, Some(&elsewhere)), (&place_key, Some(&place)), (&note, Some(&packed_note))];
        made::store(&store, COMPARATOR, facts, &[written, more]);
        (folder, state)
    }

    fn read(folder: &Path) -> Result<Vec<Kept>> {
        let mut out = Vec::new();
        WebStore::open(folder, "page_0", Tail::Refuse)?.each(|_| true, |_, kept| Ok(out.push(kept?)))?;
        out.sort_by(|a, b| a.key.cmp(&b.key));
        Ok(out)
    }

    #[test]
    fn small_packed_and_large_values() {
        let (folder, state) = make("web", &[]);
        let kept = |key: &str, bytes: &[u8]| Kept { key: key.into(), saved_at: Some(5), bytes: bytes.to_vec() };
        assert_eq!(
            read(&folder).unwrap(),
            [kept("companion/a/é", b"{}"), kept("save/a/battery.bin", &[1, 2]), kept("save/a/state0.bin", &state)]
        );
        let blob = folder.join("page_0.indexeddb.blob/1/01/102");
        let good = fs::read(&blob).unwrap();
        fs::write(&blob, &good[..good.len() - 1]).unwrap();
        assert!(matches!(read(&folder), Err(Refusal::Damaged(_))));
        // What was not asked for is not opened.
        let store = WebStore::open(&folder, "page_0", Tail::Refuse).unwrap();
        store.each(|key| key.ends_with("battery.bin"), |_, kept| kept.map(drop)).unwrap();
        fs::write(&blob, good).unwrap();
    }

    #[test]
    fn a_stopped_import() {
        let mark = |bytes: &[u8]| format!("{}:{}", bytes.len(), sums::crc32(bytes));
        // Of game "a" one save was replaced and one added; of "b" the replaced one was played on since.
        let list = |state: &str| {
            let item = |key: &str, new: &[u8], old: &str| format!(r#"{{"key":"{key}","mark":"{}","old":{old}}}"#, mark(new));
            let old = |copy: &str, bytes: &[u8]| format!(r#"{{"copy":"import/old/{copy}","savedAt":3,"mark":"{}"}}"#, mark(bytes));
            let items = [
                item("save/a/battery.bin", &[1, 2], &old("0", &[7])),
                item("save/a/state0.bin", &(0..5000u32).map(|n| (n * 7) as u8).collect::<Vec<_>>(), "null"),
                item("save/b/battery.bin", &[4], &old("1", &[5])),
            ];
            format!(r#"{{"state":"{state}","at":1,"items":[{}],"settings":{{"sfp.volume":"1"}}}}"#, items.join(","))
        };
        let damaged = stored(br#"{"state":"un"#);
        let (folder, _) = make("damaged-list", &[(&key(VALUES, "import/list"), Some(&damaged))]);
        assert!(matches!(read(&folder), Err(Refusal::StoppedImport)));
        for (state, saves, settings) in [
            ("undo", vec![("save/a/battery.bin", vec![7]), ("save/b/battery.bin", vec![9])], 0),
            ("done", vec![("save/a/battery.bin", vec![1, 2]), ("save/b/battery.bin", vec![9])], 1),
            ("kept", vec![("save/a/battery.bin", vec![1, 2]), ("save/b/battery.bin", vec![9])], 0),
        ] {
            let (list, first, second, played) = (stored(list(state).as_bytes()), stored(&[7]), stored(&[5]), stored(&[9]));
            let more: &[Change] = &[
                (&key(VALUES, "import/list"), Some(&list)),
                (&key(VALUES, "import/old/0"), Some(&first)),
                (&key(VALUES, "import/old/1"), Some(&second)),
                (&key(VALUES, "save/b/battery.bin"), Some(&played)),
            ];
            let (folder, _) = make(state, more);
            let store = WebStore::open(&folder, "page_0", Tail::Refuse).unwrap();
            let mut found = Vec::new();
            store.each(|key| key.ends_with("battery.bin"), |key, kept| Ok(found.push((key.to_string(), kept?.bytes)))).unwrap();
            found.sort();
            assert_eq!(found, saves.into_iter().map(|(key, bytes)| (key.to_string(), bytes)).collect::<Vec<_>>(), "{state}");
            assert_eq!(store.keys().iter().any(|key| key == "save/a/state0.bin"), state != "undo");
            assert_eq!(store.settings.len(), settings);
        }
    }

    /// The same store in SQLite: a plain value, a compressed one, and large ones as in a store moved from LevelDB.
    #[test]
    fn a_store_in_sqlite() {
        let folder = made::folder("web-sqlite");
        let _ = fs::remove_dir_all(folder.join("page_0"));
        fs::create_dir_all(folder.join("page_0").join(format!("{}_", web_sqlite::FILE))).unwrap();
        let path = folder.join("page_0").join(web_sqlite::FILE);
        let db = rusqlite::Connection::open(&path).unwrap();
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE meta(key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY, value LONGVARCHAR);
             INSERT INTO meta VALUES('version', 2), ('last_compatible_version', 2), ('idb_version', 1);
             CREATE TABLE object_stores(id INTEGER PRIMARY KEY, name BLOB NOT NULL, key_path BLOB, auto_increment INTEGER NOT NULL,
               key_generator_current_number INTEGER NOT NULL) WITHOUT ROWID;
             INSERT INTO object_stores VALUES(1, x'660069006c0065007300', NULL, 0, 1);
             CREATE TABLE records(row_id INTEGER PRIMARY KEY, object_store_id INTEGER NOT NULL, compression_type INTEGER NOT NULL,
               key BLOB NOT NULL, value BLOB NOT NULL);
             CREATE UNIQUE INDEX records_by_key ON records(object_store_id, key);
             CREATE TABLE blobs(row_id INTEGER PRIMARY KEY AUTOINCREMENT, object_type INTEGER NOT NULL, mime_type TEXT,
               size_bytes INTEGER NOT NULL, file_name BLOB, last_modified INTEGER, bytes BLOB);
             CREATE TABLE overflow_blob_chunks(row_id INTEGER PRIMARY KEY, blob_row_id INTEGER NOT NULL,
               chunk_index INTEGER NOT NULL, bytes BLOB NOT NULL);
             CREATE TABLE blob_references(row_id INTEGER PRIMARY KEY, blob_row_id INTEGER NOT NULL, record_row_id INTEGER);",
        )
        .unwrap();
        let key = |name: &str| {
            let units = name.encode_utf16().flat_map(|c| if c < 0x7f { vec![c as u8 + 1] } else { vec![0x80 | (c >> 8) as u8, c as u8] });
            [0x30].into_iter().chain(units).chain([0]).collect::<Vec<u8>>()
        };
        let put = |name: &str, kind: i64, value: &[u8]| {
            db.execute("INSERT INTO records(object_store_id, compression_type, key, value) VALUES(1, ?, ?, ?)", (kind, key(name), value)).unwrap();
            db.last_insert_rowid()
        };
        let state: Vec<u8> = (0..50_000u32).map(|n| (n * 7) as u8).collect();
        let value = |bytes: &[u8]| stored(bytes)[1..].to_vec();
        put("save/a/battery.bin", 0, &value(&[1, 2]));
        put("save/a/state0.bin", 0, &value(&state));
        put("companion/a/é", 2, &packed(&value(b"{}"))[3..]);
        let outside = packed(&value(&state));
        let put_large = |name: &str, bytes: Option<&[u8]>| {
            let mut elsewhere = vec![0xff, 0x11, 1];
            varint(&mut elsewhere, outside.len() as u64);
            elsewhere.push(0);
            let entry = put(name, 0, &elsewhere);
            db.execute("INSERT INTO blobs(object_type, size_bytes, bytes) VALUES(0, ?, ?)", (outside.len() as i64, bytes)).unwrap();
            let blob = db.last_insert_rowid();
            db.execute("INSERT INTO blob_references(blob_row_id, record_row_id) VALUES(?, ?)", (blob, entry)).unwrap();
            blob
        };
        for (n, name) in ["save/a/state1.bin", "save/a/state2.bin", "save/a/state3.bin"].into_iter().enumerate() {
            let blob = put_large(name, [Some(&outside[..]), Some(&outside[..20_000]), None][n]);
            if n == 1 {
                for (n, part) in outside[20_000..].chunks(20_000).enumerate() {
                    db.execute("INSERT INTO overflow_blob_chunks(blob_row_id, chunk_index, bytes) VALUES(?, ?, ?)", (blob, n as i64 + 1, part)).unwrap();
                }
            } else if n == 2 {
                fs::write(folder.join("page_0").join(format!("{}_/{blob:x}", web_sqlite::FILE)), &outside).unwrap();
            }
        }
        // Still open, as after the system ended the app: much of it is only in the log.
        let kept = |key: &str, bytes: &[u8]| Kept { key: key.into(), saved_at: Some(5), bytes: bytes.to_vec() };
        let states = ["save/a/state0.bin", "save/a/state1.bin", "save/a/state2.bin", "save/a/state3.bin"].map(|key| kept(key, &state));
        let all: Vec<Kept> = [kept("companion/a/é", b"{}"), kept("save/a/battery.bin", &[1, 2])].into_iter().chain(states).collect();
        assert_eq!(read(&folder).unwrap(), all);
        let store = WebStore::open(&folder, "page_0", Tail::Refuse).unwrap();
        assert_eq!(store.keys().len(), all.len());
        // One damaged value does not keep the others back, nor does a damaged page those of `blobs` behind it.
        put("save/a/state4.bin", 0, &[1, 2, 3]);
        put_large("save/a/state5.bin", Some(&vec![0xa5; outside.len()]));
        put_large("save/a/state6.bin", Some(&outside));
        drop(db);
        let mut file = fs::read(&path).unwrap();
        for page in file.chunks_mut(4096).filter(|page| page[4..] == [0xa5; 4092]) {
            // The number of the page that continues the value.
            page[..4].fill(0);
        }
        fs::write(&path, file).unwrap();
        let (mut good, mut bad) = (0, Vec::new());
        let store = WebStore::open(&folder, "page_0", Tail::Refuse).unwrap();
        store.each(|_| true, |key, kept| Ok(if kept.is_ok() { good += 1 } else { bad.push(key.to_string()) })).unwrap();
        bad.sort();
        assert_eq!((good, bad), (all.len() + 1, vec!["save/a/state4.bin".to_string(), "save/a/state5.bin".to_string()]));
    }

    #[test]
    fn a_change_that_was_never_committed() {
        let small = key(VALUES, "save/a/battery.bin");
        let added = key(VALUES, "save/a/state1.bin");
        let task = |id: u8, parts: &[&[u8]]| {
            let mut body = Vec::new();
            for (part, id) in parts.iter().zip([10, 18]) {
                body.push(id);
                sized(&mut body, part);
            }
            let mut out = vec![id << 3 | 2];
            sized(&mut out, &body);
            out
        };
        let undo = |sequence: u8| [&SCOPES[..], &[2, 7, 0, 0x7f, 255, 255, 255, 255, 255, 255, sequence]].concat();
        let scope = [&SCOPES[..], &[1, 7]].concat();
        // The battery was written twice: the last undone, the first entry's value, must win.
        let (first, second) = (task(1, &[&small, &stored(&[1, 2])]), task(1, &[&small, &stored(&[3, 4])]));
        let (gone, half) = (task(2, &[&added]), stored(&[5, 6]));
        let (first_key, second_key, gone_key) = (undo(255), undo(254), undo(253));
        let mut changes: Vec<Change> = vec![
            (&small, Some(&half)),
            (&added, Some(&half)),
            (&scope, Some(&[10, 2, 8, 1])),
            (&first_key, Some(&first)),
            (&second_key, Some(&second)),
            (&gone_key, Some(&gone)),
        ];
        let (folder, _) = make("uncommitted", &changes);
        assert!(matches!(read(&folder), Err(Refusal::Unfinished)));
        let store = WebStore::open(&folder, "page_0", Tail::Drop).unwrap();
        assert_eq!(store.keys(), ["companion/a/é", "save/a/battery.bin", "save/a/state0.bin"]);
        let mut found = Vec::new();
        store.each(|key| key.ends_with("battery.bin"), |_, kept| Ok(found.push(kept?.bytes))).unwrap();
        assert_eq!(found, [[1, 2]]);
        // Committed: the same entries, but the scope has no locks any more.
        changes[2].1 = Some(&[]);
        let (folder, _) = make("committed", &changes);
        assert_eq!(read(&folder).unwrap()[1].bytes, [5, 6]);
    }

    #[test]
    fn other_versions() {
        let layout = make("layout", &[(&[0, 0, 0, 0, 0], Some(&[6]))]).0;
        assert!(matches!(read(&layout), Err(Refusal::OtherVersion(_, 6))));
        let app = make("app", &[(&[0, 1, 0, 0, 4], Some(&[2]))]).0;
        assert!(matches!(read(&app), Err(Refusal::OtherVersion(_, 2))));
    }

    #[test]
    fn long_numbers_in_a_key() {
        assert_eq!(prefix(1, 1, 1), [0, 1, 1, 1]);
        assert_eq!(prefix(300, 1, 3), [1 << 5, 44, 1, 1, 3]);
    }
}
