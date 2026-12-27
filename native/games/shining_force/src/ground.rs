// SPDX-License-Identifier: GPL-3.0-only
//! The ground of the place in memory: a town, whose blocks lie in four banks of the cartridge, or a field, which the game
//! has already expanded to its 3 x 3 tiles a square. Plane B shows it, and leaves plane A to the windows.

use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{h_scroll, is_dark, plane_cell, v_scroll, Layer};

/// Tiles and pixels along a square.
pub const SIDE: i32 = 3;
pub const SQUARE: i32 = 24;
pub const WIDTH: i32 = 256;
pub const HEIGHT: i32 = 224;
/// The game draws everything this far down.
const TOP: i32 = 8;

/// 32 combatants of 16 bytes: who (255 nobody, bit 7 a foe), then the square's x and y.
pub const UNITS: i32 = 0xa1b6;
pub const UNIT: i32 = 16;
pub const NOBODY: i32 = 0xff;
/// Byte: the chapter, 0 through the opening.
pub const CHAPTER: i32 = 0x9c00;
/// Words: a field's width and height in squares, its border included.
pub const FIELD_WIDTH: i32 = 0xbc52;
pub const FIELD_HEIGHT: i32 = 0xbc54;
/// The tiles of the field, or the leader's square in a town.
pub const EXPANDED: i32 = 0x5000;
/// Bytes: a town's width and height in blocks.
pub const TOWN_WIDTH: i32 = 0xf800;

/// A town keeps Max's combatant off the board, even on a return after a defeat. During the march between the two the map's
/// number can still be a town's.
pub fn is_field(ram: &[u8]) -> bool {
    ram.u8(UNITS) == 0 && ram.u8(UNITS + 1) != NOBODY && ram.u8(UNITS + 2) != NOBODY
}

/// A number for the place: chapter, region and size.
pub fn area_key(ram: &[u8]) -> i32 {
    let size = if is_field(ram) { ram.u16(FIELD_WIDTH) * 256 + ram.u16(FIELD_HEIGHT) } else { ram.u16(TOWN_WIDTH) };
    (ram.u16(CHAPTER) << 16) + size
}

/// A tile of the town. $10C00 chooses the bank and $116F0 copies the block's nine words.
fn town_tile(rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
    let at = 0x52ea + 2 * (y / SIDE * ram.u8(TOWN_WIDTH) + x / SIDE);
    let entry = ram.u16(at);
    let group = entry & 0x7000;
    let block = entry & 0x3ff;
    let (bank, block) = if group != 0 && group != ram.u16(0xf8d2) {
        (0xf918, ram.u16(at + 0x2000) & 63)
    } else if entry & 0xc00 != 0 {
        (0xf91c, ram.u16(at + 0x2000) >> 6 & 15)
    } else if block >= 0x294 {
        (0xf914, block - 0x294)
    } else {
        (0xf910, block)
    };
    let offset = (block * SIDE + y % SIDE) * SIDE + x % SIDE;
    rom.u16(ram.u32(bank) as i32 + offset * 2)
}

/// Where the ground is, and how large, in tiles.
#[derive(Clone, Copy, Default)]
pub struct Ground {
    pub field: bool,
    pub columns: i32,
    pub rows: i32,
    pub layer: Layer,
}

impl Ground {
    pub fn read(ram: &[u8], vdp: &Vdp) -> Option<Ground> {
        let reg = &vdp.reg;
        if ram.u8(CHAPTER) == 0 || reg[12] & 7 != 0 || reg[16] & 0x33 != 1 || reg[11] & 7 != 0 {
            return None;
        }
        if is_field(ram) {
            let (columns, rows) = (ram.u16(FIELD_WIDTH) * SIDE, ram.u16(FIELD_HEIGHT) * SIDE);
            let whole = columns > 0 && rows > 0 && EXPANDED + columns * rows * 2 <= 0x9c00;
            let (x, y) = (ram.u8(0x9c48) * SQUARE + 4, ram.u8(0x9c49) * SQUARE + TOP);
            return whole.then_some(Ground { field: true, columns, rows, layer: Layer { x, y, scroll_x: -4, scroll_y: TOP } });
        }
        // The ring of blocks on the plane begins six to the left of the leader and five above ($115A4), and at rest the chip
        // is 28 pixels across and eight down. Steps under way are the difference from that.
        let (wide, high) = (ram.u8(TOWN_WIDTH), ram.u8(TOWN_WIDTH + 1));
        let ring = ram.u16(0xf8d6);
        let layer = Layer {
            x: (ram.u8(EXPANDED) - 6) * SQUARE + 28,
            y: (ram.u8(EXPANDED + 1) - 5) * SQUARE + TOP,
            scroll_x: -((ring & 126) * 4 + 28),
            scroll_y: (ring >> 7 & 31) * 8 + TOP,
        };
        (wide > 0 && high > 0 && wide * high <= 4096).then_some(Ground { field: false, columns: wide * SIDE, rows: high * SIDE, layer })
    }

