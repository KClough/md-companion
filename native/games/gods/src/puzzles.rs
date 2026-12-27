// SPDX-License-Identifier: GPL-3.0-only
//! What the level waits for, read from the game's own list of puzzles in work RAM: a hundred records a level
//! ($FFB01A), each with up to three conditions, a place and a result ($462C), started by the block the hero stands on
//! ($77A8). So a page can say what is wanted where, and what of it is true now.

use crate::shop::{name, HANDS, ITEMS, WEAPON, WEAPONS};
use crate::status::score;
use shared::Bytes;
use std::collections::HashMap;

/// A place of the level in its pixels.
pub type At = [i32; 2];

/// The blocks of the map: 128 by 64, each 32 by 16 pixels, with the number of the place they belong to.
const MAP: i32 = 0x885e;
const PLACES: i32 = 0x502a;
const PLACE_COUNT: i32 = 253;
const RECORDS: i32 = 0xb01a;
const RECORD: i32 = 24;
const SWITCHES: i32 = 0x62f6;
const THINGS: i32 = 0x4342;
const BAG: i32 = 0xf22e;
/// The clock some of them look at: frames since it was set to nothing, and frames a second.
const CLOCK: i32 = 0xf2aa;
const RATE: i32 = 0xeec0;
const TRAPS: [i32; 3] = [0x32, 0x75, 0x82];
const STONES: [i32; 4] = [0x3e, 0x76, 0x78, 0x7a];

#[derive(Clone, PartialEq)]
pub struct Need {
    pub text: String,
    pub ok: bool,
    /// Where on the map it is, when it has a place.
    pub at: Option<At>,
}
say::fields!(Need { text, ok, at });

#[derive(Clone, PartialEq)]
pub struct Spot {
    pub id: i32,
    /// A bonus or a help the game keeps to itself; else a part of the way: a door, a key, a trap.
    pub secret: bool,
    pub title: String,
    /// Where the hero has to stand.
    pub places: Vec<At>,
    pub needs: Vec<Need>,
    /// Where it happens, and where a door leads.
    pub to: Option<At>,
    pub leads: Option<At>,
    /// The thing it brings, for its picture.
    pub brings: Option<i32>,
}
say::fields!(Spot { id, places, needs, title, secret, to, leads, brings });

#[derive(Clone, PartialEq)]
pub struct Thing {
    pub id: i32,
    pub at: At,
    pub secret: bool,
}
say::fields!(Thing { id, at, secret });

pub fn far(a: At, b: At) -> f32 {
    ((a[0] - b[0]) as f32).hypot((a[1] - b[1]) as f32)
}

fn used(ram: &[u8], place: i32) -> bool {
    ram.u16(PLACES + place * 4) >= 0x8000
}

/// 0 for use at once, 1 treasure, 2 to carry, 3 switches, 4 traps and blocks.
fn kind(ram: &[u8], id: i32) -> i32 {
    ram.u16(ITEMS + id * 10 + 4)
}

fn seconds(ram: &[u8]) -> i64 {
    i64::from(ram.u32(CLOCK)) / i64::from(ram.u16(RATE).max(1))
}

/// Where the record of a place lies, if it has one.
fn record(ram: &[u8], place: i32) -> Option<i32> {
    (ram.u16(PLACES + place * 4) == 3).then(|| RECORDS + ram.u16(PLACES + place * 4 + 2) * RECORD)
}

/// The blocks of each place gathered into spots a hand's breadth apart.
fn cells(ram: &[u8]) -> HashMap<i32, Vec<At>> {
    let mut sums: HashMap<i32, Vec<[i32; 3]>> = HashMap::new();
    for i in 0..128 * 64 {
        let place = ram.u8(MAP + i) - 3;
        if place < 0 {
            continue;
        }
        let (x, y) = ((i % 128) * 32 + 16, (i >> 7) * 16 + 8);
        let spots = sums.entry(place).or_default();
        let near = |s: &&mut [i32; 3]| {
            let mean = |sum: i32| sum as f32 / s[2] as f32;
            (mean(s[0]) - x as f32).hypot(mean(s[1]) - y as f32) < 64.0
        };
        match spots.iter_mut().find(near) {
            Some(s) => *s = [s[0] + x, s[1] + y, s[2] + 1],
            None => spots.push([x, y, 1]),
        }
    }
    let mean = |sum: i32, n: i32| (2 * sum + n) / (2 * n);
    sums.into_iter().map(|(place, spots)| (place, spots.iter().map(|&[x, y, n]| [mean(x, n), mean(y, n)]).collect())).collect()
}

pub fn things(ram: &[u8]) -> Vec<Thing> {
    let thing = |i| {
        let at = THINGS + i * 8;
        let id = ram.u16(at + 4);
        let not_one = id >= WEAPON + WEAPONS || id < WEAPON && (id >= 0x82 || kind(ram, id) > 2);
        (!not_one).then(|| Thing { id, at: [ram.u16(at), ram.u16(at + 2)], secret: id >= WEAPON || kind(ram, id) < 2 })
    };
    (0..200).filter_map(thing).collect()
}

