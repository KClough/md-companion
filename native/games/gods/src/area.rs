// SPDX-License-Identifier: GPL-3.0-only
//! The level in play. Two layers share one block reader ($DC0, $100A, $F10): the front one's blocks lie in work RAM,
//! the distant one's in the cartridge.

use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::nearest;

/// The block tables of the four worlds.
const TABLES: [u32; 4] = [0x1595c, 0x169fc, 0x177bc, 0x1875c];
/// The layout of the front layer in work RAM.
pub const LAYOUT: i32 = 0x685e;
/// Columns of blocks of each layer.
const COLUMNS: [i32; 2] = [128, 64];
/// The planes show the level when no more than this many of the cells on the screen differ: some doors and animated
/// cells are stamped over it.
const MISMATCHES: usize = 24;

/// The world in play, 1 to 4, or 0.
pub fn level(ram: &[u8]) -> i32 {
    let Some(n) = TABLES.iter().position(|&t| t == ram.u32(0xea2c)) else { return 0 };
    let loaded = ram.u32(0xea48) == TABLES[n]
        && ram.u16(0xea24) == 128
        && ram.u16(0xea26) == 64
        && ram.u16(0xea40) == 64
        && ram.u16(0xea42) == 32
        && ram.u32(0xea44) == 0x478d8 + n as u32 * 4096;
    if loaded {
        n as i32 + 1
    } else {
        0
    }
}

/// The name table entry of cell `x`, `y` of layer `l`.
pub fn entry(rom: &[u8], ram: &[u8], l: usize, x: i32, y: i32) -> i32 {
    let width = COLUMNS[l];
    if x < 0 || y < 0 || x >= width * 4 || y >= width {
        return 0;
    }
    let index = (y >> 1) * width + (x >> 2);
    let block = if l == 0 { ram.u8(LAYOUT + index) } else { rom.u8(ram.u32(0xea44) as i32 + index) };
    let table = ram.u32(if l == 0 { 0xea2c } else { 0xea48 }) as i32;
    rom.u16(table + block * 16 + (y & 1) * 8 + (x & 3) * 2) | if l == 0 { 0 } else { 0x6000 }
}

/// A level with the video chip set up as in play.
pub fn in_play(ram: &[u8], vdp: &Vdp) -> bool {
    let r = &vdp.reg;
    level(ram) != 0 && r[2] == 0x30 && r[4] == 7 && r[11] == 0 && r[16] == 1 && r[18] == 0x98 && r[12] & 1 != 0
}

/// Where the console's picture stands in layer `l`: the chip's wrapped scroll nearest to the layer's camera.
pub fn corner(ram: &[u8], vdp: &Vdp, l: usize) -> [i32; 2] {
    let at = l as i32 * 4;
    let scroll = vdp.vram.u16(((vdp.reg[13] as i32 & 0x3f) << 10) + 2 * l as i32);
    [nearest(ram.u16(0xea38 + at), -scroll, 512), nearest(ram.u16(0xea3a + at), vdp.vsram[l] as i32, 256)]
}

/// Whether both planes show the level above the four rows of the window.
pub fn matches(rom: &[u8], ram: &[u8], vdp: &Vdp) -> bool {
    in_play(ram, vdp)
        && (0..2).all(|l| {
            let [left, top] = corner(ram, vdp, l);
            let plane = if l == 0 { 0xc000 } else { 0xe000 };
            let rows = (top + 7) >> 3..(top + 192) >> 3;
            let wrong = rows.flat_map(|j| ((left + 7) >> 3..(left + 320) >> 3).map(move |i| (i, j))).filter(|&(i, j)| {
                vdp.vram.u16(plane + (j & 31) * 128 + (i & 63) * 2) != entry(rom, ram, l, i, j)
            });
            wrong.take(MISMATCHES + 1).count() <= MISMATCHES
        })
}
