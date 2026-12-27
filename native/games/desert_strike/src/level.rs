// SPDX-License-Identifier: GPL-3.0-only
//! The level, read from the cartridge. A campaign's level header names pieces and where they lie (`facts::Layout`). A
//! piece's header has its width and height in cells (+0, +2), at +$10 its form (2 words, $1A bytes) and at +$16 a long to
//! its cells. A byte-coded piece begins with an attribute word; the low six bits of a byte are its tile, bit 7 turns it
//! upside down and bit 6 sideways.
//!
//! The cells count from the first tile of a tile set plus the piece's word at +$1E. The piece's +$4 picks the set from a
//! list whose address is in work RAM. Bit 1 of the set record's first byte says that it is loaded on demand: then the long
//! at +6 points at the word of work RAM with its first tile, 0 while it is not loaded. Its tiles are packed in the ROM at
//! the long at +$1A.
//!
//! Small pieces the game copies over the terrain as play goes on are not in the header.

use crate::facts::*;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{h_scroll, nearest, plane_cell, v_scroll, Machine};

/// Added to an entry whose tile lies in the scene's own bank.
pub const BANKED: i32 = 0x10000;

pub struct Level {
    pub campaign: i32,
    /// In cells.
    pub width: i32,
    pub height: i32,
    /// An entry for each cell, row by row, -1 where no piece lies.
    pub cells: Vec<i32>,
    /// Whether the cell comes from a piece made of words: in Desert Strike the sea and the coast.
    pub words: Vec<bool>,
}

/// `n` bytes at `at` are in the ROM, past the vector table and the header.
pub fn in_rom(rom: &[u8], at: i32, n: i32) -> bool {
    at >= 0x200 && i64::from(at) + i64::from(n) <= rom.len() as i64
}

/// The offset of an address in work RAM.
pub fn in_ram(long: u32) -> Option<i32> {
    (long >> 16 == 0xff).then_some((long & 0xffff) as i32)
}

/// Which pieces a level is made of: each one's header and top-left cell.
pub struct Places {
    pub width: i32,
    pub height: i32,
    pub list: Vec<(i32, i32, i32)>,
}

/// The level header of a campaign, from 0.
pub fn header_of(rom: &[u8], facts: &LevelFacts, campaign: i32) -> Option<i32> {
    let header = (0..facts.campaigns).contains(&campaign).then(|| rom.address(facts.list + campaign * 4))?;
    in_rom(rom, header, 0x66).then_some(header)
}

pub fn placements(rom: &[u8], facts: &LevelFacts, header: i32) -> Option<Places> {
    let mut list = Vec::new();
    if facts.layout == Layout::Table {
        let [pieces, across, down] = [0, 2, 4].map(|at| rom.u16(header + at));
        let table = rom.address(header + 0x62);
        if pieces == 0 || pieces > 256 || across * down != pieces || !in_rom(rom, table, pieces * 16) {
            return None;
        }
        list.extend((0..pieces).map(|i| table + i * 16).map(|at| (rom.address(at), rom.u16(at + 6), rom.u16(at + 4))));
        return Some(Places { width: across * 64, height: down * 64, list });
    }
    let (height, width) = (rom.u16(header + 0xc), rom.u16(header + 0xe));
    let grid = rom.address(header + 0x5c);
    if width == 0 || height == 0 || width > 1024 || height > 1024 || !in_rom(rom, grid, 4) {
        return None;
    }
    let first = rom.address(grid);
    let (pw, ph) = (rom.u16(first), rom.u16(first + 2));
    if !in_rom(rom, first, 4) || pw == 0 || ph == 0 || width % pw != 0 || height % ph != 0 {
        return None;
    }
    let (columns, rows) = (width / pw, height / ph);
    if !in_rom(rom, grid, rows * columns * 4) {
        return None;
    }
    list.extend((0..rows * columns).map(|n| (rom.address(grid + n * 4), n % columns * pw, n / columns * ph)));
    Some(Places { width, height, list })
}

/// A piece of a level or a structure.
#[derive(Clone, Copy)]
pub struct Piece<'a> {
    rom: &'a [u8],
    pub width: i32,
    pub height: i32,
    /// Made of bytes, not words.
    pub bytes: bool,
    /// Added to its cells, with the place of its tile set.
    pub add: i32,
    data: i32,
    attribute: i32,
}

