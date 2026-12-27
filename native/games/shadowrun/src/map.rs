// SPDX-License-Identifier: GPL-3.0-only
//! The area in play as the game keeps it in work RAM, and its camera. The layout is the one described by the public
//! "Shadowrealm" notes (okcmallrat, GitHub), checked against what the game draws.
//!
//! The console shows 272 pixels of the area: the right 48 are the party's panel, on the window plane.

use shared::Bytes;

/// The area's number, an index into 56 pointers at ROM $3232.
const AREA: i32 = 0xddc4;
/// The area's record, copied from the ROM: the camera's x and y, the least of both and the most of both, all in 1/16
/// pixel, then the fields below.
pub const RECORD: i32 = 0xddc6;
/// Each layer's block table: in the ROM, or at $FF6700 when the game unpacked it. Plane A's is the second.
const BLOCKS: [i32; 2] = [RECORD + 0x20, RECORD + 0x18];
/// Bytes in one row of a grid, two for each block of 32 x 32 pixels.
pub const ROW_BYTES: i32 = RECORD + 0x24;
/// The grids of plane A and plane B.
const GRIDS: [i32; 2] = [0x4700, 0x2700];
pub const GRID_BYTES: i32 = 7200;
/// The game turns over the priority of every entry of plane A as it draws it (ROM $3DAE).
const UPPER_FLIP: i32 = 0x8000;
const AREAS: i32 = 56;
pub const PANEL_WIDTH: i32 = 48;
pub const SCREEN_WIDTH: i32 = 320;
pub const SCREEN_HEIGHT: i32 = 224;
/// The part of the console's picture that shows the area.
pub const FIELD_WIDTH: i32 = SCREEN_WIDTH - PANEL_WIDTH;

pub fn number(ram: &[u8]) -> i32 {
    ram.u16(AREA)
}

/// The camera's x and y in 1/16 pixel: the area's pixel at the top-left of the console's picture.
pub fn camera_units(ram: &[u8]) -> (i32, i32) {
    (ram.u16(RECORD), ram.u16(RECORD + 2))
}

pub fn camera(ram: &[u8]) -> (i32, i32) {
    let (x, y) = camera_units(ram);
    (x >> 4, y >> 4)
}

/// The part of the area the game can show, in pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Bounds {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Bounds {
    pub fn of(ram: &[u8]) -> Bounds {
        let at = |n: i32| ram.u16(RECORD + n) >> 4;
        Bounds { left: at(4), top: at(6), right: at(8) + FIELD_WIDTH, bottom: at(10) + SCREEN_HEIGHT }
    }

    pub fn holds_cell(&self, x: i32, y: i32) -> bool {
        (self.left..self.right).contains(&(x * 8)) && (self.top..self.bottom).contains(&(y * 8))
    }
}

/// Whether the record looks like that of a loaded area.
pub fn is_loaded(ram: &[u8], rom_length: usize) -> bool {
    let row = ram.u16(ROW_BYTES);
    let table = |at| {
        let at = ram.u32(at);
        (at as usize) < rom_length || (0xff0000..=0xffffff).contains(&at)
    };
    let size = Bounds::of(ram);
    let grid = (2..=512).contains(&row) && row & 1 == 0;
    number(ram) < AREAS && grid && BLOCKS.into_iter().all(table) && size.right > size.left && size.bottom > size.top
}

/// The name-table entries of a layer's cells `x`, `x` + 1 ... in row `y`, as the game would draw them. 0 is plane A. Cells
/// outside the grid are left alone.
pub fn cells(rom: &[u8], ram: &[u8], layer: usize, x: i32, y: i32, row: &mut [i32]) {
    let row_bytes = ram.u16(ROW_BYTES);
    let table = ram.address(BLOCKS[layer]);
    let flip = if layer == 0 { UPPER_FLIP } else { 0 };
    let Some(line) = (y >= 0).then_some((y >> 2) * row_bytes) else { return };
    for (x, cell) in (x..).zip(row).filter(|(x, _)| *x >= 0 && (*x >> 2) * 2 < row_bytes) {
        let at = line + (x >> 2) * 2;
        if at + 1 >= GRID_BYTES {
            return;
        }
        // A block is 4 x 4 entries.
        let entry = table + ram.u16(GRIDS[layer] + at) * 32 + ((y & 3) * 4 + (x & 3)) * 2;
        if table >= 0xff0000 {
            *cell = ram.u16(entry & 0xffff) ^ flip;
        } else if entry as usize + 1 < rom.len() {
            *cell = rom.u16(entry) ^ flip;
        }
    }
}
