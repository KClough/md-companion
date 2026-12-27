// SPDX-License-Identifier: GPL-3.0-only
//! The room's two layers as work RAM holds them.
//!
//! A layer's record begins at $FFC716 (plane A, the room) and $FFC71A (plane B, what lies behind it); of each field the
//! second is four bytes on. +0: $C0 in play, $80 while a door fades; bits 0 and 1 of plane B's say that it repeats across.
//! +1: a row holds 8 << this many blocks. +$0C: the address of the blocks. +$18 and +$1A: the last pixel to the right and
//! below; +$24 and +$30: the camera; these four with $1000 added. A shaking screen adds $FFC782 and $FFC784.
//!
//! A block of 16 x 16 pixels is a word: ten bits number it in the table at $FF4000, four name-table entries each, and bit
//! 15 is the priority.

use mdengine::renderer::PLANE_CELLS;
use shared::Bytes;
use widescreen::{h_scroll, nearest, plane_row, v_scroll, Machine};

/// What every place in a room has added.
pub const ORIGIN: i32 = 0x1000;
const BLOCKS: i32 = 0x4000;
/// All of a name-table entry, and all but the priority.
pub const WHOLE: i32 = 0xffff;
pub const PICTURE: i32 = 0x7fff;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Layer {
    pub base: i32,
    /// Blocks from one row to the next.
    pub stride: i32,
    pub right: i32,
    pub bottom: i32,
    pub repeats: bool,
    /// The room's pixel at the top-left of the picture.
    pub x: i32,
    pub y: i32,
}

impl Layer {
    /// None for a record that cannot be read. `away`: a door may have taken the layer out of play.
    pub fn read(ram: &[u8], plane: usize, away: bool) -> Option<Layer> {
        let at = plane as i32 * 4;
        let status = ram.u8(0xc716 + at);
        if if away { status & 0x80 == 0 } else { status & 0xc0 != 0xc0 } {
            return None;
        }
        let shift = ram.u8(0xc717 + at);
        let [right, bottom] = [0xc72e, 0xc730].map(|field| ram.u16(field + at) - ORIGIN);
        if shift > 7 || ram.u8(0xc723 + at) != 0xff || right < 0 || bottom < 0 {
            return None;
        }
        let stride = 8 << shift;
        if (right >> 4) + 1 > stride || stride * ((bottom >> 4) + 1) > 0x2000 {
            return None;
        }
        let shake = |field: i32| if plane == 0 { ram.s16(field) } else { 0 };
        Some(Layer {
            base: ram.u16(0xc724 + at),
            stride,
            right,
            bottom,
            repeats: plane == 1 && status & 3 != 0,
            x: ram.u16(0xc73a + at) - ORIGIN + shake(0xc782),
            y: ram.u16(0xc746 + at) - ORIGIN + shake(0xc784),
        })
    }

    /// In cells.
    pub fn width(&self) -> i32 {
        ((self.right >> 4) + 1) * 2
    }

    pub fn height(&self) -> i32 {
        ((self.bottom >> 4) + 1) * 2
    }

    /// The name-table entry of a cell. Past the room's edges its last cells repeat.
    pub fn entry(&self, ram: &[u8], x: i32, y: i32) -> i32 {
        let x = if self.repeats { x.rem_euclid(self.width()) } else { x };
        let (x, y) = ((x * 8).clamp(0, self.right), (y * 8).clamp(0, self.bottom));
        let block = ram.u16(self.base + ((y >> 4) * self.stride + (x >> 4)) * 2 & 0xffff);
        ram.u16(BLOCKS + (block & 0x3ff) * 8 + (y >> 3 & 1) * 4 + (x >> 3 & 1) * 2) | block & 0x8000
    }

    /// Past the side walls, or below the floor.
    pub fn is_outside(&self, x: i32, y: i32) -> bool {
        x < 0 || x >= self.width() || y >= self.height()
    }

    /// Where the map is laid: a layer that repeats goes with the chip's own scroll.
    pub fn place(&self) -> widescreen::Layer {
        widescreen::Layer::at(if self.repeats { 0 } else { self.x }, self.y)
    }

    /// The layer's pixel that the chip shows at the left of a line, and the one at the top of the picture.
    pub fn shown(&self, m: &Machine, plane: usize, line: i32) -> [i32; 2] {
        let size = m.vdp.reg[16] as usize;
        let [wide, high] = [size & 3, size >> 4 & 3].map(|n| PLANE_CELLS[n] * 8);
        let at = self.place();
        [nearest(at.x, -h_scroll(m.vdp, plane, line), wide), nearest(at.y, v_scroll(m.vdp, plane), high)]
    }

    /// The plane has this layer's blocks, as `ram` holds them, in every whole cell of the picture below the status bar. Only
    /// the bits of `mask` count.
    pub fn is_on(&self, m: &Machine, plane: usize, ram: &[u8], mask: i32) -> bool {
        let (columns, rows) = picture_cells(m);
        let bar = bar_rows(m);
        if bar >= rows - 4 {
            return false;
        }
        let part = |scroll: i32| i32::from(scroll & 7 != 0);
        let v = v_scroll(m.vdp, plane);
        (bar + part(v)..rows - part(v)).all(|row| {
            let line = row * 8;
            let h = h_scroll(m.vdp, plane, line);
            let [left, top] = self.shown(m, plane, line);
            let (first, last) = (part(-h), columns - part(-h));
            let mut on = [0; 40];
            let on = &mut on[..(last - first) as usize];
            plane_row(m.vdp, plane, first * 8 - h >> 3, line + v >> 3, on);
            let x = left + first * 8 >> 3;
            (x..).zip(&*on).all(|(x, &entry)| (entry ^ self.entry(ram, x, top + line >> 3)) & mask == 0)
        })
    }
}

/// The console's picture in cells.
pub fn picture_cells(m: &Machine) -> (i32, i32) {
    (if m.vdp.reg[12] & 1 != 0 { 40 } else { 32 }, if m.vdp.reg[1] & 8 != 0 { 30 } else { 28 })
}

/// Rows of cells at the top that the window covers with the status bar.
pub fn bar_rows(m: &Machine) -> i32 {
    let reg = &m.vdp.reg;
    if reg[17] == 0 && reg[18] < 0x80 { i32::from(reg[18] & 0x1f) } else { 0 }
}
