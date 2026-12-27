// SPDX-License-Identifier: GPL-3.0-only
//! Where the party is and what is round it, read from work RAM and the cartridge. The addresses were found by watching
//! the running game and reading its code.
//!
//! Below ground the game keeps one floor at a time: its number, its size, four bytes a square (the faces of that square,
//! north, east, south, west, each as seen from the square next to it) and a word a square of what the party has found.
//! Floors that share a sheet and its columns and rows are still different places, so a place is always named by the
//! floor's number.
//!
//! Above ground there is one sheet of land, the castle in the middle of it. The map keeps it in squares of 48 pixels, six
//! by six of the cells the game tests for walking.

use crate::party::{party_view, DUNGEON_FACING, DUNGEON_X, DUNGEON_Y, PARTY};
use crate::wideview::{land_word, overhead};
use shared::Bytes;
use std::collections::BTreeSet;

const FLOOR: i32 = 0xc600;
const SHEET_WIDTH: i32 = 0xe22e;
const SHEET_HEIGHT: i32 = 0xe230;
pub const FACES: i32 = 0xe234;
/// Holds the address of `FACES` while a floor is shown.
pub const SHOWN: i32 = 0xc6ca;
pub const FOUND: i32 = 0xcfde;
/// What stands on the floor: records of 16 bytes, 1 to 127. Kind in the low four bits, then the type, column x 4 + 1 and
/// row x 4 + 1.
const THINGS: i32 = 0x94b0;
const WAY_OUT: i32 = 6;
/// Which land the party is in: 0 the castle, 1 the valley.
pub const LAND: i32 = 0x8f3d;
/// $FF while the party can walk; 0 while a menu or a shop is open.
pub const WALKING: i32 = 0x8f45;

/// A square of the land in pixels, and the land's side in squares.
pub const SQUARE: i32 = 48;
pub const LAND_SIDE: i32 = 128;
const CELLS: i32 = SQUARE / 8;
/// The castle's own ground in squares (left, top, width, height), from the bounds the game tests ($BB1E).
pub const CASTLE: [i32; 4] = [49, 69, 26, 22];

const STEPS: [[i32; 2]; 4] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/// The four sides of a square, north, east, south, west: `o` open, `w` wall, `d` door, `h` a wall that lets the party
/// through.
pub type Sides = [u8; 4];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Where {
    Floor { floor: i32, w: i32, h: i32, x: i32, y: i32, facing: i32 },
    /// The leader's square on the sheet of land, and its exact place in pixels.
    Land { land: i32, x: i32, y: i32, px: i32, py: i32 },
}

impl Where {
    pub fn is_land(&self) -> bool {
        matches!(self, Where::Land { .. })
    }

    /// The name of the place.
    pub fn key(&self) -> String {
        match self {
            Where::Floor { floor, .. } => floor.to_string(),
            Where::Land { .. } => "land".into(),
        }
    }

    pub fn at(&self) -> [i32; 2] {
        let (Where::Floor { x, y, .. } | Where::Land { x, y, .. }) = *self;
        [x, y]
    }

    /// The square by its number, row by row.
    pub fn cell(&self) -> i32 {
        match *self {
            Where::Floor { w, x, y, .. } => y * w + x,
            Where::Land { x, y, .. } => y * LAND_SIDE + x,
        }
    }
}

/// Where the party stands, or none while the game shows neither a floor nor the land (a title, a load, a fade).
pub fn where_is(ram: &[u8]) -> Option<Where> {
    if party_view(ram).is_empty() {
        return None;
    }
    if overhead(ram) {
        let (px, py) = (ram.u16(PARTY + 0x20), ram.u16(PARTY + 0x22));
        let (x, y) = ((px + 12) / SQUARE, (py + 12) / SQUARE);
        let on = px != 0 && py != 0 && x < LAND_SIDE && y < LAND_SIDE;
        return on.then(|| Where::Land { land: ram.u8(LAND), x, y, px, py });
    }
    if ram.u16(SHOWN) != FACES {
        return None;
    }
    let (w, h) = (ram.u16(SHEET_WIDTH), ram.u16(SHEET_HEIGHT));
    let (x, y) = (ram.u16(DUNGEON_X) >> 3, ram.u16(DUNGEON_Y) >> 3);
    // The game marks the square under the party first of all.
    let on = x < w && y < h && FOUND + 2 * w * h <= DUNGEON_X && ram.u16(FOUND + 2 * (y * w + x)) & 16 != 0;
    on.then(|| Where::Floor { floor: ram.u16(FLOOR), w, h, x, y, facing: ram.u16(DUNGEON_FACING) & 3 })
}

