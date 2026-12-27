// SPDX-License-Identifier: GPL-3.0-only
//! The sprites, at the places the game means. Its builder ($4FCA) leaves out every object more than 48 pixels past the
//! right edge (128 past the left), and keeps only nine bits of a sprite's place, so a piece far to the right comes out
//! at the left. The builder is repeated here over the same queues of objects, with the full place of every piece.

use crate::map::FRONT;
use shared::Bytes;
use widescreen::Sprite;

/// Eight queues, 128 bytes each: a count, then the objects to draw. The builder empties them.
const QUEUES: i32 = 0xa000;
/// Where the builder keeps the eight counts it has emptied.
const COUNTS: i32 = 0xe618;
const BUILDER: [u8; 12] = [0x49, 0xf8, 0xa0, 0x00, 0x45, 0xf8, 0xe6, 0x18, 0x34, 0xec, 0x00, 0x00];
const MOST: usize = 256;
/// Kinds of object, by number: the points, the lives and the stars of health.
const STATUS: [i32; 3] = [0xbc, 0xc0, 0xc4];
/// Rising lava and the foam on water: strips of pieces as wide as the console's picture that go with the camera.
const STRIPS: [i32; 3] = [0x188, 0x1d0, 0x54c];
/// The sprite list as it goes to the chip.
const LIST: i32 = 0xec00;
/// Snow falls round and round in a space of this height, as wide as the console's picture.
const SNOW_HEIGHT: i32 = 232;

/// Where the builder stands: every known release has it, at places of its own.
pub fn builder(rom: &[u8]) -> Option<u32> {
    let code = &rom[..rom.len().min(0x20000)];
    code.windows(BUILDER.len()).step_by(2).position(|at| at == BUILDER).map(|words| words as u32 * 2)
}

#[derive(Default)]
pub struct List {
    /// The game's own list, by sprite number: where each piece really is, and whether it is of the status display.
    pub own: Vec<(Sprite, bool)>,
    /// What the game leaves out.
    pub far: Vec<Sprite>,
}

impl List {
    fn put(&mut self, listed: bool, sprite: Sprite, status: bool) {
        if listed && self.own.len() < 80 {
            self.own.push((sprite, status));
        } else if self.far.len() < MOST {
            self.far.push(sprite);
        }
    }

    /// The queues, with the count of each at `counts` and every `step` bytes on.
    fn build(&mut self, rom: &[u8], ram: &[u8], counts: i32, step: i32) {
        self.own.clear();
        self.far.clear();
        for q in 0..8 {
            for i in 1..=ram.u16(counts + q * step).min(63) {
                self.draw(rom, ram, ram.u16(QUEUES + q * 0x80 + i * 2));
            }
        }
    }

    fn draw(&mut self, rom: &[u8], ram: &[u8], object: i32) {
        let flags = ram.u8(object + 2);
        if flags & 2 != 0 {
            return;
        }
        let (mut x, mut y) = (ram.s16(object + 0x28), ram.s16(object + 0x2a));
        let far = flags & 1 != 0;
        if far {
            // Fixed to the picture and outside it: put away on purpose.
            if flags & 8 != 0 {
                return;
            }
            x = i32::from((ram.u16(object + 0x20) - ram.u16(FRONT + 0x20)) as i16) + 128;
            y = i32::from((ram.u16(object + 0x24) - ram.u16(FRONT + 0x24)) as i16) + 128;
        }
        let table = (ram.u8(object + 9) << 16 | ram.u16(object + 10)) & 0xff_ffff;
        let (bytes, table) = if table >= 0xff0000 { (ram, table & 0xffff) } else { (rom, table) };
        let mut at = table + bytes.s16(table + ram.u8(object + 3) * 2);
        let count = bytes.u8(at);
        if count & 0x80 != 0 {
            return;
        }
        at += 2;
        let (upside_down, mirrored) = (flags & 0x40 != 0, flags & 0x80 != 0);
        let kind = ram.u16(object) & 0x7ffc;
        let added = ram.u16(object + 0xe);
        for _ in 0..=count {
            let mut dy = i32::from(bytes.u8(at) as i8);
            let size = bytes.u8(at + 1);
            if upside_down {
                dy = -dy - ((size & 3) + 1) * 8;
            }
            let mut attr = bytes.u16(at + 2) + added;
            attr |= if upside_down { 0x1000 } else { 0 } | if flags & 0x10 == 0 { 0x8000 } else { 0 };
            if mirrored {
                attr ^= 0x800;
            }
            // One place for each way the object can face; the size byte is followed by the link in the chip's list.
            let dx = i32::from(bytes.u8(at + if mirrored { 5 } else { 4 }) as i8);
            at += 6;
            let sprite = Sprite { x: x + dx - 128, y: y + dy - 128, size: size & 15, attr: attr & 0xffff, bank: false };
            self.put(!far, sprite, STATUS.contains(&kind));
            if STRIPS.contains(&kind) {
                for x in [sprite.x - 320, sprite.x + 320] {
                    self.put(false, Sprite { x, ..sprite }, false);
                }
            }
        }
    }

    /// Snow (round 5-1) is added to the finished list by a routine of its own: the same flakes again all round the
    /// console's picture.
    pub fn snow(&self, ram: &[u8], [left, top, right, bottom]: [i32; 4], extras: &mut Vec<Sprite>) {
        let mut i = self.own.len() as i32;
        if i == 0 || i >= 80 || ram.u8(LIST + (i - 1) * 8 + 3) != i {
            return;
        }
        let mut more = true;
        while more && i < 80 {
            let at = LIST + i * 8;
            let (x, y) = ((ram.u16(at + 6) & 511) - 128, (ram.u16(at) & 511) - 128);
            more = ram.u8(at + 3) == i + 1;
            for dx in [-320, 0, 320] {
                for dy in [-SNOW_HEIGHT, 0, SNOW_HEIGHT] {
                    let (x, y) = (x + dx, y + dy);
                    let inside = x > -left - 8 && x < 320 + right && y > -top - 8 && y < 224 + bottom;
                    if (dx, dy) != (0, 0) && inside && extras.len() < MOST {
                        extras.push(Sprite { x, y, size: ram.u8(at + 2) & 15, attr: ram.u16(at + 4), bank: false });
                    }
                }
            }
            i += 1;
        }
    }
}

#[derive(Default)]
pub struct Sprites {
    /// Of the frame being shown.
    pub list: List,
    /// Built by the game in the last frame: it goes to the chip as the next one begins.
    next: List,
    built: bool,
}

impl Sprites {
    /// The game is at its builder.
    pub fn build(&mut self, rom: &[u8], ram: &[u8]) {
        self.next.build(rom, ram, QUEUES, 0x80);
        self.built = true;
    }

    /// Before each frame.
    pub fn step(&mut self) {
        if std::mem::take(&mut self.built) {
            std::mem::swap(&mut self.list, &mut self.next);
        }
    }

    /// After a jump in time the lists belong to another moment: they are worked out from what the builder left behind.
    pub fn reread(&mut self, rom: &[u8], ram: &[u8]) {
        self.built = false;
        self.list.build(rom, ram, COUNTS, 2);
    }
}
