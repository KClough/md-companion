// SPDX-License-Identifier: GPL-3.0-only
//! The backup file the app exports: JSON with every kept file in base64, its checksum and time,
//! and every setting as text.

use std::io::{Read, Seek, SeekFrom};

use crate::json::Json;
use crate::kept::{self, Kept};
use crate::sums::crc32;
use crate::{damaged, Refusal, Result};

const WHAT: &str = "the backup file";
const FORMAT: &str = "md-companion-saves";
/// 1 is the web app's; 2 is the native program's, whose saved states have another format.
const VERSIONS: [f64; 2] = [1.0, 2.0];

/// A file of the backup, without its bytes.
#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub key: String,
    pub saved_at: Option<u64>,
    pub size: usize,
    crc32: u32,
}

/// A backup file that has been read to its end and checked.
pub struct Backup<R> {
    from: R,
    /// An ISO 8601 time, as the file has it.
    pub made: String,
    pub files: Vec<Entry>,
    pub settings: Vec<(String, String)>,
}

impl<R: Read + Seek> Backup<R> {
    /// Reads and checks the whole backup, one file at a time.
    pub fn open(mut from: R) -> Result<Self> {
        from.seek(SeekFrom::Start(0))?;
        let mut files = Vec::new();
        let head = walk(&mut from, |key, saved_at, bytes| {
            files.push(Entry { size: bytes.len(), crc32: crc32(&bytes), key, saved_at });
            Ok(())
        })?;
        Ok(Backup { from, made: head.made, files, settings: head.settings })
    }

    /// Reads the backup again and calls `give` with every file, in the order of `files`. If one has changed since
    /// `open`, that is a refusal.
    pub fn each(&mut self, mut give: impl FnMut(Kept) -> Result<()>) -> Result<()> {
        self.from.seek(SeekFrom::Start(0))?;
        let mut expected = self.files.iter();
        walk(&mut self.from, |key, saved_at, bytes| {
            match expected.next() {
                Some(entry) if entry.key == key && entry.size == bytes.len() && entry.crc32 == crc32(&bytes) => {
                    give(Kept { key, saved_at, bytes })
                }
                _ => damaged(CHANGED),
            }
        })?;
        if expected.next().is_some() {
            return damaged(CHANGED);
        }
        Ok(())
    }
}

const CHANGED: &str = "the backup file changed while it was read";
/// Far more than the settings of every game take.
const MOST_SETTINGS: usize = 4 << 20;

struct Head {
    made: String,
    settings: Vec<(String, String)>,
}

fn walk(from: impl Read, mut each: impl FnMut(String, Option<u64>, Vec<u8>) -> Result<()>) -> Result<Head> {
    let mut json = Json::new(from, WHAT);
    if !matches!(json.begins(), Ok(b'{')) {
        return Err(Refusal::NotThis("a backup of this app"));
    }
    let (mut format, mut version, mut made) = (None, None, String::new());
    let (mut files, mut settings) = (false, None);
    json.record(|json, name| {
        match name.as_str() {
            "format" => format = Some(json.value(1 << 10)?),
            "version" => version = Some(json.value(1 << 10)?),
            "made" => made = json.string(1 << 10)?,
            "files" => {
                files = true;
                json.record(|json, key| {
                    let (saved_at, bytes) = file(json, &key)?;
                    each(key, saved_at, bytes)
                })?;
            }
            "settings" => {
                let (mut all, mut room) = (Vec::new(), MOST_SETTINGS);
                json.record(|json, key| {
                    let value = json.string(room)?;
                    room = room.checked_sub(key.len() + value.len()).ok_or(Refusal::TooLarge(WHAT))?;
                    all.push((key, value));
                    Ok(())
                })?;
                settings = Some(all);
            }
            // A later build may add to the format without a new version.
            _ => json.skip()?,
        }
        // Checked after every field: the rest of another version's file may not parse here.
        if format.as_ref().is_some_and(|format| format.text() != Some(FORMAT)) {
            return Err(Refusal::NotThis("a backup of this app"));
        }
        match version.as_ref().map(|version| version.number()) {
            None => Ok(()),
            Some(Some(known)) if VERSIONS.contains(&known) => Ok(()),
            Some(Some(other)) => Err(Refusal::OtherVersion(WHAT, other as u64)),
            Some(None) => damaged("the backup file's version is no number"),
        }
    })?;
    json.end()?;
    if format.is_none() || version.is_none() {
        return Err(Refusal::NotThis("a backup of this app"));
    }
    match settings {
        Some(settings) if files => Ok(Head { made, settings }),
        _ => damaged("the backup file has no saves or no settings"),
    }
}

fn file(json: &mut Json<impl Read>, key: &str) -> Result<(Option<u64>, Vec<u8>)> {
    if !kept::is_players(key) {
        return damaged(format!("the backup file holds a name the app does not use: {key:?}"));
    }
    let (mut saved_at, mut data, mut sum) = (None, None, None);
    json.record(|json, name| {
        match name.as_str() {
            "savedAt" => saved_at = kept::time(json.value(1 << 10)?.number()),
            "data" => data = Some(json.string(kept::LARGEST as usize / 3 * 4)?),
            "crc32" => sum = Some(json.number()?),
            _ => json.skip()?,
        }
        Ok(())
    })?;
    let Some(bytes) = data.and_then(|data| base64(data.as_bytes())) else {
        return damaged(format!("{key} in the backup file"));
    };
    // The first builds wrote no checksum.
    if sum.is_some_and(|sum| sum != f64::from(crc32(&bytes))) {
        return damaged(format!("{key} in the backup file does not agree with its checksum"));
    }
    kept::check(key, &bytes)?;
    Ok((saved_at, bytes))
}

