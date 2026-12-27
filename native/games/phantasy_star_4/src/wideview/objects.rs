// SPDX-License-Identifier: GPL-3.0-only
//! The sprites of map objects (the party, townspeople, things) that the game leaves out of the chip's
//! sprite table because they lie outside the console's picture, worked out as its own routine does it.
//!
//! Only objects the game itself has drawn since the map was loaded are given: one that has never been
//! on screen may not have its tiles in video memory yet.

use super::map::{w16, MAP_INDEX};
use super::LINES;
use mdengine::renderer::Renderer;

const OBJECTS: usize = 0xc000;
const OBJECT_BYTES: usize = 0x40;
const OBJECT_COUNT: usize = 64;
/// The sprite table the game builds in work RAM and sends to the chip: 8 bytes a sprite.
const SPRITE_BUFFER: usize = 0xfc00;

// Offsets in an object's record.
const O_ID: usize = 0x00; // word: 0 = no object
const O_FLAGS: usize = 0x02; // bit 1 hidden, bit 4 in front, bit 5 the second kind of drawing, bit 7 mirrored
const O_FRONT_LIST: usize = 0x05; // non-zero: drawn before all others
const O_DRAWING: usize = 0x0c; // long: address of the drawing (a list of sprites) in the ROM
const O_ATTR_OR: usize = 0x13; // byte or-ed into the attribute's high byte
const O_TILE: usize = 0x16; // word: first tile
const O_SPRITE_X: usize = 0x2c; // word: position on screen, as the chip counts (128 = left edge)
const O_SPRITE_Y: usize = 0x2e;

/// The routine's first instructions, and where they lie in the versions read. On any other ROM nothing is added.
const ROUTINE: [u8; 20] = [
    0x08, 0x2c, 0x00, 0x01, 0x00, 0x02, 0x67, 0x02, 0x4e, 0x75, 0x22, 0x6c, 0x00, 0x0c, 0x08, 0x2c, 0x00, 0x05, 0x00, 0x02,
];
const ROUTINE_SITES: [usize; 3] = [0x044b60, 0x044ba2, 0x044bfc];
/// Cells a sprite of each size takes.
const CELLS: [u32; 16] = [1, 2, 3, 4, 2, 4, 6, 8, 3, 6, 9, 12, 4, 8, 12, 16];
const MAX_PER_OBJECT: usize = 32;
const MAX_PIECES: usize = OBJECT_COUNT * MAX_PER_OBJECT;
const MAX_EXTRA: usize = 96;

/// One sprite of one object, as the game's routine would write it: positions as the chip counts.
#[derive(Clone, Copy)]
struct Piece {
    object: u8,
    kept: bool,
    front: bool,
    size: u8,
    y: u16,
    x: u16,
    attr: u16,
}

impl Piece {
    fn entry(&self) -> Entry {
        Entry { x: self.x as i16 as i32 - 128, y: self.y as i16 as i32 - 128, size: self.size as i32, attr: self.attr as i32 }
    }
}

/// A sprite for the picture: its top-left corner counted from the top-left of the console's picture.
#[derive(Clone, Copy, PartialEq)]
pub struct Entry {
    pub x: i32,
    pub y: i32,
    pub size: i32,
    pub attr: i32,
}

impl Entry {
    pub const NONE: Entry = Entry { x: 0, y: 0, size: 0, attr: 0 };

    /// True when some of it lies in the picture but outside the console's own.
    pub fn shows(&self, picture: &Renderer) -> bool {
        let &Renderer { width, left, right: beyond, top, bottom: below, .. } = picture;
        let right = self.x + (self.size >> 2 & 3) * 8 + 8;
        let bottom = self.y + (self.size & 3) * 8 + 8;
        let in_view = right > -left && self.x < width + beyond && bottom > -top && self.y < LINES + below;
        in_view && (self.x < 0 || right > width || self.y < 0 || bottom > LINES)
    }
}

pub struct ObjectSprites {
    /// The sprites the game left out, the first in front.
    entries: [Entry; MAX_EXTRA],
    /// The list is the same as on the frame before.
    pub same: bool,
    count: usize,
    /// False when the rule and the game's own table disagree: a scripted scene hides objects by other means.
    agrees: bool,
    drawn: [bool; OBJECT_COUNT],
    ids: [u32; OBJECT_COUNT],
    map: u32,
    pieces: [Piece; MAX_PIECES],
    order: [u16; MAX_PIECES],
}

fn table_key(y: u32, x: u32, attr: u32, size: u32) -> u64 {
    ((size & 15) as u64) << 48 | (y as u64) << 32 | (x << 16 | attr) as u64
}

impl ObjectSprites {
    pub fn new() -> ObjectSprites {
        ObjectSprites {
            entries: [Entry::NONE; MAX_EXTRA],
            same: false,
            count: 0,
            agrees: false,
            drawn: [false; OBJECT_COUNT],
            ids: [0; OBJECT_COUNT],
            map: u32::MAX,
            pieces: [Piece { object: 0, kept: false, front: false, size: 0, y: 0, x: 0, attr: 0 }; MAX_PIECES],
            order: [0; MAX_PIECES],
        }
    }

    pub fn entries(&self) -> &[Entry] {
        if self.agrees { &self.entries[..self.count] } else { &[] }
    }

