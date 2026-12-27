// SPDX-License-Identifier: GPL-3.0-only
//! What the cartridge gives the pages to draw with: the shapes of the land and the wrappings of the presents.

use super::read::CELLS;
use crate::far::PRESENT_PICTURES;
use crate::level::MAP_COLS;
use crate::sprites::{pieces, unpack};
use mdpages::ui::{Colour, Land};
use shared::Bytes;

/// Dots of the map to a square: each stands for 8 by 8 of the game's.
pub const FINE: (usize, usize) = (16, 8);
pub const PLAN: (usize, usize) = (19 * FINE.0, 26 * FINE.1);
const GROUND_TILES: i32 = 0x09_849c;
const ROAD_TILES: i32 = 0x09_fe9c;
/// One byte for each tile: what walking on it is like (ROM $00E8BC).
const TILE_LAND: i32 = 0x0a_df8e;
const GROUNDS: usize = 128;
const ROADS: usize = 16;
const NONE: u8 = 0;

/// Open space, grass, sand, road, the rock under an island's edge, water.
const COLOURS: [u32; 7] = [0, 0x232a56, 0x3f9a3c, 0xe0a03c, 0xa9a9b4, 0x7a4a2c, 0x2b62d3];

/// The land of every kind of square, dot by dot, as numbers into `COLOURS`: the 128 grounds, then the 16 roads laid
/// over them.
pub fn shapes(rom: &[u8]) -> Vec<u8> {
    let kind = |tile: i32| match rom.u8(TILE_LAND + (tile & 0x7ff)) {
        0x90.. => 1,
        0x80.. => 6,
        0x40.. => 5,
        0x30.. => 4,
        0x20.. => 3,
        _ => 2,
    };
    let square = FINE.0 * FINE.1;
    let mut out: Vec<u8> = (0..GROUNDS * square).map(|i| kind(rom.u16(GROUND_TILES + i as i32 * 2))).collect();
    out.resize((GROUNDS + ROADS) * square, NONE);
    for i in square..ROADS * square {
        let tile = rom.u16(ROAD_TILES + (i - square) as i32 * 2);
        if tile != 0 {
            out[GROUNDS * square + i] = kind(tile);
        }
    }
    out
}

/// The map of a level from the words of its squares; what is not seen stays black.
pub fn draw(shapes: &[u8], words: &[Option<u16>]) -> Option<Land> {
    debug_assert_eq!(words.len(), CELLS);
    Land::from_picture(PLAN.0, PLAN.1, |x, y| {
        let cell = y / FINE.1 * MAP_COLS as usize + x / FINE.0;
        let Some(word) = words.get(cell).copied().flatten() else { return [7, 6, 15, 255] };
        let (x, y) = (x % FINE.0, y % FINE.1);
        // Bit 7 mirrors the ground, bit 12 the road.
        let at = |shape: usize, mirrored: bool| {
            let x = if mirrored { FINE.0 - 1 - x } else { x };
            shapes.get((shape * FINE.1 + y) * FINE.0 + x).copied().unwrap_or(NONE)
        };
        let road = (word >> 8) as usize & 15;
        let mut kind = if road != 0 { at(GROUNDS + road, word & 0x1000 != 0) } else { NONE };
        if kind == NONE {
            kind = at(word as usize & 0x7f, word & 0x80 != 0);
        }
        let [_, r, g, b] = COLOURS[kind as usize].to_be_bytes();
        [r, g, b, 255]
    })
}

pub const WRAP_SIDE: usize = 24;
pub type Picture = Vec<Colour>;
/// The colours in play: four lines of 16 (ROM).
const PALETTE: i32 = 0x09_80c8;

pub fn wrap_name(n: i32) -> String {
    format!("wrap-{n}")
}

/// The pictures of the 28 wrappings, each in the middle of a square.
pub fn wrappings(rom: &[u8]) -> Vec<Picture> {
    let colour = |n: i32| {
        let c = rom.u16(PALETTE + n * 2);
        [1, 5, 9].map(|shift| (c >> shift & 7) as u8 * 34)
    };
    (0..28)
        .map(|n| {
            let mut picture = vec![[0; 4]; WRAP_SIDE * WRAP_SIDE];
            let Some(piece) = pieces(rom, rom.u32(PRESENT_PICTURES + n * 4), false).next() else { return picture };
            let (w, h) = (piece.width as usize, piece.height as usize);
            let Some(tiles) = unpack(rom, piece.tiles, w * h, piece.flags).filter(|_| w <= 3 && h <= 3) else { return picture };
            let (left, top) = ((WRAP_SIDE - w * 8) / 2, (WRAP_SIDE - h * 8) / 2);
            for y in 0..h * 8 {
                for x in 0..w * 8 {
                    let two = tiles[((x / 8) * h + y / 8) * 32 + (y % 8) * 4 + (x % 8) / 2];
                    let c = if x % 2 == 1 { two & 15 } else { two >> 4 };
                    if c != 0 {
                        let [r, g, b] = colour((piece.flags & 3) * 16 + c as i32);
                        picture[(top + y) * WRAP_SIDE + left + x] = [r, g, b, 255];
                    }
                }
            }
            picture
        })
        .collect()
}
