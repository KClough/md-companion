// SPDX-License-Identifier: GPL-3.0-only
//! The log of a playthrough: everything that happened, a line of JSON for each event, 256 to a record, only the last of
//! which is ever written again. The form is that of earlier versions, whose logs are read and carried on.

use crate::decode::Member;
use serde::{Deserialize, Serialize};
use shared::follow::Notes;

const CHUNK: usize = 256;
/// Milliseconds from a change until it is written.
const WAIT: u64 = 1000;
/// The record with the name of the playthrough played last.
const LATEST: &str = "log/latest";
const SCHEMA: i32 = 1;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
}
say::fields!(Spot { x, y });

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Gains {
    pub hp: i32,
    pub mp: i32,
    pub attack: i32,
    pub defence: i32,
    pub agility: i32,
}
say::fields!(Gains { hp, mp, attack, defence, agility });

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum Event {
    /// Nothing before it leads to what follows: a saved state, a rewind, another playthrough.
    StateJump { reason: String },
    MapEntered { from: Option<i32> },
    BattleStarted { battle_index: i32 },
    /// "won", "lost", "retreated" or "unknown".
    BattleEnded { battle_index: i32, result: String },
    MemberJoined { member: i32 },
    LevelGained { member: i32, level: i32, gains: Gains },
    ItemGained { member: i32, item: i32 },
    ItemLost { member: i32, item: i32 },
    MoneyChanged { delta: i32, money: i32 },
    ShopSeen { shop: i32, items: Vec<i32> },
    /// The records of all members when `full`, else of those that changed.
    PartyUpdate { full: bool, members: Vec<Member>, left: Vec<i32> },
    StorageUpdate { items: Vec<i32> },
    /// Squares shown for the first time, as `seen::encode` writes them, counted on the map; without `placed` those of a
    /// battle are counted from the battlefield's corner.
    MapSeen {
        squares: String,
        #[serde(default)]
        count: usize,
        position: Option<Spot>,
        #[serde(default)]
        placed: bool,
    },
    MapPicture {
        file: String,
        plane: String,
        backdrop: i32,
        roof: String,
    },
    EnemySeen { battle_index: i32, combatant: i32, kind: i32, x: i32, y: i32 },
    BattleRound { battle_index: i32, round: i32, order: Vec<i32> },
    BattleTurn { battle_index: i32, round: i32, combatant: i32 },
    UnitFell { battle_index: i32, combatant: i32, side: String, kind: i32 },
    TextLine { message: i32, kind: String, speaker: Option<i32>, text: String, symbols: usize, hash: String },
    /// "secrets": what is easily missed may be shown. Earlier versions also kept names given to maps, "map", portraits,
    /// "speaker", and the "playthrough".
    LabelSet {
        what: String,
        #[serde(default)]
        index: i32,
        label: String,
    },
    GameSaved { slot: usize },
    GameLoaded { slot: usize },
}

/// Where and when an event happened.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Context {
    pub frame: u64,
    pub map: i32,
    pub battle: Option<i32>,
    pub scene: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    /// An event with an id is logged once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default)]
    pub session: String,
    #[serde(default)]
    pub seq: i64,
    /// Milliseconds since 1970.
    #[serde(default)]
    pub t: u64,
    #[serde(flatten)]
    pub at: Context,
    #[serde(flatten)]
    pub event: Event,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Meta {
    key: String,
    label: String,
    tagged: bool,
    #[serde(default)]
    written_at: u64,
}

/// The part of a record's name that is a playthrough's.
fn folder(name: &str) -> String {
    let safe: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || "_-".contains(c) { c } else { '_' }).collect();
    format!("log/{}", if safe.is_empty() { "_" } else { &safe })
}

pub struct Log {
    pub name: String,
    folder: String,
    /// The number of the last record and its lines, kept as they were read: this version may not know them all.
    chunk: usize,
    lines: Vec<String>,
    seq: i64,
    ids: std::collections::BTreeSet<String>,
    /// Since when something is not written yet.
    changed: Option<u64>,
    /// A record that could not be read is not written over: nothing more is kept.
    unreadable: bool,
}

impl Log {
    /// The playthrough played last.
    pub fn latest(notes: &dyn Notes) -> Option<String> {
        String::from_utf8(notes.note(LATEST).ok()??).ok().filter(|name| !name.is_empty())
    }

    /// The log, new if there is none, and what is in it.
    pub fn open(notes: &dyn Notes, name: &str) -> (Log, Vec<Entry>) {
        let mut log = Log {
            name: name.into(),
            folder: folder(name),
            chunk: 0,
            lines: Vec::new(),
            seq: 0,
            ids: Default::default(),
            changed: None,
            unreadable: false,
        };
        let mut entries: Vec<Entry> = Vec::new();
        for chunk in 0.. {
            let bytes = match notes.note(&log.record(chunk)) {
                Ok(Some(bytes)) => bytes,
                Ok(None) => break,
                Err(()) => {
                    log.unreadable = true;
                    break;
                }
            };
            let text = String::from_utf8_lossy(&bytes);
            log.chunk = chunk;
            log.lines = text.lines().filter(|l| !l.trim().is_empty()).map(String::from).collect();
            entries.extend(log.lines.iter().filter_map(|l| serde_json::from_str::<Entry>(l).ok()));
        }
        for e in &entries {
            log.seq = log.seq.max(e.seq);
            log.ids.extend(e.id.clone());
        }
        (log, entries)
    }

