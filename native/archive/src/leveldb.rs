// SPDX-License-Identifier: GPL-3.0-only
//! Reads a LevelDB folder without a lock, a repair or any write.
//!
//! LevelDB's own `doc/impl.md`, `doc/log_format.md` and `doc/table_format.md` describe the files.
//! `CURRENT` names the manifest; the manifest lists the live tables and the oldest log still needed;
//! the entry of a key with the highest sequence number is its value. Every checksum is verified.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use crate::bytes::Bytes;
use crate::sums;
use crate::{damaged, read_file, snappy, Refusal, Result};

const WHAT: &str = "the store";
const LARGEST_FILE: u64 = 1 << 30;
const LARGEST_BLOCK: u64 = 256 << 20;

/// What to do when the store's last write is incomplete, because the app was stopped or the power failed. A truncated
/// copy looks the same.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tail {
    /// End with `Refusal::Unfinished`.
    Refuse,
    /// Ignore that one write, as LevelDB itself does. Everything before it is whole.
    Drop,
}

struct Table {
    path: PathBuf,
    size: u64,
    smallest: Vec<u8>,
    largest: Vec<u8>,
}

pub struct LevelDb {
    tables: Vec<Table>,
    logs: Vec<PathBuf>,
    tail: Tail,
    /// Each key that has a value, with the sequence number of that value.
    live: HashMap<Vec<u8>, u64>,
    /// Values that take precedence over the files; see `put_back`.
    overrides: HashMap<Vec<u8>, Vec<u8>>,
}

impl LevelDb {
    /// Reads and checks every live file. `comparator` is the name of the store's key order, which tells one kind of
    /// store from another.
    pub fn open(folder: &Path, comparator: &str, tail: Tail) -> Result<LevelDb> {
        let current = match read_file(&folder.join("CURRENT"), 1 << 10, WHAT) {
            Err(Refusal::Io(error)) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(Refusal::NotThis("a LevelDB store"));
            }
            other => other?,
        };
        let name = std::str::from_utf8(&current).ok().and_then(|text| text.strip_suffix('\n'));
        let Some(name) = name.filter(|name| numbered(name, "MANIFEST-", "").is_some()) else {
            return damaged("the store does not name its manifest");
        };
        let manifest = Manifest::read(&folder.join(name), tail)?;
        if manifest.comparator.as_deref() != Some(comparator.as_bytes()) {
            return Err(Refusal::NotThis("the kind of store that was asked for"));
        }
        let mut tables = Vec::new();
        for (number, (size, smallest, largest)) in manifest.tables {
            let path = folder.join(format!("{number:06}.ldb"));
            tables.push(Table { path, size, smallest, largest });
        }
        let mut logs = BTreeMap::new();
        for entry in std::fs::read_dir(folder)? {
            let entry = entry?;
            if let Some(number) = entry.file_name().to_str().and_then(|name| numbered(name, "", ".log")) {
                if number >= manifest.log || number == manifest.previous_log {
                    logs.insert(number, entry.path());
                }
            }
        }
        if manifest.log != 0 && !logs.contains_key(&manifest.log) {
            return Err(Refusal::CutShort(WHAT));
        }
        let logs = logs.into_values().collect();
        let mut store = LevelDb { tables, logs, tail, live: HashMap::new(), overrides: HashMap::new() };
        let mut newest: HashMap<Vec<u8>, (u64, bool)> = HashMap::new();
        store.entries(&mut |key, sequence, value| {
            match newest.get_mut(key) {
                Some(known) if known.0 >= sequence => {}
                Some(known) => *known = (sequence, value.is_some()),
                None => drop(newest.insert(key.to_vec(), (sequence, value.is_some()))),
            }
            Ok(())
        })?;
        store.live = newest.into_iter().filter(|(_, (_, there))| *there).map(|(key, (at, _))| (key, at)).collect();
        Ok(store)
    }

    pub fn keys(&self) -> impl Iterator<Item = &[u8]> {
        self.live.keys().chain(self.overrides.keys()).map(Vec::as_slice)
    }

    /// Replaces a key's value, or removes the key. In memory only.
    pub fn put_back(&mut self, key: &[u8], value: Option<&[u8]>) {
        self.live.remove(key);
        self.overrides.remove(key);
        if let Some(value) = value {
            self.overrides.insert(key.to_vec(), value.to_vec());
        }
    }

    /// Calls `give` with the wanted keys and their values, in no particular order. All files are read again, so ask for
    /// everything at once.
    pub fn each(
        &self,
        wanted: impl Fn(&[u8]) -> bool,
        mut give: impl FnMut(&[u8], &[u8]) -> Result<()>,
    ) -> Result<()> {
        for (key, value) in self.overrides.iter().filter(|(key, _)| wanted(key)) {
            give(key, value)?;
        }
        let mut left: HashMap<&[u8], u64> =
            self.live.iter().map(|(key, at)| (key.as_slice(), *at)).filter(|(key, _)| wanted(key)).collect();
        self.entries(&mut |key, sequence, value| {
            if left.get(key) == Some(&sequence) {
                if let Some(value) = value {
                    left.remove(key);
                    give(key, value)?;
                }
            }
            Ok(())
        })?;
        if !left.is_empty() {
            return damaged("the store changed while it was read");
        }
        Ok(())
    }

    fn entries(&self, each: &mut dyn FnMut(&[u8], u64, Option<&[u8]>) -> Result<()>) -> Result<()> {
        for table in &self.tables {
            table.entries(each)?;
        }
        for (i, log) in self.logs.iter().enumerate() {
            // Only the newest log can have been in the middle of a write.
            let last = i + 1 == self.logs.len();
            match records(&read_file(log, LARGEST_FILE, WHAT)?, |record| batch(record, each)) {
                Err(Refusal::Unfinished) if last && self.tail == Tail::Drop => {}
                Err(Refusal::Unfinished) if !last => return damaged("an older log of the store has no end"),
                other => other?,
            }
        }
        Ok(())
    }
}

