// SPDX-License-Identifier: GPL-3.0-only
//! A stage as the game keeps it in work RAM: for each plane a plan of 16 x 16 pixel blocks, one byte a block, and in the
//! cartridge a dictionary of blocks, four of the chip's entries each. The routines that draw ahead of the camera ($7980
//! and $7AC0) read the same bytes.

use shared::Bytes;

const PLANS: [i32; 2] = [0x8000, 0x4000];
/// The scroll of each plane across. It counts down from the plan's right end as the camera goes right.
pub const SCROLLS: [i32; 2] = [0xc234, 0xc254];
pub const CAMERA_Y: i32 = 0xc244;
const LAYERS: [i32; 2] = [0xc160, 0xc164];
const BLOCKS: i32 = 0xc168;
const FROM: i32 = 0xc210;
const WIDE: i32 = 0xc212;
const TO: i32 = 0xc214;
/// Not 0 where the plan is higher than it is long and the camera goes from room to room.
const ROOMS: i32 = 0xc220;
const STAGE: i32 = 0xfe0a;
/// What the game is doing.
const DOING: i32 = 0xc141;

/// The code this was read from: the list builder's test of the place across, its end, and the list's way to the chip; the
/// plans, the camera and the drawer of columns; the other player's hand and its list.
const CODE: [(i32, u32); 8] = [
    (0x3940, 0x0c440180),
    (0x3976, 0x3078c156),
    (0x3706, 0x4bf900c0),
    (0x7544, 0x45f8c200),
    (0x79be, 0x47f900ff),
    (0xb502, 0x522e007d),
    (0xbe28, 0x00010201),
    (0xbe2c, 0x02000001),
];

pub fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x40000 && CODE.iter().all(|&(at, code)| rom.u32(at) == code)
}

pub fn doing(ram: &[u8]) -> i32 {
    (ram.u8(DOING) >> 2) & 31
}

#[derive(Clone, Copy, Default)]
pub struct Stage {
    /// Counted from 0.
    pub number: i32,
    /// The plan's size in cells of 8 pixels; 0 wide while there is none.
    pub width: i32,
    pub height: i32,
    /// What the scroll across stands at when the camera is at the stage's left end, and at its right end.
    pub from: i32,
    pub to: i32,
    /// The camera goes from room to room instead of along the stage.
    pub rooms: bool,
    row: i32,
    skip: i32,
    blocks: i32,
}

impl Stage {
    pub fn read(rom: &[u8], ram: &[u8]) -> Stage {
        let rooms = ram.u16(ROOMS) != 0;
        let wide = ram.u16(WIDE);
        let row = if rooms { 160 } else { 256 };
        // The stage ends where the plan's rows end; a shorter one begins further in.
        let skip = row - (wide >> 4);
        let blocks = ram.u32(BLOCKS);
        let end = rom.len() as u32;
        let known = LAYERS.iter().all(|&at| ram.u32(at) <= end) && blocks <= end - 2048;
        Stage {
            number: ram.u16(STAGE),
            width: if known && wide >= 320 && skip >= 0 { wide >> 3 } else { 0 },
            height: if rooms { 98 * 2 } else { 28 * 2 },
            from: ram.u16(FROM),
            to: ram.u16(TO),
            rooms,
            row,
            skip,
            blocks: blocks as i32,
        }
    }

    /// The chip's entry for a cell, counted from the stage's top left corner.
    pub fn entry(&self, rom: &[u8], ram: &[u8], plane: usize, x: i32, y: i32) -> i32 {
        if x < 0 || y < 0 || x >= self.width || y >= self.height {
            return 0;
        }
        let block = ram.u8(PLANS[plane] + (y >> 1) * self.row + self.skip + (x >> 1));
        rom.u16(self.blocks + block * 8 + (y & 1) * 4 + (x & 1) * 2)
    }
}
