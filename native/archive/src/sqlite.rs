// SPDX-License-Identifier: GPL-3.0-only
//! Reads the tables of a SQLite database straight from the file, without a lock, a repair or any write. SQLite itself
//! would checkpoint the write-ahead log into the file.
//!
//! `sqlite.org/fileformat2.html` describes the file and its write-ahead log (WAL, `-wal`). As in SQLite, committed
//! transactions in the WAL count and an uncommitted one does not. Pages have no checksum, so damage is detected only
//! where it breaks the format.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use crate::{damaged, kept, Refusal, Result};

const WHAT: &str = "the database";
const MAGIC: &[u8; 16] = b"SQLite format 3\0";
/// Length of the database header at the start of page 1.
const HEAD: usize = 100;
const WAL_HEAD: usize = 32;
const FRAME_HEAD: usize = 24;

#[derive(Clone, Debug, PartialEq)]
pub enum Field {
    Null,
    Int(i64),
    /// Text or a blob, as stored.
    Bytes(Vec<u8>),
    /// A floating-point number; no caller needs one.
    Other,
}

/// A row, its fields by column name.
pub struct Row<'a> {
    names: &'a [String],
    fields: Vec<Field>,
}

impl Row<'_> {
    pub fn get(&self, name: &str) -> Option<&Field> {
        self.fields.get(self.names.iter().position(|n| n == name)?)
    }

    pub fn int(&self, name: &str) -> Result<i64> {
        match self.get(name) {
            Some(Field::Int(n)) => Ok(*n),
            _ => damaged(format!("an entry of the database has no number \"{name}\"")),
        }
    }

    pub fn bytes(&self, name: &str) -> Result<&[u8]> {
        match self.get(name) {
            Some(Field::Bytes(bytes)) => Ok(bytes),
            _ => damaged(format!("an entry of the database has no \"{name}\"")),
        }
    }
}

struct Table {
    root: u32,
    /// In the order a row stores them.
    columns: Vec<String>,
    /// The `INTEGER PRIMARY KEY` column: an alias of the rowid, stored as NULL in the row.
    rowid: Option<usize>,
}

pub struct Sqlite {
    file: RefCell<File>,
    wal: Option<RefCell<File>>,
    /// Offset in the WAL of each page's newest committed version.
    wal_pages: HashMap<u32, u64>,
    page_size: usize,
    /// The page size without the bytes reserved at each page's end.
    usable: usize,
    tables: HashMap<String, Table>,
}

pub fn is_sqlite(path: &Path) -> Result<bool> {
    let mut head = Vec::new();
    match File::open(path) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
        file => file?.take(16).read_to_end(&mut head)?,
    };
    Ok(head == MAGIC)
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    name.into()
}

impl Sqlite {
    pub fn open(path: &Path) -> Result<Sqlite> {
        if !is_sqlite(path)? {
            return Err(Refusal::NotThis("a SQLite database"));
        }
        // A rollback journal that is not empty belongs to an unfinished transaction.
        if std::fs::metadata(with_suffix(path, "-journal")).is_ok_and(|m| m.len() > 0) {
            return Err(Refusal::Unfinished);
        }
        let mut file = File::open(path)?;
        let mut head = [0; HEAD];
        file.read_exact(&mut head).map_err(|_| Refusal::CutShort(WHAT))?;
        let page_size = match u16::from_be_bytes([head[16], head[17]]) {
            1 => 65536,
            size if size >= 512 && size.is_power_of_two() => usize::from(size),
            _ => return damaged("the database has pages of no possible size"),
        };
        let mut out = Sqlite {
            file: file.into(),
            wal: None,
            wal_pages: HashMap::new(),
            page_size,
            usable: 0,
            tables: HashMap::new(),
        };
        match File::open(with_suffix(path, "-wal")) {
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            wal => out.read_wal(wal?)?,
        }
        let first = out.page(1)?;
        out.usable = page_size - usize::from(first[20]);
        let encoding = u32::from_be_bytes([first[56], first[57], first[58], first[59]]);
        if out.usable < 480 || encoding > 1 {
            return Err(Refusal::OtherVersion("the database's form", u64::from(encoding)));
        }
        out.read_tables()?;
        Ok(out)
    }

