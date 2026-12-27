// SPDX-License-Identifier: GPL-3.0-only
//! What an act holds and what of it is still there: monitors by what is in them, star posts, the end, the big rings, the walls
//! that only one hero opens, a guardian's hits; and beside the acts the emeralds, the hero and shield in play and the field of
//! a blue sphere stage.
//!
//! Read from the cartridge:
//!   - An act's things: a list for each act at the pointers of $1E3D98 (x, y in 12 bits, kind, subtype), and a byte for each
//!     thing from $FFEB00: bit 7 while it is loaded or gone for good, bit 0 kept, for a monitor broken or a post lit ($1B690).
//!   - Big rings had: a bit each in the long word at $FFFF92, by the ring's subtype ($6166A).
//!   - Which walls only Knuckles breaks at $2131C, rocks at $1F9E0.
//!   - A guardian: the hits left at +$29 of its record, +$28 not 0 while a blow counts.
//!   - Emeralds: $FFFFB0 how many, $FFFFB1 the super ones, $FFFFB2 one each, $FFFFBA set once they were taken to the Hidden
//!     Palace. Which form a second press gives: $119A2 for Sonic, $17836 for Knuckles, $1511C for Tails.

use crate::level::{is_jungle, rings, GAME_MODE, OBJECTS, ZONE};
use shared::facts::Table;
use shared::Bytes;

pub struct Ends {
    pub all: &'static [[i32; 2]],
    pub knuckles: Option<[[i32; 2]; 1]>,
}

const THINGS: i32 = 0x1e3d98;
const THING_MARKS: i32 = 0xeb00;
const MOST_THINGS: i32 = 0x300;
const BIG_RINGS_HAD: i32 = 0xff92;
pub const LAST_POST: i32 = 0xfe2a;
/// The act the title card named: a guardian of act 1 may stand on the land of act 2.
pub const NAMED_ACT: i32 = 0xee4f;
const PLAYER_MODE: i32 = 0xff08;
const TAILS_ALONE: i32 = 2;
const MODE_CHOICE: i32 = 0x4c;
const MODE_BLUE: i32 = 0x34;
pub const RINGS: i32 = 0xfe20;
/// Per zone and act: the camera's least and most x ($1BC82).
const BOUNDS: i32 = 0x1bcc6;

/// Where an act ends: its guardian, or the last place of its land. Several where the way there differs; Knuckles' own after.
/// The key is the zone and the act, and a third number the act that was named, where that is another.
static ENDS: Table<&'static str, Ends> = Table(&[
    ("0/0", Ends { all: &[[12320, 672]], knuckles: None }),
    // Act 1 goes on over act 2's land after the fire: the signpost comes down between its hidden monitors.
    ("0/1/0", Ends { all: &[[4480, 896], [4490, 1312]], knuckles: None }),
    ("0/1", Ends { all: &[[18720, 458]], knuckles: Some([[16800, 1610]]) }),
    ("1/0", Ends { all: &[[14120, 1780]], knuckles: None }),
    ("1/1", Ends { all: &[[16584, 1960]], knuckles: Some([[17888, 808]]) }),
    ("2/0", Ends { all: &[[12032, 3760]], knuckles: None }),
    ("2/1", Ends { all: &[[15648, 1640]], knuckles: Some([[15896, 152]]) }),
    ("3/0", Ends { all: &[[12992, 600]], knuckles: None }),
    ("3/1", Ends { all: &[[18496, 688]], knuckles: None }),
    ("4/0", Ends { all: &[[12032, 1520]], knuckles: None }),
    ("4/1", Ends { all: &[[13952, 1632]], knuckles: None }),
    ("5/0", Ends { all: &[[27040, 730], [27040, 1500]], knuckles: None }),
    ("5/1/0", Ends { all: &[[1936, 808], [1936, 2360]], knuckles: None }),
    ("5/1", Ends { all: &[[17456, 1640]], knuckles: None }),
    ("6/0", Ends { all: &[[16064, 440]], knuckles: Some([[15560, 2350]]) }),
    ("6/1", Ends { all: &[[15326, 1600]], knuckles: Some([[17312, 920]]) }),
    ("7/0", Ends { all: &[[17328, 1960]], knuckles: None }),
    ("7/1", Ends { all: &[[15664, 752]], knuckles: None }),
    ("8/0", Ends { all: &[[17050, 2560]], knuckles: None }),
    ("8/1", Ends { all: &[[21072, 1752]], knuckles: None }),
    ("9/0", Ends { all: &[[11456, 2100]], knuckles: None }),
    ("9/1", Ends { all: &[[16352, 224]], knuckles: None }),
    ("11/0", Ends { all: &[[14144, 704]], knuckles: None }),
    ("11/1", Ends { all: &[[13584, 512]], knuckles: None }),
]);
/// Code of the game's guardians: other things keep other counts in the same byte.
static GUARDS: &[[i32; 2]] = &[[0x63000, 0x82000], [0x88500, 0x8d300]];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Monitor,
    Post,
    End,
    Big,
    Knuckles,
    Breaks,
    Top,
}

