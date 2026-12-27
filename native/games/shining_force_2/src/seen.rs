// SPDX-License-Identifier: GPL-3.0-only
//! What the player has been shown of each map: a mark for each square that was inside the picture. The log keeps the marks
//! as rows of runs, "y:x0-x1,x2;y:..." in base 36.

use crate::ram::{BLOCK_PIXELS, MAP_BLOCKS};
use std::collections::{BTreeMap, BTreeSet};

/// The game hides the leftmost pixels of the screen.
pub const HIDDEN_COLUMNS: i32 = 8;
const SQUARES: usize = (MAP_BLOCKS * MAP_BLOCKS) as usize;

/// The scenes in which the screen shows the map under the camera.
pub static SEEN_SCENES: &[&str] = &["exploring", "conversation", "scripted", "menu", "shop", "church", "battle-map"];

/// Squares of a map, both corners included.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub x0: i32,
    pub y0: i32,
    pub x1: i32,
    pub y1: i32,
}
say::fields!(Rect { x0, y0, x1, y1 });

/// The squares on the console's picture for all cameras between two places, in pixels of the map.
pub fn view_squares(from: (i32, i32), to: (i32, i32)) -> Option<Rect> {
    let square = |at: i32| (at.div_euclid(BLOCK_PIXELS)).clamp(0, MAP_BLOCKS - 1);
    let (x0, y0) = (from.0.min(to.0) + HIDDEN_COLUMNS, from.1.min(to.1));
    let (x1, y1) = (from.0.max(to.0) + 255, from.1.max(to.1) + 223);
    let edge = MAP_BLOCKS * BLOCK_PIXELS;
    let on_map = x0 < edge && y0 < edge && x1 >= 0 && y1 >= 0;
    on_map.then(|| Rect { x0: square(x0), y0: square(y0), x1: square(x1), y1: square(y1) })
}

fn digits(n: i32) -> String {
    let digit = |d: i32| char::from_digit(d as u32, 36).unwrap_or('0');
    if n < 36 { digit(n).into() } else { format!("{}{}", digit(n / 36), digit(n % 36)) }
}

/// Square numbers, y * 64 + x, in rising order, as rows of runs.
pub fn encode(squares: impl IntoIterator<Item = usize>) -> String {
    // A run is its row, its first and its last column.
    let mut runs: Vec<[i32; 3]> = Vec::new();
    for s in squares {
        let (y, x) = (s as i32 / MAP_BLOCKS, s as i32 % MAP_BLOCKS);
        match runs.last_mut() {
            Some([row, _, last]) if *row == y && *last + 1 == x => *last = x,
            _ => runs.push([y, x, x]),
        }
    }
    let mut text = String::new();
    let mut row = -1;
    for [y, first, last] in runs {
        if y != row {
            let lead = if row < 0 { "" } else { ";" };
            text += &format!("{lead}{}:", digits(y));
        } else {
            text.push(',');
        }
        row = y;
        text += &digits(first);
        if last > first {
            text += &format!("-{}", digits(last));
        }
    }
    text
}

/// The reverse. What is malformed is skipped.
pub fn decode(text: &str) -> Vec<usize> {
    let number = |t: &str| i32::from_str_radix(t, 36).ok().filter(|n| (0..MAP_BLOCKS).contains(n));
    let mut squares = Vec::new();
    for (y, runs) in text.split(';').filter_map(|row| row.split_once(':')) {
        let Some(y) = number(y) else { continue };
        for run in runs.split(',') {
            let (first, last) = run.split_once('-').unwrap_or((run, run));
            if let (Some(first), Some(last)) = (number(first), number(last)) {
                squares.extend((first..=last).map(|x| (y * MAP_BLOCKS + x) as usize));
            }
        }
    }
    squares
}

/// The marks of one map.
pub type Grid = Box<[bool; SQUARES]>;

pub fn blank() -> Grid {
    Box::new([false; SQUARES])
}

pub fn marked(grid: &Grid) -> impl Iterator<Item = usize> + '_ {
    grid.iter().enumerate().filter(|(_, &on)| on).map(|(s, _)| s)
}

/// Squares seen for the first time.
pub struct New {
    pub map: i32,
    pub squares: String,
    pub count: usize,
}

/// What has been seen of every map in one playthrough.
#[derive(Default)]
pub struct Seen {
    maps: BTreeMap<i32, Grid>,
    fresh: BTreeMap<i32, BTreeSet<usize>>,
    /// The order in which maps got new squares.
    order: Vec<i32>,
}

impl Seen {
    pub fn mark(&mut self, map: i32, r: Rect) {
        let grid = self.maps.entry(map).or_insert_with(blank);
        for y in r.y0.max(0)..=r.y1.min(MAP_BLOCKS - 1) {
            for x in r.x0.max(0)..=r.x1.min(MAP_BLOCKS - 1) {
                let s = (y * MAP_BLOCKS + x) as usize;
                if !std::mem::replace(&mut grid[s], true) {
                    self.fresh.entry(map).or_default().insert(s);
                    if !self.order.contains(&map) {
                        self.order.push(map);
                    }
                }
            }
        }
    }

    pub fn grid(&self, map: i32) -> Option<&Grid> {
        self.maps.get(&map)
    }

    /// Marks squares read back from the log. They are not new.
    pub fn merge(&mut self, map: i32, squares: impl Iterator<Item = usize>) {
        let grid = self.maps.entry(map).or_insert_with(blank);
        squares.for_each(|s| grid[s] = true);
    }

    pub fn take_new(&mut self) -> Vec<New> {
        let mut fresh = std::mem::take(&mut self.fresh);
        let order = std::mem::take(&mut self.order);
        let new = |map: i32| fresh.remove(&map).map(|s| New { map, count: s.len(), squares: encode(s) });
        order.into_iter().filter_map(new).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marks_are_written_as_runs() {
        let squares = [1, 2, 3, 40, 64 * 37 + 5];
        assert_eq!(encode(squares), "0:1-3,14;11:5");
        assert_eq!(decode("0:1-3,14;11:5"), squares);
        assert_eq!(decode("zz:1;0:5-2,?;;1"), [0usize; 0]);
    }

    #[test]
    fn the_hidden_columns_are_not_seen() {
        assert_eq!(view_squares((16, 0), (16, 0)), Some(Rect { x0: 1, y0: 0, x1: 11, y1: 9 }));
    }
}
