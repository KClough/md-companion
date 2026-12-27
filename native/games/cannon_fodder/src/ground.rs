// SPDX-License-Identifier: GPL-3.0-only
//! The ground of a phase as the game would draw it: each square of the map in work RAM is the number of a picture of
//! 16 x 16 pixels in the cartridge, made of four tiles.

use shared::Bytes;

/// For each of the five kinds of land: its squares and tiles, and its colours.
const LAND: i32 = 0x41d8;
const COLOURS: i32 = 0x3d94;
const TILE_BYTES: i32 = 32;
/// The console's eight levels of a colour.
const LEVELS: [u32; 8] = [0, 34, 68, 102, 136, 170, 204, 238];

/// A square's picture: a byte a pixel, the number of one of the console's 64 colours.
pub fn square_picture(rom: &[u8], terrain: i32, number: i32) -> [u8; 256] {
    let land = rom.u32(LAND + terrain * 4) as i32;
    let tiles = land + 2 + rom.u16(land);
    let mut out = [0; 256];
    for part in 0..4 {
        let word = rom.u16(land + 2 + number * 8 + part * 2);
        let (at, line) = (tiles + (word & 0x7ff) * TILE_BYTES, ((word >> 13) & 3) * 16);
        for y in 0..8 {
            for x in 0..8 {
                let from = at + if word & 0x1000 != 0 { 7 - y } else { y } * 4;
                let column = if word & 0x800 != 0 { 7 - x } else { x };
                let two = rom.u8(from + (column >> 1));
                let dot = if column & 1 != 0 { two & 15 } else { two >> 4 };
                out[(((part >> 1) * 8 + y) * 16 + (part & 1) * 8 + x) as usize] = (line + dot) as u8;
            }
        }
    }
    out
}

/// The 64 colours of a kind of land as 0xRRGGBB.
pub fn land_colours(rom: &[u8], terrain: i32) -> Vec<u32> {
    let mut out = vec![0; 64];
    let mut at = rom.u32(COLOURS + terrain * 4) as i32;
    // Runs of colours: where one starts and how many it has, until a start that is none.
    loop {
        let first = rom.u16(at);
        if first >= 64 {
            return out;
        }
        let count = rom.u16(at + 2);
        at += 4;
        for colour in out.iter_mut().skip(first as usize).take(count as usize) {
            let c = rom.u16(at);
            let part = |shift: i32| LEVELS[((c >> shift) & 7) as usize];
            *colour = (part(1) << 16) | (part(5) << 8) | part(9);
            at += 2;
        }
    }
}
