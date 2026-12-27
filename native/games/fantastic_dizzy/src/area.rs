// SPDX-License-Identifier: GPL-3.0-only
//! The areas. A table in the cartridge has a record of 52 bytes for each of the 50; its long words are offsets from the
//! table:
//!
//! * +$00 the area's tiles, in a packing of the game's own (`art`),
//! * +$04 its cells, 16 name-table words each, 4 by 4, column by column; packed,
//! * +$14 its layout, packed: three layers of a byte for each cell, columns of 6 from top to bottom. The first is what
//!   plane A shows,
//! * +$18 the colours of palette line 0,
//! * +$24 its stars and fruit (`pickups`),
//! * +$2C its width in cells of 32 pixels. Every area is 6 cells high.
//!
//! The game unpacks cells and layout into work RAM as an area loads (routines at $1112 and $1092).

use shared::Bytes;

const TABLE: i32 = 0x1877c;
const RECORD: i32 = 0x34;
pub const COUNT: i32 = 50;
/// The height of every area: in cells, in tiles and in pixels.
pub const ROWS: i32 = 6;
pub const TILES_HIGH: i32 = ROWS * 4;
pub const HEIGHT: i32 = ROWS * 32;

/// Work RAM: the area Dizzy is in, and the width in cells of the one loaded.
pub const AREA: i32 = 0x80c2;
pub const LOADED_WIDTH: i32 = 0x8048;
/// The picture's left edge shows the pixel after this one.
pub const CAMERA_X: i32 = 0x8044;
/// 1 in play; 0 on the title, the story card and the menu of the challenges.
pub const IN_PLAY: i32 = 0x8031;

/// Where one of the record's parts lies in the cartridge.
pub fn part(rom: &[u8], area: i32, field: i32) -> i32 {
    TABLE + rom.address(TABLE + area * RECORD + field)
}

/// An area's width in cells; None for a number that is no area's.
pub fn width(rom: &[u8], area: i32) -> Option<i32> {
    (0..COUNT).contains(&area).then(|| rom.u16(TABLE + area * RECORD + 0x2c)).filter(|&width| width > 0)
}

/// The area in play, once it is loaded, and its width.
pub fn loaded(rom: &[u8], ram: &[u8]) -> Option<(i32, i32)> {
    let area = ram.u16(AREA);
    width(rom, area).filter(|&width| width == ram.u16(LOADED_WIDTH)).map(|width| (area, width))
}

/// An area as plane A shows it.
pub struct Layout {
    /// In tiles.
    pub width: i32,
    cells: Vec<u8>,
    words: Vec<u8>,
}

impl Layout {
    /// None for area 44, whose record points at no packed layout.
    pub fn read(rom: &[u8], area: i32) -> Option<Layout> {
        let width = width(rom, area)?;
        let mut cells = explode(rom, part(rom, area, 0x14))?;
        let mut words = explode(rom, part(rom, area, 0x04))?;
        cells.get((width * ROWS) as usize - 1)?;
        match area {
            // The game changes these after unpacking: four cells ($10E2), and the palette line of the first 21 ($1132).
            40 => [(0x08, 0x20), (0x0e, 0x21), (0x2c, 0x1e), (0x32, 0x1f)].into_iter().for_each(|(at, cell): (usize, u8)| cells[at] = cell),
            9 | 44 => words.iter_mut().take(21 * 32).step_by(2).for_each(|high| *high |= 0x60),
            _ => {}
        }
        Some(Layout { width: width * 4, cells, words })
    }

    pub fn entry(&self, x: i32, y: i32) -> i32 {
        let cell = self.cells.u8((x >> 2) * ROWS + (y >> 2));
        self.words.u16(cell * 32 + ((x & 3) * 4 + (y & 3)) * 2)
    }
}

/// Unpacks a block of the Amiga's Imploder as the routine at $BF08 does. It has a header of 12 bytes ("IMP!", the length
/// unpacked, the length packed), a stream that is read from its end to its beginning, and 46 bytes after that: the 12 that
/// the header took the place of, the first run of plain bytes, the first byte of bits, and a table of distances and their
/// lengths in bits. None where there is no sound one.
fn explode(rom: &[u8], at: i32) -> Option<Vec<u8>> {
    let block = rom.get(at as usize..)?;
    if !block.starts_with(b"IMP!") {
        return None;
    }
    let (long, packed) = (block.u32(4) as usize, block.u32(8) as usize);
    let rest = block.get(packed..)?.get(..46)?;
    let mut from = block[..packed].to_vec();
    for (to, part) in from.chunks_mut(4).zip([8, 4, 0]) {
        to.copy_from_slice(&rest[part..part + 4]);
    }
    if rest.u16(16) & 0x8000 == 0 {
        from.pop();
    }
    let mut bits = Bits { from, byte: rest[17] };
    let table = &rest[18..];
    let mut out = vec![0; long];
    let mut to = long;
    let mut plain = rest.u32(12) as usize;
    loop {
        for _ in 0..plain {
            to = to.checked_sub(1)?;
            out[to] = bits.from.pop()?;
        }
        if to == 0 {
            return Some(out);
        }
        // How many bytes are repeated, and which of four columns the tables are read in.
        let (count, kind) = bits.count()?;
        const BASES: [usize; 4] = [6, 10, 10, 18];
        const LENGTHS: [u32; 12] = [1, 1, 1, 1, 2, 3, 3, 4, 4, 5, 7, 14];
        let (base, row) = match bits.row()? {
            0 => (0, 0),
            1 => (2, 4),
            row => (BASES[kind], row * 4),
        };
        plain = base + bits.number(LENGTHS[row + kind])?;
        let row = bits.row()?;
        let base = if row == 0 { 0 } else { table.s16((row as i32 - 1) * 8 + kind as i32 * 2) };
        let far = 1 + base as isize + bits.number(table[16 + row * 4 + kind] as u32)? as isize;
        let mut again = to.checked_add_signed(far)?;
        for _ in 0..count {
            to = to.checked_sub(1)?;
            again = again.checked_sub(1)?;
            out[to] = *out.get(again)?;
        }
    }
}

struct Bits {
    /// Read from its end.
    from: Vec<u8>,
    /// The bits not used yet, the next one highest, and a 1 after the last.
    byte: u8,
}

impl Bits {
    fn bit(&mut self) -> Option<bool> {
        let out = self.byte & 0x80 != 0;
        self.byte <<= 1;
        if self.byte != 0 {
            return Some(out);
        }
        // That was the 1 after the last.
        let next = self.from.pop()?;
        self.byte = next << 1 | u8::from(out);
        Some(next & 0x80 != 0)
    }

    fn number(&mut self, bits: u32) -> Option<usize> {
        (0..bits).try_fold(0, |n, _| Some(n << 1 | usize::from(self.bit()?)))
    }

    /// 0, 1 or 2, as the bits 0, 10 and 11.
    fn row(&mut self) -> Option<usize> {
        Some(if self.bit()? { 1 + usize::from(self.bit()?) } else { 0 })
    }

    /// How many bytes are repeated, and in which column of the tables this kind is.
    fn count(&mut self) -> Option<(usize, usize)> {
        for kind in 0..4 {
            if !self.bit()? {
                return Some((kind + 2, kind));
            }
        }
        let more = if self.bit()? { (self.from.pop()? as usize).wrapping_sub(1) & 0xff } else { self.number(3)? + 5 };
        Some((more + 1, 3))
    }
}
