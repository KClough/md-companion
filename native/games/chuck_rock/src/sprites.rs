// SPDX-License-Identifier: GPL-3.0-only
//! What stands in the sides. The game keeps everything alive up to 112 pixels left of the console's picture and 80 right
//! of it, and writes all of it into its sprite list ($1FB02), but with nine bits for the place across: this reads the
//! whole place of every piece again. What the stage's own list still holds further out stands in the first picture of its
//! animation, as the game will start it. Nothing is written to the game.

use crate::map::{word, CAMERA_X, CAMERA_Y, EDGE, FAR_X};
use shared::Bytes;
use widescreen::Sprite;

/// The list is complete; and the list is sent to the chip, in the frame that shows it.
pub const LISTED: u32 = 0x1fd8e;
pub const SENT: u32 = 0x1fa7a;
/// The list as the game builds it: it goes to the chip's entries from this one on.
const LIST: i32 = 0x015e;
const FIRST: usize = 11;
const ENTRIES: usize = 69;

/// The two rocks that are lying or carried, 58 bytes each; the stage's rocks, 8 bytes each.
const ROCKS: [i32; 2] = [0x1f1c, 0x1f56];
const ROCKS_WAITING: i32 = 0x1f90;
/// Four puffs of smoke or points: a word each of on, across, down.
const PUFFS: i32 = 0x06e0;
/// Creatures: 24 of 90 bytes; those the stage's list holds, 8 bytes each.
const THINGS: i32 = 0x1620;
const THING: i32 = 0x5a;
const THING_COUNT: i32 = 24;
const WAITING: i32 = 0x2094;
const WAITING_END: i32 = 0x2494;
/// Pointers: the creatures' pixels, frames, pieces by frame, tiles by picture, and the kinds.
const PIXELS: i32 = 0x1e90;
const FRAMES: i32 = 0x1e94;
const TILES: i32 = 0x1e98;
const PIECES: i32 = 0x1e9c;
const KINDS: i32 = 0x1ea0;
const KIND: i32 = 24;
/// The game starts what comes between these distances from the camera, across; and what is not further down than this.
const WAKES_FROM: i32 = 0x1f0;
const NEAR_DOWN: i32 = 0x170;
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
    pub far_x: i32,
    /// By list entry: its true place, where the game's own across is only its last nine bits.
    pub place: [Option<(i32, i32)>; 80],
    pub extra: Vec<Extra>,
}

impl Default for Shown {
    fn default() -> Self {
        Shown { camera_x: 0, camera_y: 0, far_x: 0, place: [None; 80], extra: Vec::new() }
    }
}

struct Memory<'a> {
    rom: &'a [u8],
    ram: &'a [u8],
}

