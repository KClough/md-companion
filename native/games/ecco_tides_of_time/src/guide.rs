// SPDX-License-Identifier: GPL-3.0-only
//! What the map marks and the Clues page lists: the glyphs Ecco has met, the messages he has heard, where he last breathed,
//! and the player's own mark. It follows the play on every frame and keeps the marks of each playthrough (`kept`). Whether a
//! barrier is open is never kept: that is the game's own state of the moment.

use crate::glyphs::{is_key_held, is_known, level_name, placed, Glyph, Records};
use crate::kept::{add, Playthrough};
use crate::level::{Tides, LEVEL};
use crate::messages::{self, pages};
use crate::status::{AIR, HEALTH};
use shared::ecco::{level_size, Ecco};
use shared::follow::{Around, Follow, Frame, Notes};
use shared::serde_json::Value;
use shared::Bytes;
use std::collections::BTreeMap;

/// The level byte at the title, and in the bay where a new game or a password is chosen (ROM $86C62).
const TITLE: i32 = 0;
const START_BAY: i32 = 8;
/// The names this game gives its playthroughs begin so; the program's own names do not.
const OWN_NAME: &str = "tides-";
/// Frames from one reading of the level's lists to the next.
const LISTS_EVERY: u64 = 8;

#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    /// "key" or "barrier".
    pub kind: &'static str,
    pub id: i32,
    pub x: i32,
    pub y: i32,
    pub open: bool,
    /// It was on the console's picture.
    pub seen: bool,
    /// The game has shown what it is.
    pub met: bool,
}
say::fields!(Mark { kind, id, x, y, open, seen, met });

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: f64,
    pub y: f64,
}
say::fields!(Place { x, y });

impl Place {
    fn new([x, y]: [f64; 2]) -> Place {
        Place { x, y }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Clue {
    /// The message's number, where the speaker was, and its words by pages.
    pub n: i32,
    pub x: f64,
    pub y: f64,
    pub pages: Vec<String>,
}
say::fields!(Clue { n, x, y, pages });

/// How much is kept of the level.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Remembered {
    pub glyphs: i32,
    pub clues: i32,
    pub pin: bool,
}
say::fields!(Remembered { glyphs, clues, pin });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct GuideView {
    pub key: String,
    pub marks: Vec<Mark>,
    pub key_held: bool,
    /// Where Ecco last took air in this level.
    pub last_air: Option<Place>,
    pub pin: Option<Place>,
    pub at: Option<Place>,
    /// The newest first.
    pub clues: Vec<Clue>,
    pub remembered: Remembered,
    /// A record could not be read and was left as it is.
    pub trouble: Option<bool>,
}
say::fields!(GuideView { key, marks, key_held, last_air, pin, at, clues, remembered, trouble });

/// Ecco's place in the level.
pub fn ecco(ram: &[u8]) -> Option<[f64; 2]> {
    let (size, at) = (level_size::<Tides>(ram)?, Tides::place(ram));
    Some([0, 1].map(|n| f64::from(at[n].rem_euclid(size[n]))))
}

/// Finds out where Ecco breathes.
#[derive(Default)]
struct Breath {
    air: Option<i32>,
    health: Option<i32>,
    /// His health was used up. The air the game gives him back is no breath, and where he died there is no air.
    dying: bool,
    at: Option<[f64; 2]>,
}

impl Breath {
    /// Returns the place of a breath that has just ended.
    fn after_frame(&mut self, ram: &[u8]) -> Option<[f64; 2]> {
        let (air, health) = (ram.s16(AIR), ram.s16(HEALTH));
        let rose = self.air.replace(air).is_some_and(|before| air > before);
        let before = self.health.replace(health);
        let was_well = before.is_some_and(|h| h > 0);
        if health < 0 || health == 0 && was_well {
            self.dying = true;
        } else if was_well && !rose {
            self.dying = false;
        }
        if rose && !self.dying && before.is_none_or(|before| health <= before) {
            self.at = ecco(ram).or(self.at);
            return None;
        }
        self.at.take()
    }
}

#[derive(Default)]
pub struct Guide {
    /// The cartridge is the one all this was read from.
    known: bool,
    notes: Option<Box<dyn Notes>>,
    random: Option<Box<dyn FnMut(&mut [u8])>>,
    plays: BTreeMap<String, Playthrough>,
    /// The name of the playthrough, as the program keeps it, and the one the marks shown belong to.
    name: String,
    shown: String,
    /// The level the glyphs are of, by `Ecco::level_key` and `glyphs::level_name`.
    level: Vec<u32>,
    key: String,
    /// The glyphs, and whether each is open.
    glyphs: Vec<(Glyph, bool)>,
    /// Slots of the glyphs that are on the picture now, or show what they are.
    on_picture: Vec<i32>,
    showing: Vec<i32>,
    breath: Breath,
    last_air: Option<[f64; 2]>,
    /// Where he is now.
    at: Option<[f64; 2]>,
    /// The level byte a frame ago, when known.
    before: Option<i32>,
    /// Nothing is known of the moment yet.
    fresh: bool,
    frames: u64,
    last: u64,
}

/// A playthrough's name as records are named.
fn record_name(name: &str) -> &str {
    let plain = (1..=64).contains(&name.len()) && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_');
    if plain { name } else { "untagged" }
}

impl Guide {
    fn forget(&mut self) {
        (self.fresh, self.before, self.breath) = (true, None, Breath::default());
    }

