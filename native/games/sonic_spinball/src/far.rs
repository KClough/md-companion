// SPDX-License-Identifier: GPL-3.0-only
//! What stands outside the console's picture. The game makes every flipper, enemy, emerald and ring of a table when the table
//! begins, and moves them wherever they are; only then it leaves out what its own picture does not show ($D7CCC, piece by
//! piece). The pieces it left out are laid out here in the same way, from the same lists.

use crate::status::{RINGS, RING_COUNT};
use shared::Bytes;
use widescreen::{Bank, Margins, Sprite};

/// 256 things of 64 bytes, and 256 pictures of 44 bytes, one for each (the thing's long word at $3A names it).
const THINGS: i32 = 0xad24;
const RECORDS: i32 = 0x10a8;
/// The four stages of a ring's turning, their tiles and sideways steps.
const RING_STAGE: i32 = 0xf200;
const RING_ORDER: i32 = 0xd3b2a;
const RING_STEP: i32 = 0xd3b44;
const RING_TILES: i32 = 0xee74;
/// The camera the next picture is made for.
const NEXT: [i32; 2] = [0x5754, 0x55aa];
const HIDDEN: i32 = 0x3fff;
/// The next picture is done and waits for the chip ($D845C).
pub const DONE: u32 = 0xd84d8;

pub fn is_known(rom: &[u8]) -> bool {
    rom.u32(DONE as i32) == 0x7001_b151 && rom.u32(0xd7ccc) == 0x4e56_ffe8
}

/// A piece waiting for its picture.
struct Piece {
    /// Without a tile, unless it is a ring's: those are in video memory all the time.
    sprite: Sprite,
    /// Where its pixels are in the cartridge, bytes in a row of them, and rows.
    pixels: Option<[i32; 3]>,
    order: i32,
}

#[derive(Default)]
pub struct Far(Vec<Piece>);

/// A console's memory while the lists are read.
struct Lists<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
    margins: Margins,
    camera: [i32; 2],
    found: Vec<Piece>,
}

impl Far {
    /// Reads the lists for a picture with these margins, as the game has finished them.
    pub fn collect(&mut self, rom: &[u8], ram: &[u8], margins: Option<Margins>) {
        self.0.clear();
        let Some(margins) = margins else { return };
        let mut lists = Lists { rom, ram, margins, camera: NEXT.map(|at| ram.s16(at)), found: std::mem::take(&mut self.0) };
        lists.things();
        lists.rings();
        // In front as the game's own list has it: the higher number first.
        lists.found.sort_by_key(|piece| -piece.order);
        self.0 = lists.found;
    }

    pub fn put(&self, rom: &[u8], bank: &mut Bank, out: &mut Vec<Sprite>) {
        out.clear();
        for piece in &self.0 {
            let tile = match piece.pixels {
                None => Some(0),
                Some(pixels) => bank.place(pixels[0] as u32, || Some(tiles(rom, pixels))),
            };
            out.extend(tile.map(|tile| Sprite { attr: piece.sprite.attr | tile, ..piece.sprite }));
        }
    }
}

/// The tiles of a piece, column by column, from the cartridge's plain rows of pixels.
fn tiles(rom: &[u8], [from, bytes, rows]: [i32; 3]) -> Vec<u8> {
    let down = (rows + 7) >> 3;
    let mut out = vec![0; (((bytes + 3) >> 2) * down * 32) as usize];
    for y in 0..rows {
        for x in 0..bytes {
            out[(((x >> 2) * down + (y >> 3)) * 32 + (y & 7) * 4 + (x & 3)) as usize] = rom.u8(from + y * bytes + x) as u8;
        }
    }
    out
}

