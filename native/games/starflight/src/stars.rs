// SPDX-License-Identifier: GPL-3.0-only
//! The cartridge's table of stars, found by its shape, so that it serves both revisions ($07419E in revision 01). A record is
//! x, y and class, a word each. The game's own map shows every star from the start of a new game.

use crate::point::{at, Point, GALAXY};
use shared::Bytes;

/// Records in the table of both revisions.
pub const COUNT: usize = 270;
const RECORD: i32 = 6;
const LEAST: usize = 100;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Star {
    pub index: i32,
    pub x: i32,
    pub y: i32,
    /// Its colour on the map, and its spectral class: 10 M, 11 K, 12 G, 13 F, 14 A, 15 B or O.
    pub star_class: i32,
}
say::fields!(Star { index, x, y, star_class });

impl Star {
    pub fn place(&self) -> Point {
        at(self.x, self.y)
    }
}

fn read(rom: &[u8], index: usize, table: i32) -> Option<Star> {
    let word = |n: i32| rom.u16(table + index as i32 * RECORD + n * 2);
    let star = Star { index: index as i32, x: word(0), y: word(1), star_class: word(2) };
    let inside = (1..=GALAXY.x).contains(&star.x) && (1..=GALAXY.y).contains(&star.y);
    (inside && (10..=15).contains(&star.star_class)).then_some(star)
}

/// Empty when the cartridge has none.
pub fn find(rom: &[u8]) -> Vec<Star> {
    let mut table = 0x200;
    while table + RECORD * LEAST as i32 <= rom.len() as i32 {
        let stars: Vec<Star> = (0..).map_while(|n| read(rom, n, table)).collect();
        if stars.len() >= LEAST {
            return stars;
        }
        // A short run cannot hold the start of a long one that is aligned the same.
        table += 2 + (stars.len().max(1) as i32 - 1) * RECORD;
    }
    Vec::new()
}
