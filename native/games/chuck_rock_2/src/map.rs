// SPDX-License-Identifier: GPL-3.0-only
//! The two layers of a stage as the game keeps them in work RAM: numbers of blocks, each block two cells by two, whose
//! table the game unpacks into work RAM too. The routines read are the ones that draw a column of the ground ($202C0) and
//! a row of the far layer ($20158).

use mdengine::vdp::Vdp;
use shared::Bytes;

/// The block table's address; the far layer's blocks begin FAR_BLOCKS after it.
const BLOCKS: i32 = 0x03e2;
const FAR_BLOCKS: i32 = 0xf00;
/// The ground: a word a block. Whatever breaks is changed here too.
const GROUND: i32 = 0x6ac6;
/// Its size in blocks, with the border.
const ACROSS: i32 = 0x0b20;
const DOWN: i32 = 0x0b22;
/// Seven blocks stand round the stage on every side, where the camera never goes.
pub const EDGE: i32 = 7;
/// The far layer: a byte a block, 32 a row. It goes round every 512 pixels.
const FAR: i32 = 0x5cc6;
const FAR_DOWN: i32 = 224;

pub const CAMERA_X: i32 = 0x0b2c;
pub const CAMERA_Y: i32 = 0x0b2a;
pub const FAR_Y: i32 = 0x0b34;
/// How far the far layer goes down with the camera: bits to shift, or below 0 a rule of its own.
pub const FAR_SHIFT: i32 = 0x0b18;
/// The rule of the dark cave: the far layer lies in front, black but for the light round Chuck Junior.
pub const DARK: i32 = -4;
/// Cells of the picture that may differ from the map.
const DIFFERENT: usize = 60;

/// The code this was read from.
const CODE: [(i32, u32); 12] = [
    (0x21122, 0x49ed0cf0),
    (0x218a2, 0x0c6d0022),
    (0x21492, 0x024301ff),
    (0x21594, 0x024401ff),
    (0x2165c, 0x024401ff),
    (0x21704, 0x024401ff),
    (0x214c6, 0x4a6c0042),
    (0x202d2, 0x286d03e2),
    (0x2016a, 0x286d03e2),
    (0x28962, 0x45faffa4),
    (0x29940, 0x226d0aac),
    (0x29904, 0xbc680002),
];

/// False for a copy whose code lies elsewhere or was changed there.
pub fn same_code(rom: &[u8]) -> bool {
    CODE.iter().all(|&(at, code)| rom.u32(at) == code)
}

/// Work RAM as its low 16 bits.
pub fn word(ram: &[u8], at: i32) -> i32 {
    ram.u8(at & 0xffff) << 8 | ram.u8((at + 1) & 0xffff)
}

pub fn signed(ram: &[u8], at: i32) -> i32 {
    i32::from(word(ram, at) as i16)
}

/// A word at a full address, in the cartridge or in work RAM.
pub fn at(ram: &[u8], rom: &[u8], address: u32) -> i32 {
    let address = address & 0xff_ffff;
    if address >= 0xff_0000 {
        word(ram, address as i32)
    } else {
        rom.get(address as usize..address as usize + 2).map_or(0, |w| w.u16(0))
    }
}

/// The stage's sizes and where its blocks are.
#[derive(Clone, Copy, Default)]
pub struct Ground {
    /// The stage in pixels, without its border.
    pub width: i32,
    pub height: i32,
    across: i32,
    down: i32,
    table: u32,
}

impl Ground {
    /// None when the sizes are not a stage's.
    pub fn read(ram: &[u8]) -> Option<Ground> {
        let (across, down) = (word(ram, ACROSS), word(ram, DOWN));
        let table = (word(ram, BLOCKS) as u32) << 16 | word(ram, BLOCKS + 2) as u32;
        let ground = Ground { width: (across - 2 * EDGE) * 16, height: (down - 2 * EDGE) * 16, across, down, table };
        // The border under the longest stage does not fit into work RAM any more; nothing of it is asked for.
        (across >= 32 && down >= 28 && GROUND + across * (down - EDGE) * 2 <= 0x10000).then_some(ground)
    }