impl Memory<'_> {
    fn long(&self, at: i32) -> u32 {
        (word(self.ram, at) as u32) << 16 | word(self.ram, at + 2) as u32
    }

    /// A word at a full address, in the cartridge or in work RAM.
    fn at(&self, address: u32) -> i32 {
        let address = address & 0xff_ffff;
        if address >= 0xff_0000 {
            word(self.ram, address as i32)
        } else {
            self.rom.get(address as usize..address as usize + 2).map_or(0, |w| w.u16(0))
        }
    }

    fn signed(&self, address: u32) -> i32 {
        i32::from(self.at(address) as i16)
    }

    fn pieces(&self, frame: i32) -> u32 {
        let offset = self.signed(self.long(FRAMES).wrapping_add_signed(frame * 2));
        self.long(PIECES).wrapping_add_signed(offset)
    }

    /// The frame an animation begins with, as $B3A8 steps through it.
    fn first_frame(&self, animation: u32) -> Option<i32> {
        let mut p = animation;
        for _ in 0..8 {
            match self.at(p) {
                1..0x8000 => return Some(self.signed(p + 2)).filter(|&frame| frame >= 0),
                0x8000 => p += 4,
                0xffff => p += 6,
                _ => p = (self.at(p + 2) as u32) << 16 | self.at(p + 4) as u32,
            }
        }
        None
    }

    fn add(out: &mut Shown, x: i32, y: i32, size: i32, attr: i32, tiles: Option<(u32, i32)>) {
        if out.extra.len() < MOST && (-512..=832).contains(&x) && (-160..=384).contains(&y) {
            out.extra.push(Extra { sprite: Sprite { x, y, size, attr, bank: tiles.is_some() }, tiles });
        }
    }

    /// A creature that stands in the first picture of its animation.
    fn stand(&self, out: &mut Shown, frame: i32, x: i32, y: i32) {
        let mut p = self.pieces(frame);
        let (count, bytes) = (self.at(p), self.at(p + 2));
        if count == 0 || count > 40 || bytes > 0x4000 {
            return;
        }
        p += 4;
        let picture = |p: u32| self.long(TILES).wrapping_add(self.at(p + 4) as u32 * 4);
        let tiles = (self.long(PIXELS).wrapping_add((self.at(picture(p)) as u32) << 5), bytes >> 5);
        let mut tile = 0;
        for _ in 0..count {
            let shape = self.at(picture(p) + 2);
            let attr = 0x4000 | ((shape >> 3) & 0x1800) | (tile & 0x7ff);
            Memory::add(out, x + self.signed(p), y + self.signed(p + 2), (shape >> 10) & 15, attr, Some(tiles));
            tile += shape & 0x3ff;
            p += 6;
        }
    }

    fn read(&self, out: &mut Shown) {
        let ram = self.ram;
        (out.camera_x, out.camera_y, out.far_x) = (word(ram, CAMERA_X), word(ram, CAMERA_Y), word(ram, FAR_X));
        out.place = [None; 80];
        out.extra.clear();
        let fine = out.camera_x & 15;
        let mut n = 2;
        let mut place = |out: &mut Shown, x: i32| {
            if n < ENTRIES {
                let entry = LIST + n as i32 * 8;
                // Entries with no height are put away.
                if word(ram, entry) != 0 {
                    out.place[FIRST + n] = Some((x - fine - 96, ram.s16(entry) - 128));
                }
            }
            n += 1;
        };
        for at in ROCKS {
            place(out, ram.s16(at + 8));
        }
        for i in [6, 4, 2, 0] {
            place(out, ram.s16(PUFFS + 8 + i));
        }
        for at in (0..THING_COUNT).map(|i| THINGS + i * THING) {
            if word(ram, at) == 0 {
                continue;
            }
            let frame = ram.s16(at + 0x1e);
            if frame < 0 {
                // Just started and not yet stepped, which can last while it stands at the edge of what the game keeps.
                let first = if word(ram, at + 0x3e) == 0 { self.first_frame(self.long(at + 0x3a)) } else { None };
                if let Some(first) = first {
                    let (x, y) = (ram.s16(at + 4) - fine - 96, ram.s16(at + 8) - (out.camera_y & 15) - EDGE_PIXELS);
                    self.stand(out, first, x, y);
                }
                continue;
            }
            let mut p = self.pieces(frame);
            let count = self.at(p);
            if count > 80 {
                return;
            }
            p += 4;
            for _ in 0..count {
                place(out, ram.s16(at + 4) + self.signed(p));
                p += 6;
            }
        }
        self.rocks(out);
        self.waiting(out);
    }

    fn rocks(&self, out: &mut Shown) {
        let ram = self.ram;
        for at in (0..8).map(|i| ROCKS_WAITING + i * 8) {
            if word(ram, at + 6) != 0 {
                continue;
            }
            let (x, y) = (word(ram, at) - out.camera_x, word(ram, at + 2) - out.camera_y);
            if (0x10..=WAKES_FROM).contains(&x) && (0x10..=NEAR_DOWN).contains(&y) {
                continue;
            }
            let (size, attr) = if word(ram, at + 4) == 0x20 { (0x0f, 0x67b9) } else { (0x0d, 0x67c9) };
            Memory::add(out, x - EDGE_PIXELS, y - EDGE_PIXELS, size, attr, None);
        }
    }

    /// The creatures of the stage's list that the game has not started and that stand further out than it looks.
    fn waiting(&self, out: &mut Shown) {
        let ram = self.ram;
        if word(ram, 0x05be) != 0 {
            return;
        }
        let (block_x, block_y) = (out.camera_x & 0xfff0, out.camera_y & 0xfff0);
        for at in (WAITING..WAITING_END).step_by(8).take_while(|&at| word(ram, at) != 0xffff) {
            if ram.u8(at + 6) != 0 {
                continue;
            }
            let (x, y) = (word(ram, at) - block_x, word(ram, at + 2) - block_y);
            let near = (0..=WAKES_FROM).contains(&x) && (0..=NEAR_DOWN).contains(&y);
            if !(-512..=832).contains(&x) || near {
                continue;
            }
            let kind = self.long(KINDS).wrapping_add((word(ram, at + 4) * KIND) as u32);
            let animation = (self.at(kind + 10) as u32) << 16 | self.at(kind + 12) as u32;
            if let Some(frame) = self.first_frame(animation) {
                let x = word(ram, at) - out.camera_x - EDGE_PIXELS;
                self.stand(out, frame, x, word(ram, at + 2) - out.camera_y - EDGE_PIXELS);
            }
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
}

impl Sprites {
    /// After a load: the memory is that of a finished list, on the screen or about to be.
    pub fn reread(&mut self, rom: &[u8], ram: &[u8]) {
        Memory { rom, ram }.read(&mut self.now);
        self.next = self.now.clone();
        self.pending = false;
    }

    pub fn reached(&mut self, pc: u32, rom: &[u8], ram: &[u8]) {
        if pc == LISTED {
            Memory { rom, ram }.read(&mut self.next);
            self.pending = true;
        } else if self.pending {
            std::mem::swap(&mut self.now, &mut self.next);
            self.pending = false;
        }
    }
}
