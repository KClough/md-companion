// SPDX-License-Identifier: GPL-3.0-only
//! A level as the game keeps it: two maps of 16 x 16 blocks in work memory, a byte a block and a bit a block for the second
//! half of the numbers, unpacked from the cartridge when a level begins. A level can have several rooms, which lie on the
//! same map: each has its own part of it, its own start and its own list of things.

use mdengine::vdp::Vdp;
use shared::Bytes;

/// The level, from 0, and the room or the place a level goes on from.
pub const LEVEL: i32 = 0xdd72;
pub const ROOM: i32 = 0xdd73;
/// The levels a game has. The next number holds the picture of the story's first scene.
pub const LEVELS: i32 = 11;
/// The top left cell of each of the 512 blocks, with its colours and turns; the next cells are +1, +16 and +17 ($7B2A).
const CELLS: i32 = 0xcf1e;
/// The room's part of the map, in pages of 256: where it ends across and down, and where it begins.
const END_X: i32 = 0x8f72;
const BEGIN_X: i32 = 0x8f73;
const END_Y: i32 = 0x8f70;
const BEGIN_Y: i32 = 0x8f71;
/// The map behind repeats after so many pages, across and down.
const REPEAT_X: i32 = 0x8f76;
const REPEAT_Y: i32 = 0x8f74;
/// How far down the map behind is moved in some rooms ($74E0).
const LOWER: i32 = 0x98b8;
/// The place of the picture in front and behind ($73FC).
pub const CAMERA_X: i32 = 0x8f34;
pub const CAMERA_Y: i32 = 0x8f38;
const BEHIND_X: i32 = 0x8f3c;
const BEHIND_Y: i32 = 0x8f40;
/// Not 0 where nothing is drawn behind.
pub const NOTHING_BEHIND: i32 = 0xdd60;
/// The player's feet.
pub const PLAYER_X: i32 = 0x8ca6;
pub const PLAYER_Y: i32 = 0x8da6;
/// Bit 1: the picture moves by itself, or stands, and never goes up or down ($7256).
const HELD: i32 = 0x8072;
/// For each entry of a room's list: not 0 when the game has taken it out, and for good when it is used up.
pub const TAKEN: i32 = 0x8082;
const LISTS_OF_LEVEL: i32 = 0x2198c;
const LISTS: i32 = 0x21a0a;

/// The levels made of rooms with doors between them: a room there is a place of its own.
const CAVES: [i32; 2] = [8, 9];
/// Fights that close off a part of the room they are in, with the player never leaving it: a room's left end, a level's
/// right end.
const FIGHT_IN_CAVE: (i32, i32) = (8, 13);
const FIGHT_IN_SHAFT: i32 = 7;

/// In front and behind: where the blocks and their high bits lie, and the words that hold the length of a row of each.
struct Layer {
    blocks: i32,
    bits: i32,
    stride: i32,
    bit_stride: i32,
}

const MAPS: [Layer; 2] = [
    Layer { blocks: 0, bits: 0xa0be, stride: 0x8f54, bit_stride: 0x8f56 },
    Layer { blocks: 0xb0be, bits: 0xcbbe, stride: 0x8f58, bit_stride: 0x8f5a },
];

/// The routines this reads the same way as, where the known copy has them.
pub fn same_code(rom: &[u8]) -> bool {
    [(0x7c5c, 0x45f8cf1e), (0x1b4ba, 0x4bf8d51e), (0x1a7ca, 0x70001038), (0x1a86, 0x5378dd7a)].iter().all(|&(at, code)| rom.u32(at) == code)
}

pub fn is_cave(ram: &[u8]) -> bool {
    CAVES.contains(&ram.u8(LEVEL))
}

/// Where the room lies on the map, in pixels.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Part {
    pub left: i32,
    pub right: i32,
    pub top: i32,
    pub bottom: i32,
}

