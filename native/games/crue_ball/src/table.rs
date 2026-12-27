// SPDX-License-Identifier: GPL-3.0-only
//! The table as the game keeps it in work RAM: two maps of 47 by 158 cells, a list that says for each line of the table
//! which line of the maps stands there (a level swaps whole strips), the camera, and the 48 things on the table.

use shared::Bytes;

/// The table's size in pixels. The console shows 320 of the 376 across: the lane the ball is shot up lies past them.
pub const WIDTH: i32 = 376;
pub const HEIGHT: i32 = 800;

const CELLS: i32 = 47;
const ROWS: i32 = 158;
/// Plane A's map and plane B's.
const MAPS: [i32; 2] = [0x0600, 0x4004];
/// For each line of the table, how many lines further down its line of the maps is.
const SWAPS: i32 = 0x9fa0;
/// The camera's height.
pub const CAMERA: i32 = 0x859c;
/// The scroll across the next interrupt gives the chip, a word for each plane.
pub const ACROSS: i32 = 0x8264;
/// 0 to 9.
pub const LEVEL: i32 = 0x8438;
/// Not 0: another picture is up (a bonus stage), or the way there and back.
pub const AWAY: i32 = 0xb48c;
/// The ball's record: an address in work RAM.
pub const BALL: i32 = 0x83ba;

/// 48 things of 74 bytes.
const THINGS: i32 = 0x8d9e;
const THING: i32 = 0x4a;
const COUNT: i32 = 48;
/// The kinds: a pointer each. How many of a kind there are now, and how many went since the ball came into play.
const KINDS: i32 = 0x56538;
pub const ALIVE: i32 = 0xb4a9;
pub const HITS: i32 = 0xb569;

/// The cartridge whose code and lists this file describes.
pub fn same_code(rom: &[u8]) -> bool {
    rom.len() == 0x80000 && rom.u32(0x681f0) == 0xe648_c0fc && rom.u32(0x67bc8) == 0x4df9_0006 && rom.u32(KINDS + 4) == 0x5564c
}

/// The entry of an 8-pixel cell of the table; layer 0 is plane A.
pub fn entry(ram: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    // The chip's plane goes on for a few lines past the table's foot, behind the score.
    if x < 0 || y < 0 || x >= CELLS || y * 8 >= HEIGHT + 32 {
        return 0;
    }
    let row = (y * 8 + ram.u16(SWAPS + y * 16)) >> 3;
    if row < ROWS {
        ram.u16(MAPS[layer] + (row * CELLS + x) * 2)
    } else {
        0
    }
}

/// A number that changes when a strip of the table or a cell of it changes.
pub fn stamp(ram: &[u8]) -> i64 {
    let swaps = (0..HEIGHT / 8).map(|y| SWAPS + y * 16);
    let cells = MAPS.iter().flat_map(|&map| (0..CELLS * ROWS).map(move |i| map + i * 2));
    swaps.chain(cells).fold(0i64, |h, at| h.wrapping_mul(31).wrapping_add(ram.u16(at).into()))
}

#[derive(Clone, Copy)]
pub struct Thing {
    /// Where its record starts.
    pub at: i32,
    pub kind: i32,
    pub x: i32,
    pub y: i32,
}

/// What is on the table. Out of the camera's reach a thing sleeps: it stands where it was.
pub fn things(ram: &[u8]) -> Vec<Thing> {
    (0..COUNT)
        .map(|i| THINGS + i * THING)
        .filter(|&at| ram.u8(at + 0x45) != 0xff)
        .map(|at| Thing { at, kind: ram.u8(at + 0x44), x: ram.s16(at + 0x14), y: ram.s16(at + 0x18) })
        .collect()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    pub x: i32,
    pub y: i32,
}
say::fields!(Spot { x, y });

const BALLS: [i32; 5] = [1, 2, 3, 0x18, 0x19];

/// The ball in play, or None: between two balls, on the title screen.
pub fn ball(ram: &[u8]) -> Option<Spot> {
    let at = (ram.u32(BALL) & 0xffff) as i32;
    if at < THINGS || at >= THINGS + COUNT * THING || (at - THINGS) % THING != 0 {
        return None;
    }
    if ram.u8(at + 0x45) == 0xff || !BALLS.contains(&ram.u8(at + 0x44)) {
        return None;
    }
    let place = Spot { x: ram.s16(at + 0x14), y: ram.s16(at + 0x18) };
    // Between two balls its record waits at 0, 0.
    (place.x != 0 || place.y != 0).then_some(place)
}

/// The ball has fallen out at the foot: the game is clearing the table away for the next one.
pub fn lost(ball: Spot) -> bool {
    ball.x < 320 && ball.y >= 0x30c
}

pub fn kind_record(rom: &[u8], kind: i32) -> i32 {
    rom.address(KINDS + kind * 4)
}

/// The tiles of the things begin here in video memory.
const FIRST_TILE: i32 = 0x3c0;

/// The sprites of a record's picture `frame`, as the routine at $67B48 lays them out: place on the table, and size and
/// attribute as the chip has them. Some lists are in work RAM (the bricks still standing).
pub fn pieces(rom: &[u8], ram: &[u8], record: i32, frame: i32, x: i32, y: i32, mut put: impl FnMut(i32, i32, i32, i32)) {
    if record <= 0 || record as usize + 10 > rom.len() {
        return;
    }
    let picture = rom.address(record) as i64 + i64::from(frame) * 16;
    if picture < 0 || picture as usize + 6 > rom.len() {
        return;
    }
    let list = rom.u32(picture as i32 + 2);
    let (from, at) = if list >= 0x00ff_0000 { (ram, (list & 0xffff) as i32) } else { (rom, list as i32) };
    if at < 0 || at as usize + 2 > from.len() {
        return;
    }
    let count = from.u16(at) + 1;
    if count > 80 || (at + 2 + count * 8) as usize > from.len() {
        return;
    }
    for i in 0..count {
        let at = at + 2 + i * 8;
        put(
            x - rom.u8(record + 8) + from.s16(at + 6),
            y - rom.u8(record + 9) + from.s16(at),
            from.u8(at + 2) & 15,
            (from.u16(at + 4) + FIRST_TILE) & 0xffff,
        );
    }
}
