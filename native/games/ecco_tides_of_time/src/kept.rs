// SPDX-License-Identifier: GPL-3.0-only
//! What the map remembers of a playthrough: a JSON record for each, `marks/<name>.json`.
//!
//! A record that is damaged or of a newer version is never written over: a new one begins beside it, `marks/<name>.2.json` and
//! so on. One that cannot be read at the moment is not taken for none: nothing is written until it was read.

use shared::follow::Notes;
use shared::serde_json::{from_slice, json, to_vec, Map, Value};
use std::collections::btree_map::{BTreeMap, Entry};

const VERSION: i64 = 2;
/// A record of an earlier version for all playthroughs together. It is only read.
const EARLIER: &str = "map-marks.json";
/// The most messages kept of a level; the oldest go first.
const MOST_HEARD: usize = 12;
/// How many records of one playthrough are looked for.
const MOST_RECORDS: usize = 9;
/// Frames until a record is tried again.
const AGAIN: u32 = 120;

/// A message the game showed, which of its parts, and where the speaker was.
#[derive(Clone, Debug, PartialEq)]
pub struct Heard {
    pub number: i32,
    pub part: i32,
    pub at: [f64; 2],
    /// Counts up in the level: the newest has the highest.
    pub turn: i32,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Level {
    /// Rises when the player lets the level be forgotten, so that no older record brings its marks back.
    pub epoch: i32,
    /// Slots of the glyphs that were on the picture, and of those the game showed the kind of.
    pub seen: Vec<i32>,
    pub met: Vec<i32>,
    pub heard: Vec<Heard>,
    /// The player's own mark, and how often it was set or cleared.
    pub pin: Option<[f64; 2]>,
    pub pin_turns: i32,
}

fn whole(value: &Value) -> Option<i32> {
    value.as_f64().filter(|n| n.fract() == 0.0 && (0.0..65536.0).contains(n)).map(|n| n as i32)
}

fn point(value: &Value) -> Option<[f64; 2]> {
    Some([value["x"].as_f64()?, value["y"].as_f64()?])
}

fn number(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 1e9 { json!(n as i64) } else { json!(n) }
}

impl Level {
    /// Leaves out what is malformed.
    fn read(value: &Value) -> Option<Level> {
        value.is_object().then(|| {
            let all = |name: &str| value[name].as_array().into_iter().flatten();
            let count = |of: &Value| whole(of).unwrap_or(0);
            let slots = |name: &str| {
                let mut slots: Vec<i32> = Vec::new();
                all(name).filter_map(whole).for_each(|n| _ = add(&mut slots, n));
                slots
            };
            let heard = |h: &Value| {
                let number = whole(&h["n"]).filter(|&n| n < 0x100)?;
                Some(Heard { number, part: count(&h["part"]), at: point(h)?, turn: count(&h["t"]) })
            };
            Level {
                epoch: count(&value["epoch"]),
                seen: slots("seen"),
                met: slots("met"),
                heard: all("heard").filter_map(heard).collect(),
                pin: point(&value["pin"]),
                pin_turns: count(&value["pinRev"]),
            }
        })
    }

    fn write(&self) -> Value {
        let at = |[x, y]: [f64; 2]| json!({ "x": number(x), "y": number(y) });
        let heard = |h: &Heard| json!({ "n": h.number, "part": h.part, "x": number(h.at[0]), "y": number(h.at[1]), "t": h.turn });
        json!({
            "epoch": self.epoch,
            "seen": self.seen,
            "met": self.met,
            "heard": self.heard.iter().map(heard).collect::<Vec<_>>(),
            "pin": self.pin.map(at),
            "pinRev": self.pin_turns,
        })
    }

    /// Adds what another account of the level has. The later forgetting wins whole.
    fn join(&mut self, other: &Level) {
        if other.epoch != self.epoch {
            if other.epoch > self.epoch {
                *self = other.clone();
            }
            return;
        }
        other.seen.iter().for_each(|&n| _ = add(&mut self.seen, n));
        other.met.iter().for_each(|&n| _ = add(&mut self.met, n));
        for h in &other.heard {
            match self.heard.iter_mut().find(|own| (own.number, own.part) == (h.number, h.part)) {
                Some(own) if h.turn > own.turn => own.clone_from(h),
                Some(_) => {}
                None => self.heard.push(h.clone()),
            }
        }
        self.heard.sort_by_key(|h| h.turn);
        self.forget_oldest();
        if other.pin_turns > self.pin_turns {
            (self.pin, self.pin_turns) = (other.pin, other.pin_turns);
        }
    }

    /// A message heard again counts once, as the newest.
    pub fn hear(&mut self, number: i32, part: i32, at: [i32; 2]) {
        let turn = self.heard.iter().map(|h| h.turn).max().unwrap_or(0) + 1;
        self.heard.retain(|h| (h.number, h.part) != (number, part));
        self.heard.push(Heard { number, part, at: at.map(f64::from), turn });
        self.forget_oldest();
    }