impl say::Say for Kind {
    fn say(&self, at: &str, out: &mut String) {
        ["monitor", "post", "end", "big", "knuckles", "breaks", "top"][*self as usize].say(at, out)
    }
}

pub struct Spot {
    pub kind: Kind,
    /// In pixels of the act.
    pub x: i32,
    pub y: i32,
    /// A monitor's contents, its subtype.
    pub holds: Option<i32>,
    /// A post lit, a big ring had.
    pub used: Option<bool>,
}
say::fields!(Spot { kind, x, y, holds, used });

/// Knuckles plays.
fn is_knuckles(ram: &[u8]) -> bool {
    ram.u8(OBJECTS.first + 0x38) == 2
}

pub fn player(ram: &[u8]) -> [i32; 2] {
    [OBJECTS.x, OBJECTS.y].map(|at| ram.u16(OBJECTS.first + at))
}

/// The act's end for this hero, the nearer one in height where two ways lead on.
fn end(ram: &[u8], y: i32) -> Option<[i32; 2]> {
    let (zone, act, named) = (ram.u8(ZONE), ram.u8(ZONE + 1), ram.u8(NAMED_ACT));
    let land = if named < act { format!("{zone}/{act}/{named}") } else { format!("{zone}/{act}") };
    let ends = ENDS.0.iter().find(|(key, _)| *key == land).map(|(_, ends)| ends)?;
    let own = ends.knuckles.as_ref().filter(|_| is_knuckles(ram));
    own.map_or(ends.all, |own| own).iter().copied().min_by_key(|at| (at[1] - y).abs())
}

/// Who opens a wall that breaks; none for one that a switch opens.
fn wall(zone: i32, sub: i32) -> Option<Kind> {
    Some(match zone {
        2 if sub & 0x10 != 0 => Kind::Knuckles,
        2 if sub & 15 == 2 => Kind::Top,
        2 => Kind::Breaks,
        _ if sub & 0x80 != 0 => return None,
        6..=8 => Kind::Knuckles,
        1 | 3 if sub & 15 == 2 => Kind::Knuckles,
        _ => Kind::Breaks,
    })
}

