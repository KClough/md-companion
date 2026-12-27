// SPDX-License-Identifier: GPL-3.0-only
//! A stage's ground as the game keeps it: a plan of one byte for every 32 x 32 pixel block, and a dictionary of blocks,
//! sixteen tile entries each. The routine that draws the columns ahead of the camera ($2D82 in the European cartridge)
//! reads the same words, in every release, so what it will draw next is known before it does.

use shared::Bytes;

const MODE: i32 = 0xb1d0;
/// Masks for a pixel position across and down, both with the low five bits left out.
pub const MASK_X: i32 = 0xb1e4;
pub const MASK_Y: i32 = 0xb1e6;
/// Bytes in one row of the plan.
const STRIDE: i32 = 0xb1ec;
/// Pointers into the cartridge, or into work RAM for a plan the game changes.
const BLOCKS: i32 = 0xb1f6;
pub const PLAN: i32 = 0xb1fa;

#[derive(Clone, Copy, Default)]
pub struct Ground {
    /// The plan's size in cells.
    pub width: i32,
    pub height: i32,
    stride: i32,
    blocks: u32,
    plan: u32,
}

impl Ground {
    /// None when the game draws this scene without a plan.
    pub fn read(ram: &[u8]) -> Option<Ground> {
        let ground = Ground {
            width: (ram.u16(MASK_X) + 32) >> 3,
            height: (ram.u16(MASK_Y) + 32) >> 3,
            stride: ram.u16(STRIDE),
            blocks: ram.u32(BLOCKS),
            plan: ram.u32(PLAN),
        };
        let there = (2..=8).contains(&ram.u16(MODE)) && ground.blocks > 0 && ground.plan > 0;
        (there && ground.width * ground.height <= 0x10000).then_some(ground)
    }

    /// The chip's entry for an 8-pixel cell; it goes round past the plan's ends, as the game's own reader does.
    pub fn entry(&self, rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
        let byte = |at: u32| match at {
            0xffff_0000.. => ram.u8((at & 0xffff) as i32),
            _ => rom.get(at as usize).copied().map_or(0, i32::from),
        };
        let x = x & (self.width - 1);
        let y = y & (self.height - 1);
        let block = byte(self.plan.wrapping_add(((y >> 2) * self.stride + (x >> 2)) as u32));
        let at = self.blocks.wrapping_add((block * 32 + ((y & 3) * 4 + (x & 3)) * 2) as u32);
        byte(at) << 8 | byte(at.wrapping_add(1))
    }
}