impl Piece<'_> {
    pub fn read(rom: &[u8], header: i32) -> Option<Piece<'_>> {
        if !in_rom(rom, header, 0x20) {
            return None;
        }
        let (width, height, form, data) = (rom.u16(header), rom.u16(header + 2), rom.u16(header + 0x10), rom.address(header + 0x16));
        let bytes = form == 0x1a;
        let long = i64::from(width) * i64::from(height);
        let long = if bytes { 2 + long } else { long * 2 };
        if !bytes && form != 2 || long > rom.len() as i64 || !in_rom(rom, data, long as i32) {
            return None;
        }
        let attribute = if bytes { rom.u16(data) } else { 0 };
        Some(Piece { rom, width, height, bytes, add: rom.u16(header + 0x1e), data, attribute })
    }

    /// A cell's entry before anything is added. Byte 0, which draws nothing of its own, gives 0.
    #[inline]
    pub fn cell(&self, x: i32, y: i32) -> i32 {
        let n = y * self.width + x;
        if !self.bytes {
            return self.rom.u16(self.data + n * 2);
        }
        match self.rom.u8(self.data + 2 + n) {
            0 => 0,
            c => (c & 0x3f | (c & 0x80) << 5 | (c & 0x40) << 5) + self.attribute,
        }
    }
}

/// The record of the tile set a piece names; `list` is the place in work RAM of the long to the list of sets.
pub fn set_record(ram: &[u8], rom: &[u8], list: i32, piece: i32) -> Option<i32> {
    let sets = ram.address(list);
    let at = sets.checked_add(rom.u16(piece + 4))?;
    let set = (sets >= 0x200 && in_rom(rom, at, 4)).then(|| rom.address(at))?;
    in_rom(rom, set, 10).then_some(set)
}

/// The first tile in video memory of the set a piece names; None while it is not loaded.
pub fn set_base(ram: &[u8], rom: &[u8], list: i32, piece: i32) -> Option<i32> {
    let set = set_record(ram, rom, list, piece)?;
    if rom.u8(set) & 2 == 0 {
        return Some(FIXED_BASE);
    }
    in_ram(rom.u32(set + 6)).map(|holder| ram.u16(holder)).filter(|&base| base != 0)
}

/// Where the tiles of a set that is not loaded lie in the scene's own bank, by the set's record.
pub type InBank<'a> = &'a mut dyn FnMut(i32) -> Option<i32>;

/// The whole level of a campaign. `now`: work RAM, which says where the tile sets are, with the list's place in it; without
/// it the level is as at a campaign's start.
pub fn read_level(rom: &[u8], facts: &LevelFacts, campaign: i32, now: Option<(&[u8], i32)>, bank: InBank) -> Option<Level> {
    if now.is_none() && facts.start.is_none() {
        return None;
    }
    let Places { width, height, list } = placements(rom, facts, header_of(rom, facts, campaign)?)?;
    let size = (width * height) as usize;
    let mut level = Level { campaign, width, height, cells: vec![-1; size], words: vec![false; size] };
    for (header, x0, y0) in list {
        let piece = Piece::read(rom, header)?;
        // What this piece's cells are added to; None: its tiles are nowhere.
        let base = match now {
            None => facts.start.map(|(word, byte)| if piece.bytes { byte } else { word }),
            Some((ram, list)) => {
                let banked = |set| bank(set).map(|at| at + BANKED);
                let base = set_base(ram, rom, list, header).or_else(|| set_record(ram, rom, list, header).and_then(banked));
                base.map(|base| base + piece.add)
            }
        };
        for y in 0..piece.height.min(height - y0) {
            let row = ((y0 + y) * width + x0) as usize;
            for x in 0..piece.width.min(width - x0) {
                let at = row + x as usize;
                level.words[at] = !piece.bytes;
                let Some(base) = base else { continue };
                let c = piece.cell(x, y);
                level.cells[at] = if piece.bytes && c == 0 { facts.byte_zero } else { (c + base) & 0xffff | base & BANKED };
            }
        }
    }
    Some(level)
}

/// The world position of the console's top-left corner. The planes hold the world modulo 512 pixels, and their scroll makes
/// it exact.
pub fn world_origin(m: &Machine, facts: &LevelFacts) -> (i32, i32) {
    let at = |camera: i32| m.ram.s16(camera) + CAMERA_OFFSET;
    let (h, v) = (h_scroll(m.vdp, TERRAIN, 0), v_scroll(m.vdp, TERRAIN));
    (nearest(at(facts.camera_x), -h, 512), nearest(at(facts.camera_y), v, 512))
}