/// Everything of the act's list that a map marks; with `secrets` also the big rings and the ways that break open.
fn spots(rom: &[u8], ram: &[u8], secrets: bool) -> Vec<Spot> {
    let zone = ram.u8(ZONE);
    let mut found = Vec::new();
    let list = rom.address(THINGS + (zone * 2 + ram.u8(ZONE + 1)) * 4);
    let records = (0..OBJECTS.count).map(|n| OBJECTS.first + n * OBJECTS.size);
    let live: Vec<i32> = records.filter(|&at| ram.u32(at) != 0).map(|at| ram.u16(at + 0x48)).collect();
    let last = ram.u8(LAST_POST) & 0x7f;
    let things = (0..MOST_THINGS).map(|n| (THING_MARKS + n, list + n * 6));
    for (mark, at) in things.take_while(|&(_, at)| at > 0 && at + 6 <= rom.len() as i32 && rom.u16(at) != 0xffff) {
        let (kind, sub) = (rom.u8(at + 4), rom.u8(at + 5));
        let is_kept = ram.u8(mark) & 1 != 0;
        // One that broke keeps its mark and has no record any more.
        let is_gone = || ram.u8(mark) & 0x80 != 0 && !live.contains(&mark);
        let (kind, holds, used) = match kind {
            0x01 if !is_kept => (Kind::Monitor, Some(sub), None),
            0x34 => (Kind::Post, None, Some(is_kept || sub & 0x7f <= last)),
            0x85 if secrets => (Kind::Big, None, Some(ram.u32(BIG_RINGS_HAD) >> (sub & 31) & 1 != 0)),
            0x0d if secrets && !is_gone() => match wall(zone, sub) {
                Some(kind) => (kind, None, None),
                None => continue,
            },
            0x05 if secrets && (sub & 0x84 == 0x84 || sub & 15 == 15) && !is_gone() => (Kind::Knuckles, None, None),
            _ => continue,
        };
        found.push(Spot { kind, x: rom.u16(at), y: rom.u16(at + 2) & 0xfff, holds, used });
    }
    if list + 6 <= rom.len() as i32 {
        found.extend(end(ram, player(ram)[1]).map(|[x, y]| Spot { kind: Kind::End, x, y, holds: None, used: None }));
    }
    found
}

pub struct Guardian {
    pub hits: i32,
    /// A blow counts now.
    pub open: bool,
}
say::fields!(Guardian { hits, open });

fn guardians(ram: &[u8]) -> Vec<Guardian> {
    let one = |n: i32| {
        let at = OBJECTS.first + n * OBJECTS.size;
        let (code, hits, touch) = (ram.address(at), ram.u8(at + 0x29), ram.u8(at + 0x28));
        // Just hit, it cannot be touched for a moment and what it had is kept beside. From 17 on the count is not one of blows.
        let is_foe = if touch != 0 { touch & 0xc0 == 0 } else { ram.u8(at + 0x25) != 0 };
        let known = (1..=16).contains(&hits) && is_foe && GUARDS.iter().any(|&[from, to]| (from..to).contains(&code));
        known.then_some(Guardian { hits, open: touch != 0 })
    };
    (3..OBJECTS.count).filter_map(one).collect()
}

#[derive(Clone, Copy, PartialEq)]
pub struct Hero {
    /// Sonic, Tails, Knuckles.
    pub hero: i32,
    /// "fire", "lightning", "bubble", "plain" or "".
    pub shield: &'static str,
    pub rings: i32,
    /// In Super or Hyper form.
    pub form: bool,
}
say::fields!(Hero { hero, shield, rings, form });

pub fn hero(ram: &[u8]) -> Hero {
    let has = ram.u8(OBJECTS.first + 0x2b);
    let shields = [(0x10, "fire"), (0x20, "lightning"), (0x40, "bubble"), (1, "plain")];
    Hero {
        hero: ram.u8(OBJECTS.first + 0x38).min(2),
        shield: shields.iter().find(|(bit, _)| has & bit != 0).map_or("", |(_, name)| name),
        rings: ram.u16(RINGS),
        form: ram.u8(0xfe19) != 0 || ram.u8(0xf667) != 0,
    }
}

pub struct Emeralds {
    /// Each of the seven: 0 not had, 1 had, 2 grey, waiting to be made super, 3 super.
    pub each: [i32; 7],
    pub had: i32,
    pub supers: i32,
    /// What a second press in the air gives with 50 rings, or "" while no form can be had.
    pub next: &'static str,
    /// Taken to the Hidden Palace: the first seven give no form any more.
    pub given: bool,
}
say::fields!(Emeralds { each, had, supers, next, given });

pub fn emeralds(ram: &[u8]) -> Emeralds {
    let (had, supers, given) = (ram.u8(0xffb0), ram.u8(0xffb1), ram.u8(0xffba) != 0);
    let tails = ram.u16(PLAYER_MODE) == TAILS_ALONE;
    let next = match (tails, supers >= 7) {
        (true, true) => "Super",
        (false, true) => "Hyper",
        (false, false) if had >= 7 && !given => "Super",
        _ => "",
    };
    Emeralds { each: std::array::from_fn(|n| ram.u8(0xffb2 + n as i32)), had, supers, next, given }
}

/// Squares along a side of the field of a blue sphere stage.
pub const FIELD: usize = 32;

