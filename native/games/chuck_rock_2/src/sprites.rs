// SPDX-License-Identifier: GPL-3.0-only
//! What stands in the sides. The game keeps everything alive up to 112 pixels left of the console's picture and 80 right
//! of it, but its list builder ($212C8) leaves out what is wholly outside the picture, and writes the place across with
//! nine bits. Three things are done here, and none of them touches the game: the whole place of each piece is noted where
//! the builder is about to cut it; what it leaves out is put together from the cartridge; and what the stage's own list
//! still holds further out stands in the first picture of its animation, as the game will start it.

use crate::map::{at, signed, word, CAMERA_X, CAMERA_Y, EDGE, FAR_Y};
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// The list is complete; and the list is sent to the chip, in the frame that shows it.
const LISTED: u32 = 0x21122;
const SENT: u32 = 0x218a2;
/// Where the builder cuts a place to nine bits, and the data register that holds it. A6 is where it goes.
const CUTS: [(u32, usize); 4] = [(0x21492, 3), (0x21594, 4), (0x2165c, 4), (0x21704, 4)];
pub const WATCHED: [u32; 6] = [LISTED, SENT, CUTS[0].0, CUTS[1].0, CUTS[2].0, CUTS[3].0];
/// The list as the game builds it, eight bytes an entry, and where its end is noted.
const LIST: i32 = 0x538e;
const LIST_END: i32 = 0x04e6;
/// It goes to the chip's entries from this one on; from a later one where a guardian has sprites of its own.
const FIRST: i32 = 11;
const FIRST_LATE: i32 = 45;
const ENTRIES: i32 = 69;
const LATE: i32 = 0x04f6;

/// Creatures and things: 24 of 214 bytes; those the stage's list holds, 8 bytes each.
const THINGS: i32 = 0x0cf0;
const THING: i32 = 0xd6;
const THING_COUNT: i32 = 24;
const WAITING: i32 = 0x5a6e;
const WAITING_END: i32 = 0x5cc6;
/// Pointers: the tiles by picture, the pieces by frame, the pieces, the pixels, and the kinds.
const TILES: i32 = 0x0a50;
const FRAMES: i32 = 0x0a54;
const PIECES: i32 = 0x0a58;
const PIXELS: i32 = 0x0a5c;
const KINDS: i32 = 0x0aac;
const KIND: i32 = 60;
/// The game starts what comes between the camera's block and this far on.
const WAKES_ACROSS: i32 = 0x1f0;
const WAKES_DOWN: i32 = 0x170;
const EDGE_PIXELS: i32 = EDGE * 16;
const MOST: usize = 200;

/// A piece that is not in the list, with its place from the console's picture.
#[derive(Clone)]
pub struct Extra {
    pub sprite: Sprite,
    /// Where its tiles lie in the cartridge and how many there are, for one whose tiles are not in video memory; its
    /// entry then names them from the first of these.
    pub tiles: Option<(u32, i32)>,
}

/// One list, and what goes with it.
#[derive(Clone)]
pub struct Shown {
    pub camera_x: i32,
    pub camera_y: i32,
    pub far_y: i32,
    /// By the chip's entry: its true place, where the game's own across is only its last nine bits.
    pub place: [Option<(i32, i32)>; 80],
    pub extra: Vec<Extra>,
}

impl Default for Shown {
    fn default() -> Self {
        Shown { camera_x: 0, camera_y: 0, far_y: 0, place: [None; 80], extra: Vec::new() }
    }
}

struct Memory<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
}