    fn read_wal(&mut self, mut wal: File) -> Result<()> {
        let mut head = [0; WAL_HEAD];
        match wal.read_exact(&mut head) {
            Err(error) if error.kind() == ErrorKind::UnexpectedEof => return Ok(()),
            read => read?,
        }
        let word = |bytes: &[u8], n: usize| u32::from_be_bytes(bytes[n * 4..n * 4 + 4].try_into().unwrap());
        let big_endian = match word(&head, 0) {
            0x377f_0682 => false,
            0x377f_0683 => true,
            _ => return Ok(()),
        };
        let mut sum = wal_checksum((0, 0), &head[..24], big_endian);
        // A WAL whose header is incomplete holds nothing yet.
        if sum != (word(&head, 6), word(&head, 7)) {
            return Ok(());
        }
        if word(&head, 2) as usize != self.page_size {
            return damaged("the database and its log have pages of different sizes");
        }
        let mut frame = vec![0; FRAME_HEAD + self.page_size];
        let mut at = WAL_HEAD as u64;
        let mut uncommitted = HashMap::new();
        loop {
            match wal.read_exact(&mut frame) {
                Err(error) if error.kind() == ErrorKind::UnexpectedEof => break,
                read => read?,
            }
            sum = wal_checksum(wal_checksum(sum, &frame[..8], big_endian), &frame[FRAME_HEAD..], big_endian);
            // The rest is left over from an earlier WAL, or an incomplete transaction.
            if (word(&frame, 2), word(&frame, 3)) != (word(&head, 4), word(&head, 5)) || sum != (word(&frame, 4), word(&frame, 5)) {
                break;
            }
            uncommitted.insert(word(&frame, 0), at + FRAME_HEAD as u64);
            // Only the last frame of a transaction has the size of the database here.
            if word(&frame, 1) != 0 {
                self.wal_pages.extend(uncommitted.drain());
            }
            at += frame.len() as u64;
        }
        self.wal = Some(wal.into());
        Ok(())
    }

    fn page(&self, number: u32) -> Result<Vec<u8>> {
        let mut out = vec![0; self.page_size];
        let (file, at) = match (self.wal_pages.get(&number), &self.wal) {
            (Some(at), Some(wal)) => (wal, *at),
            _ if number == 0 => return damaged("the database names a page that cannot be"),
            _ => (&self.file, u64::from(number - 1) * self.page_size as u64),
        };
        let mut file = file.borrow_mut();
        file.seek(SeekFrom::Start(at))?;
        file.read_exact(&mut out).map_err(|error| match error.kind() {
            ErrorKind::UnexpectedEof => Refusal::CutShort(WHAT),
            _ => error.into(),
        })?;
        Ok(out)
    }

    /// Page 1 lists the tables, each with its root page and its CREATE statement.
    fn read_tables(&mut self) -> Result<()> {
        let names = ["type", "name", "tbl_name", "rootpage", "sql"].map(String::from);
        let schema = Table { root: 1, columns: names.into(), rowid: None };
        let mut tables = HashMap::new();
        self.walk(&schema, &mut |row| {
            let row = row?;
            if row.bytes("type")? == b"table" {
                let text = |name| Ok::<_, Refusal>(String::from_utf8_lossy(row.bytes(name)?).into_owned());
                let (columns, rowid) = columns(&text("sql")?);
                let root = u32::try_from(row.int("rootpage")?).unwrap_or(0);
                tables.insert(text("name")?, Table { root, columns, rowid });
            }
            Ok(())
        })?;
        self.tables = tables;
        Ok(())
    }

    /// Calls `give` with every row of a table. A damaged row or page gives a refusal, and the others follow.
    pub fn each(&self, table: &str, mut give: impl FnMut(Result<Row>) -> Result<()>) -> Result<()> {
        match self.tables.get(table) {
            Some(table) => self.walk(table, &mut give),
            None => damaged(format!("the database has no table \"{table}\"")),
        }
    }

    /// The value of a key in the `meta` table that Chromium's databases have.
    pub fn meta(&self, name: &str) -> Result<Option<String>> {
        let mut out = None;
        self.each("meta", |row| {
            let row = row?;
            if row.bytes("key")? == name.as_bytes() {
                out = match row.get("value") {
                    Some(Field::Int(n)) => Some(n.to_string()),
                    Some(Field::Bytes(text)) => Some(String::from_utf8_lossy(text).into_owned()),
                    _ => None,
                };
            }
            Ok(())
        })?;
        Ok(out)
    }

