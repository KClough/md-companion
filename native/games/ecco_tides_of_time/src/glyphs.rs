// SPDX-License-Identifier: GPL-3.0-only
//! The key and barrier glyphs of a level, and what has become of them.
//!
//! The long at $FFDCBC is the address of a word for each block of 128 pixels, its offset into the data at the long at
//! $FFDCC0, or negative. There lies a count, then the things placed in the block: a sort, a number, flags, and the place in
//! the block in steps of 8 pixels, a digit each. The table of sorts, $20 bytes each, is named by the long at ROM $5CBA: the
//! routine at +4, an entry's length at +$C, and at +$D the row of the made table.
//!
//! Sort $13 is a key glyph and sort $14 a barrier. A thing near the picture has a record of $80 bytes, in the eight lists at
//! $FFCFB4: +$C its routine, +$12 its number, +$13 its sort, +$15 not 0 while it rings from a song, +$7A not 0 once the
//! barrier was opened and sinks away. The made table at $FFB014 has a bit for each number: set while the thing has a record,
//! and left set when an opened barrier is gone (ROM $959C8). A barrier with its bit set and no record is open for good.
//!
//! A barrier that pushes Ecco back does it through a record of sort $FE with the routine $A6E24 and the barrier's number, and
//! a key glyph gives its song through one with $A6FDE or $A6F62. Bit 5 of the byte at $FFAA15 is the key song, held until
//! it opens a barrier.

