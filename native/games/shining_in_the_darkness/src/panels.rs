// SPDX-License-Identifier: GPL-3.0-only
//! The floor as far as the player has found it, and the party. All of it is read from work RAM.
//!
//! Addresses are those of the release for the US and Europe, from the disassembly ShiningForceCentral/SITDDISASM and checked
//! on the running cartridge:
//! - $FF0400: the floor's 32 x 32 squares, unpacked by the loader at $4AEA. Bit 6 is a wall, $00 to $7F can be walked on
//!   ($07 and $08 are holes, $1E and $1F opened doors), $80 to $BF are locked or do something: $81 to $83 locked doors, $84
//!   and $85 stairs, $86 a chest, $8B a swinging door, $8D an opened chest, $8F a fountain.
//! - $FF1900: the squares walked, 120 bytes a floor: rows 1 to 30, a long word each, square x in bit 31 - x. They are part of
//!   the game's own save, so they follow its saves, saved states and rewinds.

use crate::battle::{AroundView, CasterView, FightView};
use crate::compare::SitdCompare;
use crate::goals::{read_goal, reached, StoryView};
use crate::labyrinth::{MapMark, OrdersView, WayView};
use crate::options::MapChoices;
use shared::facts::Table;
use shared::Bytes;
use std::collections::BTreeSet;

pub const GRID_SIZE: i32 = 32;
pub const MAX_FLOOR: i32 = 12;
pub const SCENE_MODE: i32 = 0x2f28;
pub const DUNGEON_MODE: i32 = 2;
pub const FACING_ADDR: i32 = 0x000f;
pub const POS_X_ADDR: i32 = 0x0010;
pub const POS_Y_ADDR: i32 = 0x0011;
pub const FLOOR_ADDR: i32 = 0x0017;
pub const MAP_RAM: i32 = 0x0400;
pub const VISITED_RAM: i32 = 0x1900;
pub const VISITED_STRIDE: i32 = 120;
pub const PARTY_FLAGS: i32 = 0x1600;
pub const GOLD_ADDR: i32 = 0x16a4;
pub const HP_ADDR: i32 = 0x16a8;
pub const MP_ADDR: i32 = 0x16ae;
pub const HP_MAX_ADDR: i32 = 0x16b4;
pub const MP_MAX_ADDR: i32 = 0x16ba;
pub const LEVEL_ADDR: i32 = 0x16d8;
pub const EXP_ADDR: i32 = 0x16de;
pub const STATUS_ADDR: i32 = 0x172e;
pub const NAME_ADDR: i32 = 0x173a;
pub static FACING_NAMES: [&str; 4] = ["N", "E", "S", "W"];
/// Area names by floor index 0..12, their numbers are in FLOOR_NUMBERS.
/// Derived from the SITDDISASM stair table at $6144, the cave entrance banners at $31CE
/// ($863..$866), RPGClassics Shrine (shrines.rpgclassics.com/genesis/sitd/ walkthroughs and cave
/// maps) and TASVideos Topic 6070 / 8188 (Dammit's minimap for DarkKobold's TAS).
/// Floors 7 and 12 are unnamed in public sources (sharing ROM maps with floors 8 and 11 and
/// absent from the stair table at $6144) and display as "Cave, Level N" using the number at $CA96.
pub static FLOOR_NAMES: &[&'static str] = &[
    "Labyrinth", // 0 -> Level 1
    "Labyrinth", // 1 -> Level 2
    "Labyrinth", // 2 -> Level 3
    "Labyrinth", // 3 -> Level 4
    "Labyrinth", // 4 -> Level 5
    "Cave of Wisdom", // 5 -> Level 1 (Floor 0 (6,8) -> (28,25), banner $866)
    "Cave of Wisdom", // 6 -> Level 2 (5 stairs from Floor 5)
    "Cave", // 7 -> Level 3 (unnamed; shares map $09699E with Floor 8)
    "Cave of Truth", // 8 -> Level 1 (Floor 0 (28,1) -> (1,30), banner $865)
    "Cave of Strength", // 9 -> Level 1 (Floor 0 (28,26) -> (1,1), banner $863)
    "Cave of Strength / Courage", // 10 -> Level 2 (stairs from Floor 9 (6,12) & Floor 11 (24,15)/(22,21))
    "Cave of Courage", // 11 -> Level 1 (Floor 0 (18,22) -> (30,1), banner $864)
    "Cave", // 12 -> Level 2 (unnamed; shares map $096FE8 with Floor 11)
];
/// The floor display at $C9FE reads level numbers from the table at $CA96 (SITDDISASM).
pub static FLOOR_NUMBERS: &[i32] = &[1, 2, 3, 4, 5, 1, 2, 3, 1, 1, 2, 1, 2];
/// The game's own codes for letters, from the tables at $2DC6 and $CAA3, beside the figures and letters.
pub static EXTRA_CHARS: Table<i32, &'static str> = Table(&[
    (0x3f, " "),
    (0x40, "-"),
    (0x41, "!"),
    (0x42, "?"),
    (0x43, "."),
    (0x44, ","),
    (0x45, "'"),
    (0x46, "/"),
    (0x47, ":"),
]);
/// Squares that look like a wall and let the party through ($D3, $DB with the Orb of Truth, $92).
pub static SECRET_WALLS: &[i32] = &[0xd3, 0xdb, 0x92];
/// Squares a foe stands on until it is beaten; the one at $93 is back at the next visit.
pub static BARRED: &[i32] = &[0x93, 0x97];
/// What is only told once the party has faced it from beside it: a shut chest, the fountains and the altars.
pub static MET: &[i32] = &[0x86, 0x8f, 0x90, 0x96, 0x98];
const DEFAULT_NAMES: [&str; 3] = ["Hero", "Milo", "Pyra"];

