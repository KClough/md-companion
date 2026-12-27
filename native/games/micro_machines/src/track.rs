// SPDX-License-Identifier: GPL-3.0-only
//! A track as the game holds it while a race is on: 32 x 32 blocks of 96 pixels ($55CA), each of 12 x 12 tile entries
//! ($59C6), and the order in which its blocks are driven through ($3A20), which the game counts laps by. The grid goes
//! round: past its last block the game draws the first one again. Its unused parts hold rubbish on a few tracks.

use shared::Bytes;

/// Work RAM. The kind of vehicle and which of its tracks, both from 0; one player against three others, or a pair
/// ($0A08, $066C); cars.
pub const VEHICLE: i32 = 0x8052;
pub const TRACK: i32 = 0x8054;
pub const PLAYERS: i32 = 0x8056;
pub const CAR_COUNT: i32 = 0x8058;
/// Set from the first frame a race can be driven until its picture has faded out ($142E, $16EA).
pub const RACING: i32 = 0x8047;
/// The camera the next picture is made for ($56D8): the world's pixel at the picture's top left.
pub const CAMERA_X: i32 = 0x80a6;
pub const CAMERA_Y: i32 = 0x80a8;
/// Four cars of 234 bytes.
pub const CARS: i32 = 0xa612;
pub const CAR: i32 = 0xea;
pub const CAR_X: i32 = 0x52;
pub const CAR_Y: i32 = 0x54;

const GRID: i32 = 0xbf78;
const BLOCKS: i32 = 0x0200;
pub const SIDE: i32 = 32;
/// A block in cells of 8 pixels, and in pixels.
const CELLS: i32 = 12;
pub const BLOCK: i32 = CELLS * 8;
/// The world's size in cells.
const WORLD: i32 = SIDE * CELLS;
/// Where the order of the blocks lies in the cartridge, and how many steps a lap has.
const ORDER_ROWS: i32 = 0xbf66;
const ORDER_LISTS: i32 = 0xbf6a;
pub const STEPS: i32 = 0x8070;

/// Vehicles with an entry of their own in the game's lists (sports cars to choppers, and the bonus races' trucks).
pub const BONUS_VEHICLE: i32 = 8;

/// Columns of a track's grid that hold other tracks' blocks, far from the road: the console never came near them. A
/// block of the same track's plain floor stands there in the bigger picture. Vehicle, track, from, to, floor.
const RUBBISH: [(i32, i32, i32, i32, i32); 4] = [(1, 0, 18, 31, 0x68), (1, 1, 0, 6, 0x68), (1, 1, 26, 31, 0x68), (2, 1, 19, 30, 0x3b)];

/// The cartridge holds the routines this follows where it expects them.
pub fn known_cartridge(rom: &[u8]) -> bool {
    rom.len() == 0x80000
        && [(0x59c6, 0x2f00_7000), (0x5d66, 0x9078_80a6), (0x5f14, 0x3d7c_5000), (0x3a20, 0x2278_bf66), (0x142e, 0x50f8_8047)]
            .iter()
            .all(|&(at, long)| rom.u32(at) == long)
}

/// The entry the game puts at an 8-pixel cell of the track.
pub fn track_entry(ram: &[u8], cell_x: i32, cell_y: i32) -> i32 {
    let (x, y) = (cell_x.rem_euclid(WORLD), cell_y.rem_euclid(WORLD));
    let column = x / CELLS;
    let mut block = ram.u8(GRID + (y / CELLS) * SIDE + column);
    let (vehicle, track) = (ram.u8(VEHICLE + 1), ram.u8(TRACK + 1));
    for (of, on, from, to, floor) in RUBBISH {
        if vehicle == of && track == on && column >= from && column <= to {
            block = floor;
        }
    }
    ram.u16(BLOCKS + (block & 63) * CELLS * CELLS * 2 + ((y % CELLS) * CELLS + (x % CELLS)) * 2)
}

/// Which step of a lap a block belongs to, from 1; 0 off the road ($3A20).
fn step_of(rom: &[u8], ram: &[u8], column: i32, row: i32) -> i32 {
    let (rows, lists) = (ram.u32(ORDER_ROWS) as usize, ram.u32(ORDER_LISTS) as usize);
    if rows.saturating_add(0x800) > rom.len() || lists.saturating_add(0x200) > rom.len() {
        return 0;
    }
    let (rows, lists) = (rows as i32, lists as i32);
    let kind = rom.u8(rows + row);
    if kind == 0 {
        return 0;
    }
    // The first few rows are written out whole; the others are lists of column and step.
    if kind < 8 {
        return rom.u8(rows + kind * SIDE + column);
    }
    let mut at = lists + kind + 2;
    while rom.u8(at) & 0x80 == 0 && (at as usize) + 1 < rom.len() {
        if rom.u8(at) == column {
            return rom.u8(at + 1);
        }
        at += 2;
    }
    0
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}
say::fields!(Place { x, y });

pub struct Road {
    /// The part of the world that holds the road and a block round it, in pixels.
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    /// The middle of a block for each step of the lap, in the order they are driven.
    pub way: Vec<Place>,
}

/// The road of the race in work RAM; None when there is none.
pub fn road(rom: &[u8], ram: &[u8]) -> Option<Road> {
    let steps = ram.u16(STEPS);
    if !(8..=255).contains(&steps) {
        return None;
    }
    let mut at: Vec<Vec<Place>> = vec![Vec::new(); steps as usize + 1];
    let (mut x0, mut y0, mut x1, mut y1) = (SIDE, SIDE, -1, -1);
    for row in 0..SIDE {
        for column in 0..SIDE {
            let step = step_of(rom, ram, column, row);
            if step == 0 || step > steps {
                continue;
            }
            at[step as usize].push(Place { x: column * BLOCK + BLOCK / 2, y: row * BLOCK + BLOCK / 2 });
            (x0, x1, y0, y1) = (x0.min(column), x1.max(column), y0.min(row), y1.max(row));
        }
    }
    if x1 < 0 {
        return None;
    }
    // Where a step has several blocks, the one nearest the road so far.
    let mut way = Vec::new();
    let mut last = *at.iter().find(|places| places.len() == 1).and_then(|p| p.first()).or_else(|| at.iter().flatten().next())?;
    for places in &at {
        let far = |p: &&Place| (p.x - last.x).pow(2) + (p.y - last.y).pow(2);
        if let Some(&nearest) = places.iter().min_by_key(far) {
            last = nearest;
            way.push(last);
        }
    }
    let (x0, y0) = ((x0 - 1).max(0), (y0 - 1).max(0));
    let (x1, y1) = ((x1 + 1).min(SIDE - 1), (y1 + 1).min(SIDE - 1));
    Some(Road { x: x0 * BLOCK, y: y0 * BLOCK, width: (x1 + 1 - x0) * BLOCK, height: (y1 + 1 - y0) * BLOCK, way })
}

/// Which vehicle and which of its tracks.
pub fn track_key(ram: &[u8]) -> String {
    format!("track-{}-{}", ram.u16(VEHICLE), ram.u16(TRACK))
}