    fn walk(&self, table: &Table, give: &mut dyn FnMut(Result<Row>) -> Result<()>) -> Result<()> {
        let mut seen = HashSet::new();
        let mut pages = vec![table.root];
        while let Some(number) = pages.pop() {
            if !seen.insert(number) {
                give(damaged("a page of the database is in two places"))?;
                continue;
            }
            match self.page(number).and_then(|page| self.cells(number, &page)) {
                Ok((below, cells)) => {
                    pages.extend(below.into_iter().rev());
                    for cell in cells {
                        give(cell.and_then(|(row, payload)| fields(&payload, table, row)))?;
                    }
                }
                Err(why) => give(Err(why))?,
            }
        }
        Ok(())
    }

    /// The child pages of a B-tree page, and the rows on it: rowid (0 in an index) and payload.
    #[allow(clippy::type_complexity)]
    fn cells(&self, number: u32, page: &[u8]) -> Result<(Vec<u32>, Vec<Result<(i64, Vec<u8>)>>)> {
        let page = &page[..self.usable];
        let head = if number == 1 { HEAD } else { 0 };
        let (inner, index) = match page[head] {
            0x05 => (true, false),
            0x0d => (false, false),
            0x02 => (true, true),
            0x0a => (false, true),
            _ => return damaged("a page of the database is of no known kind"),
        };
        let half = |at: usize| usize::from(u16::from_be_bytes([page[at], page[at + 1]]));
        let list = head + if inner { 12 } else { 8 };
        let count = half(head + 3);
        if list + count * 2 > page.len() {
            return damaged("a page of the database holds more than it can");
        }
        let (mut below, mut out, mut held) = (Vec::new(), Vec::new(), 0);
        for n in 0..count {
            let mut from = Cell { page, at: half(list + n * 2) };
            if inner {
                below.push(from.long()?);
            }
            if inner && !index {
                continue;
            }
            let row = self.payload(&mut from, index);
            held += row.as_ref().map_or(0, |(_, bytes)| bytes.len());
            if held > MOST_ON_PAGE {
                return Err(Refusal::TooLarge("a page of the database"));
            }
            out.push(row);
        }
        if inner {
            below.push(Cell { page, at: head + 8 }.long()?);
        }
        Ok((below, out))
    }

    fn payload(&self, from: &mut Cell, index: bool) -> Result<(i64, Vec<u8>)> {
        let size = from.varint()?;
        if size > kept::LARGEST {
            return Err(Refusal::TooLarge("an entry of the database"));
        }
        let size = size as usize;
        let row = if index { 0 } else { from.varint()? as i64 };
        // How much of a payload with overflow pages stays on this page (`X`, `M` and `K` in SQLite's description).
        let most = if index { (self.usable - 12) * 64 / 255 - 23 } else { self.usable - 35 };
        let least = (self.usable - 12) * 32 / 255 - 23;
        let local = match size {
            size if size <= most => size,
            size => Some(least + (size - least) % (self.usable - 4)).filter(|local| *local <= most).unwrap_or(least),
        };
        let mut out = from.take(local)?.to_vec();
        let mut next = if local < size { from.long()? } else { 0 };
        while out.len() < size {
            let page = self.page(next)?;
            let part = (size - out.len()).min(self.usable - 4);
            out.extend_from_slice(&page[4..4 + part]);
            next = u32::from_be_bytes([page[0], page[1], page[2], page[3]]);
        }
        Ok((row, out))
    }
}

/// The WAL's checksum `sum`, continued over more bytes, taken as pairs of 32-bit words.
fn wal_checksum(sum: (u32, u32), bytes: &[u8], big_endian: bool) -> (u32, u32) {
    let number = |b: &[u8]| {
        let b = [b[0], b[1], b[2], b[3]];
        if big_endian { u32::from_be_bytes(b) } else { u32::from_le_bytes(b) }
    };
    bytes.chunks_exact(8).fold(sum, |(a, b), pair| {
        let a = a.wrapping_add(number(pair)).wrapping_add(b);
        (a, b.wrapping_add(number(&pair[4..])).wrapping_add(a))
    })
}

/// All rows of one page together, overflow pages included.
const MOST_ON_PAGE: usize = 256 << 20;

struct Cell<'a> {
    page: &'a [u8],
    at: usize,
}