    /// The playthrough whose marks are shown.
    fn play(&mut self) -> &mut Playthrough {
        self.plays.entry(record_name(&self.shown).into()).or_default()
    }

    fn new_name(&mut self) -> String {
        let mut bytes = [0; 12];
        if let Some(random) = &mut self.random {
            random(&mut bytes);
        }
        let letter = |b: u8| char::from(b"0123456789abcdefghijklmnopqrstuvwxyz"[b as usize % 36]);
        OWN_NAME.chars().chain(bytes.into_iter().map(letter)).collect()
    }

    /// A game begun is a playthrough of its own, named in the frame the bay is left, so that every state saved from then on
    /// carries the name.
    fn name_now(&mut self, level: i32) -> Option<String> {
        let before = self.before.replace(level);
        let begins = if level == TITLE || level == START_BAY { !self.name.starts_with(OWN_NAME) } else { before == Some(START_BAY) };
        begins.then(|| {
            self.name = self.new_name();
            self.name.clone()
        })
    }

    /// Reads the level's glyphs again when the level, the playthrough or the moment is another one.
    fn look(&mut self, rom: &[u8], ram: &[u8]) {
        let level = Tides::level_key(ram);
        let same = !self.fresh && self.shown == self.name;
        if same && level == self.level && self.frames % LISTS_EVERY != 0 {
            return;
        }
        self.level = level;
        let glyphs = placed(rom, ram);
        let key = level_name(ram, &glyphs);
        if same && key == self.key {
            return;
        }
        let records = Records::read(ram);
        self.glyphs = glyphs.into_iter().map(|g| (g, records.is_open(rom, ram, &g))).collect();
        self.key = key;
        self.shown.clone_from(&self.name);
        self.fresh = false;
        self.on_picture.clear();
        self.showing.clear();
        self.breath = Breath { air: Some(ram.s16(AIR)), at: None, ..std::mem::take(&mut self.breath) };
        self.last_air = None;
    }

    fn follow_glyphs(&mut self, rom: &[u8], ram: &[u8]) {
        if self.glyphs.is_empty() {
            return;
        }
        let records = Records::read(ram);
        let (mut seen, mut met) = (Vec::new(), Vec::new());
        for (glyph, open) in &mut self.glyphs {
            *open = records.is_open(rom, ram, glyph);
            for (is, now, new) in [
                (records.is_shown(ram, glyph), &mut self.on_picture, &mut seen),
                (records.is_met(ram, glyph), &mut self.showing, &mut met),
            ] {
                if !is {
                    now.retain(|&n| n != glyph.slot());
                } else if add(now, glyph.slot()) {
                    new.push(glyph.slot());
                }
            }
        }
        if seen.is_empty() && met.is_empty() {
            return;
        }
        let key = self.key.clone();
        let play = self.play();
        let level = play.level(&key);
        let more = seen.into_iter().filter(|&n| add(&mut level.seen, n)).count() + met.into_iter().filter(|&n| add(&mut level.met, n)).count();
        if more > 0 {
            play.touch();
        }
    }

    fn hear(&mut self, rom: &[u8]) {
        for m in messages::told() {
            if pages(rom, m.number, m.part).is_some() {
                let key = self.key.clone();
                let play = self.play();
                play.level(&key).hear(m.number, m.part, m.at);
                play.touch();
            }
        }
    }

    fn keep(&mut self) {
        let Some(notes) = &mut self.notes else { return };
        for (name, play) in &mut self.plays {
            play.keep(name, !name.starts_with(OWN_NAME), &mut **notes);
        }
    }

