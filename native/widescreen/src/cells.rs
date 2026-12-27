// SPDX-License-Identifier: GPL-3.0-only
//! A cache of rows of a map's cells, so that each is requested once a frame.

use core::ops::Range;

/// The number of rows kept: a row takes the place of the one 64 rows away.
const KEPT: usize = 64;

pub struct Row<T> {
    y: i32,
    first: i32,
    /// The cells that were not requested, because the console draws there.
    hole: Range<usize>,
    frame: Option<u32>,
    pub cells: Vec<T>,
    /// A hash of the cells; 0 when all of them are 0.
    pub sum: u64,
}

/// A layer's rows, by their row number in the map.
pub struct Rows<T>(Vec<Row<T>>);

impl<T: Copy + Default + Into<i64>> Rows<T> {
    pub fn new() -> Self {
        Rows((0..KEPT).map(|_| Row { y: 0, first: 0, hole: 0..0, frame: None, cells: Vec::new(), sum: 0 }).collect())
    }

    /// Row `y` from cell `first` on: `count` cells, except those in `hole`. `cells` (first cell, row, destination)
    /// fills it unless this frame already has it.
    pub fn ask(
        &mut self,
        frame: u32,
        first: i32,
        y: i32,
        count: usize,
        hole: Range<usize>,
        mut cells: impl FnMut(i32, i32, &mut [T]),
    ) -> &Row<T> {
        let row = &mut self.0[y as usize % KEPT];
        if (row.frame, row.y, row.first, row.cells.len()) != (Some(frame), y, first, count) || row.hole != hole {
            (row.frame, row.y, row.first) = (Some(frame), y, first);
            row.cells.clear();
            row.cells.resize(count, T::default());
            row.sum = 0;
            for part in [0..hole.start, hole.end..count] {
                if !part.is_empty() {
                    let from = first + part.start as i32;
                    let part = &mut row.cells[part];
                    cells(from, y, part);
                    row.sum = part.iter().fold(row.sum, |sum, &c| mix(sum, c.into() as u64));
                }
            }
            row.hole = hole;
        }
        row
    }

    /// The row last requested for the slot of `y`.
    pub fn row(&self, y: i32) -> &Row<T> {
        &self.0[y as usize % KEPT]
    }
}

/// Mixes one more number into a hash.
#[inline]
pub fn mix(sum: u64, more: u64) -> u64 {
    (sum.rotate_left(29) ^ more).wrapping_mul(0x9e37_79b9_7f4a_7c15)
}