    /// Every sprite of every object in the table, kept or left out. Returns how many.
    fn find_pieces(&mut self, rom: &[u8], ram: &[u8; 65536]) -> usize {
        let mut found = 0;
        for n in 0..OBJECT_COUNT {
            let o = &ram[OBJECTS + n * OBJECT_BYTES..][..OBJECT_BYTES];
            let flags = o[O_FLAGS];
            if w16(o, O_ID) == 0 || flags & 0x02 != 0 {
                continue;
            }
            let sprite_y = w16(o, O_SPRITE_Y);
            let sprite_x = w16(o, O_SPRITE_X);
            let queued = sprite_y.wrapping_sub(0x60) & 0xffff < 0x100;
            let at = (w16(o, O_DRAWING) << 16 | w16(o, O_DRAWING + 2)) as usize;
            if at < 0x200 || at + 2 > rom.len() {
                continue;
            }
            let sprites = rom[at] as usize + 1;
            if sprites > MAX_PER_OBJECT || at + 2 + sprites * 6 > rom.len() {
                continue;
            }
            let base = o[O_TILE] as u32;
            let base_low = o[O_TILE + 1] as u32;
            let or = o[O_ATTR_OR] as u32 | if flags & 0x10 != 0 { 0x80 } else { 0 };
            let mut tiles = 0;
            for d in rom[at + 2..at + 2 + sprites * 6].chunks_exact(6) {
                let mut dx = d[4];
                let attr;
                if flags & 0x20 != 0 {
                    // The second kind: tiles are loaded for the object as it is drawn, one sprite after another.
                    let high = (base | or) & 0xf7 | d[2] as u32 & 0x08;
                    let plain = (high << 8 | base_low) + tiles;
                    tiles += CELLS[(d[1] & 15) as usize];
                    if flags & 0x80 != 0 {
                        dx = d[5];
                        attr = plain ^ 0x0800;
                    } else {
                        attr = plain;
                    }
                } else {
                    let low = base_low + d[3] as u32;
                    let high = ((base + d[2] as u32) & 0xff | or) + (low >> 8);
                    attr = high << 8 | low & 0xff;
                }
                let x = sprite_x.wrapping_add(dx as i8 as u32) as u16;
                self.pieces[found] = Piece {
                    object: n as u8,
                    kept: queued && x.wrapping_sub(0x41) < 0x17f,
                    front: o[O_FRONT_LIST] != 0,
                    size: d[1],
                    y: sprite_y.wrapping_add(d[0] as i8 as u32) as u16,
                    x,
                    attr: attr as u16,
                };
                found += 1;
            }
        }
        found
    }

    /// Works out the list from work RAM as it stands before a frame, for a picture laid out as
    /// this one. A new map forgets which objects were drawn.
    pub fn take(&mut self, rom: &[u8], ram: &[u8; 65536], picture: &Renderer) {
        let before = core::mem::take(&mut self.count);
        self.same = before == 0;
        if !ROUTINE_SITES.iter().any(|&at| rom.get(at..at + ROUTINE.len()) == Some(&ROUTINE[..])) {
            return;
        }
        let map = w16(ram, MAP_INDEX);
        if map != self.map {
            self.map = map;
            self.drawn = [false; OBJECT_COUNT];
        }
        let found = self.find_pieces(rom, ram);
        let pieces = &self.pieces[..found];
        for n in 0..OBJECT_COUNT {
            let id = w16(ram, OBJECTS + n * OBJECT_BYTES + O_ID);
            if id != self.ids[n] {
                self.ids[n] = id;
                self.drawn[n] = false;
            }
        }
        for p in pieces.iter().filter(|p| p.kept) {
            self.drawn[p.object as usize] = true;
        }
        let agreed = core::mem::replace(&mut self.agrees, agrees_with_table(pieces, ram));

        // In front first: the front list, then the lower on screen the further in front, as the game orders them.
        let key = |p: &Piece| (!p.front, -(p.y as i16 as i32));
        let mut left = 0;
        for (n, p) in pieces.iter().enumerate() {
            if p.kept || !self.drawn[p.object as usize] || !p.entry().shows(picture) {
                continue;
            }
            if left == MAX_EXTRA {
                if key(&pieces[self.order[left - 1] as usize]) <= key(p) {
                    continue;
                }
                left -= 1;
            }
            let mut i = left;
            while i > 0 && key(&pieces[self.order[i - 1] as usize]) > key(p) {
                self.order[i] = self.order[i - 1];
                i -= 1;
            }
            self.order[i] = n as u16;
            left += 1;
        }
        self.count = left;
        self.same = left == before && agreed == self.agrees;
        for (e, &n) in self.entries.iter_mut().zip(&self.order[..left]) {
            let now = pieces[n as usize].entry();
            self.same &= *e == now;
            *e = now;
        }
    }
}

/// True when every sprite the rule says the game kept is in the game's own table in work RAM.
fn agrees_with_table(pieces: &[Piece], ram: &[u8; 65536]) -> bool {
    let mut table = [0u64; 80];
    let mut length = 0;
    let mut link = 0;
    loop {
        let s = &ram[SPRITE_BUFFER + link * 8..][..8];
        table[length] = table_key(w16(s, 0), w16(s, 6), w16(s, 4), s[2] as u32);
        length += 1;
        link = (s[3] & 0x7f) as usize;
        if link == 0 || length == table.len() {
            break;
        }
    }
    pieces.iter().filter(|p| p.kept).all(|p| table[..length].contains(&table_key(p.y as u32, p.x as u32, p.attr as u32, p.size as u32)))
}

mdengine::keep!(ObjectSprites: drawn, ids, map);
