// SPDX-License-Identifier: GPL-3.0-only
//! The ground close by, or the squares found on this floor, as the game itself notes them: for a page before the book of
//! maps has begun, and for its own page there.

use crate::party::{DUNGEON_FACING, DUNGEON_X, DUNGEON_Y, PARTY};
use crate::places::{FACES, FOUND, SHOWN};
use crate::wideview::overhead;
use shared::Bytes;

#[derive(Clone, Debug, PartialEq)]
pub struct Survey {
    pub width: i32,
    pub height: i32,
    pub x: i32,
    pub y: i32,
    /// Bit 4 is discovered floor. The low digit in base three is the north edge, the next is west. East and south are kept
    /// on the neighbouring square, even across a seam.
    pub cells: Vec<i32>,
    /// None above ground.
    pub facing: Option<i32>,
}

impl say::Say for Survey {
    fn say(&self, at: &str, out: &mut String) {
        let Survey { width, height, x, y, cells, facing } = self;
        let facing = facing.unwrap_or(-1);
        let numbers = [("width", width), ("height", height), ("x", x), ("y", y), ("facing", &facing)];
        let fields = numbers.map(|(name, n)| (name.to_string(), n as &dyn say::Say));
        say::named(fields.into_iter().chain([("cells".to_string(), cells as &dyn say::Say)]).collect(), at, out);
    }
}

/// Cells a side of the ground close by: the whole cells of the picture's 224 lines.
const NEAR: i32 = 27;
const CAMERA: i32 = 0x8648;
/// The walking test's cells, a plane of 64 by 32.
const TEST: i32 = 0x7000;

pub fn survey(ram: &[u8]) -> Option<Survey> {
    if overhead(ram) {
        let [left, top] = [0, 2].map(|i| (ram.u16(CAMERA + i) + 7) >> 3);
        // The body is at +8 to +15.
        let [x, y] = [0, 2].map(|i| (ram.u16(PARTY + 0x20 + i) + 12) >> 3);
        let (x, y) = (x - left, y - top);
        let free = |i: i32| ram.u16(TEST + 2 * ((top + i / NEAR & 31) * 64 + (left + i % NEAR & 63))) & 0x8000 == 0;
        let cells = (0..NEAR * NEAR).map(|i| if free(i) { 16 } else { 0 });
        let on = (0..NEAR).contains(&x) && (0..NEAR).contains(&y);
        return on.then(|| Survey { width: NEAR, height: NEAR, x, y, cells: cells.collect(), facing: None });
    }
    // The game's own map ($11C62 to $11D4C).
    let (width, height) = (ram.u16(0xe22e), ram.u16(0xe230));
    let (x, y) = (ram.u16(DUNGEON_X) >> 3, ram.u16(DUNGEON_Y) >> 3);
    if ram.u16(SHOWN) != FACES || x >= width || y >= height || FOUND + 2 * width * height > DUNGEON_X {
        return None;
    }
    let cells: Vec<i32> = (0..width * height).map(|i| ram.u16(FOUND + 2 * i)).collect();
    let on = cells[(y * width + x) as usize] & 16 != 0 && cells.iter().all(|c| *c <= 24 && c & 15 <= 8);
    on.then(|| Survey { width, height, x, y, cells, facing: Some(ram.u16(DUNGEON_FACING) & 3) })
}