impl<'a> Cell<'a> {
    fn take(&mut self, count: usize) -> Result<&'a [u8]> {
        let out = self.page.get(self.at..).and_then(|rest| rest.get(..count));
        self.at += count;
        out.ok_or_else(|| Refusal::Damaged("an entry of the database goes past its page".into()))
    }

    fn long(&mut self) -> Result<u32> {
        let b = self.take(4)?;
        Ok(u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    /// Seven bits a byte, the highest first; a ninth byte counts with all eight.
    fn varint(&mut self) -> Result<u64> {
        let mut value = 0;
        for _ in 0..8 {
            let byte = self.take(1)?[0];
            value = value << 7 | u64::from(byte & 0x7f);
            if byte < 0x80 {
                return Ok(value);
            }
        }
        Ok(value << 8 | u64::from(self.take(1)?[0]))
    }
}

/// A record: the length of its header, a serial type for each field, then the fields.
fn fields<'a>(payload: &[u8], table: &'a Table, row: i64) -> Result<Row<'a>> {
    let mut head = Cell { page: payload, at: 0 };
    let end = head.varint()? as usize;
    let mut body = Cell { page: payload, at: end };
    let mut fields = Vec::new();
    while head.at < end {
        let mut int = |bytes: usize| {
            let from = body.take(bytes)?;
            let sign = if from[0] >= 0x80 { -1 } else { 0 };
            Ok::<_, Refusal>(Field::Int(from.iter().fold(sign, |n, b| n << 8 | i64::from(*b))))
        };
        fields.push(match head.varint()? {
            0 => Field::Null,
            kind @ 1..=4 => int(kind as usize)?,
            5 => int(6)?,
            6 => int(8)?,
            7 => {
                body.take(8)?;
                Field::Other
            }
            kind @ 8..=9 => Field::Int(kind as i64 - 8),
            10 | 11 => return damaged("a field of the database is of no known kind"),
            kind => Field::Bytes(body.take(((kind - 12) / 2) as usize)?.to_vec()),
        });
    }
    if let Some(field) = table.rowid.and_then(|n| fields.get_mut(n)).filter(|field| **field == Field::Null) {
        *field = Field::Int(row);
    }
    Ok(Row { names: &table.columns, fields })
}

