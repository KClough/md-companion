// SPDX-License-Identifier: GPL-3.0-only
//! A stage's two layers. The game keeps a record of each in work RAM: where the camera is, and where in the cartridge the
//! layer's plan, pages and tile sets are. The plan is a grid of pages, a page is 10 x 14 blocks of 16 pixels, and a block
//! is four of the chip's entries. The routines that draw ahead of the camera ($11564 and $117A8) read the same, so what
//! comes next into the picture is known before it does.

use shared::Bytes;

/// The record of each plane's layer.
const LAYERS: [i32; 2] = [0x1f7a, 0x1f98];
const PAGE_COLUMNS: i32 = 20;
const PAGE_ROWS: i32 = 28;
/// Pixels of a page from top to bottom.
pub const PAGE: i32 = PAGE_ROWS * 8;

/// What the game is doing: $0A a round, and in it 3 a stage.
const DOING: i32 = 0xcd0;
const PART: i32 = 0xcd4;
/// The round and the stage in it, from 0. The fourth of the first four rounds is the bonus stage.
const ROUND: i32 = 0xcc8;
const STAGE: i32 = 0xcca;
const BONUS: i32 = 3;
const LAST_ROUND: i32 = 4;
/// By round and stage: the parts of the stage where the camera stands still, by the player's place.
const STANDS: i32 = 0x5ddc;
/// The same: where the layers begin, the camera's lowest place, and the lines that bring enemies.
const STARTS: i32 = 0x14008;
const LOWEST: i32 = 0x5d60;
const LINES: i32 = 0x7f0d6;

/// The code all addresses of this crate were read from.
const CODE: [(i32, u32); 12] = [
    (0xb018, 0x429a429a),
    (0xb658, 0x10280001),
    (0xb73c, 0x024301ff),
    (0xb780, 0x024301ff),
    (0xb7ba, 0x534133c0),
    (0xad76, 0x4a3900ff),
    (0x13a8a, 0x36bc9340),
    (0x113d6, 0x41f900ff),
    (0x12238, 0x08eb0001),
    (0xe9be, 0x42401028),
    (0x11498, 0x48e71040),
    (0x11608, 0x78404a2b),
];

pub fn same_code(rom: &[u8]) -> bool {
    rom.len() >= 0x80000 && CODE.iter().all(|&(at, code)| rom.u32(at) == code)
}

/// The stage under way, eight numbers to a round. None on the title, in the story and in the bonus stage.
pub fn stage(ram: &[u8]) -> Option<i32> {
    let (round, stage) = (ram.u16(ROUND), ram.u16(STAGE));
    let none = ram.u8(DOING) != 0x0a
        || ram.u8(PART) != 3
        || round > LAST_ROUND
        || stage > 5
        || (stage == BONUS && round < LAST_ROUND);
    (!none).then_some(round * 8 + stage)
}

/// The word for a stage in a table of words by round, each the address of a list of words by stage.
fn by_stage(rom: &[u8], table: i32, stage: i32) -> i32 {
    rom.u16(rom.u16(table + (stage >> 3) * 2) + (stage & 7) * 2)
}

/// A stage's ends, in pixels of its near layer.
pub fn ends(rom: &[u8], stage: i32) -> [i32; 2] {
    let stands = by_stage(rom, STANDS, stage);
    let parts = rom.u16(stands);
    // A page of filling comes before the start.
    let start = PAGE_COLUMNS * 8;
    // In the last fight the camera never moves.
    if parts == 0 {
        return [start, start + 320];
    }
    // The player stands 128 pixels into the picture while the camera follows. One stage counts 2 pixels too many.
    [start, (rom.u16(stands + 2 + parts * 8) - 128 + 320) & !15]
}

/// The cartridge's list of the enemies that come when the player reaches a line.
pub fn lines(rom: &[u8], stage: i32) -> i32 {
    rom.address(rom.address(LINES + (stage >> 3) * 4) + (stage & 7) * 4)
}