/// The number in a file's name.
fn numbered(name: &str, before: &str, after: &str) -> Option<u64> {
    let digits = name.strip_prefix(before)?.strip_suffix(after)?;
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

#[derive(Default)]
struct Manifest {
    comparator: Option<Vec<u8>>,
    log: u64,
    previous_log: u64,
    tables: BTreeMap<u64, (u64, Vec<u8>, Vec<u8>)>,
}

impl Manifest {
    fn read(path: &Path, tail: Tail) -> Result<Manifest> {
        let mut out = Manifest::default();
        match records(&read_file(path, LARGEST_FILE, WHAT)?, |record| out.edit(record)) {
            Err(Refusal::Unfinished) if tail == Tail::Drop => {}
            other => other?,
        }
        Ok(out)
    }

    /// Applies one manifest record: tagged fields of numbers and keys.
    fn edit(&mut self, record: &[u8]) -> Result<()> {
        let mut from = Bytes::new(record, WHAT);
        let mut added = Vec::new();
        while from.left() > 0 {
            match from.varint()? {
                1 => self.comparator = Some(from.sized()?.to_vec()),
                2 => self.log = from.varint()?,
                // The next file's number and the last sequence number matter to a writer only.
                3 | 4 => drop(from.varint()?),
                // Where the next compaction of a level begins.
                5 => {
                    from.varint()?;
                    from.sized()?;
                }
                6 => {
                    from.varint()?;
                    self.tables.remove(&from.varint()?);
                }
                7 => {
                    from.varint()?;
                    let number = from.varint()?;
                    added.push((number, (from.varint()?, from.sized()?.to_vec(), from.sized()?.to_vec())));
                }
                9 => self.previous_log = from.varint()?,
                other => return Err(Refusal::OtherVersion("the store's manifest", other)),
            }
        }
        // A table that moves to another level is removed and added in one change.
        self.tables.extend(added);
        Ok(())
    }
}

/// Calls `each` with every record of a log or a manifest. A record that crosses a block is stored in fragments.
fn records(data: &[u8], mut each: impl FnMut(&[u8]) -> Result<()>) -> Result<()> {
    const BLOCK: usize = 32 << 10;
    const HEAD: usize = 7;
    const FULL: u8 = 1;
    const FIRST: u8 = 2;
    const MIDDLE: u8 = 3;
    const LAST: u8 = 4;
    let mut parts: Option<Vec<u8>> = None;
    let mut at = 0;
    while at < data.len() {
        let block_left = BLOCK - at % BLOCK;
        let left = data.len() - at;
        if block_left < HEAD {
            if data[at..at + block_left.min(left)].iter().any(|b| *b != 0) {
                return damaged("a log of the store has bytes where none belong");
            }
            at += block_left;
            continue;
        }
        if left < HEAD {
            return Err(Refusal::Unfinished);
        }
        let head = &data[at..at + HEAD];
        let length = usize::from(u16::from_le_bytes([head[4], head[5]]));
        if head == [0; HEAD] && data[at..].iter().all(|b| *b == 0) {
            // Space the file system had allocated when the power failed.
            return Err(Refusal::Unfinished);
        }
        if HEAD + length > block_left {
            return damaged("a record of the store crosses its block");
        }
        if HEAD + length > left {
            return Err(Refusal::Unfinished);
        }
        let body = &data[at + HEAD..at + HEAD + length];
        if sums::leveldb(&[&head[6..], body]).to_le_bytes() != head[..4] {
            return damaged("a record of the store does not agree with its checksum");
        }
        at += HEAD + length;
        match (head[6], parts.as_mut()) {
            (FULL, None) => each(body)?,
            (FIRST, None) => parts = Some(body.to_vec()),
            (MIDDLE, Some(parts)) => parts.extend_from_slice(body),
            (LAST, Some(whole)) => {
                whole.extend_from_slice(body);
                each(whole)?;
                parts = None;
            }
            _ => return damaged("the records of the store are out of order"),
        }
    }
    match parts {
        Some(_) => Err(Refusal::Unfinished),
        None => Ok(()),
    }
}

/// A log record: a write batch.
fn batch(record: &[u8], each: &mut dyn FnMut(&[u8], u64, Option<&[u8]>) -> Result<()>) -> Result<()> {
    let mut from = Bytes::new(record, WHAT);
    let first = from.u64()?;
    let count = u64::from(from.u32()?);
    for i in 0..count {
        let sequence = first.saturating_add(i);
        match from.u8()? {
            0 => each(from.sized()?, sequence, None)?,
            1 => {
                let key = from.sized()?;
                each(key, sequence, Some(from.sized()?))?;
            }
            _ => return damaged("a change in the store is of no known kind"),
        }
    }
    if from.left() > 0 {
        return damaged("a record of the store holds more than it says");
    }
    Ok(())
}

impl Table {
    fn entries(&self, each: &mut dyn FnMut(&[u8], u64, Option<&[u8]>) -> Result<()>) -> Result<()> {
        const FOOTER: usize = 48;
        const MAGIC: u64 = 0xdb47_7524_8b80_fb57;
        let data = match read_file(&self.path, LARGEST_FILE, WHAT) {
            // The extension in older versions of LevelDB.
            Err(Refusal::Io(error)) if error.kind() == std::io::ErrorKind::NotFound => {
                read_file(&self.path.with_extension("sst"), LARGEST_FILE, WHAT)?
            }
            other => other?,
        };
        if data.len() as u64 != self.size || data.len() < FOOTER {
            return damaged("a table of the store has the wrong size");
        }
        let mut footer = Bytes::new(&data[data.len() - FOOTER..], WHAT);
        let _metaindex = handle(&mut footer)?;
        let index = handle(&mut footer)?;
        if !data.ends_with(&MAGIC.to_le_bytes()) {
            return damaged("a table of the store has no proper end");
        }
        let (mut first, mut last) = (None, Vec::new());
        let mut seen = HashSet::new();
        pairs(&block(&data, index)?, &mut |_, place| {
            let place = handle(&mut Bytes::new(place, WHAT))?;
            if !seen.insert(place.0) {
                return damaged("a table of the store names a block twice");
            }
            pairs(&block(&data, place)?, &mut |key, value| {
                let Some((user, trailer)) = key.split_last_chunk::<8>() else {
                    return damaged("a key of the store is too short");
                };
                first.get_or_insert_with(|| key.to_vec());
                last.clear();
                last.extend_from_slice(key);
                let trailer = u64::from_le_bytes(*trailer);
                match trailer & 0xff {
                    0 => each(user, trailer >> 8, None),
                    1 => each(user, trailer >> 8, Some(value)),
                    _ => damaged("an entry of the store is of no known kind"),
                }
            })
        })?;
        // The manifest holds each table's first and last key: a mismatch means that entries are missing.
        if first.as_ref() != Some(&self.smallest) || last != self.largest {
            return damaged("a table of the store does not hold what the manifest says");
        }
        Ok(())
    }
}

/// A block handle: offset and size.
fn handle(from: &mut Bytes) -> Result<(u64, u64)> {
    Ok((from.varint()?, from.varint()?))
}

/// Reads, checks and decompresses a block. The compression type and the checksum follow it.
fn block(data: &[u8], (offset, size): (u64, u64)) -> Result<Vec<u8>> {
    let mut from = Bytes::new(data, WHAT);
    from.take(offset)?;
    let body = from.take(size)?;
    let kind = from.take(1)?;
    if from.u32()? != sums::leveldb(&[body, kind]) {
        return damaged("a block of the store does not agree with its checksum");
    }
    match kind[0] {
        0 => Ok(body.to_vec()),
        1 => snappy::unpack(body, LARGEST_BLOCK),
        other => Err(Refusal::OtherVersion("the store's packing", u64::from(other))),
    }
}

/// The entries of a block. Keys are prefix-compressed: each omits what it shares with the key before.
fn pairs(block: &[u8], each: &mut dyn FnMut(&[u8], &[u8]) -> Result<()>) -> Result<()> {
    let Some((_, count)) = block.split_last_chunk::<4>() else {
        return damaged("a block of the store is too short");
    };
    // The block ends with the restart points (offsets of keys written in full) and their number.
    let restarts = (u32::from_le_bytes(*count) as usize).saturating_mul(4).saturating_add(4);
    if restarts > block.len() {
        return damaged("a block of the store is too short");
    }
    let mut from = Bytes::new(&block[..block.len() - restarts], WHAT);
    let mut key = Vec::new();
    while from.left() > 0 {
        let (shared, own, value) = (from.varint()?, from.varint()?, from.varint()?);
        if shared > key.len() as u64 {
            return damaged("a key of the store shares more than there is");
        }
        key.truncate(shared as usize);
        key.extend_from_slice(from.take(own)?);
        each(&key, from.take(value)?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::made;
    use std::fs;

    type Contents = BTreeMap<Vec<u8>, Vec<u8>>;

    fn read(folder: &Path, tail: Tail) -> Result<Contents> {
        let store = LevelDb::open(folder, "order", tail)?;
        let mut out = Contents::new();
        store.each(|_| true, |key, value| Ok(drop(out.insert(key.to_vec(), value.to_vec()))))?;
        assert_eq!(out.len(), store.keys().count());
        Ok(out)
    }

    fn make(name: &str) -> PathBuf {
        let folder = made::folder(name);
        let long = vec![7u8; 70_000];
        made::store(
            &folder,
            "order",
            &[(b"apple", Some(b"old")), (b"apricot", Some(b"kept")), (b"pear", Some(b"gone")), (b"apple", Some(b"older"))],
            &[&[(b"pear", None), (b"apple", Some(b"new"))], &[(b"long", Some(&long))], &[(b"last", Some(b"1"))]],
        );
        folder
    }

    #[test]
    fn the_newest_entry_counts() {
        let all = read(&make("newest"), Tail::Refuse).unwrap();
        let names: Vec<_> = all.keys().map(|key| std::str::from_utf8(key).unwrap()).collect();
        assert_eq!(names, ["apple", "apricot", "last", "long"]);
        assert_eq!(all[&b"apple"[..]], b"new");
        assert_eq!(all[&b"long"[..]], vec![7u8; 70_000]);
    }

    #[test]
    fn a_changed_byte_is_refused_or_harmless() {
        let folder = make("changed");
        let whole = read(&folder, Tail::Refuse).unwrap();
        for name in ["CURRENT", "MANIFEST-000001", "000005.ldb", "000006.log"] {
            let path = folder.join(name);
            let good = fs::read(&path).unwrap();
            for at in (0..good.len()).step_by(if good.len() > 10_000 { 997 } else { 1 }) {
                let mut bad = good.clone();
                bad[at] ^= 0x41;
                fs::write(&path, bad).unwrap();
                if let Ok(found) = read(&folder, Tail::Refuse) {
                    assert_eq!(found, whole, "{name} at {at}");
                }
            }
            fs::write(&path, good).unwrap();
        }
    }

    #[test]
    fn a_log_without_its_end() {
        let folder = make("cut");
        let path = folder.join("000006.log");
        let good = fs::read(&path).unwrap();
        let last = made::batch(8, &[(b"last", Some(b"1"))]).len() + 7;
        for cut in 1..last {
            fs::write(&path, &good[..good.len() - cut]).unwrap();
            assert!(matches!(read(&folder, Tail::Refuse), Err(Refusal::Unfinished)), "{cut}");
            let found = read(&folder, Tail::Drop).unwrap();
            assert_eq!(found.len(), 3, "{cut}");
        }
        fs::write(&path, [&good[..], &[0; 100]].concat()).unwrap();
        assert!(matches!(read(&folder, Tail::Refuse), Err(Refusal::Unfinished)));
        fs::write(&path, good).unwrap();
    }

    #[test]
    fn missing_files_and_other_stores() {
        let folder = make("missing");
        assert!(matches!(LevelDb::open(&folder, "another order", Tail::Refuse), Err(Refusal::NotThis(_))));
        assert!(matches!(read(&folder.join("nowhere"), Tail::Refuse), Err(Refusal::NotThis(_))));
        for (name, away) in [("000005.ldb", "table"), ("000006.log", "log")] {
            fs::rename(folder.join(name), folder.join(away)).unwrap();
            assert!(read(&folder, Tail::Drop).is_err(), "{name}");
            fs::rename(folder.join(away), folder.join(name)).unwrap();
        }
        read(&folder, Tail::Refuse).unwrap();
    }
}
