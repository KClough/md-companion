// SPDX-License-Identifier: GPL-3.0-only
//! For a game that does more than show the current moment: it follows the play from frame to frame, remembers things
//! between plays, answers its pages, or presses buttons for the player.

use serde_json::Value;
use std::collections::BTreeSet;

/// Storage for what a game remembers, a record for each name the game chooses, such as "journal.json". The program
/// provides it (`note` and `keep_note` of its saves).
pub trait Notes {
    /// None: there is none. An error: there is one that cannot be read now.
    fn note(&self, name: &str) -> Result<Option<Vec<u8>>, ()>;
    fn keep_note(&mut self, name: &str, bytes: Vec<u8>);
}

/// Those records as JSON. One that `read` found unreadable is never written over.
pub struct Records {
    notes: Box<dyn Notes>,
    unreadable: BTreeSet<String>,
}

pub enum Record {
    None,
    Unreadable,
    Kept(Value),
}

impl Records {
    pub fn new(notes: Box<dyn Notes>) -> Self {
        Self { notes, unreadable: BTreeSet::new() }
    }

    pub fn read(&mut self, name: &str) -> Record {
        let read = match self.notes.note(name) {
            Ok(None) => Record::None,
            Ok(Some(bytes)) => serde_json::from_slice(&bytes).map_or(Record::Unreadable, Record::Kept),
            Err(()) => Record::Unreadable,
        };
        if let Record::Unreadable = read {
            self.unreadable.insert(name.into());
        }
        read
    }

    /// The record, or null.
    pub fn value(&mut self, name: &str) -> Value {
        if let Record::Kept(value) = self.read(name) { value } else { Value::Null }
    }

    /// Whether `read` found this one unreadable, so that `keep` does nothing.
    pub fn is_unreadable(&self, name: &str) -> bool {
        self.unreadable.contains(name)
    }

    pub fn keep(&mut self, name: &str, record: &impl serde::Serialize) {
        if self.is_unreadable(name) {
            return;
        }
        if let Ok(bytes) = serde_json::to_vec(record) {
            self.notes.keep_note(name, bytes);
        }
    }
}

/// What `Follow::open` is given.
pub struct Around {
    pub notes: Box<dyn Notes>,
    /// Fills the bytes with random values.
    pub random: Box<dyn FnMut(&mut [u8])>,
}

/// The console after a frame.
#[derive(Clone, Copy)]
pub struct Frame<'a> {
    pub rom: &'a [u8],
    pub ram: &'a [u8],
    /// The console's own frame number.
    pub number: u64,
    /// The player's clock, in milliseconds since 1970.
    pub now: u64,
}

/// Only `open` is required.
pub trait Follow {
    /// Once, before the first frame.
    fn open(&mut self, rom: &[u8], now: u64, around: Around);

    /// After every frame that is played, shown or not, and before the pages are read. A name it returns is the new name of
    /// this playthrough, stored with every saved state and rewind state made from now on.
    fn after_frame(&mut self, _at: Frame) -> Option<String> {
        None
    }

    /// A saved state was loaded, or a rewind has ended. The frame number is that of the state, although the console may have
    /// run one more frame to show it; `name` is the playthrough's name saved with the state.
    fn jumped(&mut self, _at: Frame, _name: &str) {}

    /// A page asks for something: a JSON object with its `kind`. An unknown kind is ignored.
    fn act(&mut self, _action: &Value, _now: u64) {}

    /// The buttons to hold beside the player's for the frame to come, as `Genesis::set_buttons` takes them. `held` are
    /// the player's; `any` says that a key or a button is down, one of the console's or not.
    fn pad(&mut self, _ram: &[u8], _held: u32, _any: bool) -> u32 {
        0
    }

    /// Whether the player asked for the current journey in the game to run fast, as with fast-forward.
    fn hurries(&self) -> bool {
        false
    }

    /// Whether the title screen is up, where skipping the opening ends; None where that is not known.
    fn title_ready(&self, _ram: &[u8]) -> Option<bool> {
        None
    }

    /// The game is being closed: write what is not stored yet.
    fn close(&mut self, _now: u64) {}
}
