// SPDX-License-Identifier: GPL-3.0-only
//! The sprites of objects outside the console's picture in the Sonic games.
//!
//! Records and pieces are those of the routine BuildSprites in Sonic Retro's disassemblies (s1disasm, s2disasm, skdisasm).
//! The render flags of a record have bit 0 for mirrored, 1 for upside down, 2 for a place in the level and not on the screen,
//! 5 for a picture of one piece, 6 for several pictures with places of their own, and 7 when the game has drawn it. The
//! mappings are a word offset for each frame, then the number of pieces, then the pieces.
//!
//! Only an object the game did not draw is shown, and of it the pieces wholly outside the console's picture whose tiles are in
//! VRAM. One the game has not made yet is not shown: its picture is chosen when it is made.

use super::{SCREEN_HEIGHT, SCREEN_WIDTH};
use crate::Bytes;
use widescreen::{Machine, Sprite};

/// How a piece is written: its y, size and tile come first, and its x last.
#[derive(Clone, Copy, PartialEq)]
pub enum Pieces {
    /// A byte with their number, then 5 bytes each, the x in one byte.
    Five,
    /// A word with their number, then 8 bytes each, two of them not used.
    Eight,
    /// A word with their number, then 6 bytes each.
    Six,
}

/// Where a game has its objects. `render` to `priority` are places in a record.
pub struct Objects {
    pub first: i32,
    pub count: i32,
    pub size: i32,
    /// The camera the game subtracts.
    pub camera: [i32; 2],
    pub pieces: Pieces,
    pub render: i32,
    pub art: i32,
    pub mappings: i32,
    pub x: i32,
    pub y: i32,
    pub frame: i32,
    pub priority: fn(ram: &[u8], record: i32) -> i32,
    /// Bit 5 of the render flags has the meaning above.
    pub single: bool,
    /// The record holds an object that may be shown.
    pub shown: fn(ram: &[u8], record: i32) -> bool,
}

impl Objects {
    /// Adds the sprites, those in front first.
    pub fn place(&self, m: &Machine, extras: &mut Vec<Sprite>) {
        let camera = self.camera.map(|at| m.ram.s16(at));
        let mut found: Vec<(i32, Sprite)> = Vec::new();
        for n in 0..self.count {
            let record = self.first + n * self.size;
            let render = m.ram.u8(record + self.render);
            let several = render & 0x40 != 0 && self.pieces != Pieces::Five;
            if render & 0x84 != 4 || several || !(self.shown)(m.ram, record) {
                continue;
            }
            let priority = (self.priority)(m.ram, record);
            let far = self.sprites(m, record, render, camera).into_iter().filter(|s| is_far(s) && is_loaded(m, s));
            found.extend(far.map(|s| (priority, s)));
        }
        found.sort_by_key(|f| f.0);
        extras.extend(found.into_iter().map(|f| f.1));
    }

    /// The pieces of one object; none when its mappings cannot be read.
    fn sprites(&self, m: &Machine, record: i32, render: i32, camera: [i32; 2]) -> Vec<Sprite> {
        let ram = m.ram;
        let address = ram.u32(record + self.mappings);
        let (mem, at) = match address {
            0xff_0000..=0xff_ffff => (ram, address as i32 & 0xffff),
            0x200.. if (address as usize) < m.rom.len() => (m.rom, address as i32),
            _ => return Vec::new(),
        };
        let length = [5, 8, 6][self.pieces as usize];
        let (mut at, count) = if self.single && render & 0x20 != 0 {
            (at, 1)
        } else {
            let frame = at + ram.u8(record + self.frame) * 2;
            let at = at + mem.s16(frame);
            if at < 0 || frame + 1 >= mem.len() as i32 {
                return Vec::new();
            }
            if self.pieces == Pieces::Five { (at + 1, mem.u8(at)) } else { (at + 2, mem.u16(at)) }
        };
        if count > 16 || at + count * length > mem.len() as i32 {
            return Vec::new();
        }
        let art = ram.u16(record + self.art);
        let (x, y) = (ram.s16(record + self.x) - camera[0], ram.s16(record + self.y) - camera[1]);
        let mut out = Vec::new();
        for _ in 0..count {
            let dx = match self.pieces {
                Pieces::Five => mem.u8(at + 4) as i8 as i32,
                _ => mem.s16(at + length - 2),
            };
            let mut s = Sprite { x: dx, y: mem.u8(at) as i8 as i32, size: mem.u8(at + 1), attr: (mem.u16(at + 2) + art) & 0xffff, bank: false };
            if render & 1 != 0 {
                (s.x, s.attr) = (-s.x - s.width(), s.attr ^ 0x800);
            }
            if render & 2 != 0 {
                (s.y, s.attr) = (-s.y - s.height(), s.attr ^ 0x1000);
            }
            (s.x, s.y) = (s.x + x, s.y + y);
            out.push(s);
            at += length;
        }
        out
    }
}

/// Wholly outside the console's picture.
pub fn is_far(s: &Sprite) -> bool {
    s.x + s.width() <= 0 || s.y + s.height() <= 0 || s.x >= SCREEN_WIDTH || s.y >= SCREEN_HEIGHT
}

/// Some of its tiles are not empty.
pub fn is_loaded(m: &Machine, s: &Sprite) -> bool {
    let tiles = s.width() * s.height() / 64;
    (0..tiles).any(|n| {
        let at = (((s.attr + n) & 0x7ff) << 5) as usize;
        m.vdp.vram[at..at + 32].iter().any(|&b| b != 0)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use mdengine::vdp::Vdp;

    #[test]
    fn a_mirrored_piece_beside_the_picture() {
        let objects = Objects {
            first: 0x100,
            count: 1,
            size: 0x40,
            camera: [0, 2],
            pieces: Pieces::Five,
            render: 1,
            art: 2,
            mappings: 4,
            x: 8,
            y: 0xc,
            frame: 0x1a,
            priority: |_, _| 0,
            single: true,
            shown: |ram, at| ram[at as usize] != 0,
        };
        let mut ram = vec![0; 0x10000];
        // Mirrored, in the level; tile $10; mappings at $200; at 400, 100.
        ram[0x100..0x10e].copy_from_slice(&[1, 5, 0, 0x10, 0, 0, 2, 0, 1, 0x90, 0, 0, 0, 100]);
        let mut rom = vec![0; 0x300];
        // Frame 0 two bytes on: one piece at -8, 4, two cells wide.
        rom[0x200..0x208].copy_from_slice(&[0, 2, 1, 4, 4, 0, 1, -8i8 as u8]);
        let mut vdp = Vdp::new(false);
        vdp.vram[0x11 * 32] = 1;
        let mut extras = Vec::new();
        objects.place(&Machine { rom: &rom, ram: &ram, vdp: &vdp }, &mut extras);
        assert_eq!(extras, [Sprite { x: 392, y: 104, size: 4, attr: 0x811, bank: false }]);
        // Drawn by the game already.
        ram[0x101] |= 0x80;
        extras.clear();
        objects.place(&Machine { rom: &rom, ram: &ram, vdp: &vdp }, &mut extras);
        assert_eq!(extras, []);
    }
}
