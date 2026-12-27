// SPDX-License-Identifier: GPL-3.0-only
//! The party: the player's character and up to two hired shadowrunners, in the first three records of the game's table. The
//! addresses began with the public Action Replay list (almarsguides.com) and were checked in the code of the character
//! screens.

use crate::names::words;
use crate::objects::{FLAGS, IN_USE, RECORDS, RECORD_BYTES, RECORD_COUNT};
use crate::shops::{item_name, ITEMS, ITEM_BYTES, SPELL_FIRST};
use mdengine::vdp::Vdp;
use shared::Bytes;
use std::rc::Rc;

pub const MEMBERS: i32 = 3;
pub const NUYEN: i32 = 0xfbfe;

// Fields of a record.
/// Health, 0 to 10.
const PHYSICAL: i32 = 0x4c;
const MENTAL: i32 = 0x9c;
const ROUNDS: i32 = 0x4e;
pub const CLIPS: i32 = 0x4f;
/// The address of the portrait's 80 words.
const PORTRAIT: i32 = 0x50;
/// The place in the bag of what is in hand: $7F for nothing, bit 7 set for a spell.
pub const HAND: i32 = 0x56;
/// Its item, counted from 1, or its spell; 0 for bare hands.
pub const IN_HAND: i32 = 0x57;
/// 13 letters with spaces around, up to $FF.
const NAME: i32 = 0x58;
/// Uses or fittings, by the place in the bag.
pub const USES: i32 = 0x6e;
/// Body, quickness, strength, charisma, intelligence, willpower.
pub const ATTRIBUTES: i32 = 0x77;
pub const ESSENCE: i32 = 0x7e;
pub const MAGIC: i32 = 0x7f;
const KARMA: i32 = 0x8d;
pub const ESSENCE_TENTHS: i32 = 0x8e;
/// Bit 7: hired for life.
const HIRE_TERM: i32 = 0x8f;
/// A word of flags. Bit 0 a datajack, bit 2 hand razors, bit 3 spurs.
pub const IMPLANTS: i32 = 0x90;

pub const ATTRIBUTE_NAMES: [&str; 6] = ["Body", "Quickness", "Strength", "Charisma", "Intelligence", "Willpower"];

pub fn record(n: i32) -> i32 {
    RECORDS + n * RECORD_BYTES
}

pub fn is_in_use(ram: &[u8], n: i32) -> bool {
    ram.u8(record(n) + FLAGS) & IN_USE != 0
}

/// The name in a record in work RAM or in the cartridge; empty when it holds none.
pub fn name_of(data: &[u8], base: i32) -> String {
    let letters = (0..13).map(|i| data.u8(base + NAME + i) as u8).take_while(|&c| c != 0xff);
    let name: Vec<u8> = letters.collect();
    if name.iter().all(|c| (0x20..0x7f).contains(c)) { String::from_utf8_lossy(&name).trim().into() } else { String::new() }
}

/// Under a third of full health.
pub fn is_low(health: i32) -> bool {
    health * 3 < 10
}

#[derive(Clone, Debug, PartialEq)]
pub struct Status {
    pub name: String,
    pub physical: i32,
    pub mental: i32,
    pub essence_tenths: i32,
    pub karma: i32,
    pub nuyen: i64,
    pub rounds: i32,
    pub clips: i32,
    pub magic: i32,
    pub attributes: Vec<i32>,
}
say::fields!(Status { name, physical, mental, essence_tenths, karma, nuyen, rounds, clips, magic, attributes });

/// None when the record holds no name: before a game is under way, or an empty place in the party.
pub fn status(ram: &[u8], member: i32) -> Option<Status> {
    let base = record(member);
    // The name of the player's character stands in the last ten letters. A hired one's can fill all 13.
    let last: Vec<u8> = (3..13).map(|i| ram.u8(base + NAME + i) as u8).collect();
    let last = last.iter().all(|c| (32..127).contains(c)).then(|| String::from_utf8_lossy(&last).trim().to_string())?;
    if last.is_empty() {
        return None;
    }
    let whole = if member > 0 { name_of(ram, base) } else { String::new() };
    let at = |field| ram.u8(base + field);
    Some(Status {
        name: if whole.is_empty() { last } else { whole },
        physical: at(PHYSICAL),
        mental: at(MENTAL),
        essence_tenths: at(ESSENCE) * 10 + at(ESSENCE_TENTHS),
        karma: at(KARMA),
        nuyen: ram.u32(NUYEN).into(),
        rounds: at(ROUNDS),
        clips: at(CLIPS),
        magic: at(MAGIC),
        attributes: (0..6).map(|n| at(ATTRIBUTES + n)).collect(),
    })
}

