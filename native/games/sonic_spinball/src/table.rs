// SPDX-License-Identifier: GPL-3.0-only
//! The four tables, as the routines at $D8D0E (a row) and $D8E12 (a column) read them: for each layer a grid of blocks of 32
//! pixels and sixteen entries a block, all in the cartridge. Where these lists lie was first written down by the authors of
//! cheviman/spinball-decomp (BSD 3-Clause); every one was compared with the running game.

use shared::Bytes;

pub const TABLES: [&str; 4] = ["Toxic Caves", "Lava Powerhouse", "The Machine", "Showdown"];

/// What is played (the low word of $3CB4): 1 a table's opening, 2 the table.
pub const MODE: i32 = 0x3cb6;
pub const TABLE: i32 = 0x75b0;
/// The camera as the last vertical interrupt gave it to the chip.
pub const CAMERA: [i32; 2] = [0x0008, 0x000a];

/// Two places take turns: one is shown while the game works at the other ($D845C). Its number, the waiting ones as bits, and
/// the cameras of both.
const TURN: i32 = 0x9986;
const WAITING: i32 = 0x559e;
const HELD: i32 = 0x3f3a;
const CAMERAS: [i32; 2] = [0x5494, 0x5488];

/// Whether the interrupt that begins the next frame takes a waiting picture ($D4F2A).
pub fn comes(ram: &[u8]) -> bool {
    ram.u16(WAITING) & 6 != 0 && ram.u8(HELD) == 0
}

/// Where the camera is in the frame about to begin.
pub fn coming_camera(ram: &[u8]) -> [i32; 2] {
    if !comes(ram) {
        return CAMERA.map(|at| ram.u16(at));
    }
    CAMERAS.map(|at| ram.u16(at + (1 - (ram.u16(TURN) & 1)) * 2))
}

/// A pointer for each table: its tiles, then for both layers the grid and the blocks.
const TILES: i32 = 0xbfbe0;
const GRID: [i32; 2] = [0xbfc00, 0xbfc10];
const BLOCKS: [i32; 2] = [0xbfc20, 0xbfc30];
/// Blocks in a row, a word for each table.
const WIDTHS: i32 = 0xd8d04;
pub const SHOWDOWN: i32 = 3;

/// Every table's height in pixels.
pub const HEIGHT: i32 = 2048;
/// Rows of 8 pixels of Showdown's sky, which moves slower than the table until the camera is low.
const SKY_ROWS: i32 = 48 * 4;
const SKY_LOW: i32 = 0x5a0;
pub const SKY_BEHIND: i32 = 0x200;

/// The far layer's height for a camera height ($D4EFE).
pub fn far_y(table: i32, y: i32) -> i32 {
    match table {
        SHOWDOWN if y >= SKY_LOW => y - SKY_BEHIND,
        SHOWDOWN => y * 0x1d / 0x2d,
        _ => y,
    }
}

/// The cartridge holds the lists, and the two routines that read them, where they are expected here.
pub fn is_known(rom: &[u8]) -> bool {
    rom.len() >= 0x10_0000
        && rom.u32(0xd8d0e) == 0x48e7_3f38
        && rom.u32(0xd8d34) == 0x45fa_ffce
        && rom.u32(GRID[0]) == 0x4_9ea0
        && rom.u32(BLOCKS[0]) == 0x3_e800
}

#[derive(Clone, Copy, Default)]
pub struct Table {
    pub id: i32,
    /// In pixels.
    pub width: i32,
    grid: [i32; 2],
    blocks: [i32; 2],
    first: [i32; 2],
}

impl Table {
    /// None for a number that is no table's.
    pub fn open(rom: &[u8], id: i32) -> Option<Table> {
        let of = |list: i32| rom.address(list + id * 4);
        (0..TABLES.len() as i32).contains(&id).then(|| Table {
            id,
            width: rom.u16(WIDTHS + id * 2) * 32,
            grid: GRID.map(of),
            blocks: BLOCKS.map(of),
            // The far layer's tiles lie behind the table's own in video memory.
            first: [0, rom.u16(of(TILES))],
        })
    }

    /// Whether a cell lies on the table.
    pub fn holds(&self, x: i32, y: i32) -> bool {
        (0..self.width / 8).contains(&x) && (0..HEIGHT / 8).contains(&y)
    }

    /// The entry of a cell: layer 0 the table, 1 what lies behind it.
    pub fn entry(&self, rom: &[u8], layer: usize, x: i32, y: i32) -> i32 {
        let is_sky = layer == 1 && self.id == SHOWDOWN;
        // Above the sky's first row it goes on as its own reflection.
        let y = if is_sky && y < 0 { -1 - y } else { y };
        if !self.holds(x, y) || is_sky && y >= SKY_ROWS {
            return 0;
        }
        let block = rom.u16(self.grid[layer] + ((y >> 2) * (self.width >> 5) + (x >> 2)) * 2);
        let bx = if block & 0x800 != 0 { 3 - (x & 3) } else { x & 3 };
        let by = if block & 0x1000 != 0 { 3 - (y & 3) } else { y & 3 };
        let entry = rom.u16(self.blocks[layer] + (block & 0x7ff) * 32 + by * 8 + bx * 2);
        (entry + self.first[layer] ^ block & 0x1800) & 0xffff
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sky_moves_slower_until_the_camera_is_low() {
        assert_eq!([far_y(0, 700), far_y(3, 0x2d), far_y(3, 0x5a0)], [700, 0x1d, 0x3a0]);
    }
}