    fn cell(&self, ram: &[u8], rom: &[u8], blocks: i32, block: i32, x: i32, y: i32) -> i32 {
        let place = blocks + i32::from((block << 3) as i16) + (y & 1) * 4 + (x & 1) * 2;
        at(ram, rom, (self.table & 0xff_ffff).wrapping_add_signed(place))
    }

    /// The chip's entry for a cell of the ground, counted from the stage's first corner.
    pub fn entry(&self, ram: &[u8], rom: &[u8], x: i32, y: i32) -> i32 {
        let column = ((x >> 1) + EDGE).min(self.across - 1).max(0);
        let row = ((y >> 1) + EDGE).min(self.down - 1).max(0);
        self.cell(ram, rom, 0, word(ram, GROUND + (row * self.across + column) * 2), x, y)
    }

    /// True where plane A holds this ground for a picture that stands there.
    pub fn shown(&self, vdp: &Vdp, ram: &[u8], rom: &[u8], [x, y]: [i32; 2]) -> bool {
        let vram = &vdp.vram[..];
        let plane = (i32::from(vdp.reg[2]) & 0x38) << 10;
        let [x0, y0] = [(x + 7) >> 3, (y + 7) >> 3];
        let cells = (y0..y0 + 27).flat_map(|y| (x0..x0 + 39).map(move |x| (x, y)));
        let differs = |&(x, y): &(i32, i32)| self.entry(ram, rom, x, y) != vram.u16(plane + (y & 31) * 128 + (x & 63) * 2);
        cells.filter(differs).nth(DIFFERENT).is_none()
    }
}

/// The far layer of the stage on the screen.
#[derive(Clone, Copy)]
pub struct Far {
    /// The last cell row that the console's picture can show.
    end: i32,
    /// By row of blocks: only the console's 320 pixels are drawn and the rest is empty.
    one_picture: [bool; (FAR_DOWN / 2) as usize],
}

impl Default for Far {
    fn default() -> Self {
        Far { end: FAR_DOWN, one_picture: [false; (FAR_DOWN / 2) as usize] }
    }
}

impl Far {
    /// `pixels`: how far down the layer goes, as the console's picture never shows more of it. `still`: it does not go
    /// sideways, so it may be one picture wide.
    pub fn read(ram: &[u8], pixels: i32, still: bool) -> Far {
        let mut far = Far { end: ((pixels + 7) >> 3).clamp(28, FAR_DOWN), ..Far::default() };
        for (row, one) in (0..).zip(&mut far.one_picture) {
            let block = |i: i32| ram.u8((FAR + row * 32 + i) & 0xffff);
            let empty = block(20);
            *one = still && (21..32).all(|i| block(i) == empty) && (0..20).any(|i| block(i) != empty);
        }
        far
    }

    /// Past its first and last row, and beside a row of one picture, the layer goes on as its reflection.
    pub fn entry(&self, ground: &Ground, ram: &[u8], rom: &[u8], x: i32, y: i32) -> i32 {
        let end = self.end;
        let down = if y < 0 { -1 - y } else if y >= end { 2 * end - 1 - y } else { y };
        let mut across = x & 63;
        let turned = across >= 40 && self.one_picture.get((down >> 1) as usize) == Some(&true);
        if turned {
            across = if across < 52 { 79 - across } else { 63 - across };
        }
        let block = ram.u8((FAR + (down >> 1) * 32 + (across >> 1)) & 0xffff);
        let entry = ground.cell(ram, rom, FAR_BLOCKS, block, across, down);
        entry ^ (if turned { 0x800 } else { 0 } | if down == y { 0 } else { 0x1000 })
    }
}