pub struct Field {
    /// Row by row: 0 nothing, 1 red, 2 blue, 3 bumper, 4 ring, 5 spring, more: the emerald.
    pub squares: String,
    pub x: f64,
    pub y: f64,
    /// Quarter turns: 0 up, 1 left, 2 down, 3 right.
    pub way: i32,
    pub blue: i32,
    /// Rings still to take for a Perfect.
    pub rings: i32,
}
say::fields!(Field { squares, x, y, way, blue, rings });

pub fn field(ram: &[u8]) -> Option<Field> {
    (ram.u8(GAME_MODE) == MODE_BLUE).then(|| Field {
        squares: (0..(FIELD * FIELD) as i32).map(|n| (b'0' + ram.u8(0xf100 + n).min(9) as u8) as char).collect(),
        x: ram.u16(0xe422) as f64 / 256.0,
        y: ram.u16(0xe424) as f64 / 256.0,
        way: (ram.u8(0xe426) + 0x20) >> 6 & 3,
        blue: ram.u16(0xe438),
        rings: ram.u16(0xe442),
    })
}

pub struct Place {
    pub x: i32,
    pub y: i32,
    /// x, y of every ring left, one after another.
    pub rings: Vec<i32>,
    pub spots: Vec<Spot>,
    pub guardians: Vec<Guardian>,
}
say::fields!(Place { x, y, rings, spots, guardians });

/// The acts whose land the game keeps like the others: not the bonus rooms, the races or the flight in space.
pub fn has_land(ram: &[u8]) -> bool {
    matches!(ram.u8(ZONE), 0..12 | 0x16)
}

pub fn place(rom: &[u8], ram: &[u8], secrets: bool) -> Option<Place> {
    let [x, y] = player(ram);
    let in_flight = ram.u16(ZONE) == 0 && x < crate::level::JUNGLE;
    if ram.u8(GAME_MODE) != crate::level::ACT || !has_land(ram) || ram.u8(ZONE + 1) > 1 || x == 0 || in_flight {
        return None;
    }
    Some(Place {
        x,
        y,
        rings: rings(rom, ram).flat_map(|ring| [ring.x, ring.y]).collect(),
        spots: spots(rom, ram, secrets),
        guardians: guardians(ram),
    })
}

/// The page that suits a moment which has just begun: the heroes while one is chosen, the map as an act or a blue sphere stage
/// starts.
pub fn wants(ram: &[u8]) -> Option<&'static str> {
    match ram.u8(GAME_MODE) {
        MODE_CHOICE => Some("moves"),
        MODE_BLUE => Some("map"),
        crate::level::ACT if ram.u8(0xfe23) == 0 && ram.u8(0xfe24) < 6 => Some("map"),
        _ => None,
    }
}

/// From which column of chunks to which the map shows the land, or all of it while the hero stands outside.
pub fn span(rom: &[u8], ram: &[u8]) -> [i32; 2] {
    let columns = ram.u16(crate::level::LAYOUT);
    let at = BOUNDS + (ram.u8(ZONE) * 2 + ram.u8(ZONE + 1)) * 8;
    let least = rom.u16(at);
    let from = if least > 512 { least >> 7 } else { 0 };
    let most = (rom.u16(at + 2) + 320).max(end(ram, 0).map_or(0, |[x, _]| x + 192));
    let to = columns.min((most + 127) >> 7);
    if (from..to).contains(&(player(ram)[0] >> 7)) { [from, to] } else { [0, columns] }
}

/// Outside Angel Island 1, or in its jungle, and with a hero there.
pub fn is_on_land(ram: &[u8]) -> bool {
    is_jungle(ram) && has_land(ram) && player(ram)[0] != 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn walls_are_told_by_zone_and_subtype() {
        let kinds = [(2, 0x12), (2, 2), (2, 1), (0, 0x81), (7, 0), (1, 2), (1, 1)].map(|(zone, sub)| wall(zone, sub));
        let [all, top, breaks] = [Kind::Knuckles, Kind::Top, Kind::Breaks].map(Some);
        assert_eq!(kinds, [all, top, breaks, None, all, all, breaks]);
    }
}