fn nearest(all: impl IntoIterator<Item = At>, to: At) -> Option<At> {
    all.into_iter().min_by(|&a, &b| far(a, to).total_cmp(&far(b, to)))
}

struct Result {
    title: String,
    secret: bool,
    to: Option<At>,
    leads: Option<At>,
    brings: Option<i32>,
}

/// What a condition comes to.
enum Condition {
    Nothing,
    /// It can no longer come true, or never could.
    Lost,
    Need(Need),
}

struct Level<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    places: HashMap<i32, Vec<At>>,
    lying: Vec<Thing>,
    /// The places that have a record.
    triggers: Vec<i32>,
}

impl Level<'_> {
    fn called(&self, id: i32) -> String {
        name(self.rom, self.ram, id)
    }

    /// The nearest spot of a place.
    fn spot_of(&self, place: i32, from: At) -> Option<At> {
        nearest(self.places.get(&place).into_iter().flatten().copied(), from)
    }

    /// The place a thing comes from when it does not lie about yet.
    fn source(&self, id: i32) -> Option<At> {
        let ram = self.ram;
        self.triggers.iter().find_map(|&place| {
            let r = record(ram, place)?;
            let brings = self.places.contains_key(&place) && ram.u16(r + 16) & 0x7fff == 0 && ram.u16(r + 18) == id;
            brings.then(|| [ram.u16(r + 12), ram.u16(r + 14)])
        })
    }

    fn need(&self, what: i32, n: i32, from: At) -> Condition {
        let ram = self.ram;
        let need = |text: String, ok: bool, at: Option<At>| Condition::Need(Need { text, ok, at });
        let in_bag = || [0, 2, 4, 6].iter().any(|i| ram.u16(BAG + i) == n);
        let in_hand = || HANDS.iter().any(|&at| ram.u16(at) == n);
        match what {
            0 => Condition::Nothing,
            1 => {
                let held = in_bag();
                let lying = || nearest(self.lying.iter().filter(|t| t.id == n).map(|t| t.at), from);
                let at = if held { None } else { lying().or_else(|| self.source(n)) };
                need(format!("Carry: {}", self.called(n)), held, at)
            }
            2 => need(format!("Do not carry: {}", self.called(n)), !in_bag(), None),
            3 => need(format!("Weapon: {}", self.called(WEAPON + n)), in_hand(), None),
            4 => need(format!("Not the weapon: {}", self.called(WEAPON + n)), !in_hand(), None),
            5 | 6 => {
                let done = used(ram, n - 1);
                let puzzle = record(ram, n - 1).is_some();
                let at = self.spot_of(n - 1, from);
                if what == 6 {
                    let text = if puzzle { "Not after the puzzle here" } else { "Before you go past this mark" };
                    return if done { Condition::Lost } else { need(text.to_string(), true, at) };
                }
                // A place nothing leads to is set off by another record: only its being done can be told.
                let text = match at {
                    None => "First: another secret",
                    Some(_) if puzzle || done => "First the puzzle here",
                    Some(_) => "First go past this mark",
                };
                need(text.to_string(), done, at)
            }
            7 => need(format!("Energy over {n} of 24"), ram.u16(0xef3e) > n && ram.u16(0xef3e) < 0x8000, None),
            8 => need(format!("Energy under {n} of 24"), ram.s16(0xef3e) < n, None),
            9 | 10 => {
                let (now, limit) = (seconds(ram), i64::from(n) * 5);
                let (word, ok) = if what == 9 { ("After", limit < now) } else { ("Within", limit > now) };
                need(format!("{word} {limit} seconds. Now {now}"), ok, None)
            }
            11 | 12 => {
                let at = SWITCHES + n * 6;
                let (x, y, id) = (ram.u16(at), ram.u16(at + 2), ram.u16(at + 4));
                if n > 63 || id >= 0x82 || kind(ram, id) != 3 {
                    return Condition::Lost;
                }
                let part = if STONES.contains(&(id & 0xfe)) {
                    "Loose stone"
                } else if id == 0x1a || id == 0x1b {
                    "Button"
                } else {
                    "Lever"
                };
                let way = if what == 11 { "on" } else { "off" };
                need(format!("{part} {way}"), (id & 1 == 1) == (what == 11), Some([x + 8, y + 8]))
            }
            13 | 14 => {
                let (points, limit) = (i64::from(score(ram)), i64::from(n) * 5000);
                let (word, ok) = if what == 13 { ("over", points > limit) } else { ("under", points < limit) };
                need(format!("Score {word} {limit}"), ok, None)
            }
            15 => need(format!("Spare lives: {} or more", n + 1), ram.u16(0xf1cc) > n, None),
            16 => {
                let text = if n == 1 { "No spare lives".to_string() } else { format!("Spare lives: under {n}") };
                need(text, ram.u16(0xf1cc) < n, None)
            }
            _ => Condition::Lost,
        }
    }

    fn result(&self, r: i32) -> Option<Result> {
        let ram = self.ram;
        let [x, y, act, n] = [12, 14, 16, 18].map(|k| ram.u16(r + k));
        let at = |dx, dy| Some([x + dx, y + dy]);
        let is = |title: &str, to: Option<At>| Some(Result { title: title.to_string(), secret: false, to, leads: None, brings: None });
        match act & 0x7fff {
            0 => {
                if (0x82..WEAPON).contains(&n) {
                    return None;
                }
                let sort = kind(ram, n);
                if TRAPS.contains(&n) {
                    return is("Sets a trap", at(8, 8));
                }
                if sort == 3 {
                    return is("A lever comes out", at(8, 8)).map(|r| Result { brings: Some(n), ..r });
                }
                let brings = || format!("Brings: {}", self.called(n));
                (sort <= 3).then(|| Result { title: brings(), secret: sort < 2, to: at(8, 8), leads: None, brings: Some(n) })
            }
            1 => Some(Result {
                title: format!("Brings: {}", self.called(WEAPON + n)),
                secret: true,
                to: at(8, 8),
                leads: None,
                brings: Some(WEAPON + n),
            }),
            2 => is("Opens the door", at(16, 24)),
            3 | 4 => is("Opens a way in", at(8, 8)).map(|r| Result { leads: Some([(n >> 8) * 32 + 16, (n & 255) * 16 + 24]), ..r }),
            // $492A: whatever stands within 12 pixels goes.
            6 => (0..200).find_map(|i| {
                let thing = THINGS + i * 8;
                let id = ram.u16(thing + 4);
                let away = |k: i32, from: i32| (ram.u16(thing + k) - from).abs() > 12;
                if id >= 0x82 || kind(ram, id) != 4 || away(0, x) || away(2, y) {
                    return None;
                }
                is(if TRAPS.contains(&id) { "Takes a trap away" } else { "Clears the way" }, at(8, 8))
            }),
            7 => is("Opens a trap door", at(16, 8)),
            8 => is("Shuts a trap door", at(16, 8)),
            9 => is("Shuts the door", at(16, 24)),
            10 => is(&format!("Takes away: {}", self.called(WEAPON + n)), None),
            _ => None,
        }
    }

    /// The spot of one place, if anything can still come of it.
    fn spot(&self, place: i32) -> Option<Spot> {
        let ram = self.ram;
        let places = self.places.get(&place)?;
        let mut needs: Vec<Need> = Vec::new();
        let mut at = place;
        // A record may only start another ($772E): its conditions count too.
        for _ in 0..5 {
            let r = record(ram, at)?;
            for i in 0..3 {
                match self.need(ram.u16(r + i * 4), ram.u16(r + i * 4 + 2), places[0]) {
                    Condition::Nothing => {}
                    Condition::Lost => return None,
                    Condition::Need(one) => {
                        let same = |k: &Need| k.text == one.text && far(k.at.unwrap_or_default(), one.at.unwrap_or_default()) < 1.0;
                        if !needs.iter().any(same) {
                            needs.push(one);
                        }
                    }
                }
            }
            if ram.u16(r + 16) & 0x7fff != 5 {
                let Result { title, secret, to, leads, brings } = self.result(r)?;
                return Some(Spot { id: place, secret, title, places: places.clone(), needs, to, leads, brings });
            }
            at = ram.u16(r + 18) - 1;
            if !(0..PLACE_COUNT).contains(&at) {
                break;
            }
        }
        None
    }
}

