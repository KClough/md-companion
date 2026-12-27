// SPDX-License-Identifier: GPL-3.0-only
//! An in-memory disk that can fail in the ways real ones do.
#![allow(dead_code)]

use mdprogram::disk::{Disk, File};
use mdprogram::store::Store;
use std::collections::BTreeMap;
use std::io;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct State {
    pub files: BTreeMap<String, Vec<u8>>,
    pub times: BTreeMap<String, u64>,
    /// How many more changes succeed before the power is cut. A write that is cut leaves half a file.
    pub changes_left: Option<usize>,
    /// How many bytes the card can hold.
    pub room: Option<usize>,
    /// Paths that cannot be read.
    pub unreadable: Vec<String>,
    /// Folders cannot be listed.
    pub unlisted: bool,
}

#[derive(Clone, Default)]
pub struct Card(pub Arc<Mutex<State>>);

/// The device's clock, which tests can set back.
pub static CLOCK: AtomicU64 = AtomicU64::new(1_000_000);

pub fn clock() -> u64 {
    CLOCK.load(Ordering::Relaxed)
}

impl Card {
    pub fn store(&self) -> Store {
        Store::new(Box::new(self.clone()), Box::new(self.clone()))
    }

    pub fn put(&self, path: &str, bytes: &[u8], time: u64) {
        let mut card = self.0.lock().unwrap();
        card.files.insert(path.into(), bytes.into());
        card.times.insert(path.into(), time);
    }

    pub fn file(&self, path: &str) -> Option<Vec<u8>> {
        self.0.lock().unwrap().files.get(path).cloned()
    }

    pub fn names(&self) -> Vec<String> {
        self.0.lock().unwrap().files.keys().cloned().collect()
    }

    /// Another card with the same files.
    pub fn copy(&self) -> Card {
        let card = self.0.lock().unwrap();
        Card(Arc::new(Mutex::new(State { files: card.files.clone(), times: card.times.clone(), ..Default::default() })))
    }

    pub fn cut_after(&self, changes: Option<usize>) {
        self.0.lock().unwrap().changes_left = changes;
    }
}

/// Counts a change. False if the power is cut during this one.
fn change(card: &mut State) -> io::Result<bool> {
    match &mut card.changes_left {
        None => Ok(true),
        Some(0) => Err(io::ErrorKind::BrokenPipe.into()),
        Some(left) => {
            *left -= 1;
            Ok(*left > 0)
        }
    }
}

impl Disk for Card {
    fn read(&self, path: &str) -> io::Result<Option<File>> {
        let card = self.0.lock().unwrap();
        if card.unreadable.iter().any(|p| p == path) {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        Ok(card.files.get(path).map(|bytes| File { bytes: bytes.clone(), time: card.times.get(path).copied().unwrap_or(0) }))
    }

    fn list(&self, folder: &str) -> io::Result<Vec<String>> {
        let below = if folder.is_empty() { String::new() } else { format!("{folder}/") };
        let card = self.0.lock().unwrap();
        if card.unlisted {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        Ok(card.files.keys().filter(|p| p.starts_with(&below)).cloned().collect())
    }

    fn write_dated(&self, path: &str, bytes: &[u8], time: Option<u64>) -> io::Result<()> {
        let mut card = self.0.lock().unwrap();
        let whole = change(&mut card)?;
        let used: usize = card.files.values().map(Vec::len).sum();
        let fits = card.room.map_or(bytes.len(), |room| room.saturating_sub(used).min(bytes.len()));
        let part = if whole { fits } else { bytes.len() / 2 };
        card.files.insert(path.into(), bytes[..part].into());
        card.times.insert(path.into(), time.unwrap_or_else(clock));
        match (whole, part == bytes.len()) {
            (true, true) => Ok(()),
            (true, false) => Err(io::ErrorKind::StorageFull.into()),
            _ => Err(io::ErrorKind::BrokenPipe.into()),
        }
    }

    fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        let mut card = self.0.lock().unwrap();
        if !change(&mut card)? {
            return Err(io::ErrorKind::BrokenPipe.into());
        }
        let bytes = card.files.remove(from).ok_or(io::ErrorKind::NotFound)?;
        let time = card.times.remove(from).unwrap_or(0);
        card.files.insert(to.into(), bytes);
        card.times.insert(to.into(), time);
        Ok(())
    }

    fn remove(&self, path: &str) -> io::Result<()> {
        let mut card = self.0.lock().unwrap();
        if change(&mut card)? {
            card.files.remove(path);
        }
        Ok(())
    }
}
