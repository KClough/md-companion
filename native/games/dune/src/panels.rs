// SPDX-License-Identifier: GPL-3.0-only
//! Dune's map page: the whole mission map, one square a map square (32 by 32 pixels), with the
//! ground's kind, what the player has uncovered, units and buildings on uncovered squares, and the
//! camera's view. Read from one work-RAM snapshot.
//!
//! Measured on the US cartridge (Atreides mission 1, buttons only):
//! - The battlefield is a grid of 64 by 64 squares at $FF7D9C, 4 bytes a square, row by row. A
//!   mission uses part of it (mission 1: 32 by 32 from square 16,16); the rest is zero.
//! - A square's first word: the ground picture in the low 9 bits, the shroud's edge picture in the
//!   high 7. The ground numbers are in runs of 16: $7F open sand, $80 rock, $90 dunes, $A0
//!   mountain, $B0 spice, $C0 thick spice; a few lower numbers are variants of those, and numbers
//!   from $D0 are things built.
//! - Its third byte: $08 uncovered, $10 a unit stands here, $20 a building stands here, and for a
//!   building its house in the low 3 bits. Its fourth byte: the unit's or building's number plus 1.
//! - Units are records of $8C bytes from $FF1000; the house is the byte at +8.
//! - The player's house is the word at $FFC274. The camera is the world pixel of the screen's top
//!   left corner, x at $FFE3BE and y at $FFE3C0, counted from the grid's first square; the screen
//!   shows 10 by 7 squares (the side panel is drawn over the map).

use shared::Bytes;

pub struct Kind {
    pub none: i32,
    pub sand: i32,
    pub rock: i32,
    pub dunes: i32,
    pub mountain: i32,
    pub spice: i32,
    pub thick_spice: i32,
    pub built: i32,
}

pub const GRID: i32 = 0x7d9c;
pub const GRID_SIDE: i32 = 64;
pub const SQUARE_PIXELS: i32 = 32;
pub const CAMERA_X: i32 = 0xe3be;
pub const CAMERA_Y: i32 = 0xe3c0;
pub const UNITS: i32 = 0x1000;
pub const UNIT_BYTES: i32 = 0x8c;
pub const UNIT_HOUSE: i32 = 8;
pub const PLAYER_HOUSE: i32 = 0xc274;
/// The player's house record as a bus address (long).
pub const PLAYER_HOUSE_RECORD: i32 = 0xc278;
/// In a house record: the flags word at +4; bit 4 is the radar on.
pub const HOUSE_FLAGS: i32 = 4;
pub const RADAR_ON: i32 = 0x10;
pub const SEEN: i32 = 0x08;
pub const HAS_UNIT: i32 = 0x10;
pub const HAS_BUILDING: i32 = 0x20;
/// The kinds of ground, as the characters of `squares`.
pub static KIND: Kind = Kind { none: 0, sand: 1, rock: 2, dunes: 3, mountain: 4, spice: 5, thick_spice: 6, built: 7 };

/// A mission's part of the grid, in squares.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Clone, Copy)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
say::fields!(Rect { x, y, width, height });

#[derive(Clone, Default)]
pub struct DuneMapView {
    pub on: bool,
    /// The mission's part of the grid: its first square and its size in squares.
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    /// One character a square, row by row: the kind of ground (KIND).
    pub squares: String,
    /// One character a square: 1 when the player has uncovered it, else 0.
    pub seen: String,
    /// One character a square, uncovered squares only: 0 nothing, 1 your unit, 2 another's unit, 3 your building, 4 another's building.
    pub marks: String,
    /// The screen's rectangle in squares, counted from the mission's first square.
    pub view: Option<Rect>,
}
say::fields!(DuneMapView { on, left, top, width, height, squares, seen, marks, view });

/// True while the game's radar is on: the flag its own routine ($1A7FE) sets when the player's
/// house has an Outpost built (+$E bit 18) and uses no more power than it makes (+$1C <= +$1A),
/// and clears as soon as either fails. Read, not worked out again, so it follows the game.
pub fn radar_on(ram: &[u8]) -> bool {
    let at = ram.u16(PLAYER_HOUSE_RECORD + 2);
    ram.u8(PLAYER_HOUSE_RECORD + 1) == 0xff && ram.u16(at + HOUSE_FLAGS) & RADAR_ON != 0
}

