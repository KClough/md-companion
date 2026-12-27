// SPDX-License-Identifier: GPL-3.0-only
//! A cache of the planes' cells, decoded to line-buffer pixels and kept across frames. A scrolled plane is copied from
//! here; a cell is decoded again when its nametable entry or its tile has changed.

use crate::renderer::tile_row;
use crate::vdp::Vdp;
use alloc::vec;
use alloc::vec::Vec;

/// Cells per block, the unit in which they are checked for changes: 128 bytes of a nametable.
const BLOCK: usize = 64;
/// Pixels in a line of a block.
const PITCH: usize = 8 * BLOCK;
/// Every word of VRAM may be part of a nametable.
const CELLS: usize = 0x8000;

/// Which eight lines of a cell.
#[derive(Clone, Copy, PartialEq)]
pub enum Part {
    /// All of an ordinary cell.
    Whole,
    /// The upper or the lower tile of an 8 by 16 cell, in interlace mode 2.
    Upper,
    Lower,
}

pub struct Cells {
    part: Part,
    /// Block by block, and within a block line by line. Pages for nametables that are never shown are never touched.
    pixels: Vec<u8>,
    /// The nametable entry each cell was decoded from.
    words: Vec<u16>,
    /// `Vdp::line_clock` when each block was last checked; 0 for never.
    checked: Vec<u64>,
}

impl Cells {
    pub fn new(part: Part) -> Cells {
        Cells { part, pixels: vec![0; CELLS * 64], words: vec![0; CELLS], checked: vec![0; CELLS / BLOCK] }
    }

    /// Copies line `y` (0 to 7) of the nametable row at `row`, which is `width` cells long, into `dst`, starting at
    /// the row's pixel `x` and wrapping at its end.
    #[inline]
    pub fn copy(&mut self, vdp: &Vdp, row: i32, width: i32, y: i32, x: i32, dst: &mut [u8]) {
        let first = (row as usize & 0xffff) << 2; // its first pixel, 8 for each word
        let width = width as usize * 8;
        let mut x = x as usize;
        let mut to = 0;
        while to < dst.len() {
            let from = first + x;
            let block = from / PITCH;
            if self.checked[block] <= vdp.vram_changed {
                self.refresh(vdp, block);
            }
            let at = from % PITCH;
            let n = (dst.len() - to).min(width - x).min(PITCH - at);
            let at = block * PITCH * 8 + y as usize * PITCH + at;
            dst[to..to + n].copy_from_slice(&self.pixels[at..at + n]);
            to += n;
            x = if x + n == width { 0 } else { x + n };
        }
    }

    /// Decodes the block's cells that have changed.
    #[inline(never)]
    fn refresh(&mut self, vdp: &Vdp, block: usize) {
        let checked = core::mem::replace(&mut self.checked[block], vdp.line_clock);
        let table = &vdp.vram[block * 2 * BLOCK..][..2 * BLOCK];
        let words = &mut self.words[block * BLOCK..][..BLOCK];
        let pixels = &mut self.pixels[block * PITCH * 8..][..PITCH * 8];
        for (n, (new, word)) in table.chunks_exact(2).zip(words).enumerate() {
            let new = u16::from_be_bytes([new[0], new[1]]);
            // The entry of the tile wanted, in the form of an ordinary cell's.
            let entry = match self.part {
                Part::Whole => new,
                part => new & 0xf800 | (new & 0x3ff) << 1 | ((part == Part::Lower) != (new & 0x1000 != 0)) as u16,
            };
            if new == *word && vdp.tile_changed[entry as usize & 0x7ff] < checked {
                continue;
            }
            *word = new;
            for y in 0..8 {
                pixels[y * PITCH + n * 8..][..8].copy_from_slice(&tile_row(&vdp.vram, entry as i32, y as i32).to_le_bytes());
            }
        }
    }
}
