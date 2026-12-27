// SPDX-License-Identifier: GPL-3.0-only
//! The whole track as the game holds it in work RAM: two layers of 96 by 114 blocks, four tiles each, that name rows of
//! tiles in the cartridge (or, where a mine, oil, money or a repair kit lies, in work RAM).

use shared::Bytes;

const ACROSS: i32 = 96;
pub const TILES_ACROSS: i32 = ACROSS * 4;
/// The map has one row more, which the game never draws ($A28A).
pub const TILES_DOWN: i32 = 114;
/// The planet's own list of blocks (a pointer); four of them are the bare ground the game draws past the ends of the
/// track ($A284). Which two it takes hangs on a row it looked up before for something else; here they lie in order.
const BLOCKS: i32 = 0x0450;
const BARE: i32 = 4;
/// The layer in front, and the ground.
const LAYERS: [i32; 2] = [0x0458, 0x5a98];
/// Where the cartridge's rows of four tiles begin (a pointer).
const ROWS: i32 = 0x0454;
const OWN_ROWS: i32 = 0xb0d8;
const OWN: i32 = 0x4000;
const LIES: i32 = 0x8000;
/// The first of eight tiles, two for each thing that lies about ($F07E): oil, a mine, money, a repair kit.
const THINGS: i32 = 0x3f7;
const KINDS: [&str; 4] = ["oil", "mine", "cash", "fix"];

/// What the game would put in its plane at a tile of the track, as its own drawing does ($A36A).
pub fn tile_at(rom: &[u8], ram: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    let tiles = (ram.u32(ROWS) & 0xff_ffff) as i32;
    if x < 0 || y < 0 || x >= TILES_ACROSS || y >= TILES_DOWN {
        let blocks = (ram.u32(BLOCKS) & 0xff_ffff) as i32;
        return rom.u16(tiles + (rom.u16(blocks + BARE + (y & 3) * 2) & 0x7ff8) + (x & 3) * 2);
    }
    let block = ram.u16(LAYERS[layer] + (y * ACROSS + (x >> 2)) * 2);
    let at = (block & 0x3ff8) + (x & 3) * 2;
    if block & OWN != 0 {
        ram.u16(OWN_ROWS + at)
    } else {
        rom.u16(tiles + at)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Thing {
    pub kind: &'static str,
    /// Its middle in pixels of the track's picture.
    pub x: i32,
    pub y: i32,
}
say::fields!(Thing { kind, x, y });

fn kind_of(tile: i32) -> i32 {
    if tile & LIES != 0 {
        (tile & 0x7ff) - THINGS
    } else {
        -1
    }
}

/// Everything lying on the track.
pub fn things(ram: &[u8]) -> Vec<Thing> {
    let mut out = Vec::new();
    for i in 0..ACROSS * TILES_DOWN {
        let block = ram.u16(LAYERS[1] + i * 2);
        if block & OWN == 0 {
            continue;
        }
        for k in 0..4 {
            let kind = kind_of(ram.u16(OWN_ROWS + (block & 0x3ff8) + k * 2));
            // Two tiles each; the left one stands for both.
            if (0..8).contains(&kind) && kind & 1 == 0 {
                out.push(Thing { kind: KINDS[kind as usize >> 1], x: ((i % ACROSS) * 4 + k + 1) * 8, y: i / ACROSS * 8 + 4 });
            }
        }
    }
    out
}

/// The same tile without what lies on it: the ground two tiles to the left.
pub fn ground_at(rom: &[u8], ram: &[u8], layer: usize, x: i32, y: i32) -> i32 {
    let mut at = x;
    while at >= 0 {
        let tile = tile_at(rom, ram, layer, at, y);
        if layer != 1 || !(0..=7).contains(&kind_of(tile)) {
            return tile;
        }
        at -= 2;
    }
    0
}