/// Strict base64: padded, no spaces, unused bits zero.
fn base64(text: &[u8]) -> Option<Vec<u8>> {
    if text.len() % 4 != 0 {
        return None;
    }
    let padding = text.iter().rev().take(2).take_while(|b| **b == b'=').count();
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let (mut bits, mut held) = (0u32, 0);
    for byte in &text[..text.len() - padding] {
        let six = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        bits = bits << 6 | u32::from(six);
        held += 6;
        if held >= 8 {
            held -= 8;
            out.push((bits >> held) as u8);
            bits &= (1 << held) - 1;
        }
    }
    (bits == 0).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    const GOOD: &str = concat!(
        r#"{"format":"md-companion-saves","version":1,"made":"2026-12-25T00:00:00.000Z","files":{"#,
        r#""save/a/battery.bin":{"savedAt":1766620800000,"data":"MTIzNDU2Nzg5","crc32":3421780262},"#,
        r#""companion/a/note":{"savedAt":5.5,"data":"/w=="}},"settings":{"sfp.zoom":"4"}}"#
    );

    fn open(text: &str) -> Result<Backup<Cursor<Vec<u8>>>> {
        Backup::open(Cursor::new(text.as_bytes().to_vec()))
    }

    #[test]
    fn unknown_fields_are_passed_over_and_store_names_refused() {
        let more = GOOD.replacen('{', r#"{"later":[[1,"\"]",{"a":[null,true]}],{}],"#, 1).replacen(r#""data":"MT"#, r#""also":{"x":[1,2]},"data":"MT"#, 1);
        assert_eq!(open(&more).unwrap().files.len(), 2);
        assert!(open(&more.replacen("null", "nul", 1)).is_err());
        for end in [".kept1", ".before", ".tmp"] {
            assert!(open(&GOOD.replacen("battery.bin", &format!("battery.bin{end}"), 1)).is_err(), "{end}");
        }
        assert!(open(&GOOD.replacen(r#""4""#, &format!("\"{}\"", "4".repeat(MOST_SETTINGS)), 1)).is_err());
    }

    #[test]
    fn a_backup_that_lost_files_between_the_two_readings() {
        let mut backup = open(GOOD).unwrap();
        let cut = GOOD;
        let at = cut.find(r#","companion/a/note""#).unwrap();
        let end = cut.find(r#"},"settings""#).unwrap();
        backup.from = Cursor::new([&cut[..at], &cut[end..]].concat().into_bytes());
        assert!(backup.each(|_| Ok(())).is_err());
    }

    #[test]
    fn gives_every_file() {
        let mut backup = open(GOOD).unwrap();
        let mut files = Vec::new();
        backup.each(|kept| Ok(files.push(kept))).unwrap();
        assert_eq!(files[0], Kept { key: "save/a/battery.bin".into(), saved_at: Some(1766620800000), bytes: b"123456789".to_vec() });
        assert_eq!(files[1], Kept { key: "companion/a/note".into(), saved_at: Some(6), bytes: vec![0xff] });
        assert_eq!(backup.settings, [("sfp.zoom".into(), "4".into())]);
        assert_eq!(backup.made, "2026-12-25T00:00:00.000Z");
    }

    #[test]
    fn refuses_every_shorter_file() {
        for length in 0..GOOD.len() {
            assert!(open(&GOOD[..length]).is_err(), "{length}");
        }
    }

    #[test]
    fn refuses_what_was_changed() {
        for (old, new) in [
            ("MTIzNDU2Nzg5", "MTIzNDU2Nzg4"),
            ("MTIzNDU2Nzg5", "MTIzNDU2Nzg"),
            ("/w==", "/x=="),
            ("/w==", "/ w="),
            ("3421780262", "3421780263"),
            ("3421780262", "null"),
            ("save/a/", "save/../"),
            ("save/a/", "rom/a/"),
            ("\"4\"", "4"),
            ("\"files\"", "\"other\""),
            ("\"settings\"", "\"other\""),
            ("}}", "}}}"),
        ] {
            assert!(open(&GOOD.replace(old, new)).is_err(), "{old} to {new}");
        }
        assert!(matches!(open(&GOOD.replace("\"version\":1", "\"version\":3")), Err(Refusal::OtherVersion(_, 3))));
        assert!(open(&GOOD.replace("\"version\":1", "\"version\":2")).is_ok());
        assert!(matches!(open(&GOOD.replace("md-companion-saves", "other")), Err(Refusal::NotThis(_))));
        assert!(matches!(open("PK\x03\x04"), Err(Refusal::NotThis(_))));
        assert!(matches!(open("{}"), Err(Refusal::NotThis(_))));
    }
}
