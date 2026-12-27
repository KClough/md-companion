// SPDX-License-Identifier: GPL-3.0-only
//! A stage's two layers, as the game's own column and row writers read them ($C0E4 to $CF9A): one word for every 16 by
//! 16 pixels, unpacked into work RAM whole when the stage begins, and four tile entries a block in the cartridge.

use shared::Bytes;
use widescreen::Machine;

/// Where a layer's map, its bytes a row, its rows and its camera are kept.
struct At {
    map: i32,
    row: i32,
    rows: i32,
    x: i32,
    y: i32,
}

const LAYERS: [At; 2] = [
    At { map: 0x1a4c, row: 0x0470, rows: 0x0472, x: 0x01a8, y: 0x01aa },
    At { map: 0x6560, row: 0x0474, rows: 0x0476, x: 0x0468, y: 0x046a },
];
const BLOCKS: i32 = 0x0554;
/// Cells the chip's planes are wide.
const PLANE: i32 = 64;

#[derive(Default)]
pub struct Map {
    /// In cells of 8 pixels.
    pub width: i32,
    pub height: i32,
    /// The camera as the game holds it: the world pixel under the status bar's left end.
    pub x: i32,
    pub y: i32,
    blocks: i32,
}

impl Map {
    pub fn read(&mut self, m: &Machine, plane: usize) -> bool {
        let at = &LAYERS[plane];
        let row = m.ram.u16(at.row);
        (self.width, self.height) = (row, m.ram.u16(at.rows) * 2);
        (self.x, self.y) = (m.ram.u16(at.x), m.ram.u16(at.y));
        self.blocks = m.ram.address(BLOCKS);
        let end = at.map + (row * self.height) / 2;
        row >= 40
            && row & 1 == 0
            && self.height >= 24
            && end <= 0xb070
            && self.blocks > 0
            && self.blocks as usize + 0x1000 <= m.rom.len()
    }

    /// The entry of an 8-pixel cell; none past the ends.
    pub fn entry(&self, m: &Machine, plane: usize, x: i32, y: i32) -> Option<i32> {
        if x < 0 || y < 0 || x >= self.width || y >= self.height {
            return None;
        }
        let block = m.ram.u16(LAYERS[plane].map + (y >> 1) * self.width + (x >> 1) * 2);
        let at = self.blocks + ((block & 0x7fc) << 1) + (((y & 1) ^ ((block >> 1) & 1)) << 2) + (((x & 1) ^ (block & 1)) << 1);
        Some(m.rom.u16(at) ^ 0x400 ^ ((block & 3) << 11))
    }

    /// A far layer exactly as wide as the chip's plane goes round, as the plane does.
    pub fn round(&self) -> bool {
        self.width == PLANE
    }
}
