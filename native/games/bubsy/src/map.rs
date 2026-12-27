// SPDX-License-Identifier: GPL-3.0-only
//! A chapter's ground as the game keeps it: a plan in work RAM, one word for every 32 x 32 pixel block, a table of blocks in
//! the cartridge, sixteen words each, and a table that gives the chip's entry for each of those. The routine that draws the
//! columns ahead of the camera reads the same three, so what it will draw next is known before it does.

use mdengine::vdp::Vdp;
use shared::Bytes;

/// Blocks in a row of the plan, and rows.
const ACROSS: i32 = 0x2a2e;
const DOWN: i32 = 0x2a30;
const PLAN: i32 = 0x2a32;
/// The plan's memory ends where the player's records begin.
const PLAN_END: i32 = 0xd37a;
const BLOCKS: i32 = 0x6276a;
/// Four bytes each: what the ground does, then the chip's entry.
const ENTRIES: i32 = 0x51e02;

pub const CAMERA_X: i32 = 0x6e;
pub const CAMERA_Y: i32 = 0x70;
/// The lowest and highest place of the camera, across and down.
pub const LEAST_X: i32 = 0x76;
pub const LEAST_Y: i32 = 0x78;
pub const MOST_X: i32 = 0x7a;
pub const MOST_Y: i32 = 0x7c;
pub const CHAPTER: i32 = 0x248;

/// Cells of the picture that may differ from the plan.
const DIFFERENT: usize = 60;

/// Code of the checked cartridge: the column routine, the things' loop, the routine that draws one, the list of what waits.
const CODE: [(i32, &[i32]); 7] = [
    (0x4062, &[0x41f9, 0x00ff, 0x2a32]),
    (0x40a0, &[0x41f9, 0x0006, 0x276a, 0x43f9, 0x0005, 0x1e02]),
    (0x140742, &[0x2f0d, 0x4bf9, 0x00ff, 0x1f84]),
    (0x140768, &[0x2279, 0x00ff, 0x00d4]),
    (0xf3464, &[0x1039, 0x00ff, 0x00ce]),
    (0x1b25c, &[0x2079, 0x00ff, 0x008a]),
    (0x3df6, &[0x1039, 0x00ff, 0x00cf]),
];

/// False for a copy whose code lies elsewhere or was changed there.
pub fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x200000 && CODE.iter().all(|&(at, words)| (0..).zip(words).all(|(i, &w)| rom.u16(at + i * 2) == w))
}

/// The plan's size.
#[derive(Clone, Copy, Default)]
pub struct Ground {
    blocks: i32,
    rows: i32,
}

impl Ground {
    /// None when there is no plan.
    pub fn read(ram: &[u8]) -> Option<Ground> {
        let (blocks, rows) = (ram.u16(ACROSS), ram.u16(DOWN));
        let fits = blocks > 0 && rows > 0 && i64::from(PLAN) + i64::from(blocks) * i64::from(rows) * 2 <= i64::from(PLAN_END);
        fits.then_some(Ground { blocks, rows })
    }

    /// In pixels.
    pub fn size(&self) -> [i32; 2] {
        [self.blocks * 32, self.rows * 32]
    }

    /// The chip's entry for a cell of 8 pixels.
    pub fn entry(&self, ram: &[u8], rom: &[u8], x: i32, y: i32) -> i32 {
        if x < 0 || y < 0 || x >= self.blocks * 4 || y >= self.rows * 4 {
            return 0;
        }
        let block = ram.u16(PLAN + ((y >> 2) * self.blocks + (x >> 2)) * 2);
        let cell = rom.u16(BLOCKS + block * 32 + ((y & 3) * 4 + (x & 3)) * 2);
        rom.u16(ENTRIES + cell * 4 + 2)
    }

    /// Plane A shows the ground of the plan with the camera here.
    pub fn on_screen(&self, vdp: &Vdp, ram: &[u8], rom: &[u8], [camera_x, camera_y]: [i32; 2]) -> bool {
        let reg = &vdp.reg;
        // 256 dots across, a plane of 64 x 32 cells, and each plane scrolls as a whole.
        if reg[12] & 0x81 != 0 || reg[16] != 1 || reg[11] & 7 != 0 {
            return false;
        }
        let plane = (i32::from(reg[2]) & 0x38) << 10;
        let (x0, y0) = ((camera_x + 7) >> 3, (camera_y + 7) >> 3);
        let cells = (y0..y0 + 27).flat_map(|y| (x0..x0 + 31).map(move |x| (x, y)));
        let vram = &vdp.vram[..];
        cells.filter(|&(x, y)| self.entry(ram, rom, x, y) != vram.u16(plane + (y & 31) * 128 + (x & 63) * 2)).count() <= DIFFERENT
    }
}
