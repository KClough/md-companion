// SPDX-License-Identifier: GPL-3.0-only
//! The act's picture for the map, in the game's own art. All chunks are read from the console once an act; from them the act is
//! put together as its layout has it now, so that ground that falls away goes from the map too.

use super::Ask;
use crate::act::{ActMap, CHUNK, CLOCK_RUNS, SIGNS};
use crate::level::{chunk_cell, is_act};
use crate::status::act_key;
use mdpages::artmap::{Builder, Facts, Pace, Picture};
use mdpages::ui::Land;
use mdpages::{Console, Shelf};
use shared::{fnv, Bytes};
use std::sync::Arc;

/// Dark blue behind the ground: the far background moves at a speed of its own and cannot be in a map.
const BEHIND: u16 = 0x420;
/// The act's colours, never those under water.
const PALETTE: i32 = 0xfb00;
/// Tiles still to be unpacked: an address.
const TILE_QUEUE: i32 = 0xf680;
/// Cells along a chunk, and along the picture of all 256 chunks, 16 in a row.
const CELLS: usize = 16;
const SIDE: usize = 256;
/// A clear cell of that picture: below the chunks stands a row with the monitors' signs, and nothing else.
const CLEAR: [usize; 2] = [SIDE - 1, SIDE];

struct Chunks;

impl Facts for Chunks {
    fn key(&mut self, c: &Console) -> String {
        act_key(c.ram)
    }

    fn size(&mut self, _c: &Console) -> Option<[usize; 2]> {
        Some([SIDE * 8, SIDE * 8 + 16])
    }

    /// The clock starts once the title card has gone and its tiles have made way for the monitors'.
    fn in_play(&mut self, c: &Console) -> bool {
        is_act(c.ram) && c.ram.u8(CLOCK_RUNS) != 0 && c.ram.u32(TILE_QUEUE) == 0
    }

    fn cell(&self, c: &Console, layer: usize, x: i32, y: i32) -> u16 {
        if layer != 0 {
            return 0;
        }
        if y >= SIDE as i32 {
            // A sprite counts its tiles downwards first.
            let sign = SIGNS.0.get(x as usize / 2);
            return sign.map_or(0, |(_, tile)| 0x8000 | (tile + (x & 1) * 2 + (y & 1)) as u16);
        }
        chunk_cell(c.ram, (y >> 4) * 16 + (x >> 4), x, y) as u16
    }

    fn behind_all(&self) -> Option<u16> {
        Some(BEHIND)
    }

    fn palette(&self, c: &Console) -> [u16; 64] {
        std::array::from_fn(|n| if n == 0 { BEHIND } else { c.ram.u16(PALETTE + n as i32 * 2) as u16 })
    }

    /// The act's own lines change all the time; the players' does not.
    fn colours(&self, c: &Console) -> u32 {
        self.palette(c)[1..16].iter().map(|&colour| u32::from(colour)).sum()
    }
}

pub struct Ground {
    /// Another one is another picture.
    key: String,
    pub land: Arc<Land>,
    /// The y in the act of the picture's first row.
    pub top: i32,
}

pub struct Art {
    chunks: Builder<Chunks>,
    ground: Option<Ground>,
}

/// The name of a monitor's sign on the shelf.
pub fn sign(chunks: &Picture, holds: i32) -> String {
    format!("{} {holds}", chunks.key)
}

impl Art {
    /// `run`: a number that differs each time the program runs.
    pub fn new(run: u32) -> Art {
        Art { chunks: Builder::new(Chunks, Pace::default(), run), ground: None }
    }

    /// Called after every frame. True when all chunks were read anew.
    pub fn after_frame(&mut self, c: &Console) -> bool {
        let before = self.chunks.picture().map(|p| p.key.clone());
        self.chunks.after_frame(c);
        self.chunks.picture().map(|p| &p.key) != before.as_ref()
    }

    pub fn reset(&mut self) {
        self.chunks.reset();
    }

    /// Puts the act together, unless it is there already.
    pub fn update(&mut self, m: &ActMap) {
        let Some(chunks) = self.chunks.picture() else { return };
        // On whole cells.
        let (top, bottom) = (m.top >> 3, (m.top + m.height + 7) >> 3);
        let (columns, rows) = ((m.width as usize).div_ceil(8), (bottom - top).max(0) as usize);
        let key = format!("{} {top} {columns}x{rows} {:08x}", chunks.key, fnv(m.chunks.iter().copied()));
        if self.ground.as_ref().is_some_and(|g| g.key == key) {
            return;
        }
        let land = chunks.land.arranged(columns, rows, |x, y| {
            let y = y + top as usize;
            match m.chunks[(y / CELLS & 15) * 128 + (x / CELLS & 127)] as usize {
                0 => CLEAR,
                n => [n % 16 * CELLS + x % CELLS, n / 16 * CELLS + y % CELLS],
            }
        });
        self.ground = land.map(|land| Ground { key, land: Arc::new(land), top: top * 8 });
    }

    pub fn ground(&self) -> Option<&Ground> {
        self.ground.as_ref()
    }

    pub fn chunks(&self) -> Option<&Picture> {
        self.chunks.picture()
    }

    pub fn pictures(&self, shelf: &mut Shelf<Ask>) {
        let Some(chunks) = self.chunks.picture() else { return };
        for (n, (holds, _)) in SIGNS.0.iter().enumerate() {
            shelf.add(&sign(chunks, *holds), 16, 16, |x, y| chunks.land.pixel(n * 16 + x, SIDE * 8 + y));
        }
    }
}

const _: () = assert!(CHUNK as usize == CELLS * 8);
