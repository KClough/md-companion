// SPDX-License-Identifier: GPL-3.0-only
//! What the Map page shows: where Sonic is on the table, which Chaos Emeralds are still there and how many rings are left. The
//! emeralds' places come from the cartridge, whether each was taken from the player's own record.

use crate::table::{is_known, MODE, TABLE, TABLES};
use shared::{Bytes, View};

/// Whose turn it is, and the players' records of 76 bytes.
const PLAYER: i32 = 0x5736;
const PLAYERS: i32 = 0x5758;
const RECORD: i32 = 76;
const X: i32 = 0x26;
const Y: i32 = 0x28;
/// A long word for each emerald, set once it is taken ($DC29C), and their number.
const TAKEN: i32 = 0x32;
const TAKEN_COUNT: i32 = 0x47;
/// How many each table wants before its guardian can be reached: a byte a table.
const WANTED: i32 = 0xc0702;
/// Each table's list of things, where it lies and how many, 20 bytes each: kind, slot, number, place ($E6240, $E4DD0, $F10C2,
/// $E9DC0).
const LISTS: [[i32; 2]; 4] = [[0xc39b0, 173], [0xc1f02, 211], [0xc6298, 158], [0xc4b40, 186]];
const EMERALD: i32 = 6;
/// The rings, 8 bytes each, and how many there are.
pub const RINGS: i32 = 0xee80;
pub const RING_COUNT: i32 = 0x9984;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}
say::fields!(Place { x, y });

pub struct Emerald {
    pub x: i32,
    pub y: i32,
    pub taken: bool,
}
say::fields!(Emerald { x, y, taken });

pub struct Status {
    pub table: i32,
    pub name: &'static str,
    pub emeralds: Vec<Emerald>,
    pub taken: i32,
    /// None while something else than the table is played: a bonus stage or the multi-ball stage.
    pub sonic: Option<Place>,
    /// The rings still on the table, x and y in turn, and how many it began with. None as above.
    pub rings: Option<Vec<i32>>,
    pub rings_at_first: i32,
}
say::fields!(Status { table, name, emeralds, taken, sonic, rings, rings_at_first });

pub struct Views {
    /// None outside a game.
    pub game: Option<Status>,
}
say::fields!(Views { game });

/// The places of a table's emeralds, by their number.
fn emeralds(rom: &[u8], table: i32) -> Vec<Place> {
    let [list, count] = LISTS[table as usize];
    let mut found: Vec<(i32, Place)> = (0..count)
        .map(|n| list + n * 20)
        .filter(|&at| rom.u8(at) == EMERALD)
        .map(|at| (rom.u16(at + 2), Place { x: rom.s16(at + 4), y: rom.s16(at + 6) }))
        .collect();
    found.sort_by_key(|&(number, _)| number);
    found.into_iter().map(|(_, place)| place).collect()
}

fn status(rom: &[u8], ram: &[u8]) -> Option<Status> {
    let (mode, table) = (ram.u16(MODE), ram.u16(TABLE));
    let name = TABLES.get(table as usize).filter(|_| is_known(rom) && (1..=6).contains(&mode))?;
    let places = emeralds(rom, table);
    if places.len() as i32 != rom.u8(WANTED + table) {
        return None;
    }
    let player = PLAYERS + (ram.u16(PLAYER) & 3) * RECORD;
    let on_table = mode <= 2;
    let count = ram.u8(RING_COUNT).min(81);
    let rings = (0..count).map(|n| RINGS + n * 8).filter(|&at| ram.u8(at + 6) == 0);
    let marks = places.iter().zip(0..).map(|(p, n)| Emerald { x: p.x, y: p.y, taken: ram.u32(player + TAKEN + n * 4) != 0 });
    Some(Status {
        table,
        name,
        taken: ram.u8(player + TAKEN_COUNT).min(places.len() as i32),
        emeralds: marks.collect(),
        sonic: on_table.then(|| Place { x: ram.u16(player + X), y: ram.u16(player + Y) }),
        rings: on_table.then(|| rings.flat_map(|at| [ram.u16(at + 2), ram.u16(at + 4) - 8]).collect()),
        rings_at_first: count,
    })
}

pub struct Reader;

impl View for Reader {
    type Seen = Views;

    fn read(&mut self, rom: &[u8], ram: &[u8], _frame: u64) -> Views {
        Views { game: status(rom, ram) }
    }
}