impl Lists<'_> {
    fn is_near(&self, s: &Sprite) -> bool {
        let Margins { left, right, top, bottom } = self.margins;
        s.x < 320 + right && s.x + s.width() > -left && s.y < 224 + bottom && s.y + s.height() > -top
    }

    fn things(&mut self) {
        let ram = self.ram;
        for at in (0..256).map(|n| THINGS + n * 64) {
            let flags = ram.u16(at + 0x22);
            // Awake, or asleep because the camera is not in its part of the table ($D61EA).
            if ram.u16(at + 0x24) & 0xa000 == 0 || flags & 0x8000 != 0 {
                continue;
            }
            let record = ram.u16(at + 0x3c);
            let (art, frame) = (ram.address(record + 10), ram.u16(record + 8));
            let is_art = art > 0 && art < self.rom.len() as i32;
            if !is_art || frame == HIDDEN || frame & HIDDEN >= self.rom.u16(art) {
                continue;
            }
            // Some things hang on another one ($D656E).
            let on = THINGS + ram.u8(at + 6) * 64;
            let place = |n: i32| if flags & 0x400 != 0 { ram.s16(on + 8 + n) + ram.s16(at + 0x12 + n) } else { ram.s16(at + 8 + n) };
            let aside = ram.s16(at + 0x1e);
            let x = place(0) + if flags & 0x40 != 0 { -aside } else { aside } - self.camera[0];
            self.pieces(art, frame, record, [x, place(2) + ram.s16(at + 0x20) - self.camera[1]]);
        }
    }

    fn pieces(&mut self, art: i32, frame: i32, record: i32, [x, y]: [i32; 2]) {
        let (rom, ram) = (self.rom, self.ram);
        let index = frame & HIDDEN;
        let is_long = rom.u8(art + 3) & 2 != 0;
        let list = art + if is_long { rom.address(art + 4 + index * 4) } else { rom.u16(art + 4 + index * 2) };
        let count = rom.u16(list);
        let mut pixels = list + 4 + count * 6;
        let is_mirrored = frame & 0x8000 != 0;
        let attr = (ram.u16(record + 6) << 13 | (frame & 0xc000) >> if is_mirrored { 4 } else { 2 }) & 0xf800;
        for n in 0..count.min(20) {
            let at = list + 4 + n * 6;
            let (rows, bytes) = (rom.u8(at + 4), rom.u8(at + 5));
            let (across, down) = ((bytes + 3) >> 2, (rows + 7) >> 3);
            let mut sprite = Sprite { x: rom.s16(at), y: y + rom.s16(at + 2), size: (across - 1) << 2 | (down - 1), attr, bank: true };
            sprite.x = x + if is_mirrored { -sprite.x - across * 8 } else { sprite.x };
            // A piece with a sprite of its own is in the console's list already.
            if ram.u8(record + 14 + n) == 0xff && self.is_near(&sprite) {
                self.found.push(Piece { sprite, pixels: Some([pixels, bytes, rows]), order: ram.s16(record + 4) });
            }
            pixels += rows * bytes;
        }
    }

    /// Rings turn all together, on a list of their own ($FE784).
    fn rings(&mut self) {
        let (rom, ram) = (self.rom, self.ram);
        let stage = ram.u8(RING_STAGE) & 3;
        let attr = ram.u16(RING_TILES + rom.u8(RING_ORDER + stage) * 2);
        let aside = rom.s16(RING_STEP + stage * 2) - 8;
        for at in (0..ram.u8(RING_COUNT).min(81)).map(|n| RINGS + n * 8) {
            let record = RECORDS + ram.u8(at) * 44;
            let [x, y] = [ram.s16(at + 2) - self.camera[0] + aside, ram.s16(at + 4) - self.camera[1] - 16];
            let sprite = Sprite { x, y, size: 5, attr, bank: false };
            if ram.u8(at + 6) == 0 && ram.u8(record + 14) == 0xff && self.is_near(&sprite) {
                self.found.push(Piece { sprite, pixels: None, order: ram.s16(record + 4) });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rows_of_pixels_become_columns_of_tiles() {
        // Five bytes across are two tiles; nine rows are two as well.
        let rom: Vec<u8> = (0..45).collect();
        let tiles = tiles(&rom, [0, 5, 9]);
        assert_eq!((tiles.len(), &tiles[..8]), (4 * 32, &[0, 1, 2, 3, 5, 6, 7, 8][..]));
        assert_eq!((tiles[32], tiles[64], tiles[96]), (40, 4, 44));
    }
}