/// Everyone in the party.
pub fn party(ram: &[u8]) -> Vec<Status> {
    let Some(first) = status(ram, 0) else { return Vec::new() };
    let hired = (1..MEMBERS).filter(|&n| is_in_use(ram, n)).filter_map(|n| status(ram, n));
    std::iter::once(first).chain(hired).collect()
}

/// A picture of the game's: `wide` tiles in a row, in the 16 colours of its palette line.
#[derive(Debug, PartialEq, Eq)]
pub struct Picture {
    /// The hash of the rest.
    pub key: u32,
    pub wide: usize,
    pub colours: [u16; 16],
    pub tiles: Vec<u8>,
}

impl Picture {
    fn new(wide: usize, colours: [u16; 16], tiles: Vec<u8>) -> Rc<Picture> {
        let key = shared::fnv(colours.iter().flat_map(|c| c.to_be_bytes()).chain(tiles.iter().copied()));
        Rc::new(Picture { key, wide, colours, tiles })
    }

    /// A pixel's colour as the chip keeps it.
    pub fn pixel(&self, x: usize, y: usize) -> u16 {
        let two = self.tiles[(y / 8 * self.wide + x / 8) * 32 + y % 8 * 4 + x % 8 / 2];
        self.colours[usize::from(if x & 1 != 0 { two & 15 } else { two >> 4 })]
    }

    pub fn high(&self) -> usize {
        self.tiles.len() / 32 / self.wide
    }

    /// A rectangle of a plane whose cells all have the same palette line, else None.
    pub fn of_plane(vdp: &Vdp, plane: i32, [x, y, wide, high]: [i32; 4], line: i32) -> Option<Rc<Picture>> {
        let vram = &vdp.vram[..];
        let mut tiles = Vec::new();
        for (row, column) in (y..y + high).flat_map(|row| (x..x + wide).map(move |column| (row, column))) {
            let entry = vram.u16(plane + row * 128 + column * 2);
            if entry >> 13 & 3 != line {
                return None;
            }
            for v in 0..4 * 8 {
                let v = v ^ if entry & 0x1000 != 0 { 28 } else { 0 } ^ if entry & 0x800 != 0 { 3 } else { 0 };
                let two = vram.u8((entry & 0x7ff) * 32 + v) as u8;
                tiles.push(if entry & 0x800 != 0 { two.rotate_left(4) } else { two });
            }
        }
        let colours = vdp.cram[line as usize * 16..][..16].try_into().ok()?;
        Some(Picture::new(wide as usize, colours, tiles))
    }
}

/// The portraits' tiles, and their lists of 80 words, 8 for each row (ROM $11014).
const PORTRAIT_TILES: i32 = 0x6acfa;
const PORTRAIT_MAPS: i32 = 0x720fa;
/// The records of the ten shadowrunners for hire, behind the lists.
pub const FOR_HIRE: i32 = 0x72c1a;
pub const FOR_HIRE_COUNT: i32 = 10;
/// Palette lines 1 to 3, the same in every area.
pub const FIXED_COLOURS: i32 = 0xc8a80;

pub fn portrait(rom: &[u8], map: i32) -> Option<Rc<Picture>> {
    if map < PORTRAIT_MAPS || (map - PORTRAIT_MAPS) % 160 != 0 || map + 160 > FOR_HIRE {
        return None;
    }
    let mut tiles = Vec::new();
    for n in 0..80 {
        let at = PORTRAIT_TILES + rom.u16(map + 2 * n) * 32;
        tiles.extend(rom.get(at as usize..)?.get(..32)?);
    }
    let colours = std::array::from_fn(|n| rom.u16(FIXED_COLOURS + 2 * n as i32) as u16);
    Some(Picture::new(8, colours, tiles))
}

#[derive(Clone, Debug, PartialEq)]
pub struct Weapon {
    pub name: String,
    /// "gun", "grenade", "spell", "unarmed" or "item".
    pub kind: &'static str,
    pub rounds: Option<i32>,
    pub clips: Option<i32>,
}
say::fields!(Weapon { name, kind, rounds, clips });

/// Items 1 to 12.
pub fn is_gun(id: i32) -> bool {
    (1..=12).contains(&id)
}

/// Items 13 to 15.
pub fn is_grenade(id: i32) -> bool {
    (13..=15).contains(&id)
}