/// Work RAM offset of a square.
pub fn square_at(x: i32, y: i32) -> i32 {
    GRID + (y * GRID_SIDE + x) * 4
}

/// Whether the player has uncovered a square; false outside the grid.
pub fn uncovered(ram: &[u8], x: i32, y: i32) -> bool {
    (0..GRID_SIDE).contains(&x) && (0..GRID_SIDE).contains(&y) && ram.u8(square_at(x, y) + 2) & SEEN != 0
}

/// The kind a ground number names by itself, or None for a variant that takes its neighbours' kind.
fn kind_of_ground(id: i32) -> Option<i32> {
    match id {
        0 => Some(KIND.none),
        0x7f => Some(KIND.sand),
        0x80..=0xcf => Some(KIND.rock + ((id - 0x80) >> 4)),
        0xd0.. => Some(KIND.built),
        _ => None,
    }
}

/// The mission's part of the grid: the smallest rectangle holding every square that is not empty. None when it is too
/// small to be a mission.
pub fn mission_bounds(ram: &[u8]) -> Option<Bounds> {
    let (mut left, mut top, mut right, mut bottom) = (GRID_SIDE, GRID_SIDE, -1, -1);
    for y in 0..GRID_SIDE {
        for x in (0..GRID_SIDE).filter(|&x| ram.u16(square_at(x, y)) & 0x1ff != 0) {
            (left, right) = (left.min(x), right.max(x));
            (top, bottom) = (top.min(y), y);
        }
    }
    let b = Bounds { left, top, width: right - left + 1, height: bottom - top + 1 };
    (b.width >= 8 && b.height >= 8).then_some(b)
}

/// The map now; `on` is false when there is no mission.
pub fn read_map(ram: &[u8]) -> DuneMapView {
    let Some(b) = mission_bounds(ram) else { return DuneMapView::default() };
    let mine = ram.u16(PLAYER_HOUSE);
    let digit = |n: i32| (b'0' + n as u8) as char;
    let (mut kinds, mut seen, mut marks) = (Vec::new(), String::new(), String::new());
    for y in b.top..b.top + b.height {
        for x in b.left..b.left + b.width {
            let at = square_at(x, y);
            let flags = ram.u8(at + 2);
            let built = flags & HAS_BUILDING != 0;
            kinds.push(if built { Some(KIND.built) } else { kind_of_ground(ram.u16(at) & 0x1ff) });
            let uncovered = flags & SEEN != 0;
            seen.push(digit(uncovered as i32));
            marks.push(digit(if uncovered && built {
                if flags & 7 == mine { 3 } else { 4 }
            } else if uncovered && flags & HAS_UNIT != 0 {
                let number = ram.u8(at + 3) - 1;
                if number >= 0 && ram.u8(UNITS + number * UNIT_BYTES + UNIT_HOUSE) == mine { 1 } else { 2 }
            } else {
                0
            }));
        }
    }
    // A variant takes the kind most of the squares round it have (sand when none is known).
    let round = |x: i32, y: i32| {
        let mut votes = [0; 8];
        for ny in (y - 1).max(0)..=(y + 1).min(b.height - 1) {
            for nx in (x - 1).max(0)..=(x + 1).min(b.width - 1) {
                if let Some(k) = kinds[(ny * b.width + nx) as usize].filter(|k| (KIND.sand..=KIND.thick_spice).contains(k)) {
                    votes[k as usize] += 1;
                }
            }
        }
        (KIND.rock..=KIND.thick_spice).fold(KIND.sand, |best, k| if votes[k as usize] > votes[best as usize] { k } else { best })
    };
    let squares = (0..).zip(&kinds).map(|(n, kind)| digit(kind.unwrap_or_else(|| round(n % b.width, n / b.width)))).collect();
    let across = |at: i32, first: i32| ram.u16(at) as f64 / SQUARE_PIXELS as f64 - first as f64;
    let (x, y) = (across(CAMERA_X, b.left), across(CAMERA_Y, b.top));
    let inside = x > -10.0 && y > -7.0 && x < b.width as f64 && y < b.height as f64;
    let Bounds { left, top, width, height } = b;
    let view = inside.then_some(Rect { x, y, width: 10.0, height: 7.0 });
    DuneMapView { on: true, left, top, width, height, squares, seen, marks, view }
}