#[derive(Clone, Debug, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
    pub facing: &'static str,
}
say::fields!(Spot { x, y, facing });

#[derive(Clone, Debug, PartialEq)]
pub struct AutomapView {
    pub on: bool,
    pub floor: i32,
    pub floor_name: &'static str,
    pub floor_number: i32,
    pub width: i32,
    pub height: i32,
    /// A letter for each square, row by row; empty when off. What the player has neither found nor asked for never has a
    /// letter of its own (`cell_of`):
    /// ` ` not known, `#` a wall, and a secret one until it was walked through, `.` a square not walked: whatever stands there
    /// and was not met is not told, `,` walked, `d` an open door or the way out, `l` a shut door, `u` and `v` stairs up and
    /// down, `c` a shut chest, `o` an opened one, `p` a hole, `f` a fountain, `s` the Gold and Fairy Fountains and the altars.
    pub cells: String,
    pub party: Option<Spot>,
    pub visited_count: i32,
    pub unexplored: &'static str,
}
say::fields!(AutomapView { on, floor, floor_name, floor_number, width, height, cells, party, visited_count, unexplored });

impl AutomapView {
    pub fn title(&self) -> String {
        format!("{}, Level {}", self.floor_name, self.floor_number)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct MemberView {
    pub slot: i32,
    pub name: String,
    pub level: i32,
    pub hp: i32,
    pub hp_max: i32,
    pub mp: i32,
    pub mp_max: i32,
    pub exp: u32,
    pub condition: String,
}
say::fields!(MemberView { slot, name, level, hp, hp_max, mp, mp_max, exp, condition });

#[derive(Clone, Debug, Default, PartialEq)]
pub struct PartyView {
    pub on: bool,
    pub gold: u32,
    pub members: Vec<MemberView>,
    /// What to do next; empty until the player asks for it.
    pub goal: &'static str,
}
say::fields!(PartyView { on, gold, members, goal });

/// What the player has opened with a tap; each is kept.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Guide {
    /// On the map: the way back over squares walked.
    pub back: bool,
    /// What to do next, on Goals and Party.
    pub goal: bool,
    /// How to reach the goal.
    pub how: bool,
    /// What is easily missed.
    pub missed: bool,
    /// Where MITHRIL ORE lies.
    pub ores: bool,
    /// The Spells page: Pyra's in place of Milo's, and the spells that do no harm.
    pub pyra: bool,
    pub others: bool,
}
say::fields!(Guide { back, goal, how, missed, ores, pyra, others });

#[derive(Clone, Debug, PartialEq)]
pub struct SitdViews {
    pub on: bool,
    pub automap: AutomapView,
    pub party: PartyView,
    pub unexplored: &'static str,
    /// What the choice on the console's screen changes, a piece found or a level gained.
    pub compare: Option<SitdCompare>,
    pub guide: Guide,
    pub fight: Option<FightView>,
    /// Out of a fight: the foes that may come here.
    pub around: Option<AroundView>,
    pub casters: Option<Vec<CasterView>>,
    pub story: Option<StoryView>,
    pub orders: Option<OrdersView>,
    /// Only what the player has switched on.
    pub marks: Option<Vec<MapMark>>,
    pub way: Option<WayView>,
    /// The way back over squares walked, once asked for.
    pub back: Option<WayView>,
    pub map_view: &'static str,
}
say::fields!(SitdViews {
    on, automap, party, unexplored, compare, guide, fight, around, casters, story, orders, marks, way, back, map_view
});

pub fn decode_name(ram: &[u8], at: i32) -> String {
    let mut out = String::new();
    for code in (0..5).map(|i| ram.u8(at + i)).take_while(|&c| c != 0) {
        match code {
            0x01..=0x0a => out.push((b'0' + code as u8 - 0x01) as char),
            0x0b..=0x24 => out.push((b'a' + code as u8 - 0x0b) as char),
            0x25..=0x3e => out.push((b'A' + code as u8 - 0x25) as char),
            _ => out.push_str(EXTRA_CHARS.get(code).copied().unwrap_or("")),
        }
    }
    out.trim().into()
}

/// A member's name, or the usual one while none is written.
pub fn name_of(ram: &[u8], slot: i32) -> String {
    let name = decode_name(ram, NAME_ADDR + slot * 5);
    if name.is_empty() { DEFAULT_NAMES[slot as usize].into() } else { name }
}

fn classify(tile: i32, walked: bool) -> char {
    match tile {
        _ if tile & 0x40 != 0 => '#',
        0x07 | 0x08 => 'p',
        0x1e | 0x1f => 'd',
        _ if tile & 0x80 == 0 => if walked { ',' } else { '.' },
        0x81..=0x83 => 'l',
        0x8b => 'd',
        0x84 => 'u',
        0x85 => 'v',
        0x86 => 'c',
        0x8d => 'o',
        0x8f => 'f',
        _ => 's',
    }
}

/// How much is known of a square: stood on, beside one stood on, faced from there.
#[derive(Clone, Copy, Debug, Default)]
pub struct Known {
    pub walked: bool,
    pub beside: bool,
    pub met: bool,
}

/// What the map may say of a square. This is the one place that decides it, so that nothing the player has neither found
/// nor asked for gets as far as the page: such a square is not known, plain floor or wall.
pub fn cell_of(tile: i32, Known { walked, beside, met }: Known, o: &MapChoices) -> char {
    if tile == 0x86 && (met || o.chests != "off") {
        return 'c';
    }
    if !walked && !beside && !o.layout {
        return ' ';
    }
    if SECRET_WALLS.contains(&tile) {
        return if walked { ',' } else { '#' };
    }
    let kind = classify(tile, walked);
    if walked {
        return if kind == 's' { ',' } else { kind };
    }
    if tile == 0x86 || BARRED.contains(&tile) {
        return '.';
    }
    if MET.contains(&tile) {
        return if met || o.layout { kind } else { '.' };
    }
    // The party cannot step on any other such square: a wall, to it.
    if kind == 's' {
        return '#';
    }
    if o.layout {
        return kind;
    }
    // A hole is found by falling, and which way a door swings by going through.
    match kind {
        'p' => '.',
        _ if tile == 0x8b => 'l',
        _ => kind,
    }
}

pub fn is_visited(ram: &[u8], floor: i32, x: i32, y: i32) -> bool {
    let inside = (0..=MAX_FLOOR).contains(&floor) && (1..=30).contains(&x) && (1..=30).contains(&y);
    inside && ram.u32(VISITED_RAM + floor * VISITED_STRIDE + (y - 1) * 4) >> (31 - x) & 1 != 0
}

pub fn in_dungeon(ram: &[u8]) -> bool {
    let [floor, x, y] = [FLOOR_ADDR, POS_X_ADDR, POS_Y_ADDR].map(|at| ram.u8(at));
    ram.u16(SCENE_MODE) == DUNGEON_MODE && floor <= MAX_FLOOR && (1..=30).contains(&x) && (1..=30).contains(&y)
}

/// The floor's name. One cave floor belongs to two caves: only those the party has been in are named.
fn floor_name(ram: &[u8], floor: i32) -> &'static str {
    match (floor, reached(ram, 9), reached(ram, 11)) {
        (10, true, true) => FLOOR_NAMES[10],
        (10, _, courage) => if courage { "Cave of Courage" } else { "Cave of Strength" },
        _ => FLOOR_NAMES[floor as usize],
    }
}

