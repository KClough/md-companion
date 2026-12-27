// SPDX-License-Identifier: GPL-3.0-only
//! The ground the player has shot away, kept out of the margins too.
//!
//! Shots empty cells of plane A: energy chains in the side views of stages 1 and 4, blocks in the top views of stages 2, 3
//! and 4. The game does it with one instruction for each kind of view: it writes 0 to the chip's plane and to its copy of
//! the plane at $FFC000, never to the map, so the map still has them. The cells are noted there.
//!
//! When the player comes back to a place (top views, and stage 4's side view, which flies back for a while) the game draws
//! it whole again: a cell is out of the margins until the picture shows it whole. Just left of a side view's picture the
//! chip's plane still shows what was shot away.

use mdengine::state::{Keep, Stream};
use shared::Bytes;

use crate::status::MODE;

/// "clr.w (a2)", a2 in the copy of the plane: in the top view's shots, and in the side view's.
pub const EMPTIED: [u32; 2] = [0x2eac, 0x39ae];
const COPY: i32 = 0xc000;
/// Plane A's camera.
const CAMERA: [i32; 2] = [0x999e, 0x99a0];
/// Tiles of plane A above the first are solid; those of them up to the second can be shot away.
const SOLID: i32 = 0x9a0c;
const SOFT: i32 = 0x9a0e;
/// Columns left of a side view's picture that the plane still holds: 64 round, less the 40 shown and those being drawn.
const HELD_LEFT: i32 = 20;

/// Cells of a top view's world on a side, and columns of a side view's; that one has 32 rows.
const TOP: i32 = 512;
const SIDE: i32 = 2048;
const SIDE_ROWS: i32 = 32;

pub struct Removed {
    /// A bit for each cell, row by row.
    cells: Box<[u64; (TOP * TOP) as usize / 64]>,
    /// The view the cells belong to: 0 the top, 1 the side.
    mode: i32,
    any: bool,
}

impl Default for Removed {
    fn default() -> Self {
        Removed { cells: vec![0; (TOP * TOP) as usize / 64].try_into().expect("its length"), mode: 0, any: false }
    }
}

mdengine::keep!(Removed: cells, mode, any);

impl Removed {
    /// The word and the bit of a cell. A top view's world goes round.
    fn place(&self, x: i32, y: i32) -> Option<(usize, u64)> {
        let at = if self.mode == 0 {
            (y & (TOP - 1)) * TOP + (x & (TOP - 1))
        } else if (0..SIDE).contains(&x) && (0..SIDE_ROWS).contains(&y) {
            y * SIDE + x
        } else {
            return None;
        };
        Some((at as usize / 64, 1 << (at & 63)))
    }

    pub fn has(&self, x: i32, y: i32) -> bool {
        self.any && self.place(x, y).is_some_and(|(at, bit)| self.cells[at] & bit != 0)
    }

    fn set(&mut self, x: i32, y: i32, gone: bool) {
        let Some((at, bit)) = self.place(x, y) else { return };
        self.any |= gone;
        self.cells[at] = if gone { self.cells[at] | bit } else { self.cells[at] & !bit };
    }

    /// The game is about to empty the cell at `a2` of its copy of the plane, in a view of this mode.
    pub fn emptied(&mut self, ram: &[u8], mode: i32, a2: u32) {
        if ram.u16(MODE) != mode {
            return;
        }
        self.belong_to(mode);
        let cell = ((a2 & 0xffff) as i32 - COPY) >> 1;
        // The cell of the world, near the picture, that a place of the plane shows.
        let near = |at: i32, camera: i32| {
            let corner = ram.u16(camera) >> 3;
            corner + ((at - corner + 12) & 63) - 12
        };
        let y = if mode == 0 { near(cell >> 6, CAMERA[1]) } else { cell >> 6 };
        self.set(near(cell & 63, CAMERA[0]), y, true);
    }

    fn belong_to(&mut self, mode: i32) {
        if self.mode != mode {
            self.clear();
            self.mode = mode;
        }
    }

    /// Forgets the cells the game has drawn again. `x`, `y` is the cell at the picture's corner; `plane` gives what the
    /// chip shows. Not at the picture's edges, where the plane may still hold the ground of another place.
    pub fn look(&mut self, x: i32, y: i32, plane: impl Fn(i32, i32) -> i32) {
        if !self.any {
            return;
        }
        let rows = if self.mode == 0 { y + 3..y + 27 } else { 0..SIDE_ROWS };
        for (x, y) in rows.flat_map(|y| (x + 1..x + 39).map(move |x| (x, y))) {
            if self.has(x, y) && plane(x, y) != 0 {
                self.set(x, y, false);
            }
        }
    }

    /// In a side view: what the chip's plane shows as shot away in the columns just left of the picture. A column that
    /// came round from another place, as when the view has flown back, does not agree with the map and says nothing.
    pub fn beside(&mut self, ram: &[u8], x: i32, plane: impl Fn(i32, i32) -> i32, map: impl Fn(i32, i32) -> i32) {
        let soft = ram.u16(SOLID) + 1..=ram.u16(SOFT);
        for x in (x - HELD_LEFT).max(0)..x {
            let gone = |y| plane(x, y) == 0 && soft.contains(&(map(x, y) & 0x7ff));
            if (0..SIDE_ROWS).any(gone) && (0..SIDE_ROWS).all(|y| gone(y) || plane(x, y) == map(x, y)) {
                self.belong_to(1);
                (0..SIDE_ROWS).filter(|&y| gone(y)).for_each(|y| self.set(x, y, true));
            }
        }
    }

    /// Another stage, or another moment of play.
    pub fn clear(&mut self) {
        if std::mem::take(&mut self.any) {
            self.cells.fill(0);
        }
    }

    pub fn keep_all(&mut self, s: &mut Stream) {
        if s.reading() {
            self.clear();
        }
        s.field("removed", |s| self.keep(s));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cell_is_gone_until_the_picture_shows_it_whole() {
        let mut ram = vec![0; 0x10000];
        // The camera at cell 510, 100: the plane's column 1 is the world's 513, which is 1.
        ram[CAMERA[0] as usize..][..4].copy_from_slice(&[0x0f, 0xf0, 0x03, 0x20]);
        let mut removed = Removed::default();
        removed.emptied(&ram, 0, (COPY + ((110 & 63) * 64 + 1) * 2) as u32);
        assert!(removed.has(1, 110) && removed.has(513, 110) && !removed.has(1, 109));
        removed.look(510, 100, |_, _| 0);
        assert!(removed.has(1, 110));
        removed.look(510, 100, |_, _| 5);
        assert!(!removed.has(1, 110));
        // An instruction for the other view says nothing.
        removed.emptied(&ram, 1, COPY as u32);
        assert!(!removed.has(0, 0));
    }
}
