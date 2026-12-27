// SPDX-License-Identifier: GPL-3.0-only
//! The level's own two layers, as the plane-filling routines at $271C and $2AE2 read them: a grid of 32-pixel blocks, a
//! table with the first block of every row, and sixteen tile entries a block. They lie in the cartridge or, unpacked, in
//! work RAM.

use shared::Bytes;
use widescreen::Machine;

pub struct Record {
    pub grid: i32,
    pub rows: i32,
    pub blocks: i32,
    pub width: i32,
    pub height: i32,
    /// Added to every entry.
    pub attr: i32,
    pub camera: [i32; 2],
    /// How far the plane has been turned while a level that goes round jumped back.
    pub turn: [i32; 2],
    pub on: i32,
}

pub static A: Record = Record {
    grid: 0xba4a,
    rows: 0xba5c,
    blocks: 0xba46,
    width: 0xba60,
    height: 0xba56,
    attr: 0xba64,
    camera: [0xfec0, 0xfebe],
    turn: [0xfe86, 0xfe84],
    on: 0xba6e,
};
pub static B: Record = Record {
    grid: 0xba42,
    rows: 0xba58,
    blocks: 0xba3e,
    width: 0xba54,
    height: 0xba52,
    attr: 0xba62,
    camera: [0xfe92, 0xfe90],
    turn: [0xfe82, 0xfe80],
    on: 0xba6c,
};
/// The far layer is drawn once and goes round.
pub const FIXED: i32 = 0xfea0;

/// One layer, read from its record.
pub struct Map {
    at: &'static Record,
    far: bool,
    /// In blocks.
    pub width: i32,
    pub height: i32,
    /// True when the plane holds all there is, and goes round.
    fixed: bool,
    pub x: i32,
    pub y: i32,
    pub turn_x: i32,
    pub turn_y: i32,
    grid: i32,
    grid_in_ram: bool,
    rows: i32,
    blocks: i32,
    blocks_in_ram: bool,
    attr: i32,
}

/// Where a pointer of the record leads: into work RAM, or into the cartridge.
fn pointer(ram: &[u8], at: i32) -> (i32, bool) {
    let p = (ram.u8(at + 1) << 16) | ram.u16(at + 2);
    if p >= 0xff_0000 { (p & 0xffff, true) } else { (p, false) }
}

impl Map {
    pub fn new(at: &'static Record, far: bool) -> Map {
        Map {
            at,
            far,
            width: 0,
            height: 0,
            fixed: false,
            x: 0,
            y: 0,
            turn_x: 0,
            turn_y: 0,
            grid: 0,
            grid_in_ram: false,
            rows: 0,
            blocks: 0,
            blocks_in_ram: false,
            attr: 0,
        }
    }

    /// Reads the record; false when the game has no such layer up.
    pub fn read(&mut self, m: &Machine) -> bool {
        let (ram, at) = (m.ram, self.at);
        (self.x, self.y) = (ram.u16(at.camera[0]), ram.u16(at.camera[1]));
        (self.turn_x, self.turn_y) = (ram.u16(at.turn[0]), ram.u16(at.turn[1]));
        self.fixed = self.far && (ram.u8(at.on) == 0 || ram.u8(FIXED) != 0);
        if self.fixed {
            return true;
        }
        if ram.u8(at.on) == 0 {
            return false;
        }
        (self.width, self.height) = (ram.u16(at.width), ram.u16(at.height));
        (self.grid, self.grid_in_ram) = pointer(ram, at.grid);
        (self.blocks, self.blocks_in_ram) = pointer(ram, at.blocks);
        self.rows = ram.u16(at.rows + 2);
        self.attr = ram.u16(at.attr);
        (1..=1024).contains(&self.width) && (1..=1024).contains(&self.height) && self.width * self.height <= 0x4000
    }

    /// The entry of an 8-pixel cell.
    pub fn entry(&self, m: &Machine, mut x: i32, y: i32) -> i32 {
        if self.fixed {
            let plane = if self.far { 0xe000 } else { 0xc000 };
            return m.vdp.vram[..].u16(plane + (y & 31) * 128 + (x & 63) * 2);
        }
        // The far layer goes round, as the chip shows it where its lines run at speeds of their own.
        if self.far {
            x = x.rem_euclid(self.width * 4);
        }
        if x < 0 || y < 0 || x >= self.width * 4 || y >= self.height * 4 {
            return 0;
        }
        let bytes = |in_ram: bool| if in_ram { m.ram } else { m.rom };
        let row = m.ram.u16(self.rows + (y >> 2) * 2);
        let block = bytes(self.grid_in_ram).u16(self.grid + (row + (x >> 2)) * 2);
        let bx = if block & 0x100 != 0 { 3 - (x & 3) } else { x & 3 };
        let by = if block & 0x200 != 0 { 3 - (y & 3) } else { y & 3 };
        let tile = bytes(self.blocks_in_ram).u16(self.blocks + (block & 255) * 32 + by * 8 + bx * 2) ^ ((block & 0x300) << 3);
        let front = if block & 0xfc00 == 0x7c00 { 0x8000 } else { 0 };
        // Plane B's palette and priority are turned over, not added ($2584).
        if self.far {
            ((tile ^ ((self.attr ^ front) & 0xe000)) + (self.attr & 0x1fff)) & 0xffff
        } else {
            (tile + (self.attr ^ front)) & 0xffff
        }
    }
}