/// `met` is what the party has faced, as `Met` counts squares.
pub fn read_automap(ram: &[u8], o: &MapChoices, met: &BTreeSet<i32>) -> AutomapView {
    let unexplored = if o.layout { "shown" } else { "hidden" };
    let size = GRID_SIZE;
    if !in_dungeon(ram) {
        return AutomapView {
            on: false, floor: -1, floor_name: "", floor_number: 0, width: size, height: size, cells: String::new(), party: None,
            visited_count: 0, unexplored,
        };
    }
    let floor = ram.u8(FLOOR_ADDR);
    let (px, py) = (ram.u8(POS_X_ADDR), ram.u8(POS_Y_ADDR));
    let stood = |x, y| is_visited(ram, floor, x, y) || (x, y) == (px, py);
    let cell = |at: i32| {
        let (x, y) = (at % size, at / size);
        let tile = ram.u8(MAP_RAM + at);
        // The way out of the Labyrinth has the tile of a locked door, which opens without a key ($F852).
        let tile = if (floor, x, y, tile) == (0, 16, 31, 0x81) { 0x1e } else { tile };
        let beside = stood(x - 1, y) || stood(x + 1, y) || stood(x, y - 1) || stood(x, y + 1);
        cell_of(tile, Known { walked: stood(x, y), beside, met: met.contains(&(floor * 1024 + at)) }, o)
    };
    let walked = (1..=30).map(|y| (ram.u32(VISITED_RAM + floor * VISITED_STRIDE + (y - 1) * 4) & 0x7fff_fffe).count_ones() as i32);
    AutomapView {
        on: true,
        floor,
        floor_name: floor_name(ram, floor),
        floor_number: FLOOR_NUMBERS[floor as usize],
        width: size,
        height: size,
        cells: (0..size * size).map(cell).collect(),
        party: Some(Spot { x: px, y: py, facing: FACING_NAMES[ram.u8(FACING_ADDR) as usize & 3] }),
        visited_count: walked.sum(),
        unexplored,
    }
}