    pub fn has(&self, x: i32, y: i32) -> bool {
        (0..self.columns).contains(&x) && (0..self.rows).contains(&y)
    }

    /// The tile word of a cell, 0 outside the map.
    pub fn tile(&self, rom: &[u8], ram: &[u8], x: i32, y: i32) -> i32 {
        match self.has(x, y) {
            false => 0,
            true if self.field => ram.u16(EXPANDED + 2 * (y * self.columns + x)),
            true => town_tile(rom, ram, x, y),
        }
    }

    /// The ground's pixel at the top-left of the picture the chip shows. The plane is 64 by 32 cells.
    pub fn corner(&self, vdp: &Vdp) -> [i32; 2] {
        let near = |n: i32, page: i32| (n + page / 2 & page - 1) - page / 2;
        let layer = &self.layer;
        [layer.x + near(layer.scroll_x - h_scroll(vdp, 1, 0), 512), layer.y + near(v_scroll(vdp, 1) - layer.scroll_y, 256)]
    }

    /// What plane B holds for a cell of the ground.
    pub fn on_plane(&self, vdp: &Vdp, x: i32, y: i32) -> i32 {
        let [left, top] = self.corner(vdp);
        plane_cell(vdp, 1, (x * 8 - left - h_scroll(vdp, 1, 0)) >> 3, (y * 8 - top + v_scroll(vdp, 1)) >> 3)
    }

    /// The cells that are whole inside the picture: columns, then rows.
    pub fn inside(&self, vdp: &Vdp) -> [std::ops::Range<i32>; 2] {
        let [left, top] = self.corner(vdp);
        [(left + 7) >> 3..(left + WIDTH) >> 3, (top + 7) >> 3..(top + HEIGHT) >> 3]
    }

    /// Whether plane B shows exactly this ground: no close-up of a fight, no menu over all of it.
    pub fn shows(&self, rom: &[u8], ram: &[u8], vdp: &Vdp) -> bool {
        let [columns, rows] = self.inside(vdp);
        !is_dark(vdp) && rows.into_iter().all(|y| columns.clone().all(|x| self.on_plane(vdp, x, y) == self.tile(rom, ram, x, y)))
    }
}

/// Follows the ground from frame to frame: the game moves a field's camera a frame before the chip has the new picture.
#[derive(Default)]
pub struct Follower {
    pub last: Ground,
}

impl Follower {
    /// The ground, once plane B shows it.
    pub fn step(&mut self, rom: &[u8], ram: &[u8], vdp: &Vdp) -> Option<Ground> {
        let was = self.last;
        self.last.field = is_field(ram);
        let mut now = Ground::read(ram, vdp)?;
        self.last = now;
        if now.shows(rom, ram, vdp) {
            return Some(now);
        }
        // The place before counts only if the plane shows exactly that, along either way on a diagonal step.
        let (to, from) = (now.layer, was.layer);
        let (dx, dy) = (to.x - from.x, to.y - from.y);
        let step = (dx, dy) != (0, 0) && dx.abs() <= SQUARE && dy.abs() <= SQUARE;
        if !now.field || !was.field || !step || is_dark(vdp) {
            return None;
        }
        let ways = [(from.x, from.y), (to.x, from.y), (from.x, to.y)];
        for (x, y) in ways.into_iter().take(if dx != 0 && dy != 0 { 3 } else { 1 }) {
            (now.layer.x, now.layer.y) = (x, y);
            self.last = now;
            if now.shows(rom, ram, vdp) {
                return Some(now);
            }
        }
        None
    }
}
