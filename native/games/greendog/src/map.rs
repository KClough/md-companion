// SPDX-License-Identifier: GPL-3.0-only
//! The layers of a stage as the game keeps them in work RAM ($8CEC draws from the same records). A stage is made of
//! regions: a rectangle of the stage's world, the plane it is drawn on, the map it shows and how that map scrolls. Other
//! regions draw nothing and only set the scroll of a band of lines.

use shared::Bytes;

/// The regions of the scene, 64 bytes each, and how many there are.
const REGION_COUNT: i32 = 0x0040;
pub const REGIONS: i32 = 0x0042;
const REGION: i32 = 64;
const MOST: i32 = 32;
/// By map number: the map's header, and the record of its tiles in video memory.
const MAPS: i32 = 0x0ca4;
/// Bits of a region's flags: drawn as the camera goes sideways or up and down; its rows drawn whole, 64 cells that go
/// round.
const DRAWN: i32 = 6;
const WHOLE_ROWS: i32 = 0x20;
/// What the planes hold where no region is drawn.
pub const NOTHING: i32 = 0x7ff;

#[derive(Clone, Copy)]
pub struct Region {
    plane: usize,
    /// The place on the console's picture, in pixels.
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    /// Its first column of the plane.
    column: i32,
    /// The map's pixel at the picture's top-left corner.
    x: i32,
    y: i32,
    whole_rows: bool,
    /// Blocks after which the map goes round, less one.
    round_x: i32,
    round_y: i32,
    /// The map's header, in the cartridge or in work RAM, and its first tile.
    map: i32,
    tiles: i32,
}

/// The cartridge or, from $FF0000 on, work RAM.
struct Memory<'a>(&'a [u8], &'a [u8]);

impl Memory<'_> {
    fn word(&self, at: i32) -> i32 {
        if at & 0xff_ffff >= 0xff_0000 {
            self.1.u16(at & 0xffff)
        } else {
            self.0.u16(at)
        }
    }

    fn long(&self, at: i32) -> i32 {
        (self.word(at) << 16 | self.word(at + 2)) & 0xff_ffff
    }
}

/// The camera's pixel of the world at the picture's left edge.
pub fn camera_x(ram: &[u8]) -> i32 {
    ram.s16(REGIONS) - ram.s16(REGIONS + 0x1a)
}

/// Reads the regions that draw, in the game's order: a later one is drawn over an earlier one.
pub fn read(ram: &[u8], out: &mut Vec<Region>) {
    out.clear();
    let count = ram.u16(REGION_COUNT);
    if !(1..=MOST).contains(&count) {
        return;
    }
    let memory = Memory(&[], ram);
    for at in (0..count).map(|i| REGIONS + i * REGION) {
        let flags = ram.u8(at + 0x32);
        if flags & DRAWN == 0 {
            continue;
        }
        let entry = 0xff_0000 + MAPS + ram.u16(at + 0x2e) * 8;
        let (map, place) = (memory.long(entry), memory.long(entry + 4));
        if map == 0 || place == 0 {
            continue;
        }
        let (left, top) = (ram.s16(at + 0x1a), ram.s16(at + 0x1c));
        out.push(Region {
            plane: usize::from(ram.u16(at + 0x30) != 0),
            left,
            top,
            right: left + ram.u16(at + 4),
            bottom: top + ram.u16(at + 6),
            column: ram.u16(at) >> 3,
            x: ram.s16(at + 0x10) - left,
            y: ram.s16(at + 0x16) - top,
            whole_rows: flags & WHOLE_ROWS != 0,
            round_x: ram.u16(at + 0x34),
            round_y: ram.u16(at + 0x36),
            map,
            tiles: place,
        });
    }
}

impl Region {
    /// The chip's entry for the cell of the plane in column `column` that shows the picture's pixel `px`, `py`, as the
    /// game's drawer makes it.
    fn entry(&self, rom: &[u8], ram: &[u8], column: i32, px: i32, py: i32) -> i32 {
        let memory = Memory(rom, ram);
        // The first pixel before a map shows what its first column does.
        let x = if self.whole_rows { (column - self.column) & 63 } else { ((px + self.x) >> 3).max(0) };
        let y = (py + self.y) >> 3;
        let (bx, by) = ((x >> 2) & self.round_x, (y >> 2) & self.round_y);
        let inside = by <= memory.word(self.map + 2) && bx <= memory.word(self.map);
        let block = if inside {
            memory.word(memory.long(self.map + 0xc + by * 4) + bx * 2)
        } else {
            memory.word(self.map + 4)
        };
        let cell = memory.long(self.map + 8) + block * 32 + (y & 3) * 8 + (x & 3) * 2;
        // The record of the tiles has their place in video memory.
        (memory.word(cell) + (memory.word(self.tiles + 2) >> 5)) & 0xffff
    }
}

/// The entry for the cell that shows the picture's pixel `px`, `py` of a plane, or one beside the console's picture.
pub fn cell(regions: &[Region], rom: &[u8], ram: &[u8], plane: usize, column: i32, px: i32, py: i32) -> i32 {
    let at = |x: i32| {
        let holds = |r: &&Region| r.plane == plane && py >= r.top && py < r.bottom && x >= r.left && x < r.right;
        regions.iter().rev().find(holds)
    };
    // A far layer's cells do not begin where its region does: the one across its edge belongs to it.
    let region = at(px + 4).or_else(|| at(px + 12)).or_else(|| at(px - 4));
    region.map_or(NOTHING, |r| r.entry(rom, ram, column, px + 4, py))
}
