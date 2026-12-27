// SPDX-License-Identifier: GPL-3.0-only
//! The stage's two layers as the game keeps them in work RAM. A record each: the plan of 256-pixel chunks (64 to a row,
//! 0 = empty), the 16-pixel blocks of every chunk and the four tile entries of every block. The streamer ($7148) reads
//! the same records, so what it will draw next is known before it does.

use shared::Bytes;

/// The records of plane A and plane B.
pub const FRONT: i32 = 0xf000;
pub const BACK: i32 = 0xf080;
const CHUNKS_WIDE: i32 = 64;
/// Bits the game adds to every block while it draws.
const ADDED: i32 = 0xe72a;

/// The entry for a cell of a 16-pixel block: the block's word gives its tiles, its flips and its priority.
pub fn block_cell(ram: &[u8], layer: i32, block: i32, x: i32, y: i32) -> i32 {
    let (flip_x, flip_y) = ((block >> 10) & 1, (block >> 11) & 1);
    let tiles = ram.u16(layer + 0x1a) + (block & 0x1ff) * 8;
    let cell = ram.u16((tiles + (((y & 1) ^ flip_y) << 2) + (((x & 1) ^ flip_x) << 1)) & 0xffff);
    cell ^ (block & 0x8000) ^ (flip_x << 11) ^ (flip_y << 12)
}

/// The chip's entry for an 8-pixel cell of a layer; 0 past the plan's left edge.
pub fn entry(ram: &[u8], layer: i32, x: i32, y: i32) -> i32 {
    if !(0..CHUNKS_WIDE * 32).contains(&x) {
        return 0;
    }
    let chunk = if y < 0 { 0 } else { ram.u8((ram.u16(layer + 0x12) + (y >> 5) * CHUNKS_WIDE + (x >> 5)) & 0xffff) };
    // An empty chunk is drawn as block 0.
    let at = ram.u16(layer + 0x16) + (chunk - 1) * 512 + ((y >> 1) & 15) * 32 + ((x >> 1) & 15) * 2;
    let block = if chunk != 0 { ram.u16(at & 0xffff) } else { 0 } | ram.u16(ADDED);
    block_cell(ram, layer, block, x, y)
}

/// The height of a layer in cells: down to the last row of its plan whose first chunk holds anything.
pub fn rows(ram: &[u8], layer: i32) -> i32 {
    let plan = ram.u16(layer + 0x12);
    let last = (1..8).rev().find(|y| ram.u16(plan + y * CHUNKS_WIDE) != 0);
    last.map_or(1, |y| y + 1) * 32
}