/// The room's part of the map, or None when no level is in memory.
pub fn room(ram: &[u8]) -> Option<Part> {
    let across = ram.u16(MAPS[0].stride) * 16;
    let level = ram.u8(LEVEL);
    // The last fight of a level has its own narrow part of the map, and the level beside it is still there.
    let left = if !is_cave(ram) || (level, ram.u8(ROOM)) == FIGHT_IN_CAVE { 0 } else { ram.u8(BEGIN_X) * 256 };
    let right = if level == FIGHT_IN_SHAFT { across } else { (ram.u8(END_X) * 256).min(across) };
    let top = if ram.u8(HELD) & 2 != 0 { ram.u16(CAMERA_Y) & 0xff00 } else { ram.u8(BEGIN_Y) * 256 };
    let bottom = ram.u8(END_Y) * 256;
    let none = across == 0 || level > LEVELS || right - left < 256 || bottom - top < 256;
    (!none).then_some(Part { left, right, top, bottom })
}

/// What the chip is given for a cell of the map in front (0) or behind (1), 0 outside it.
pub fn level_cell(ram: &[u8], layer: usize, mut x: i32, mut y: i32) -> i32 {
    let map = &MAPS[layer];
    let stride = ram.u16(map.stride);
    if layer == 1 {
        let pages = match ram.u8(REPEAT_X) {
            0 => stride >> 4,
            pages => pages,
        };
        x = x.rem_euclid((pages * 32).max(1));
        y = y.rem_euclid(ram.u8(REPEAT_Y).max(1) * 32);
    }
    let (bx, by) = (x >> 1, y >> 1);
    if bx < 0 || by < 0 || bx >= stride {
        return 0;
    }
    let at = map.blocks + by * stride + bx;
    if at >= map.bits {
        return 0;
    }
    let high = ram.u8(map.bits + by * ram.u16(map.bit_stride) + (bx >> 3)) & (1 << (bx & 7)) != 0;
    let first = ram.u16(CELLS + (i32::from(high) * 256 + ram.u8(at)) * 2);
    let right = (x & 1) ^ i32::from(first & 0x800 != 0);
    let low = (y & 1) ^ i32::from(first & 0x1000 != 0);
    first + right + low * 16
}

/// The places of both maps at the top left of the picture, each with the height the chip has for it.
pub fn places(ram: &[u8]) -> [[i32; 3]; 2] {
    let (low, behind) = (ram.u16(CAMERA_Y), ram.u16(BEHIND_Y));
    [[ram.u16(CAMERA_X), low, low], [ram.u16(BEHIND_X), behind - ram.u16(LOWER), behind]]
}

/// The chip as a level sets it up: both planes 64 x 32, the status bar over the first five rows.
pub fn chip_ready(vdp: &Vdp) -> bool {
    let reg = &vdp.reg;
    reg[1] & 0x40 != 0 && reg[16] == 1 && reg[2] == 0x30 && reg[12] & 1 == 0 && reg[18] == 5
}

/// Something of a room's list.
#[derive(Clone, Copy)]
pub struct Thing {
    /// Its place in the list, which is also its mark in work memory.
    pub index: i32,
    /// Where the entry lies in the cartridge.
    pub entry: i32,
    pub x: i32,
    pub y: i32,
    pub kind: i32,
    /// Two numbers of its own.
    pub flags: i32,
    pub value: i32,
}

/// Everything a room holds, from the cartridge ($1A7CA). The first entry of every list is an empty one.
pub fn things(rom: &[u8], level: i32, place: i32) -> Vec<Thing> {
    let list = rom.u8(rom.u32(LISTS_OF_LEVEL + level * 4) as i32 + place);
    let first = rom.u32(LISTS + list * 4) as i32;
    (0..128)
        .map(|index| (index, first + index * 8))
        .take_while(|&(_, at)| rom.u16(at) != 0)
        .map(|(index, at)| Thing {
            index,
            entry: at,
            x: rom.u16(at + 2),
            y: rom.u16(at),
            kind: rom.u8(at + 4),
            flags: rom.u8(at + 5),
            value: rom.u8(at + 6),
        })
        .filter(|thing| thing.x < 0x8000)
        .collect()
}