/// The square next to a square, over the sheet's edge if need be: the game's floors join up there.
pub fn beside(w: i32, h: i32, cell: i32, d: usize) -> i32 {
    let [dx, dy] = STEPS[d];
    (cell / w + dy + h) % h * w + (cell % w + dx + w) % w
}

/// What the party meets going from a square in direction `d`: the near face of the square beyond, as the game's step
/// tests it.
pub fn side_of(ram: &[u8], w: i32, h: i32, cell: i32, d: usize) -> u8 {
    match ram.u8(FACES + 4 * beside(w, h, cell, d) + (d as i32 + 2 & 3)) {
        0 => b'o',
        7 => b'd',
        1..=6 => b'w',
        _ => b'h',
    }
}

/// The squares that lead off this floor.
pub fn ways_out(ram: &[u8], w: i32) -> Vec<i32> {
    let things = (1..128).map(|i| THINGS + 16 * i).filter(|&at| ram.u8(at) & 15 == WAY_OUT);
    things.map(|at| (ram.u8(at + 3) >> 2) * w + (ram.u8(at + 2) >> 2)).collect()
}

/// Every square the party could walk to from `cell`, with its four sides. Rooms of other floors on the same sheet are not
/// reached, so they are never in it.
pub fn whole_floor(ram: &[u8], w: i32, h: i32, cell: i32) -> Vec<(i32, Sides)> {
    let mut out = Vec::new();
    let mut been = BTreeSet::new();
    let ends = ways_out(ram, w);
    let mut next = vec![cell];
    while let Some(cell) = next.pop() {
        if !been.insert(cell) {
            continue;
        }
        let sides = [0, 1, 2, 3].map(|d| side_of(ram, w, h, cell, d));
        let open = (0..4).filter(|&d| sides[d] != b'w').map(|d| beside(w, h, cell, d));
        next.extend(open.filter(|to| !ends.contains(to)));
        out.push((cell, sides));
    }
    out
}

const STAIRS: i32 = 0x104ec;
const STAIRS_COUNT: i32 = 40;
/// The floors with stairs that come out on a square of land or right beside it, from the cartridge's own table.
pub fn stairs_by(rom: &[u8], x: i32, y: i32) -> Vec<i32> {
    let mut out = Vec::new();
    for at in (0..STAIRS_COUNT).map(|i| STAIRS + 8 * i) {
        let away = ((rom.u16(at) + 12) / SQUARE - x).abs() + ((rom.u16(at + 2) + 12) / SQUARE - y).abs();
        let floor = rom.u8(at + 5);
        // Two entries of nothing part the lists.
        if rom.u16(at) != 0 && away <= 1 && !out.contains(&floor) {
            out.push(floor);
        }
    }
    out
}

/// The ground of one square of land: 36 marks row by row, "." to walk on and "#" not. Read from the cartridge's own land,
/// the table the game fills its walking test from.
pub fn ground_of(rom: &[u8], x: i32, y: i32) -> String {
    let cells = (0..CELLS * CELLS).map(|i| (x * CELLS + i % CELLS, y * CELLS + i / CELLS));
    cells.map(|(x, y)| if land_word(rom, 1, x, y) & 0x8000 != 0 { '#' } else { '.' }).collect()
}

const ITEMS: i32 = 0x3e58c;
const ITEM_NAMES: i32 = 0x4fad2;
/// An item's name, read from the player's own cartridge.
pub fn item_name(rom: &[u8], kind: i32) -> String {
    if !(1..=255).contains(&kind) {
        return "something".into();
    }
    let at = ITEM_NAMES + rom.u16(ITEM_NAMES + 2 * rom.u8(ITEMS + 16 * (kind - 1) + 1));
    let letters: Vec<u8> = (at..at + 30).map(|at| rom.u8(at) as u8).take_while(|b| (32..127).contains(b)).collect();
    let mut name = String::from_utf8(letters).unwrap_or_default();
    if name.is_empty() {
        return "something".into();
    }
    name[1..].make_ascii_lowercase();
    name
}