pub fn puzzles(rom: &[u8], ram: &[u8]) -> Vec<Spot> {
    let triggers = (0..PLACE_COUNT).filter(|&place| record(ram, place).is_some()).collect();
    let level = Level { rom, ram, places: cells(ram), lying: things(ram), triggers };
    let mut out: Vec<Spot> = Vec::new();
    for spot in level.triggers.iter().filter_map(|&place| level.spot(place)) {
        // A row of spikes is taken away by a row of records, one for each.
        let same = |s: &Spot| s.title == spot.title && s.needs == spot.needs && far(s.places[0], spot.places[0]) < 48.0;
        if !out.iter().any(same) {
            out.push(spot);
        }
    }
    out
}

/// Spots near enough to be one mark on the map, by their places in the list given.
pub struct Mark {
    pub at: At,
    pub spots: Vec<usize>,
}

pub fn marks<'a>(spots: impl IntoIterator<Item = (usize, &'a Spot)>) -> Vec<Mark> {
    let mut out: Vec<Mark> = Vec::new();
    for (n, spot) in spots {
        for &at in &spot.places {
            match out.iter_mut().find(|m| far(m.at, at) < 40.0) {
                None => out.push(Mark { at, spots: vec![n] }),
                Some(near) if !near.spots.contains(&n) => near.spots.push(n),
                Some(_) => {}
            }
        }
    }
    out
}
