// SPDX-License-Identifier: GPL-3.0-only
//! One round, as the game holds it in work RAM: the whole maze unpacked, a list of things that is made when the round
//! begins, and the clock. Addresses are those of the Japanese release.

use mdengine::vdp::Vdp;
use shared::Bytes;

/// The maze: 64 x 64 blocks of 16 pixels, one byte each ($6DCC reads a row of it); a block's four entries, ready for the
/// chip.
const BLOCKS: i32 = 0x0000;
const ENTRIES: i32 = 0x82b0;
/// Where the maze was unpacked, a long word; 0 until the first round.
const UNPACKED: i32 = 0x809e;
/// The round whose maze that is, times four ($6B36).
const LOADED: i32 = 0x809c;
/// How far the picture can go down and to the right ($6C26): the maze's size less the console's picture.
const LAST_Y: i32 = 0x80a6;
const LAST_X: i32 = 0x80a8;
/// The camera for the next picture.
pub const CAMERA_Y: i32 = 0xf81e;
pub const CAMERA_X: i32 = 0xf822;
/// The maze is on plane B, 128 x 32 cells, and its sideways scroll is in video memory.
const PLANE: i32 = 0xe000;
const SCROLL: i32 = 0xb802;
/// Cells of the console's picture that may differ from the maze.
const ODD: usize = 24;

pub const WIDTH: i32 = 256;
pub const HEIGHT: i32 = 224;
/// The game's rounds: 1-1 to 4-1 and the final one.
pub const ROUNDS: i32 = 14;

/// The cartridge reads its mazes and lists as this module expects.
pub fn known_cartridge(rom: &[u8]) -> bool {
    rom.len() >= 0x80000
        && rom.u32(0x6dd4) == 0x2278_809e
        && rom.u32(0x5568) == 0x4a78_8006
        && rom.u32(0xa9e4) == 0x0478_000a
        && rom.u32(0xb9ec) == 0x4a28_001e
}

/// The round whose maze is in work RAM.
pub fn loaded_round(ram: &[u8]) -> Option<i32> {
    let round = ram.u16(LOADED) >> 2;
    (ram.u32(UNPACKED) == 0xff_0000 && round < ROUNDS).then_some(round)
}

/// The maze in pixels.
pub fn maze_size(ram: &[u8]) -> [i32; 2] {
    [(ram.u16(LAST_X) + WIDTH).min(1024), (ram.u16(LAST_Y) + HEIGHT).min(1024)]
}

/// The chip's entry for the 8-pixel cell of the maze.
pub fn maze_entry(ram: &[u8], x: i32, y: i32) -> i32 {
    if !(0..128).contains(&x) || !(0..128).contains(&y) {
        return 0;
    }
    let block = ram.u8(BLOCKS + (y >> 1) * 64 + (x >> 1));
    ram.u16(ENTRIES + block * 8 + (y & 1) * 4 + (x & 1) * 2)
}

/// The place in the maze the chip shows. Its scroll counts to 1024, the size of the largest maze, and so tells it whole.
pub fn shown_at(vdp: &Vdp) -> [i32; 2] {
    [-vdp.vram[..].u16(SCROLL) & 1023, i32::from(vdp.vsram[1]) & 1023]
}

/// The place the next picture is made for.
pub fn camera_at(ram: &[u8]) -> [i32; 2] {
    [ram.u16(CAMERA_X) & 1023, ram.u16(CAMERA_Y) & 1023]
}

/// The plane holds the maze round a picture at this place, and not a title or the board between two rounds.
pub fn holds_maze(vdp: &Vdp, ram: &[u8], [x, y]: [i32; 2]) -> bool {
    let reg = &vdp.reg;
    let set = reg[12] & 0x81 == 0 && reg[2] == 0x30 && reg[4] == 7 && reg[11] == 0 && reg[13] == 0x2e && reg[16] == 3;
    if !set || loaded_round(ram).is_none() {
        return false;
    }
    let vram = &vdp.vram[..];
    let cells = ((y + 7) >> 3..(y + HEIGHT) >> 3).flat_map(|cy| ((x + 7) >> 3..(x + WIDTH) >> 3).map(move |cx| (cx, cy)));
    let differs = |&(cx, cy): &(i32, i32)| vram.u16(PLANE + ((cy & 31) * 128 + (cx & 127)) * 2) != maze_entry(ram, cx, cy);
    cells.filter(differs).nth(ODD).is_none()
}
