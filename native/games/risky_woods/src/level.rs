// SPDX-License-Identifier: GPL-3.0-only
//! The stage map. All twelve stages use one record at $FF20EC (the foreground streamer at $B150E reads it): the grid of
//! 16-pixel blocks, its width in blocks, the four tile entries of every block, and the first tile. Grids with more than
//! 255 kinds of block hold words, the others bytes.

use shared::Bytes;

/// The lines of the console's picture above the status bar.
pub const FIELD: i32 = 176;
const ROWS: i32 = 16;
const GRID: i32 = 0x373c;

#[derive(Clone, Copy, Default)]
pub struct Stage {
    /// 1 to 8: the scrolling stages. 9 to 12: the four short ones where a guardian waits.
    pub number: i32,
    /// In blocks.
    pub width: i32,
    blocks: i32,
    tiles: i32,
    words: bool,
}

impl Stage {
    /// The stage in work RAM, when the record is one the streamer could use.
    pub fn read(ram: &[u8]) -> Option<Stage> {
        let number = ram.u16(0x14c4);
        let words = ram.u16(0x20f4) > 255;
        let width = ram.u16(0x2102);
        let blocks = ram.u16(0x20fc);
        let known = (1..=12).contains(&number)
            && width == if number < 9 { 320 } else { 63 }
            && ram.u16(0x2104) == ROWS
            && ram.u16(0x20f6) == 0xffff
            && ram.u16(0x20f8) == GRID
            && ram.u16(0x20fa) == 0xffff
            && blocks == GRID + width * ROWS * if words { 2 } else { 1 }
            && ram.u16(0x2120) == 0
            && ram.u16(0x2122) & 31 == 0;
        known.then(|| Stage { number, width, blocks, tiles: ram.u16(0x2122) >> 5, words })
    }

    /// The first 8-pixel column the sides leave black. The last column of blocks in a guardian's room is a wall the camera
    /// stops short of (671 + 320).
    pub fn end(&self) -> i32 {
        (if self.number < 9 { self.width } else { self.width - 1 }) * 2
    }

    /// The entry of an 8-pixel cell of the foreground. The plane is as tall as the grid, so a shake shows its last row
    /// above the first.
    pub fn foreground(&self, ram: &[u8], x: i32, y: i32) -> i32 {
        if !(0..self.width * 2).contains(&x) {
            return 0;
        }
        let y = y & (ROWS * 2 - 1);
        let at = (y >> 1) * self.width + (x >> 1);
        let block = if self.words { ram.u16(GRID + at * 2) } else { ram.u8(GRID + at) };
        (ram.u16((self.blocks + block * 8 + (y & 1) * 4 + (x & 1) * 2) & 0xffff) + self.tiles) & 0xffff
    }
}

/// A stage under way, in play or held, not the demo, which plays on the same maps (the pad reader at $AEEAA takes
/// recorded input).
pub fn playing(ram: &[u8]) -> Option<Stage> {
    Stage::read(ram).filter(|_| ram.u8(0x1100) == 0xff && ram.u16(0x2596) == 0)
}

/// The camera's word can already be on its way to the next frame: the chip's horizontal scroll, at the nearest copy of the
/// 512-pixel plane to it.
pub fn camera(ram: &[u8], vram: &[u8]) -> i32 {
    let x = ram.u16(0x11d0);
    x + (((-vram.u16(0x1400) - x + 256) & 511) - 256)
}

/// The entire looping background fits in video memory. Each band of eight lines uses its own horizontal scroll.
pub fn backdrop(vram: &[u8], x: i32, y: i32) -> i32 {
    if (0..FIELD / 8).contains(&y) { vram.u16(128 * y + 2 * (x & 63)) } else { 0 }
}