    fn record(&self, chunk: usize) -> String {
        format!("{}/events/{chunk:06}", self.folder)
    }

    /// The name of a record kept beside the log.
    pub fn beside(&self, file: &str) -> String {
        format!("{}/{file}", self.folder)
    }

    /// Adds an event, and returns the entry; none when its id is there already.
    pub fn add(&mut self, notes: &mut dyn Notes, mut entry: Entry) -> Option<Entry> {
        if entry.id.as_ref().is_some_and(|id| !self.ids.insert(id.clone())) {
            return None;
        }
        if self.lines.len() >= CHUNK {
            self.write(notes, entry.t);
            self.chunk += 1;
            self.lines.clear();
        }
        self.seq += 1;
        entry.seq = self.seq;
        let mut line = serde_json::to_value(&entry).ok()?;
        line["schema"] = SCHEMA.into();
        line["campaign"] = self.name.as_str().into();
        self.lines.push(line.to_string());
        self.changed.get_or_insert(entry.t);
        Some(entry)
    }

    /// Writes what has waited long enough.
    pub fn due(&mut self, notes: &mut dyn Notes, now: u64) {
        if self.changed.is_some_and(|since| now >= since + WAIT || now < since) {
            self.write(notes, now);
        }
    }

    pub fn write(&mut self, notes: &mut dyn Notes, now: u64) {
        if self.changed.take().is_none() || self.unreadable {
            return;
        }
        notes.keep_note(&self.record(self.chunk), (self.lines.join("\n") + "\n").into_bytes());
        let meta = Meta { key: self.name.clone(), label: self.name.clone(), tagged: true, written_at: now };
        if let Ok(bytes) = serde_json::to_vec(&meta) {
            notes.keep_note(&format!("{}/meta", self.folder), bytes);
        }
        notes.keep_note(LATEST, self.name.clone().into_bytes());
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::BTreeMap;
    use std::rc::Rc;

    #[derive(Clone, Default)]
    pub struct Memory(pub Rc<RefCell<BTreeMap<String, Vec<u8>>>>);

    impl Notes for Memory {
        fn note(&self, name: &str) -> Result<Option<Vec<u8>>, ()> {
            Ok(self.0.borrow().get(name).cloned())
        }
        fn keep_note(&mut self, name: &str, bytes: Vec<u8>) {
            self.0.borrow_mut().insert(name.into(), bytes);
        }
    }

    #[test]
    fn a_log_is_read_back_and_carried_on() {
        let mut notes = Memory::default();
        // Two lines of an earlier version, and one of a kind this one does not know.
        let old = r#"{"schema":1,"campaign":"a","session":"s1","source":"native","seq":1,"t":5,"type":"map_seen","map":3,"squares":"0:1-3","count":3,"position":{"x":1.25,"y":2},"placed":true,"frame":9,"battle":null,"scene":"exploring","at":"2026-12-01T10:00:00.000Z"}
{"seq":2,"t":6,"type":"party_update","full":true,"members":[{"index":0,"name":"A","class":0,"level":1,"hp":12,"hpMax":12,"base":{"move":6},"items":[{"index":3,"equipped":true,"broken":false}]}],"left":[],"frame":9,"map":3,"battle":null,"scene":""}
{"seq":3,"t":7,"type":"other"}
"#;
        notes.keep_note("log/a/events/000000", old.into());
        let (mut log, entries) = Log::open(&notes, "a");
        let seen = Event::MapSeen { squares: "0:1-3".into(), count: 3, position: Some(Spot { x: 1.25, y: 2.0 }), placed: true };
        assert_eq!((entries.len(), &entries[0].event, entries[0].at.map), (2, &seen, 3));
        let Event::PartyUpdate { members, .. } = &entries[1].event else { panic!() };
        assert_eq!((members[0].hp_max, members[0].base.r#move, members[0].items[0].equipped), (12, 6, true));
        for slot in 0..300 {
            let entry = Entry { id: None, session: "s".into(), seq: 0, t: 10, at: Context::default(), event: Event::GameSaved { slot } };
            log.add(&mut notes, entry);
        }
        log.write(&mut notes, 20);
        let kept = notes.0.borrow();
        assert!(String::from_utf8_lossy(&kept["log/a/events/000000"]).starts_with(old));
        assert_eq!(Log::latest(&notes).as_deref(), Some("a"));
        assert_eq!(Log::open(&notes, "a").1.len(), 302);
    }
}
