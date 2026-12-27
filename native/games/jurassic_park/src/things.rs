// SPDX-License-Identifier: GPL-3.0-only
//! The things beside the console's picture. The game lists what is up to 100 pixels past it, so most of the margins is
//! drawn by its own list. Missing are the things it has not made yet (it makes one 50 pixels before the picture) and, in a
//! very wide picture, those past the 100. Both are listed here, with their tiles from the cartridge.
//!
//! A thing not made yet is made first on a second processor and a copy of work RAM, by the game's own routine and for one
//! turn, to see how it stands.
//!
//! A thing's sprite list in the cartridge is 14 bytes a piece (its tiles' place, its place, what to add to the tile number,
//! the chip's flips and palette, its size), ended by a long word of 0. The game's builder reads it at $2848.

use crate::memory::*;
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{Bank, Margins, Sprite};

/// The game's sprite list for the next picture is finished, and it goes to the chip.
pub const LISTED: u32 = 0x2826;
pub const SENT: u32 = 0x167c;
const MAX: usize = 160;
/// A thing in front of others has a smaller number here.
const DEPTH: usize = 0x25;
/// Nothing in the game is larger than this from its own place.
const REACH: i32 = 112;
/// One turn of a thing's own script.
const TURN: u32 = 0x2b94;
/// The sprite list of a thing that has none yet.
const NOTHING: i32 = 0x46b24;
/// Which tiles of video memory are taken.
const TILES_TAKEN: std::ops::Range<usize> = 0x21a8..0x2438;
const STEPS: usize = 20000;
const FLAGS: i32 = 0x19;
const OVER: i32 = 0x7000;

pub struct Piece {
    /// Where its tiles are in the cartridge.
    pub from: i32,
    pub dx: i32,
    pub dy: i32,
    /// What the game adds up for the chip's word, without the thing's first tile.
    pub look: i32,
    pub flips: i32,
    /// The chip's size byte: width - 1 in bits 2 and 3, height - 1 in bits 0 and 1.
    pub size: i32,
}

impl Piece {
    pub fn cells(&self) -> (i32, i32) {
        ((self.size >> 2 & 3) + 1, (self.size & 3) + 1)
    }
}

/// None where there is no list, or one whose tiles are not in the cartridge.
pub fn pieces(rom: &[u8], mut at: i32) -> Option<Vec<Piece>> {
    let mut list = Vec::new();
    while list.len() < 40 {
        if at < 0x200 || at + 14 > rom.len() as i32 {
            return None;
        }
        let from = rom.address(at) & 0xff_ffff;
        if from == 0 {
            return Some(list);
        }
        let word = rom.u16(at + 10);
        let look = rom.u16(at + 8) + (word & 0x07ff);
        let piece = Piece { from, dx: rom.s16(at + 4), dy: rom.s16(at + 6), look, flips: word & 0x9800, size: rom.u8(at + 13) & 15 };
        let (wide, high) = piece.cells();
        if from < 0x200 || from + wide * high * 32 > rom.len() as i32 {
            return None;
        }
        list.push(piece);
        at += 14;
    }
    None
}

/// A record of a thing: the console's own, or one made on the second processor.
type Thing = Vec<u8>;

/// A sprite to show in the margins: its place and size, the chip's word without a tile, and its tiles in the cartridge.
#[derive(Clone, Copy)]
struct Listed {
    sprite: Sprite,
    from: i32,
}

#[derive(Default)]
pub struct Things {
    second: Option<Twin>,
    /// By routine, number and place: the things as they stand after a turn.
    made: HashMap<(u32, i32, i32, i32), Vec<Thing>>,
    /// The list for the picture the chip has, and the one the game is making.
    shown: Vec<Listed>,
    making: Vec<Listed>,
}

impl Things {
    /// The sprites of the picture the chip has, their tiles put into the bank.
    pub fn show(&self, rom: &[u8], bank: &mut Bank, extras: &mut Vec<Sprite>) {
        extras.clear();
        for &Listed { sprite, from } in &self.shown {
            let length = sprite.width() / 8 * (sprite.height() / 8) * 32;
            let tiles = || rom.get(from as usize..(from + length) as usize).map(<[u8]>::to_vec);
            if let Some(tile) = bank.place(from as u32, tiles) {
                extras.push(Sprite { attr: sprite.attr | tile, ..sprite });
            }
        }
    }

    /// The game has sent its list to the chip.
    pub fn sent(&mut self) {
        std::mem::swap(&mut self.shown, &mut self.making);
    }

    /// After a jump to another moment.
    pub fn forget(&mut self, rom: &[u8], ram: &[u8], margins: Margins) {
        self.made.clear();
        self.list(rom, ram, margins);
        self.sent();
    }

