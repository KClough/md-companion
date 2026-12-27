// SPDX-License-Identifier: GPL-3.0-only
//! Windows that a game draws into plane A, moved to other places of the bigger picture. Where one was, plane A shows the
//! map again, with plane B and the sprites as the console has them.

use mdengine::renderer::Renderer;
use std::ops::Range;

/// A window in pixels of the console's picture, and the column and row of the bigger picture it goes to. The window must
/// lie on whole cells of a plane that is scrolled by whole cells.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Moves {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub to: (i32, i32),
}

#[derive(Default)]
pub(crate) struct Boxes {
    all: Vec<Moves>,
    /// The pixels of each, row by row.
    dots: Vec<Vec<u8>>,
}

impl Boxes {
    /// Called at a picture's first line. True when the windows are not those of the last picture: everything must be
    /// redrawn.
    pub fn begin(&mut self, wanted: &[Moves]) -> bool {
        let new = wanted != self.all;
        if new {
            self.all = wanted.into();
            self.dots = wanted.iter().map(|b| vec![0; (b.width * b.height) as usize]).collect();
        }
        new
    }

    pub fn any(&self) -> bool {
        !self.all.is_empty()
    }

    /// The columns of console line `y` that windows cover, with each window's number.
    pub fn on(&self, y: i32) -> impl Iterator<Item = (usize, Range<i32>)> + '_ {
        let covers = move |b: &Moves| (b.y..b.y + b.height).contains(&y);
        self.all.iter().enumerate().filter(move |(_, b)| covers(b)).map(|(n, b)| (n, b.x..b.x + b.width))
    }

    /// Keeps `dots`, the pixels of window `n` on line `y`.
    pub fn keep(&mut self, n: usize, y: i32, dots: &[u8]) {
        let at = ((y - self.all[n].y) * self.all[n].width) as usize;
        self.dots[n][at..at + dots.len()].copy_from_slice(dots);
    }

    /// Copies the windows into the finished picture.
    pub fn place(&self, console: &mut Renderer) {
        let whole = console.out_width as usize;
        for (b, dots) in self.all.iter().zip(&self.dots) {
            let (x, width) = (b.to.0.max(0) as usize, b.width as usize);
            for (row, line) in (b.to.1..).zip(dots.chunks(width)) {
                if (0..console.out_height).contains(&row) && x + width <= whole {
                    console.dots[row as usize * whole + x..][..width].copy_from_slice(line);
                }
            }
        }
    }
}