/// The rows of pages the camera shows, the first and the one after the last: from the highest line where an enemy comes to
/// the lowest place of the camera. The plans hold more: filling, and a second state of some buildings.
pub fn rows(rom: &[u8], stage: i32) -> [i32; 2] {
    let start = STARTS + rom.u16(STARTS + (stage >> 3) * 2);
    let start = start + rom.u16(start + (stage & 7) * 2);
    let y = (rom.u8(start + 2) * PAGE_ROWS + rom.u8(start + 3)) * 8;
    let down = y - rom.u16(start + 6);
    let lowest = rom.u16(start + 6).max(by_stage(rom, LOWEST, stage));
    let mut highest = y;
    let mut at = lines(rom, stage);
    while rom.u16(at) != 0xffff && (at as usize) < rom.len() {
        highest = highest.min((rom.u16(at + 4) >> 2 & 0x3ff) * 8 + down);
        at += 6;
    }
    [highest.div_euclid(PAGE).max(1), (lowest + down + PAGE - 1).div_euclid(PAGE) + 1]
}

#[derive(Clone, Copy, Default)]
pub struct Plan {
    /// The camera's place in the plan, in pixels.
    pub x: i32,
    pub y: i32,
    /// The plane's scroll at that place.
    pub scroll_x: i32,
    pub scroll_y: i32,
    /// The plan's size in cells of 8 pixels; 0 while there is none.
    pub width: i32,
    pub height: i32,
    plan: i32,
    pages: i32,
    sets: i32,
    stride: i32,
}

impl Plan {
    pub fn read(rom: &[u8], ram: &[u8], plane: usize) -> Plan {
        let at = LAYERS[plane];
        let (plan, pages, sets) = (ram.address(at + 0xe), ram.address(at + 0x12), ram.address(at + 0x1a));
        let stride = ram.u16(at + 0x18);
        let (scroll_x, scroll_y) = (ram.s16(at), ram.s16(at + 4));
        let end_of_rom = rom.len() as i32;
        let fits = plan > 0x200
            && plan < end_of_rom
            && (0..end_of_rom).contains(&pages)
            && (0..end_of_rom).contains(&sets)
            && (1..64).contains(&stride);
        // The pages' list follows the plan, or the tile sets do.
        let end = [pages, sets].into_iter().filter(|&a| a > plan).min();
        Plan {
            // The place is kept as a page and a column in it, 6 columns before the picture's; a column begun counts
            // whole.
            x: (ram.u8(at + 2) * PAGE_COLUMNS + ram.u8(at + 3) + 6) * 8 - (scroll_x & 7),
            y: (ram.u8(at + 6) * PAGE_ROWS + ram.u8(at + 7)) * 8 + (scroll_y & 7),
            scroll_x,
            scroll_y,
            width: if fits { stride * PAGE_COLUMNS } else { 0 },
            height: end.filter(|_| fits).map_or(0, |end| (end - plan) / stride * PAGE_ROWS),
            plan,
            pages,
            sets,
            stride,
        }
    }

    /// The chip's entry for a cell of the plan.
    pub fn entry(&self, rom: &[u8], x: i32, y: i32) -> i32 {
        if x < 0 || y < 0 || x >= self.width || y >= self.height {
            return 0;
        }
        let page = rom.u8(self.plan + y / PAGE_ROWS * self.stride + x / PAGE_COLUMNS);
        let place = rom.u32(self.pages + page * 4);
        let set = self.sets + (place >> 28) as i32 * 8;
        let block = rom.u8((place & 0x7ffff) as i32 + (y % PAGE_ROWS >> 1) * (PAGE_COLUMNS / 2) + (x % PAGE_COLUMNS >> 1));
        let entry = rom.u16(rom.address(set) + block * 8 + (y & 1) * 4 + (x & 1) * 2);
        (entry + rom.u16(set + 4)) & 0xffff | rom.u16(set + 6)
    }
}