fn condition(ram: &[u8], slot: i32, hp: i32) -> String {
    if hp == 0 {
        return "Dead".into();
    }
    let ails = ["Paralyzed", "Poisoned", "Cursed"].into_iter().zip(STATUS_ADDR + slot * 4..);
    let notes: Vec<&str> = ails.filter(|&(_, at)| ram.u8(at) != 0).map(|(name, _)| name).collect();
    if notes.is_empty() { "Good".into() } else { notes.join(", ") }
}

/// The members in the party: the hero, and Milo and Pyra once they have joined.
pub fn party(ram: &[u8]) -> Vec<i32> {
    (0..3).filter(|&slot| slot == 0 || ram.u8(PARTY_FLAGS) & slot != 0).collect()
}

pub fn read_party(ram: &[u8]) -> PartyView {
    if ram.u16(HP_MAX_ADDR) == 0 || ram.u16(LEVEL_ADDR) == 0 {
        return PartyView::default();
    }
    let member = |slot: i32| {
        let of = |base: i32| ram.u16(base + slot * 2);
        MemberView {
            slot,
            name: name_of(ram, slot),
            level: of(LEVEL_ADDR),
            hp: of(HP_ADDR),
            hp_max: of(HP_MAX_ADDR),
            mp: of(MP_ADDR),
            mp_max: of(MP_MAX_ADDR),
            exp: ram.u32(EXP_ADDR + slot * 4),
            condition: condition(ram, slot, of(HP_ADDR)),
        }
    };
    PartyView { on: true, gold: ram.u32(GOLD_ADDR), members: party(ram).into_iter().map(member).collect(), goal: read_goal(ram) }
}