/// What the character screen writes for bare hands ($11260).
const UNARMED: i32 = 0xd1a7e;
const SPURS: i32 = 0xd21a6;
const RAZORS: i32 = 0xd21af;

fn weapon(rom: &[u8], data: &[u8], base: i32) -> Weapon {
    let (hand, id) = (data.u8(base + HAND), data.u8(base + IN_HAND));
    let label = |at, other: &str| Some(words(rom, at, 48)).filter(|w| !w.is_empty()).unwrap_or_else(|| other.into());
    let or = |name: String, other: &str| if name.is_empty() { format!("{other} #{id}") } else { name };
    let plain = |name, kind| Weapon { name, kind, rounds: None, clips: None };
    if id == 0 {
        let implants = data.u16(base + IMPLANTS);
        let name = match () {
            _ if implants & 8 != 0 => label(SPURS, "Spurs"),
            _ if implants & 4 != 0 => label(RAZORS, "Hand Razors"),
            _ => label(UNARMED, "Empty Hand"),
        };
        return plain(name, "unarmed");
    }
    if hand & 0x80 != 0 {
        return plain(or(item_name(rom, SPELL_FIRST + id - 1), "Spell"), "spell");
    }
    if hand == 0x7f {
        return plain(label(UNARMED, "Empty Hand"), "unarmed");
    }
    let name = or(item_name(rom, id - 1), "Weapon");
    if is_gun(id) {
        return Weapon { name, kind: "gun", rounds: Some(data.u8(base + ROUNDS)), clips: Some(data.u8(base + CLIPS)) };
    }
    if is_grenade(id) {
        let left = if hand < 8 { data.u8(base + USES + hand) } else { 0 };
        return Weapon { name, kind: "grenade", rounds: Some(left), clips: None };
    }
    plain(name, "item")
}

/// A character as the pages show them.
#[derive(Clone, Debug, PartialEq)]
pub struct Profile {
    pub name: String,
    pub face: Option<Rc<Picture>>,
    pub weapon: Weapon,
    /// Rounds in a full clip.
    pub capacity: Option<i32>,
    pub term: &'static str,
    pub has_jack: bool,
}
say::fields!(Profile { name, weapon, capacity, term, has_jack });

impl Profile {
    pub fn read(rom: &[u8], data: &[u8], base: i32, term: &'static str) -> Profile {
        let weapon = weapon(rom, data, base);
        let clip = rom.u8(ITEMS + (data.u8(base + IN_HAND) - 1) * ITEM_BYTES + 0x24);
        Profile {
            name: name_of(data, base),
            face: portrait(rom, data.address(base + PORTRAIT)),
            capacity: (weapon.kind == "gun" && clip != 0).then_some(clip),
            weapon,
            term,
            has_jack: data.u16(base + IMPLANTS) & 1 != 0,
        }
    }
}

/// The party's records that hold someone.
pub fn members(ram: &[u8]) -> impl Iterator<Item = i32> + '_ {
    (0..MEMBERS).filter(|&n| n == 0 || is_in_use(ram, n) && !name_of(ram, record(n)).is_empty())
}

pub fn crew(rom: &[u8], ram: &[u8]) -> Vec<Profile> {
    let term = |n: i32| match n {
        0 => "",
        _ if ram.u8(record(n) + HIRE_TERM) & 0x80 != 0 => "For life",
        _ => "One run",
    };
    members(ram).map(|n| Profile::read(rom, ram, record(n), term(n))).collect()
}

/// Shown while anyone in the party is low.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Danger {
    pub on: bool,
    pub members: Vec<Health>,
    /// The others in the area, enemies and passers-by alike: the records do not say which they are.
    pub others: usize,
}
say::fields!(Danger { on, members, others });

#[derive(Clone, Debug, PartialEq)]
pub struct Health {
    pub name: String,
    pub physical: i32,
    pub mental: i32,
}
say::fields!(Health { name, physical, mental });

impl Danger {
    pub fn read(ram: &[u8], party: &[Status]) -> Danger {
        if party.is_empty() {
            return Danger::default();
        }
        Danger {
            on: party.iter().any(|m| is_low(m.physical) || is_low(m.mental)),
            members: party.iter().map(|m| Health { name: m.name.clone(), physical: m.physical, mental: m.mental }).collect(),
            others: (MEMBERS..RECORD_COUNT).filter(|&n| is_in_use(ram, n)).count(),
        }
    }
}