use crate::level::{Tides, CAMERA};
use crate::messages::{FIRST_RECORD, RECORDS, RECORD_BYTES};
use shared::ecco::{Ecco, SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::Bytes;

const KEY: i32 = 0x13;
const BARRIER: i32 = 0x14;
const GLYPH_ROUTINE: i32 = 0xa6c4a;
const EFFECT: i32 = 0xfe;
const PUSH_ROUTINE: i32 = 0xa6e24;
const KEY_ROUTINES: [i32; 2] = [0xa6fde, 0xa6f62];
const SORTS: i32 = 0x5cba;
const SORT_BYTES: i32 = 0x20;
const BLOCK_TABLE: i32 = 0xdcbc;
const BLOCK_DATA: i32 = 0xdcc0;
const BLOCK_COUNT: i32 = 0xdcc4;
const BLOCKS_WIDE: i32 = 0xae52;
const MADE: i32 = 0xb014;
const LISTS: i32 = 0xcfb4;
const ECCO_FLAGS: i32 = 0xaa15;
const KEY_HELD: i32 = 0x20;

/// The first words of the routines this and `messages` were read from. Another cartridge gets no marks.
static EXPECT: &[(i32, i32)] = &[
    (0x9f19c, 0x08ea),
    (0x9f19e, 0x0005),
    (0x8543a, 0x08aa),
    (0x8543c, 0x0005),
    (0x9ea56, 0x1568),
    (0x9eab6, 0x116a),
    (0x96380, 0x48e7),
    (0x923f2, 0x7201),
    (0xbbe16, 0x41f9),
    (0xbbe1a, 0x6534),
    (0xbbe2e, 0x0038),
    (0xbbe30, 0x0070),
    (0xbc21a, 0x48e7),
    (0xbc222, 0x1638),
    (0xbc224, 0xa9df),
    (0xbc26c, 0x0038),
    (0xbc26e, 0x0070),
    (0xbb6d8, 0x48e7),
    (0xbb6da, 0x1c30),
    (0xbb70c, 0x0c12),
    (0xbb70e, 0x000b),
    (0xbb7aa, 0x0c10),
    (0xbb7ac, 0x002a),
    (0xbc070, 0x45f8),
    (0xbc072, 0xd448),
];

pub fn is_known(rom: &[u8]) -> bool {
    let sort = |n: i32| rom.address(SORTS) + n * SORT_BYTES;
    let is_glyph = |n: i32| rom.address(sort(n) + 4) == GLYPH_ROUTINE && rom.u8(sort(n) + 0xc) == 5;
    EXPECT.iter().all(|&(at, word)| rom.u16(at) == word) && is_glyph(KEY) && is_glyph(BARRIER)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Glyph {
    pub number: i32,
    pub is_key: bool,
    /// In the level, in pixels.
    pub at: [i32; 2],
}

impl Glyph {
    /// Its number in the players' records.
    pub fn slot(&self) -> i32 {
        slot(self.is_key, self.number)
    }
}

fn slot(is_key: bool, number: i32) -> i32 {
    (is_key as i32) << 8 | number
}

/// The glyphs of the level in memory, in the order of its blocks.
pub fn placed(rom: &[u8], ram: &[u8]) -> Vec<Glyph> {
    let (table, data) = (ram.u32(BLOCK_TABLE), ram.u32(BLOCK_DATA));
    let (count, wide) = (ram.u16(BLOCK_COUNT), ram.u16(BLOCKS_WIDE));
    if table == 0 || data == 0 || !(1..=0x4000).contains(&count) || !(1..=256).contains(&wide) {
        return Vec::new();
    }
    let sorts = rom.address(SORTS);
    let byte = |at: u32| if at >> 24 == 0xff { ram.u8((at & 0xffff) as i32) } else { rom.u8((at & 0xff_ffff) as i32) };
    let mut out = Vec::new();
    for block in 0..count {
        let at = table.wrapping_add(block as u32 * 2);
        let offset = byte(at) << 8 | byte(at.wrapping_add(1));
        if offset & 0x8000 != 0 {
            continue;
        }
        let mut at = data.wrapping_add(offset as u32);
        let things = byte(at);
        at = at.wrapping_add(1);
        for _ in 0..things {
            let sort = byte(at);
            let length = rom.u8(sorts + sort * SORT_BYTES + 0xc);
            if length == 0 || things > 64 {
                return Vec::new();
            }
            if sort == KEY || sort == BARRIER {
                let (number, place) = (byte(at.wrapping_add(1)), byte(at.wrapping_add(3)));
                let at = [block % wide * 128 + (place >> 4) * 8, block / wide * 128 + (place & 15) * 8];
                out.push(Glyph { number, is_key: sort == KEY, at });
            }
            at = at.wrapping_add(length as u32);
        }
    }
    out
}

/// What the records in memory say of the glyphs.
#[derive(Default)]
pub struct Records {
    /// The address of each glyph's record, by its slot.
    glyphs: Vec<(i32, i32)>,
    /// Slots of the barriers that push Ecco back and of the key glyph that gives its song.
    touched: Vec<i32>,
}

impl Records {
    pub fn read(ram: &[u8]) -> Records {
        let mut out = Records::default();
        for list in 0..8 {
            let mut at = ram.u16(LISTS + list * 4 + 2);
            for _ in 0..RECORDS {
                if !(FIRST_RECORD..FIRST_RECORD + RECORDS * RECORD_BYTES).contains(&at) {
                    break;
                }
                let (routine, number, sort) = (ram.address(at + 0xc), ram.u8(at + 0x12), ram.u8(at + 0x13));
                if routine == GLYPH_ROUTINE && (sort == KEY || sort == BARRIER) {
                    out.glyphs.push((slot(sort == KEY, number), at));
                } else if sort == EFFECT && (routine == PUSH_ROUTINE || KEY_ROUTINES.contains(&routine)) {
                    out.touched.push(slot(routine != PUSH_ROUTINE, number));
                }
                at = ram.u16(at + 2);
            }
        }
        out
    }

    fn of(&self, glyph: &Glyph) -> Option<i32> {
        self.glyphs.iter().rfind(|g| g.0 == glyph.slot()).map(|g| g.1)
    }

    /// The game has opened this barrier.
    pub fn is_open(&self, rom: &[u8], ram: &[u8], glyph: &Glyph) -> bool {
        let made = || {
            let row = rom.u8(rom.address(SORTS) + BARRIER * SORT_BYTES + 0xd);
            ram.u8(MADE + row * 0x20 + (glyph.number >> 3)) >> (glyph.number & 7) & 1 != 0
        };
        !glyph.is_key && self.of(glyph).map_or_else(made, |at| ram.u8(at + 0x7a) != 0)
    }

    /// It is on the console's picture.
    pub fn is_shown(&self, ram: &[u8], glyph: &Glyph) -> bool {
        self.of(glyph).is_some_and(|at| {
            let [x, y] = [0, 1].map(|n| ram.s16(at + 0x24 + n as i32 * 4) - ram.s16(CAMERA[n]));
            (0..SCREEN_WIDTH).contains(&x) && (0..SCREEN_HEIGHT).contains(&y)
        })
    }

    /// The game shows what it is: the barrier pushes Ecco back or rings, the key glyph gives its song.
    pub fn is_met(&self, ram: &[u8], glyph: &Glyph) -> bool {
        let rings = || !glyph.is_key && self.of(glyph).is_some_and(|at| ram.u8(at + 0x15) != 0);
        self.touched.contains(&glyph.slot()) || rings()
    }
}

/// Ecco has a key song.
pub fn is_key_held(ram: &[u8]) -> bool {
    ram.u8(ECCO_FLAGS) & KEY_HELD != 0
}

/// Names the level in memory and its glyphs in the players' records.
pub fn level_name(ram: &[u8], glyphs: &[Glyph]) -> String {
    let words: Vec<String> = Tides::level_key(ram).iter().map(|n| format!("{n:x}")).collect();
    let glyph = |g: &Glyph| format!("{}{:x}{:04x}{:04x}", if g.is_key { 'k' } else { 'b' }, g.number, g.at[0], g.at[1]);
    format!("{}:{}", words.join("."), glyphs.iter().map(glyph).collect::<String>())
}
