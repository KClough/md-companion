// SPDX-License-Identifier: GPL-3.0-only
//! The two layers of a day. Each has one record in work RAM, read by the game's own column and row streamers ($7C96 to
//! $7F4A): where its layout starts, its size in blocks of 32 pixels, the grid of block numbers, the sixteen tile entries
//! of every block, the first tile and which way it goes round. Layouts and blocks lie in work RAM or in the cartridge.

use shared::Bytes;

/// The lines of the console's picture above the status bar.
pub const FIELD: i32 = 184;
/// The entry the game's streamer writes outside a layout.
pub const BLANK: i32 = 0x7ff;
/// The records of plane A and plane B.
pub const LAYERS: [i32; 2] = [0xaf68, 0xb5a0];

#[derive(Clone, Copy, Default)]
pub struct Layer {
    /// The world pixel of the layout's first column and row.
    pub x: i32,
    pub y: i32,
    /// In blocks.
    pub width: i32,
    pub height: i32,
    /// The camera's place on the layout, in pixels.
    pub camera_x: i32,
    pub camera_y: i32,
    /// The game itself lets the layout go round sideways.
    pub endless: bool,
    /// Streamed in columns of 256 pixels from the layout's top, whatever the camera's height.
    pub columns_only: bool,
    rows: i32,
    grid: i32,
    blocks: i32,
    grid_in_ram: bool,
    blocks_in_ram: bool,
    tiles: i32,
    /// In 16-pixel steps; -1: it does not go round.
    round_x: i32,
    round_y: i32,
}

impl Layer {
    /// The record at `at`, for planes `rows` cells tall. None when it is not one the streamer could use.
    pub fn read(rom: &[u8], ram: &[u8], at: i32, rows: i32) -> Option<Layer> {
        let (x, y, width, height) = (ram.u16(at + 2), ram.u16(at + 4), ram.u16(at + 6), ram.u16(at + 8));
        if (x | y) & 0xff != 0 || !(1..=512).contains(&width) || !(1..=256).contains(&height) {
            return None;
        }
        if ram.u16(at + 10) != 4 || ram.u16(at + 12) != 4 {
            return None;
        }
        let in_ram = |high: i32| ram.u8(at + high) == 0xff;
        let pointer = |high: i32, low: i32| if in_ram(high) { ram.u16(at + low) } else { ram.u16(at + low) + (ram.u8(at + high) << 16) };
        let (grid_in_ram, blocks_in_ram) = (in_ram(0xf), in_ram(0x13));
        let (grid, blocks) = (pointer(0xf, 0x10), pointer(0x13, 0x14));
        let long = |in_ram: bool| if in_ram { ram.len() } else { rom.len() } as i32;
        if grid + width * height * 2 > long(grid_in_ram) || blocks + 32 > long(blocks_in_ram) {
            return None;
        }
        // Two movers: $7AF6 streams what the camera comes to, both ways. $441E streams only what the flags ask for; the
        // rest of the plane stays as it was filled when the day began, so the layout goes round with the plane.
        let round = ram.u8(at + 0x3a);
        let plain = ram.u16(at + 0x42) == 0x441e;
        let round_x = if round & 1 != 0 {
            ram.u16(at + 0x628)
        } else if plain && round & 8 == 0 {
            31
        } else {
            -1
        };
        let round_y = if round & 2 != 0 {
            ram.u16(at + 0x62a)
        } else if plain && round & 16 == 0 {
            (rows >> 1) - 1
        } else {
            -1
        };
        Some(Layer {
            x,
            y,
            width,
            height,
            camera_x: ram.u16(at + 0x1a) - x,
            camera_y: ram.u16(at + 0x22) - y,
            endless: round & 1 != 0,
            columns_only: plain && round & 0x1a == 8,
            rows: at + 0x50,
            grid,
            blocks,
            grid_in_ram,
            blocks_in_ram,
            tiles: ram.u16(at + 0x16),
            round_x,
            round_y,
        })
    }

    /// The chip's entry for an 8-pixel cell of the layout, as the game's streamer makes it.
    pub fn entry(&self, rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
        let x = if self.round_x < 0 { x } else { ((x >> 1) & self.round_x) << 1 | (x & 1) };
        self.direct(rom, ram, x, self.row_of(y))
    }

    /// It goes round sideways, by the game's flag or because the plane does.
    pub fn repeats(&self) -> bool {
        self.round_x >= 0
    }

    /// The layout's row shown at row `y`.
    pub fn row_of(&self, y: i32) -> i32 {
        if self.round_y < 0 {
            y
        } else {
            ((y >> 1) & self.round_y) << 1 | (y & 1)
        }
    }

    /// The same as `entry`, not gone round.
    pub fn direct(&self, rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
        if x < 0 || y < 0 || x >= self.width * 4 || y >= self.height * 4 {
            return BLANK;
        }
        let grid = if self.grid_in_ram { ram } else { rom };
        let block = grid.u16(self.grid + (ram.u16(self.rows + (y >> 2) * 2) + (x >> 2)) * 2) & 0x7ff;
        let at = self.blocks + ((block << 21) >> 16) + (y & 3) * 8 + (x & 3) * 2;
        let word = if self.blocks_in_ram { ram.u16(at & 0xffff) } else { rom.u16(at) };
        (word + self.tiles) & 0xffff
    }
}
