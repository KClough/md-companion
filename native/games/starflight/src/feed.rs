// SPDX-License-Identifier: GPL-3.0-only
//! Which playthrough is played, and what is heard of it between two looks at work RAM.
//!
//! Every playthrough has a random name, which saved states carry. A game begun at the title is new, unless it was loaded from
//! the cartridge: then it gets the name back that it had when it was saved. For a moment after the title it is not known which
//! of the two it is, and nothing is told, so that no log is opened under a wrong name.

use crate::addresses::Addresses;
use crate::state::Class;
use crate::tracker::Heard;
use serde_json::{json, Value};
use shared::{hash_bytes, Bytes};

/// Frames to wait for the game to say whether it was loaded.
const SETTLE: i32 = 90;
/// More than this between two looks: nobody is listening.
const MOST: usize = 400;
/// The block in which the game packs what it saves: its length, and its mark.
const BLOCK: usize = 0x800;
const MARK_AT: i32 = 0x7b0;
const MARK: i32 = 0x1234;
const MOST_SAVES: usize = 24;

#[derive(Default)]
pub struct Feed {
    /// Empty before any game.
    pub name: String,
    waiting: Vec<(i64, Heard)>,
    was_title: Option<bool>,
    settle: i32,
    jumped: bool,
    /// What was told last.
    told: Option<String>,
    /// What was saved in the cartridge, by a hash of the block, and its playthrough, the newest last.
    saves: Vec<(String, String)>,
    /// The block at the last frame.
    block: String,
    /// A loaded block whose playthrough is not known: it is that of the game that goes on from it.
    unnamed: Option<String>,
}

/// The block's hash. None while it holds no finished save.
fn block(ram: &[u8], a: &Addresses) -> Option<String> {
    let from = a.ram.slot_block;
    let bytes = ram.get(from as usize..from as usize + BLOCK)?;
    (ram.u16(from + MARK_AT) == MARK).then(|| hash_bytes(bytes.iter().copied()))
}

/// Whether the game that has begun is the one in the block: it has the captain, whom a new game does not have yet.
fn is_loaded(ram: &[u8], a: &Addresses) -> bool {
    const NAME: usize = 8;
    let own = |at: i32| ram.get(at as usize..at as usize + NAME).unwrap_or(&[]);
    let (captain, from) = (own(a.at.captain_name), a.ram.slot_block as usize);
    let named = captain.first().is_some_and(|c| c.is_ascii_uppercase());
    named && ram.get(from..from + BLOCK).is_some_and(|b| b.windows(NAME).any(|w| w == captain))
}

impl Feed {
    pub fn new(saves: Option<Value>) -> Feed {
        let pair = |v: &Value| Some((v[0].as_str()?.to_string(), v[1].as_str()?.to_string()));
        let saves = saves.as_ref().and_then(Value::as_array).into_iter().flatten().filter_map(pair).collect();
        Feed { saves, ..Feed::default() }
    }

    pub fn saves(&self) -> Value {
        self.saves.iter().map(|(block, name)| json!([block, name])).collect()
    }

    pub fn push(&mut self, frame: i64, heard: Heard) {
        if self.waiting.len() < MOST {
            self.waiting.push((frame, heard));
        }
    }

    /// Another moment was loaded, with the name it carries.
    pub fn jumped(&mut self, name: &str) {
        let saves = std::mem::take(&mut self.saves);
        *self = Feed { name: name.into(), saves, jumped: true, ..Feed::default() };
    }

    /// Nothing is to be told yet.
    pub fn is_settling(&self) -> bool {
        self.settle > 0
    }

    fn keep(&mut self, block: String) {
        self.saves.retain(|s| s.0 != block);
        self.saves.push((block, self.name.clone()));
        let old = self.saves.len().saturating_sub(MOST_SAVES);
        self.saves.drain(..old);
    }

    /// After every frame. Returns whether the list of saves has changed.
    pub fn after_frame(&mut self, ram: &[u8], a: &Addresses, new_name: impl FnOnce() -> String) -> bool {
        let is_title = matches!(Class::read(ram, a), Class::Title);
        let was_title = self.was_title.replace(is_title);
        let before = std::mem::take(&mut self.block);
        self.block = block(ram, a).unwrap_or_default();
        if is_title {
            self.settle = 0;
            return false;
        }
        if was_title == Some(true) {
            self.name.clear();
            self.settle = SETTLE;
        } else if self.settle > 0 {
            self.settle -= 1;
            if self.name.is_empty() && !self.block.is_empty() && is_loaded(ram, a) {
                match self.saves.iter().find(|s| s.0 == self.block) {
                    Some((_, name)) => (self.name, self.settle) = (name.clone(), 0),
                    None => self.unnamed = Some(self.block.clone()),
                }
            }
        }
        if self.settle > 0 {
            return false;
        }
        if self.name.is_empty() {
            self.name = new_name();
        }
        if let Some(block) = self.unnamed.take() {
            self.keep(block);
            return true;
        }
        // The game packs a save over a few frames.
        let packed = was_title == Some(false) && before != self.block && !self.block.is_empty();
        if packed {
            self.keep(self.block.clone());
        }
        packed
    }

    /// What was heard, in order, with the frame of each.
    pub fn take(&mut self, frame: i64) -> Vec<(i64, Heard)> {
        let mut out = Vec::new();
        if std::mem::take(&mut self.jumped) {
            out.push((frame, Heard::Jump));
        }
        let name = if self.was_title == Some(true) { "" } else { &self.name };
        if self.told.as_deref() != Some(name) {
            self.told = Some(name.into());
            out.push((frame, Heard::Playthrough(name.into())));
        }
        out.append(&mut self.waiting);
        out
    }
}
