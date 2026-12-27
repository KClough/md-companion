// SPDX-License-Identifier: GPL-3.0-only
//! A level as the game keeps it: a map of 16 x 16 blocks at the foot of work RAM, unpacked from the cartridge when the level
//! begins and changed as things move, break and come back.

use shared::Bytes;

/// The map's width and height in blocks, a word a block.
const STRIDE: i32 = 0xb496;
const ROWS: i32 = 0xb498;
/// Where the level's blocks lie in the cartridge, and the place of each of the 512 among them ($DFC).
const BLOCKS: i32 = 0xb4e4;
const BLOCK_AT: i32 = 0x7348;
/// The number a block's tile has in video memory; only the tiles the level uses are sent there.
const TILE_AT: i32 = 0xd000;
/// The level under way; 0 is the outside of the factory.
pub const LEVEL: i32 = 0xb4d2;
/// Not 0 while a level is up: the interrupt then sets the scroll from the camera ($78E).
const UP: i32 = 0xb4ca;
/// Not 0 in the levels that stand on their head: the picture is turned over, the map is not ($B34).
const OVER: i32 = 0xb4b6;
/// Where the player stands, with their width and height.
pub const PLAYER_X: i32 = 0xb3da;
pub const PLAYER_Y: i32 = 0xb3dc;
pub const PLAYER_W: i32 = 0xb45c;
pub const PLAYER_H: i32 = 0xb45e;
/// Loose pieces of the level and things to pick up, 40 bytes each: what at 0 (0: none), place at 2 and 6.
pub const LOOSE: i32 = 0x9734;
pub const LOOSE_SIZE: i32 = 40;
pub const LOOSE_COUNT: i32 = 32;
/// Bit of a word of the map: it stands on its head.
const TURNED: i32 = 0x200;
/// Bits of a block's own word that go on to the chip: in front, turned over, turned round.
const KEEP: i32 = 0x9800;

/// The routines this reads the same way as, where the known copy has them: a block to its four cells, the lists of things.
pub fn same_code(rom: &[u8]) -> bool {
    [(0xdfc, 0x1238b4b6), (0x6398, 0x30388fb0), (0x6214, 0x0c780012), (0x927c, 0x4df89734)].iter().all(|&(at, code)| rom.u32(at) == code)
}

pub fn turned_over(ram: &[u8]) -> bool {
    ram.u8(OVER) != 0
}

/// Blocks across and down, or none when no level is in memory.
pub fn level_size(ram: &[u8]) -> Option<[i32; 2]> {
    let (across, down) = (ram.u16(STRIDE), ram.u16(ROWS));
    (ram.u8(UP) != 0 && across >= 20 && down >= 14 && across * down <= 0x4000).then_some([across, down])
}

/// The word of the map for a block, 0 outside it.
pub fn block_word(ram: &[u8], x: i32, y: i32) -> i32 {
    let across = ram.u16(STRIDE);
    if x < 0 || y < 0 || x >= across || y >= ram.u16(ROWS) { 0 } else { ram.u16((y * across + x) * 2) }
}

/// What the chip is given for a quarter of a block: `right` and `low` say which.
pub fn block_cell(rom: &[u8], ram: &[u8], word: i32, right: i32, low: i32) -> i32 {
    let turned = word & TURNED != 0;
    let at = ram.u32(BLOCKS) as i32 + rom.u16(BLOCK_AT + (word & 0x1ff) * 2) + right * 0x30 + if turned { 1 - low } else { low } * 2;
    let own = rom.u16(at);
    let entry = (own & KEEP) | (ram.u16(TILE_AT + (own & 0x7ff) * 2) & 0x7ff);
    if turned { entry ^ 0x1000 } else { entry }
}

/// The chip's entry for an 8 x 8 cell of the level, as it is shown: counted from the top of the picture, also on its head.
pub fn level_cell(rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
    if !turned_over(ram) {
        return block_cell(rom, ram, block_word(ram, x >> 1, y >> 1), x & 1, y & 1);
    }
    let from = ram.u16(ROWS) * 2 - 1 - y;
    block_cell(rom, ram, block_word(ram, x >> 1, from >> 1), x & 1, from & 1) ^ 0x1000
}
