// SPDX-License-Identifier: GPL-3.0-only
//! Reads the files of earlier versions of MD Companion: saved states, the backup file and the
//! storage of the Android WebView. Nothing here opens a file for writing.
//!
//! What is damaged, truncated, too large or of another version ends in a [`Refusal`], never in a guess.

mod bytes;
mod json;
mod leveldb;
#[cfg(test)]
mod made;
mod script_value;
mod snappy;
mod sqlite;
mod sums;
mod web_sqlite;

pub mod backup;
pub mod kept;
pub mod state;
pub mod web_settings;
pub mod web_store;

pub use json::Value;
pub use leveldb::Tail;

use std::fmt;
use std::fs::File;
use std::io::Read;
use std::path::Path;

#[derive(Debug)]
pub enum Refusal {
    /// Not the kind of file or store that was asked for.
    NotThis(&'static str),
    /// The right kind, but in a version this reader does not know: its number.
    OtherVersion(&'static str, u64),
    /// It is truncated.
    CutShort(&'static str),
    /// The last write to the store never finished. Without it the store is whole.
    Unfinished,
    /// An import of saves was stopped half way, and what it had replaced is not known.
    StoppedImport,
    /// Its contents contradict themselves or their checksum.
    Damaged(String),
    /// Larger than anything the app wrote.
    TooLarge(&'static str),
    Io(std::io::Error),
}

pub type Result<T> = std::result::Result<T, Refusal>;

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Refusal::NotThis(what) => write!(f, "not {what}"),
            Refusal::OtherVersion(what, found) => write!(f, "{what} is of another version ({found})"),
            Refusal::CutShort(what) => write!(f, "{what} is cut short"),
            Refusal::Unfinished => write!(f, "the last write to the store never finished"),
            Refusal::StoppedImport => write!(f, "an import of saves was stopped half way"),
            Refusal::Damaged(what) => write!(f, "damaged: {what}"),
            Refusal::TooLarge(what) => write!(f, "{what} is too large"),
            Refusal::Io(error) => write!(f, "could not be read: {error}"),
        }
    }
}

impl std::error::Error for Refusal {}

impl From<std::io::Error> for Refusal {
    fn from(error: std::io::Error) -> Self {
        Refusal::Io(error)
    }
}

/// Parses a whole JSON text.
pub fn read_json(bytes: &[u8]) -> Result<Value> {
    let mut json = json::Json::new(bytes, "a record");
    let all = json.value(kept::LARGEST as usize)?;
    json.end()?;
    Ok(all)
}

fn damaged<T>(what: impl Into<String>) -> Result<T> {
    Err(Refusal::Damaged(what.into()))
}

/// Reads a whole file, unless it is larger than `limit`.
fn read_file(path: &Path, limit: u64, what: &'static str) -> Result<Vec<u8>> {
    let file = File::open(path)?;
    let size = file.metadata()?.len();
    if size > limit {
        return Err(Refusal::TooLarge(what));
    }
    let mut out = Vec::with_capacity(size as usize);
    // One byte more than allowed, to detect a file that has grown since its size was read.
    file.take(limit + 1).read_to_end(&mut out)?;
    if out.len() as u64 != size {
        return damaged(format!("{what} changed while it was read"));
    }
    Ok(out)
}