/// How many of 280 cells of the console's picture, every second one, agree with the level. Buildings and every other
/// screen lower it.
pub fn agreement(m: &Machine, facts: &LevelFacts, level: &Level) -> i32 {
    let (x, y) = world_origin(m, facts);
    let cells = (0..28).step_by(2).flat_map(|sy| (0..40).step_by(2).map(move |sx| ((x >> 3) + sx, (y >> 3) + sy)));
    let agrees = |&(x, y): &(i32, i32)| {
        (0..level.width).contains(&x)
            && (0..level.height).contains(&y)
            && level.cells[(y * level.width + x) as usize] == plane_cell(m.vdp, TERRAIN, x, y)
    };
    cells.filter(agrees).count() as i32
}
pub const SAMPLED: i32 = 280;

/// One piece for each tile set a campaign's level uses.
pub fn set_pieces(rom: &[u8], facts: &LevelFacts, campaign: i32) -> Vec<i32> {
    let places = header_of(rom, facts, campaign).and_then(|header| placements(rom, facts, header));
    let mut known = Vec::new();
    let mut out = Vec::new();
    for (piece, ..) in places.map_or(Vec::new(), |p| p.list) {
        let set = rom.u16(piece + 4);
        if in_rom(rom, piece, 0x20) && !known.contains(&set) {
            known.push(set);
            out.push(piece);
        }
    }
    out
}

/// A tile set packed tile by tile: a count, then for each tile a mask, its lowest bit first, with a word for each bit that
/// is set. The others are as in the tile before.
fn unpack_tiles(rom: &[u8], at: i32) -> Vec<u16> {
    if !in_rom(rom, at, 2) {
        return Vec::new();
    }
    let count = rom.u16(at).min(0x800) as usize;
    let mut out = vec![0; count * 16];
    let mut p = at + 2;
    for tile in 0..count {
        if !in_rom(rom, p, 2) {
            out.truncate(tile * 16);
            return out;
        }
        let mask = rom.u16(p);
        p += 2;
        for word in 0..16 {
            let to = tile * 16 + word;
            if mask >> word & 1 != 0 {
                out[to] = rom.u16(p) as u16;
                p += 2;
            } else if tile > 0 {
                out[to] = out[to - 16];
            }
        }
    }
    out
}

/// A set's tiles, 16 words each. Desert Strike's land is packed another way (the routine at $6112): a long, the bytes to
/// come, then a window of 2,048 bytes that starts at place $7EE. Of eight flags, the lowest first, a set one is a byte to
/// copy, a clear one two bytes: a place in the window (the first byte and the high half of the second) and a length less 3.
pub fn set_tiles(rom: &[u8], at: i32) -> Vec<u16> {
    let size = rom.u32(at) as usize;
    if !in_rom(rom, at, 4) || size == 0 || size % 32 != 0 || size >= 0x10000 {
        return unpack_tiles(rom, at);
    }
    let mut out: Vec<u8> = Vec::with_capacity(size + 18);
    let mut window = [0u8; 2048];
    let mut r = 0x7ee;
    let (mut p, mut flags, mut left) = (at + 4, 0, 0);
    let mut give = |out: &mut Vec<u8>, window: &mut [u8; 2048], b: u8| {
        out.push(b);
        window[r] = b;
        r = (r + 1) & 0x7ff;
    };
    while out.len() < size && in_rom(rom, p, 1) {
        if left == 0 {
            (flags, left) = (rom.u8(p), 8);
            p += 1;
        }
        if flags & 1 != 0 {
            give(&mut out, &mut window, rom.u8(p) as u8);
            p += 1;
        } else {
            let two = rom.u8(p + 1);
            let from = (rom.u8(p) | (two & 0xf0) << 4) as usize;
            p += 2;
            for i in 0..(two & 15) as usize + 3 {
                let b = window[(from + i) & 0x7ff];
                give(&mut out, &mut window, b);
            }
        }
        flags >>= 1;
        left -= 1;
    }
    out.resize(size, 0);
    out.chunks(2).map(|two| u16::from_be_bytes([two[0], two[1]])).collect()
}

/// The tiles of several sets, each unpacked once.
#[derive(Default)]
pub struct Tiles(HashMap<i32, Vec<u16>>);

impl Tiles {
    pub fn of(&mut self, rom: &[u8], set: i32) -> &[u16] {
        self.0.entry(set).or_insert_with(|| set_tiles(rom, rom.address(set + 0x1a)))
    }
}
