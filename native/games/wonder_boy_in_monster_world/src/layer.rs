// SPDX-License-Identifier: GPL-3.0-only
//! A layer of the room as the game keeps it: chunks of 16 by 12 blocks, a block four cells. Plane A's record is at
//! $FF9754 and the far layer's (plane B) at $FF97D4, in the Japanese build $2E higher. A record has the camera at +4 and
//! +6 (its pixel space begins at $1000), four block-table longs at +$10, a chunk-map pointer at +$22, the largest block
//! column at +$44 and the largest block row times 64 at +$46. Sources: the decompilations matthewkris/wbmw-decomp
//! (port/map.c, port/world.h) and RAMPKORV/wonderboy-in-monster-world-disassembly (docs/formats.md), addresses only.

use crate::builds::Build;
use shared::Bytes;

/// The unpacked chunk words.
const CHUNKS: i32 = 0x5000;
pub const CAMERA_ORIGIN: i32 = 0x1000;

#[derive(Clone, Copy, PartialEq)]
pub enum Which {
    Room,
    Far,
}

/// Where the layer's record lies.
pub fn record(build: &Build, which: Which) -> i32 {
    build.moved + if which == Which::Room { 0x9754 } else { 0x97d4 }
}

/// The room's largest block column and row.
pub fn size(ram: &[u8], record: i32) -> [i32; 2] {
    [ram.u16(record + 0x44), ram.u16(record + 0x46) >> 6]
}

/// Whether a cell lies outside the room.
pub fn outside(build: &Build, ram: &[u8], x: i32, y: i32) -> bool {
    let [columns, rows] = size(ram, record(build, Which::Room));
    x < 0 || y < 0 || x >> 1 > columns || y >> 1 > rows
}

/// The layer's kind (byte +1 of the record): 3, 4, 5 and 7 repeat sideways (the table at $94CC).
pub fn repeats(ram: &[u8], record: i32) -> bool {
    matches!(ram.u8(record + 1) & 7, 3 | 4 | 5 | 7)
}

/// The block word at a block of a layer, with what the game has changed in it, such as a door that opened. 0 is empty.
pub fn block(build: &Build, rom: &[u8], ram: &[u8], which: Which, mut column: i32, mut row: i32) -> i32 {
    let record = record(build, which);
    let [last_column, last_row] = size(ram, record);
    let kind = ram.u8(record + 1) & 7;
    if which == Which::Far {
        // At Purapril's west gate the camera starts 16 pixels into a wall one screen wide, and the chip shows its columns
        // 30 and 31 again at 32 and 33.
        let area = 0x9668 + build.moved;
        if last_column == 15 && column == 16 && kind == 1 && ram.u8(area) == 5 && ram.u8(area + 1) == 1 {
            column = 15;
        }
        if repeats(ram, record) {
            // Alsedo Cave's kind 5 repeats down at the chip's 32 rows of cells. The record says 16, one past the last row.
            if kind == 5 && last_row == 16 {
                row &= 15;
            }
            // Kind 3 is one screen repeated, the others repeat whole chunks. A repeating layer's largest column can be
            // one past two chunks, so it is rounded down to whole chunks.
            let period = if kind == 3 { 16 } else { ((last_column + 1) >> 4 << 4).max(16) };
            column = column.rem_euclid(period);
        }
    }
    if column < 0 || row < 0 || column > last_column || row > last_row {
        return 0;
    }
    let band = if ram.u8(record) & 2 != 0 { 0 } else { row / 12 };
    let map = ram.s16(record + 0x22);
    let at = map + (column >> 4) + band * 8;
    let chunk = if map < 0 { ram.u8(at & 0xffff) } else { rom.get(at as usize).map_or(0x80, |&b| i32::from(b)) };
    if chunk & 0x80 != 0 {
        return 0;
    }
    let base = rom.s16(build.chunk_offsets + (chunk & 0x7f) * 2);
    ram.u16((CHUNKS + base + (row % 12) * 32 + (column & 15) * 2) & 0xffff)
}

/// A cell's name-table entry: 0 for an empty one and outside the room.
pub fn entry(build: &Build, rom: &[u8], ram: &[u8], which: Which, x: i32, y: i32) -> i32 {
    let block = block(build, rom, ram, which, x >> 1, y >> 1);
    if block == 0 {
        return 0;
    }
    let table = ram.u32(record(build, which) + 0x10 + (block >> 8 & 3) * 4) as i32 & 0xff_ffff;
    let at = table + (block & 0xff) * 8 + ((y & 1) << 1 | x & 1) * 2;
    if at >= 0xff_0000 {
        ram.u16(at & 0xffff)
    } else {
        rom.u16(at)
    }
}
