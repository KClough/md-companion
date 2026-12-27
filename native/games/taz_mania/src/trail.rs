// SPDX-License-Identifier: GPL-3.0-only
//! What the console has shown of the level, for the map: how full each cell of plane A is. The plane holds 32 rows of the
//! level, so the camera's height is followed past its end.

use crate::wideview::{level, shown_x};
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{v_scroll, Machine};

/// Of the map, in cells. The console's picture is in the middle.
pub const WIDTH: i32 = 100;
pub const HEIGHT: i32 = 56;
const PLANE_A: i32 = 0xc000;

#[derive(Default)]
pub struct Trail {
    level: i32,
    /// The camera at the last look, and its height followed.
    x: Option<i32>,
    y: i32,
    frame: u64,
    /// By row and column of the level: 1 empty, 2 partly filled, 3 full.
    seen: HashMap<(i32, i32), u8>,
    /// The map as rows of cells, 0 where nothing was seen. None outside a level.
    cells: Option<Vec<u8>>,
}

/// How full a tile is. It says nothing of what one can stand on.
fn fullness(vram: &[u8], tile: i32) -> u8 {
    let bytes = &vram[tile as usize * 32..][..32];
    match bytes.iter().map(|b| (b & 15 != 0) as i32 + (b >> 4 != 0) as i32).sum() {
        0 => 1,
        1..32 => 2,
        _ => 3,
    }
}

impl Trail {
    /// The level it is of, and its cells.
    pub fn cells(&self) -> Option<(i32, &[u8])> {
        Some((self.level, self.cells.as_deref()?))
    }

    pub fn after_frame(&mut self, m: &Machine, frame: u64) {
        let (Some(x), Some(level)) = (shown_x(m), level(m.ram)) else {
            *self = Trail::default();
            return;
        };
        let height = v_scroll(m.vdp, 0) & 255;
        if level != self.level || frame <= self.frame || self.x.is_some_and(|last| (x - last).abs() > 320) {
            *self = Trail { level, y: height, ..Trail::default() };
        } else {
            self.y += ((height - self.y + 384) & 255) - 128;
        }
        self.frame = frame;
        if self.x.is_some() && frame % 8 != 7 {
            return;
        }
        self.x = Some(x);
        let vram = &m.vdp.vram[..];
        let mut tiles = HashMap::new();
        for row in (self.y + 7) >> 3..(self.y + 224) >> 3 {
            for column in (x + 7) >> 3..(x + 320) >> 3 {
                let tile = vram.u16(PLANE_A + 2 * ((row & 31) * 64 + (column & 63))) & 0x7ff;
                self.seen.insert((row, column), *tiles.entry(tile).or_insert_with(|| fullness(vram, tile)));
            }
        }
        let (left, top) = ((x >> 3) - 30, (self.y >> 3) - 14);
        let all = (0..HEIGHT).flat_map(|j| (0..WIDTH).map(move |i| (top + j, left + i)));
        self.cells = Some(all.map(|at| self.seen.get(&at).copied().unwrap_or(0)).collect());
    }
}