impl Memory<'_> {
    fn at(&self, address: u32) -> i32 {
        at(self.ram, self.rom, address)
    }

    fn signed(&self, address: u32) -> i32 {
        i32::from(self.at(address) as i16)
    }

    fn long(&self, address: u32) -> u32 {
        (self.at(address) as u32) << 16 | self.at(address + 2) as u32
    }

    fn pointer(&self, at: i32) -> u32 {
        self.long(0xff_0000 | at as u32)
    }

    /// The frame an animation begins with, as $28962 steps through it.
    fn first_frame(&self, animation: u32) -> Option<i32> {
        let mut p = animation;
        for _ in 0..12 {
            match self.at(p) {
                0 => return Some(self.signed(p + 4)),
                4 => p += 4,
                8 => p = if self.at(p + 2) == 1 { p + 8 } else { self.long(p + 4) },
                0xc => p = self.long(p + 2),
                0x14 | 0x18 => p += 6,
                _ => break,
            }
        }
        None
    }

    fn add(out: &mut Shown, x: i32, y: i32, size: i32, attr: i32, tiles: Option<(u32, i32)>) {
        if out.extra.len() < MOST && (-512..=832).contains(&x) && (-160..=384).contains(&y) {
            out.extra.push(Extra { sprite: Sprite { x, y, size, attr, bank: tiles.is_some() }, tiles });
        }
    }

    /// The pieces of a frame, as $214C6 lists them. `look` holds the priority.
    fn stand(&self, out: &mut Shown, frame: i32, x: i32, y: i32, look: i32) {
        if frame < 0 {
            return;
        }
        if frame >= 0x4000 {
            // One of the ground's own tiles.
            let attr = (look & 0x8000) | ((frame & 0x3000) << 1) | (frame & 0x7ff);
            return Memory::add(out, x, y, 5, attr, None);
        }
        let table = self.pointer(TILES);
        let offset = self.signed(self.pointer(FRAMES).wrapping_add_signed(frame * 2));
        let mut p = self.pointer(PIECES).wrapping_add_signed(offset);
        let (count, bytes) = (self.at(p), self.at(p + 2));
        if count == 0 || count > 40 || bytes > 0x4000 {
            return;
        }
        p += 4;
        let left = x + (self.signed(p) >> 8);
        let top = y + (self.signed(p + 2) >> 8);
        let picture = |p: u32| table.wrapping_add(self.at(p + 4) as u32 * 4);
        let tiles = (self.pointer(PIXELS).wrapping_add((self.at(picture(p)) as u32) << 5), bytes >> 5);
        let mut tile = 0;
        for _ in 0..count {
            let shape = self.at(picture(p) + 2);
            let attr = (look & 0x8000) | ((shape & 0x300) << 5) | ((shape >> 3) & 0x1800) | (tile & 0x7ff);
            let (across, down) = (left + (self.at(p) & 255), top + (self.at(p + 2) & 255));
            Memory::add(out, across, down, (shape >> 10) & 15, attr, Some(tiles));
            tile += shape & 0x1f;
            p += 6;
        }
    }

    /// `cuts` holds the whole places across of the entries of the list under way, where the builder cut them.
    fn read(&self, out: &mut Shown, cuts: &[Option<i32>]) {
        let ram = self.ram;
        (out.camera_x, out.camera_y, out.far_y) = (word(ram, CAMERA_X), signed(ram, CAMERA_Y), word(ram, FAR_Y));
        out.place = [None; 80];
        out.extra.clear();
        let first = if word(ram, LATE) == 0x22 { FIRST_LATE } else { FIRST };
        let end = (80 - first).min(ENTRIES).min((word(ram, LIST_END + 2) - LIST) >> 3);
        for i in 0..end {
            let entry = LIST + i * 8;
            // Entries with no height are put away.
            if word(ram, entry) == 0 {
                continue;
            }
            let across = cuts.get(i as usize).copied().flatten().unwrap_or_else(|| word(ram, entry + 6));
            out.place[(first + i) as usize] = Some((i32::from(across as i16) - 128, signed(ram, entry) - 128));
        }
        let (fine_x, fine_y) = (out.camera_x & 15, out.camera_y & 15);
        for thing in (0..THING_COUNT).map(|i| THINGS + i * THING) {
            if word(ram, thing) == 0 {
                continue;
            }
            let mut frame = signed(ram, thing + 0x42);
            if frame < 0 {
                // Just started and not yet stepped, which can last while it stands at the edge of what the game keeps.
                if word(ram, thing + 0x72) != 0 || word(ram, thing + 0x74) != 0 {
                    continue;
                }
                frame = self.first_frame(self.pointer(thing + 0x6e)).unwrap_or(-1);
            } else if word(ram, thing + 0x32) != 0 || word(ram, thing + 2) & 0x4800 != 0 {
                continue;
            }
            let x = signed(ram, thing + 4) + signed(ram, thing + 0x26) - fine_x - EDGE_PIXELS;
            let y = signed(ram, thing + 8) - signed(ram, thing + 0x28) - fine_y - EDGE_PIXELS;
            self.stand(out, frame, x, y, word(ram, thing + 0x2e));
        }
        self.waiting(out);
    }

    /// The creatures of the stage's list that the game has not started and that stand further out than it looks.
    fn waiting(&self, out: &mut Shown) {
        let ram = self.ram;
        let block_x = out.camera_x & 0xfff0;
        let block_y = i32::from((out.camera_y & 0xfff0) as i16);
        for listed in (WAITING..WAITING_END).step_by(8).take_while(|&at| word(ram, at) != 0xffff) {
            if ram.u8(listed + 6) != 0 {
                continue;
            }
            let (x, y) = (word(ram, listed) - block_x, word(ram, listed + 2) - block_y);
            let near = (0..=WAKES_ACROSS).contains(&x) && (0..=WAKES_DOWN).contains(&y);
            if !(-512..=832).contains(&x) || near {
                continue;
            }
            let kind = self.pointer(KINDS).wrapping_add((word(ram, listed + 4) * KIND) as u32);
            // A figure of several things, or with parts that move on their own, is made by the game only.
            if self.long(kind + 0x32) != 0 || self.at(kind + 0x36) != 0 {
                continue;
            }
            let frame = self.first_frame(self.long(kind + 0x1a)).unwrap_or(-1);
            let x = word(ram, listed) - out.camera_x - EDGE_PIXELS;
            let y = word(ram, listed + 2) - out.camera_y - EDGE_PIXELS;
            self.stand(out, frame, x, y, self.at(kind + 2));
        }
    }
}

#[derive(Default)]
pub struct Sprites {
    /// What the picture now drawn shows, and what the game has made ready for the next one.
    pub now: Shown,
    pub next: Shown,
    /// True between the making of a list and its sending.
    pub pending: bool,
    cuts: Vec<Option<i32>>,
}

impl Sprites {
    /// After a load: the memory is that of a finished list, on the screen or about to be.
    pub fn reread(&mut self, rom: &[u8], ram: &[u8]) {
        self.cuts.clear();
        Memory { rom, ram }.read(&mut self.now, &self.cuts);
        self.next = self.now.clone();
        self.pending = false;
    }

    pub fn reached(&mut self, cpu: &M68k, rom: &[u8], ram: &[u8]) {
        match cpu.pc {
            LISTED => {
                Memory { rom, ram }.read(&mut self.next, &self.cuts);
                self.cuts.clear();
                self.pending = true;
            }
            SENT if self.pending => {
                std::mem::swap(&mut self.now, &mut self.next);
                self.pending = false;
            }
            pc => {
                let Some(&(_, register)) = CUTS.iter().find(|cut| cut.0 == pc) else { return };
                let entry = ((cpu.r[14] & 0xffff) as i32 - LIST) >> 3;
                if (0..ENTRIES).contains(&entry) {
                    self.cuts.resize(ENTRIES as usize, None);
                    self.cuts[entry as usize] = Some((cpu.r[register] & 0xffff) as i32);
                }
            }
        }
    }
}