    pub fn view(&self, rom: &[u8], ram: &[u8]) -> GuideView {
        let kept = self.plays.get(record_name(&self.shown)).and_then(|p| p.levels.get(&self.key)).cloned().unwrap_or_default();
        let mark = |&(g, open): &(Glyph, bool)| Mark {
            kind: if g.is_key { "key" } else { "barrier" },
            id: g.number,
            x: g.at[0],
            y: g.at[1],
            open,
            seen: kept.seen.contains(&g.slot()),
            met: kept.met.contains(&g.slot()),
        };
        let mut heard: Vec<_> = kept.heard.iter().collect();
        heard.sort_by_key(|h| -h.turn);
        let clue = |h: &crate::kept::Heard| Some(Clue { n: h.number, x: h.at[0], y: h.at[1], pages: pages(rom, h.number, h.part)? });
        let mut glyphs = kept.seen.clone();
        kept.met.iter().for_each(|&n| _ = add(&mut glyphs, n));
        GuideView {
            key: self.key.clone(),
            marks: self.glyphs.iter().map(mark).collect(),
            key_held: is_key_held(ram),
            last_air: self.last_air.map(Place::new),
            pin: kept.pin.map(Place::new),
            at: ecco(ram).map(Place::new),
            clues: heard.into_iter().filter_map(clue).collect(),
            remembered: Remembered { glyphs: glyphs.len() as i32, clues: kept.heard.len() as i32, pin: kept.pin.is_some() },
            trouble: self.plays.values().any(|p| p.trouble).then_some(true),
        }
    }
}

/// What a page can ask for; `Follow::act` knows them as the `type` of an action.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Do {
    /// Sets the player's mark at Ecco's place.
    Pin,
    Unpin,
    /// Everything kept of this level in this playthrough goes.
    Forget,
}

impl Guide {
    pub fn change(&mut self, what: Do) {
        let at = self.at;
        if self.key.is_empty() || what == Do::Pin && at.is_none() {
            return;
        }
        let key = self.key.clone();
        let play = self.play();
        let level = play.level(&key);
        match what {
            Do::Forget => *level = crate::kept::Level { epoch: level.epoch + 1, ..Default::default() },
            Do::Pin | Do::Unpin => {
                level.pin = at.filter(|_| what == Do::Pin);
                level.pin_turns += 1;
            }
        }
        play.touch();
        self.keep();
    }
}

impl Follow for Guide {
    fn open(&mut self, rom: &[u8], _now: u64, around: Around) {
        messages::told();
        *self = Guide { known: is_known(rom), notes: Some(around.notes), random: Some(around.random), fresh: true, ..Guide::default() };
    }

    fn after_frame(&mut self, at: Frame) -> Option<String> {
        if !self.known {
            return None;
        }
        if at.number <= self.last && self.last > 0 && !self.fresh {
            // The console was switched off and on.
            self.name.clear();
            self.forget();
        }
        self.last = at.number;
        let name = self.name_now(at.ram.u8(LEVEL));
        self.look(at.rom, at.ram);
        self.frames += 1;
        self.follow_glyphs(at.rom, at.ram);
        self.hear(at.rom);
        if let Some(place) = self.breath.after_frame(at.ram) {
            self.last_air = Some(place);
        }
        self.at = ecco(at.ram);
        self.keep();
        name
    }

    fn jumped(&mut self, _at: Frame, name: &str) {
        messages::told();
        self.name = name.into();
        self.last = 0;
        self.forget();
    }

    fn act(&mut self, action: &Value, _now: u64) {
        match action["type"].as_str() {
            Some("ecco2-pin") => self.change(Do::Pin),
            Some("ecco2-unpin") => self.change(Do::Unpin),
            Some("ecco2-forget") => self.change(Do::Forget),
            _ => {}
        }
    }

    fn close(&mut self, _now: u64) {
        self.keep();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_breath_moves_the_last_place() {
        let mut ram = vec![0; 0x10000];
        let mut breath = Breath::default();
        let mut step = |air: i32, health: i32, x: i32| {
            for (at, n) in [(AIR, air), (HEALTH, health), (0xaa1a, x), (0xdcc6 + 0x1a, 10), (0xdcc6 + 0x1c, 10)] {
                ram[at as usize..][..2].copy_from_slice(&(n as i16).to_be_bytes());
            }
            breath.after_frame(&ram)
        };
        assert_eq!([step(50, 50, 1), step(60, 50, 2), step(70, 50, 3), step(69, 50, 4)], [None, None, None, Some([3.0, 0.0])]);
        // He dies: air and health are filled together, and once more air alone.
        assert_eq!([step(0, -3, 5), step(0x380, 0x38, 6), step(0x380, 0x38, 7), step(0x37f, 0x38, 8)], [None; 4]);
    }
}