    fn forget_oldest(&mut self) {
        self.heard.drain(..self.heard.len().saturating_sub(MOST_HEARD));
    }
}

/// Adds a slot; false when it was there.
pub fn add(slots: &mut Vec<i32>, slot: i32) -> bool {
    let new = !slots.contains(&slot);
    if new {
        slots.push(slot);
    }
    new
}

type Levels = BTreeMap<String, Level>;

/// None: this is no record of this version.
fn read(bytes: &[u8]) -> Option<Levels> {
    let all: Value = from_slice(bytes).ok()?;
    let levels = all["levels"].as_object().filter(|_| all["ecco2marks"] == json!(VERSION))?;
    Some(levels.iter().filter_map(|(key, level)| Some((key.clone(), Level::read(level)?))).collect())
}

fn read_earlier(bytes: &[u8]) -> Option<Levels> {
    let all: Value = from_slice(bytes).ok()?;
    let read = |entry: &Value| {
        let mut level = Level::read(&entry[1])?;
        // The messages were in their order, without turns or parts.
        for (n, heard) in level.heard.iter_mut().enumerate() {
            (heard.part, heard.turn) = (0, n as i32 + 1);
        }
        (level.epoch, level.pin_turns) = (0, 0);
        Some((entry[0].as_str()?.to_string(), level))
    };
    Some(all["levels"].as_array()?.iter().filter_map(read).collect())
}

fn write(levels: &Levels) -> Vec<u8> {
    let all: Map<String, Value> = levels.iter().filter(|l| *l.1 != Level::default()).map(|(key, l)| (key.clone(), l.write())).collect();
    to_vec(&json!({ "ecco2marks": VERSION, "levels": all })).unwrap_or_default()
}

/// One playthrough's marks, with its record.
#[derive(Default)]
pub struct Playthrough {
    pub levels: Levels,
    /// The name of its record, once it is known.
    record: Option<String>,
    /// A record was found that cannot be read.
    pub trouble: bool,
    changed: bool,
    wait: u32,
}

impl Playthrough {
    pub fn level(&mut self, key: &str) -> &mut Level {
        self.levels.entry(key.into()).or_default()
    }

    /// Something was changed: it is written with the next `keep`.
    pub fn touch(&mut self) {
        self.changed = true;
        self.wait = 0;
    }

    fn take(&mut self, levels: Levels) {
        for (key, level) in levels {
            match self.levels.entry(key) {
                Entry::Occupied(mut own) => own.get_mut().join(&level),
                Entry::Vacant(none) => _ = none.insert(level),
            }
        }
    }

    /// To be called with every frame. `earlier`: the playthrough began before records had names of this game's own.
    pub fn keep(&mut self, name: &str, earlier: bool, notes: &mut dyn Notes) {
        if self.record.is_none() && self.wait == 0 {
            self.find(name, earlier, notes);
        }
        self.wait = self.wait.saturating_sub(1);
        if let Some(record) = self.record.as_ref().filter(|_| self.changed) {
            notes.keep_note(record, write(&self.levels));
            self.changed = false;
        }
    }

    fn find(&mut self, name: &str, earlier: bool, notes: &mut dyn Notes) {
        self.wait = AGAIN;
        let old = if earlier { notes.note(EARLIER) } else { Ok(None) };
        let Ok(old) = old else { return };
        for n in 1..=MOST_RECORDS {
            let record = if n == 1 { format!("marks/{name}.json") } else { format!("marks/{name}.{n}.json") };
            let Ok(bytes) = notes.note(&record) else { return };
            let levels = match bytes {
                None => Some(Levels::new()),
                Some(bytes) => read(&bytes),
            };
            if let Some(levels) = levels {
                self.take(levels);
                self.record = Some(record);
                break;
            }
            self.trouble = true;
        }
        if let Some(bytes) = old {
            match read_earlier(&bytes) {
                Some(levels) => self.take(levels),
                None => self.trouble = true,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct Store {
        all: BTreeMap<String, Vec<u8>>,
        fails: bool,
    }

    impl Notes for Store {
        fn note(&self, name: &str) -> Result<Option<Vec<u8>>, ()> {
            if self.fails { Err(()) } else { Ok(self.all.get(name).cloned()) }
        }
        fn keep_note(&mut self, name: &str, bytes: Vec<u8>) {
            self.all.insert(name.into(), bytes);
        }
    }

    fn mark(play: &mut Playthrough, slot: i32) {
        play.level("a").seen.push(slot);
        play.touch();
    }

    #[test]
    fn marks_come_back() {
        let mut store = Store::default();
        let mut play = Playthrough::default();
        mark(&mut play, 258);
        play.level("a").hear(7, 1, [10, 20]);
        play.level("a").pin = Some([3.0, 4.0]);
        play.keep("tides-x", false, &mut store);
        let mut again = Playthrough::default();
        again.keep("tides-x", false, &mut store);
        assert_eq!(again.levels, play.levels);
    }

    #[test]
    fn a_damaged_record_stays_as_it_is() {
        let mut store = Store::default();
        store.keep_note("marks/x.json", b"{".to_vec());
        let mut play = Playthrough::default();
        mark(&mut play, 1);
        play.keep("x", false, &mut store);
        assert!(play.trouble);
        assert_eq!((&store.all["marks/x.json"][..], store.all.contains_key("marks/x.2.json")), (&b"{"[..], true));
    }

    #[test]
    fn a_record_that_cannot_be_read_now_is_joined_later() {
        let mut store = Store::default();
        let mut first = Playthrough::default();
        mark(&mut first, 1);
        first.keep("x", false, &mut store);
        store.fails = true;
        let mut play = Playthrough::default();
        mark(&mut play, 2);
        play.keep("x", false, &mut store);
        store.fails = false;
        (0..=AGAIN).for_each(|_| play.keep("x", false, &mut store));
        assert_eq!(read(&store.all["marks/x.json"]).unwrap()["a"].seen, [2, 1]);
    }

    #[test]
    fn the_earlier_record_joins_a_playthrough_from_then() {
        let mut store = Store::default();
        store.keep_note(EARLIER, br#"{"levels":[["a",{"seen":[5],"heard":[{"n":9,"x":1,"y":2}],"pin":{"x":1.5,"y":2}}]]}"#.to_vec());
        let mut play = Playthrough::default();
        play.keep("x", true, &mut store);
        let level = &play.levels["a"];
        assert_eq!((&level.seen[..], level.heard[0].turn, level.pin), (&[5][..], 1, Some([1.5, 2.0])));
    }
}
