// SPDX-License-Identifier: GPL-3.0-only
//! Land that the player has not seen yet, which can be hidden around the console's picture.

/// What the player has seen of the map: a flag for each cell of 8 by 8 pixels, row by row, in the primary layer's
/// coordinates. An empty one hides the whole map around the picture.
#[derive(Clone, Copy, Debug, Default)]
pub struct Seen<'a> {
    pub width: usize,
    pub height: usize,
    pub cells: &'a [bool],
}

/// The renderer's own copy of it.
#[derive(Default)]
pub struct Unseen {
    /// Off: everything shows.
    pub hides: bool,
    width: i32,
    height: i32,
    cells: Vec<bool>,
}

impl Unseen {
    /// True when something has changed.
    pub fn set(&mut self, seen: Option<Seen>) -> bool {
        let hides = seen.is_some();
        let Seen { width, height, cells } = seen.unwrap_or_default();
        let size = (width as i32, height as i32);
        if (self.hides, self.width, self.height) == (hides, size.0, size.1) && self.cells == cells {
            return false;
        }
        (self.hides, self.width, self.height) = (hides, size.0, size.1);
        cells.clone_into(&mut self.cells);
        true
    }

    pub fn hidden(&self, x: i32, y: i32) -> bool {
        let inside = (0..self.width).contains(&x) && (0..self.height).contains(&y);
        self.hides && !(inside && self.cells[(y * self.width + x) as usize])
    }
}
