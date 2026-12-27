// SPDX-License-Identifier: GPL-3.0-only
//! Everyone and everything in the room for the area around the console's picture, in the game's own order.
//!
//! Read from the cartridge (US addresses; every release holds the same routine, found by its first bytes): $17A4 walks
//! the room's objects, sorted from front to back, and builds the sprite list in work RAM, which the next vertical blank
//! sends to the chip. Two sprites at the list's head hide the lines behind the status strip.
//!
//! An object stands at x - y across and x/2 + y/2 - z down, less the camera. It is left out when that is not between 0 and
//! $240 across and 0 and $1E0 down, counted as the chip does, and the place across keeps only nine bits: past 383 a sprite
//! comes back at the far left. Its picture is a list of pieces: size, a spare byte (in the first piece: how many there
//! are), attribute, place down and across. With bit 7 of the first size set, the attribute also holds the address of the
//! piece's tiles, which are sent to the chip for each frame.
//!
//! The objects the game drew are taken from its own list, with the lost bits put back; those it left out are built here
//! in the same way.

use mdengine::game::Watches;
use mdengine::genesis::{Board, Mem};
use mdengine::m68k::M68k;
use mdengine::vdp::Vdp;
use shared::Bytes;
use widescreen::{Round, Sprite};

/// How the routine begins, and from there: after each object, and the end.
const START: [u8; 12] = [0x47, 0xf8, 0xca, 0x04, 0x18, 0x38, 0xc6, 0xe0, 0x38, 0x78, 0xc6, 0xe4];
const NEXT: u32 = 0xd0;
const END: u32 = 0xf6;
/// In work RAM: the list being built, where it goes on at the routine's start, and the camera less 128.
const LIST: usize = 0xc000;
const LIST_FROM: i32 = 0xc6e4;
const CAMERA_X: i32 = 0xc8bc;
const CAMERA_Y: i32 = 0xc8be;
/// Sprites kept of one frame.
const MOST: usize = 512;

/// A sprite that the game has a place for, and where in the cartridge its tiles are if they are not in video memory.
struct Piece {
    sprite: Sprite,
    tiles: Option<i32>,
}

/// A frame's objects, and the game's list as built, to be found again in the chip's table.
#[derive(Default)]
struct Built {
    list: Vec<u8>,
    pieces: Vec<Piece>,
}

/// Follows the game's routine and hands over each frame's objects once the chip has that frame's list.
#[derive(Default)]
pub struct Objects {
    start: u32,
    /// How far the list is.
    from: usize,
    now: Option<Built>,
    /// The newest first.
    last: [Built; 2],
}

/// Tiles in a piece of this size.
fn tiles_of(size: i32) -> i32 {
    ((size >> 2 & 3) + 1) * ((size & 3) + 1)
}

/// An object's place as the chip counts.
fn place_of(ram: &[u8], at: i32) -> (i32, i32) {
    let (x, y) = (ram.s16(at + 10), ram.s16(at + 14));
    let word = |n: i32| i32::from(n as i16);
    (word(x - y - ram.u16(CAMERA_X)), word((x >> 1) + (y >> 1) - ram.u16(at + 18) - ram.u16(CAMERA_Y)))
}

/// An object's pieces as the game's routine makes them; none for icons and letters.
fn build(rom: &[u8], ram: &[u8], at: i32) -> Vec<Piece> {
    let flags = ram.u16(at + 6);
    let (px, py) = place_of(ram, at);
    let byte = |n: i32| i32::from(n as i8);
    let sprite = |x: i32, y: i32, size: i32, attr: i32| Sprite { x: x - 128, y: y - 128, size, attr, bank: false };
    if flags & 0x8000 == 0 {
        return Vec::new();
    }
    let look = ram.u16(at + 0x1e);
    if flags & 0x100 != 0 {
        // Pictures made by code: two of the five kinds are a single sprite.
        let single = [0, 16].contains(&ram.u16(at + 0x1a));
        let one = sprite(px + byte(ram.u8(at + 0x16)), py + byte(ram.u8(at + 0x17)), ram.u8(at + 0x1c), look);
        return single.then_some(Piece { sprite: one, tiles: None }).into_iter().collect();
    }
    let mut p = ram.address(at + 0x1a) & 0xff_ffff;
    if p < 0x200 {
        return Vec::new();
    }
    let head = rom.u16(p);
    let sent = head & 0x8000 != 0;
    let piece = |_| {
        let size = rom.u8(p);
        let attr = rom.u16(p + 2) ^ look;
        let tiles = sent.then(|| rom.address(p + 2) & 0xff_ffff);
        p += if sent { 6 } else { 4 };
        let (dy, dx) = (byte(rom.u8(p)), byte(rom.u8(p + 1)));
        p += 2;
        let dx = if look & 0x800 != 0 { -dx - ((size << 1 & 0x18) + 8) } else { dx };
        Piece { sprite: sprite(px + dx, py + dy, size & 15, if sent { attr & 0xf800 } else { attr }), tiles }
    };
    (0..head & 0xff).map(piece).collect()
}