    /// Lists what is in the margins and not in the game's own list.
    pub fn list(&mut self, rom: &[u8], ram: &[u8], margins: Margins) {
        self.making.clear();
        let Margins { left, right, top, bottom } = margins;
        if left + right + top + bottom == 0 || !in_level(ram) {
            return;
        }
        let camera = (ram.s16(CAMERA_X), ram.s16(CAMERA_Y));
        let mut found: Vec<(Thing, i32, i32)> = Vec::new();
        let look = |thing: &[u8], found: &mut Vec<(Thing, i32, i32)>| {
            if thing.u16(LOOKS) & 0x20 != 0 {
                return;
            }
            let (x, y) = (pixels(thing, AT_X) - camera.0, pixels(thing, AT_Y) - camera.1);
            if x > -left - REACH && x < 320 + right + REACH && y > -top - REACH && y < 224 + bottom + REACH {
                found.push((thing.to_vec(), x, y));
            }
        };
        for i in 0..THING_COUNT {
            let at = THINGS + i * THING_SIZE;
            let (x, y) = (pixels(ram, at + AT_X) - camera.0, pixels(ram, at + AT_Y) - camera.1);
            // The builder's own limits: inside them the game's list has it.
            if ram.u16(at) != 0 && (!(-100..=420).contains(&x) || !(-100..=324).contains(&y)) {
                look(&ram[at as usize..][..THING_SIZE as usize], &mut found);
            }
        }
        let (west, north) = (camera.0 - left - REACH, camera.1 - top - REACH);
        let (east, south) = (west + 320 + left + right + 2 * REACH, north + 224 + top + bottom + 2 * REACH);
        for at in placed(ram) {
            if ram.u16(at + STATE) >= OVER || ram.u8(at + LEFT) == 0 {
                continue;
            }
            let (x, y) = (ram.u16(at + X), ram.u16(at + Y));
            let room = ram.u8(at + FLAGS) & 1 != 0;
            let (far_x, far_y) = if room { (ram.u16(at + FAR_X), ram.u16(at + FAR_Y)) } else { (x, y) };
            if x > east || y > south || far_x < west || far_y < north {
                continue;
            }
            let key = (ram.u32(at + MAKE), ram.u16(at + INDEX), x, y);
            let second = &mut self.second;
            let things = self.made.entry(key).or_insert_with(|| make(second.get_or_insert_with(|| Twin::new(rom.to_vec())), ram, at));
            for thing in things.iter() {
                look(thing, &mut found);
            }
        }
        found.sort_by_key(|f| f.0[DEPTH]);
        for (thing, x, y) in found {
            self.add(rom, &thing, x, y, margins);
        }
    }

    fn add(&mut self, rom: &[u8], thing: &[u8], x: i32, y: i32, margins: Margins) {
        let (looks, looks2) = (thing.u16(LOOKS), thing.u16(LOOKS_2));
        // Not drawn at all.
        if looks & 0x02 != 0 || looks2 & 0x40 != 0 {
            return;
        }
        let Some(all) = pieces(rom, thing.address(SPRITES) & 0xff_ffff) else { return };
        for p in all {
            if self.making.len() >= MAX {
                return;
            }
            let (wide, high) = p.cells();
            let px = x + if looks & 0x0800 != 0 { -p.dx - wide * 8 } else { p.dx };
            let py = y + if looks & 0x1000 != 0 { -p.dy - high * 8 } else { p.dy };
            if px + 32 <= -margins.left || px >= 320 + margins.right || py + 32 <= -margins.top || py >= 224 + margins.bottom {
                continue;
            }
            let attr = (((looks ^ looks2 ^ p.flips) & 0x9800) + p.look) & 0xf800;
            let sprite = Sprite { x: px, y: py, size: p.size, attr, bank: true };
            self.making.push(Listed { sprite, from: p.from });
        }
    }
}

/// Runs a routine of the game on the copy, to its return. False when it does not come back.
fn call(twin: &mut Twin, pc: u32, mut r: [u32; 16]) -> bool {
    const STACK: usize = 0xf800;
    twin.ram_mut()[STACK..][..4].fill(0);
    r[15] = 0xff0000 | STACK as u32;
    twin.start(pc, r);
    twin.run(0, STEPS, |_, _| {})
}

/// The things the record at `at` makes, as they stand after one turn.
fn make(twin: &mut Twin, ram: &[u8], at: i32) -> Vec<Thing> {
    twin.ram_mut().copy_from_slice(ram);
    let record = |i: i32| (THINGS + i * THING_SIZE) as usize;
    // Room for it, whatever is alive: all but the player and the status display make way.
    twin.ram_mut()[record(2)..record(THING_COUNT)].fill(0);
    twin.ram_mut()[TILES_TAKEN].fill(0);
    let mut r = [0; 16];
    r[7] = ram.u16(at + INDEX) as u32;
    r[13] = 0xff0000 | at as u32;
    if !call(twin, ram.u32(at + MAKE) & 0xff_ffff, r) {
        return Vec::new();
    }
    let mut things = Vec::new();
    for i in 2..THING_COUNT {
        if twin.ram()[..].u16(record(i) as i32) == 0 {
            continue;
        }
        let mut r = twin.cpu.r;
        r[8] = 0xff0000 | record(i) as u32;
        if !call(twin, TURN, r) {
            continue;
        }
        let thing = twin.ram()[record(i)..record(i + 1)].to_vec();
        let list = thing.address(SPRITES) & 0xff_ffff;
        if list != NOTHING && list >= 0x200 && (list as usize) < twin.rom().len() {
            things.push(thing);
        }
    }
    things
}