/// The column names of a CREATE statement in the order rows store them, and the index of the `INTEGER PRIMARY KEY`.
fn columns(made: &str) -> (Vec<String>, Option<usize>) {
    let inside = made.split_once('(').map_or("", |(_, rest)| rest);
    let inside = inside.rsplit_once(')').map_or(inside, |(inside, _)| inside);
    let mut parts = vec![String::new()];
    let mut deep = 0;
    for c in inside.chars() {
        match c {
            '(' => deep += 1,
            ')' => deep -= 1,
            _ => {}
        }
        if c == ',' && deep == 0 { parts.push(String::new()) } else { parts.last_mut().unwrap().push(c) }
    }
    let clean = |name: &str| name.trim().trim_matches(['"', '`', '[', ']']).to_string();
    let (mut names, mut key, mut rowid) = (Vec::new(), Vec::new(), None);
    for part in &parts {
        let upper = part.trim().to_ascii_uppercase();
        if let Some(keys) = upper.strip_prefix("PRIMARY KEY").and_then(|_| part.split_once('(')) {
            key = keys.1.trim().trim_end_matches(')').split(',').map(clean).collect();
        } else if !["UNIQUE", "CHECK", "FOREIGN", "CONSTRAINT"].iter().any(|word| upper.starts_with(word)) {
            if upper.contains("INTEGER PRIMARY KEY") {
                rowid = Some(names.len());
            }
            names.extend(part.split_whitespace().next().map(clean));
        }
    }
    // Rows of such a table begin with the columns of the primary key.
    if made.to_ascii_uppercase().trim_end().ends_with("WITHOUT ROWID") {
        names.retain(|name| !key.contains(name));
        names.splice(0..0, key);
    }
    (names, rowid)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::made;
    use std::fs;

    fn bytes(n: usize) -> Vec<u8> {
        (0..n).map(|i| (i * 7 + n) as u8).collect()
    }

    /// Rows of every length that is stored differently, in a table with rowids and in one without.
    fn fill(db: &rusqlite::Connection) -> Vec<Vec<u8>> {
        db.execute_batch(
            "CREATE TABLE numbered(id INTEGER PRIMARY KEY AUTOINCREMENT, n INTEGER NOT NULL, value BLOB);
             CREATE TABLE keyed(kind INTEGER NOT NULL, note INTEGER, name BLOB NOT NULL, value BLOB, PRIMARY KEY(kind, name)) WITHOUT ROWID;",
        )
        .unwrap();
        let mut all: Vec<Vec<u8>> = (0..300).map(|n| bytes(n * 5)).collect();
        all.extend([4050, 4060, 4061, 4062, 4090, 8000, 100_000].map(bytes));
        for (n, value) in all.iter().enumerate() {
            let number = [0, 1, -1, 200, -40_000, 9_000_000, 1 << 40, i64::MIN][n % 8];
            db.execute("INSERT INTO numbered(n, value) VALUES(?, ?)", (number, value)).unwrap();
            let name = format!("name {n:04}").into_bytes();
            db.execute("INSERT INTO keyed VALUES(?, ?, ?, ?)", (n as i64 % 3, number, name, value)).unwrap();
        }
        all
    }

    fn holds(path: &Path, all: &[Vec<u8>]) {
        let db = Sqlite::open(path).unwrap();
        let mut n = 0;
        let each = |row: Result<Row>| {
            let row = row?;
            assert_eq!(row.int("id")?, n as i64 + 1);
            assert_eq!(row.int("n")?, [0, 1, -1, 200, -40_000, 9_000_000, 1 << 40, i64::MIN][n % 8]);
            assert_eq!(row.bytes("value")?, all[n]);
            n += 1;
            Ok(())
        };
        db.each("numbered", each).unwrap();
        assert_eq!(n, all.len());
        let mut names = Vec::new();
        db.each("keyed", |row| {
            let row = row?;
            let name = String::from_utf8(row.bytes("name")?.to_vec()).unwrap();
            let n: usize = name[5..].parse().unwrap();
            assert_eq!((row.int("kind")?, row.bytes("value")?), (n as i64 % 3, &all[n][..]));
            names.push(n);
            Ok(())
        })
        .unwrap();
        names.sort();
        names.dedup();
        assert_eq!(names.len(), all.len());
    }

    #[test]
    fn what_sqlite_wrote() {
        for size in [512, 4096, 65536] {
            let path = made::folder(&format!("sqlite-{size}")).join("db");
            let _ = fs::remove_file(&path);
            let db = rusqlite::Connection::open(&path).unwrap();
            db.execute_batch(&format!("PRAGMA page_size={size}")).unwrap();
            let all = fill(&db);
            drop(db);
            holds(&path, &all);
        }
    }

    #[test]
    fn a_wal_not_yet_checkpointed() {
        let folder = made::folder("sqlite-log");
        for name in ["db", "db-wal", "db-shm", "copy", "copy-wal"] {
            let _ = fs::remove_file(folder.join(name));
        }
        let mut db = rusqlite::Connection::open(folder.join("db")).unwrap();
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE before(x)").unwrap();
        let change = db.transaction().unwrap();
        let all = fill(&change);
        change.commit().unwrap();
        let finished = fs::metadata(folder.join("db-wal")).unwrap().len();
        db.execute("DELETE FROM numbered", ()).unwrap();
        fs::copy(folder.join("db"), folder.join("copy")).unwrap();
        let log = fs::read(folder.join("db-wal")).unwrap();
        // The second transaction without its end, as after a power cut.
        for lost in [1, 4000, 4120] {
            fs::write(folder.join("copy-wal"), &log[..log.len() - lost]).unwrap();
            holds(&folder.join("copy"), &all);
        }
        fs::write(folder.join("copy-wal"), &log[..finished as usize]).unwrap();
        holds(&folder.join("copy"), &all);
        fs::write(folder.join("copy-wal"), &log).unwrap();
        let whole = Sqlite::open(&folder.join("copy")).unwrap();
        whole.each("numbered", |_| panic!("all was deleted")).unwrap();
    }

    #[test]
    fn a_damaged_page_ends_in_a_refusal() {
        let path = made::folder("sqlite-damaged").join("db");
        let _ = fs::remove_file(&path);
        let db = rusqlite::Connection::open(&path).unwrap();
        fill(&db);
        drop(db);
        let good = fs::read(&path).unwrap();
        for at in (0..good.len()).step_by(3001) {
            let mut bad = good.clone();
            bad[at..].iter_mut().take(24).for_each(|byte| *byte ^= 0xa5);
            fs::write(&path, bad).unwrap();
            if let Ok(db) = Sqlite::open(&path) {
                for table in ["numbered", "keyed"] {
                    let _ = db.each(table, |_| Ok(()));
                }
            }
        }
        for length in [0, 50, 100, 3000, good.len() / 2] {
            fs::write(&path, &good[..length]).unwrap();
            if let Ok(db) = Sqlite::open(&path) {
                let mut lost = 0;
                db.each("numbered", |row| Ok(lost += u32::from(row.is_err()))).unwrap();
                assert!(lost > 0, "{length}");
            }
        }
    }
}