impl Objects {
    pub fn power_on(&mut self, mem: &Mem, watches: &mut Watches) {
        *self = Objects::default();
        let rom = mem.rom();
        let mut found = (0x200..0x4000).step_by(2).filter(|&at| rom.get(at..at + START.len()) == Some(&START));
        if let (Some(at), None) = (found.next(), found.next()) {
            self.start = at as u32;
            [0, NEXT, END].into_iter().for_each(|step| watches.code(self.start + step));
        }
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        let (ram, rom) = (&board.mem.ram[..], board.mem.rom());
        let end = (cpu.r[12] & 0xffff) as usize;
        if cpu.pc == self.start {
            self.now = Some(Built::default());
            self.from = ram.u16(LIST_FROM) as usize;
        } else if cpu.pc == self.start + NEXT {
            self.object(rom, ram, (cpu.r[13] & 0xffff) as i32, end);
        } else if let Some(mut now) = self.now.take().filter(|_| end >= LIST) {
            now.list = ram[LIST..end].to_vec();
            self.last.swap(0, 1);
            self.last[0] = now;
        }
    }

    /// An object is done; the list goes up to `to`.
    fn object(&mut self, rom: &[u8], ram: &[u8], at: i32, to: usize) {
        let from = std::mem::replace(&mut self.from, to);
        let Some(built) = &mut self.now else { return };
        let (px, py) = place_of(ram, at);
        if to > from {
            for p in (from..to).step_by(8).map(|p| p as i32) {
                let x = ram.u16(p + 6);
                let x = if x > 0x1ff { ram.s16(p + 6) } else { x + 512 * (px - x + 256).div_euclid(512) };
                let sprite = Sprite { x: x - 128, y: ram.s16(p) - 128, size: ram.u8(p + 2) & 15, attr: ram.u16(p + 4), bank: false };
                built.pieces.push(Piece { sprite, tiles: None });
            }
        } else if !(0..=0x240).contains(&px) || !(0..=0x1e0).contains(&py) {
            built.pieces.extend(build(rom, ram, at));
        }
        built.pieces.truncate(MOST);
    }

    /// Puts the objects of the picture into `round`. The chip holds the newest list or the one before; its last sprite
    /// does not always reach the chip. False when neither is there, just after a state was loaded.
    pub fn show(&self, rom: &[u8], vdp: &Vdp, round: &mut Round) -> bool {
        round.extras.clear();
        let table = (vdp.reg[5] as usize & 0x7e) << 9;
        let on_chip = |b: &&Built| {
            let long = b.list.len().saturating_sub(8);
            long > 8 && vdp.vram.get(table..table + long) == Some(&b.list[..long])
        };
        let Some(built) = self.last.iter().find(on_chip) else { return false };
        for Piece { sprite, tiles } in &built.pieces {
            let Some(at) = *tiles else {
                round.extras.push(*sprite);
                continue;
            };
            let long = tiles_of(sprite.size) as usize * 32;
            let place = round.bank.place(at as u32, || rom.get(at as usize..at as usize + long).map(<[u8]>::to_vec));
            round.extras.extend(place.map(|tile| Sprite { attr: sprite.attr | tile, bank: true, ..*sprite }));
        }
        true
    }

    /// Another moment was loaded.
    pub fn forget(&mut self) {
        (self.now, self.last) = Default::default();
    }
}
