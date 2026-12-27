// SPDX-License-Identifier: GPL-3.0-only
//! The level in memory: two planes of 16-pixel blocks, each with a grid, a table of four name words per block and a
//! tile offset.

use mdengine::vdp::Vdp;
use shared::Bytes;

/// The level's width and height in blocks.
const WIDTH: i32 = 0x9acc;
const HEIGHT: i32 = 0x9ace;
/// The level's number.
pub const NUMBER: i32 = 0x9ad2;
/// Those of the plane behind.
const BEHIND: [i32; 2] = [0x9ad8, 0x9ada];
/// For each plane: its grid, the next word, its blocks. A word of $00FF stands on each side.
const PLANES: i32 = 0x8052;
/// Added to each plane's name words.
const TILE_OFFSETS: i32 = 0x9a1a;

/// The level's size in pixels, when one is loaded.
pub fn area(ram: &[u8]) -> Option<(i32, i32)> {
    let (width, height) = (ram.u16(WIDTH), ram.u16(HEIGHT));
    let loaded = width != 0 && height != 0 && ram.u16(0x9a26) == width * 2;
    let grid = ram.u16(PLANES) + width * height * 2;
    let guarded = ram.u16(PLANES - 2) == 0xff && ram.u16(PLANES + 2) == 0xff;
    let fits = grid <= ram.u16(PLANES + 4) && ram.u16(PLANES + 4) < 0x8000;
    (loaded && guarded && fits).then_some((width * 16, height * 16))
}

/// A level on the screen: the window across the first six rows holds the three bags.
pub fn playing(vdp: &Vdp, ram: &[u8]) -> bool {
    vdp.reg[18] == 6 && vdp.reg[3] & 0x3c == 0x34 && area(ram).is_some()
}

/// The size of a plane's grid in cells.
pub fn cells_of(ram: &[u8], plane: usize) -> (i32, i32) {
    let [width, height] = if plane == 0 { [WIDTH, HEIGHT] } else { BEHIND };
    (2 * ram.u16(width), 2 * ram.u16(height))
}

/// The name word of a plane's cell. The grid repeats.
pub fn cell(ram: &[u8], plane: usize, x: i32, y: i32) -> i32 {
    let pointers = PLANES + plane as i32 * 8;
    let (width, height) = cells_of(ram, plane);
    if width == 0 || height == 0 || ram.u16(pointers - 2) != 0xff || ram.u16(pointers + 2) != 0xff {
        return 0;
    }
    let (x, y) = (x.rem_euclid(width), y.rem_euclid(height));
    let block = ram.u16(ram.u16(pointers) + 2 * ((y >> 1) * (width / 2) + (x >> 1))) & 0x3ff;
    let tile = ram.u16(pointers + 4) + block * 8 + (y & 1) * 4 + (x & 1) * 2;
    (ram.u16(tile) + ram.u16(TILE_OFFSETS + plane as i32 * 2)) & 0xffff
}
