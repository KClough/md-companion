// SPDX-License-Identifier: GPL-3.0-only
//! The things beside the console's picture. The game keeps a thing alive for a while past its picture, but lists sprites
//! only for what is close to it. Its builder ($B658) is watched here: what it leaves out for being too far to a side is
//! listed too, and a piece whose place does not fit the chip's nine bits gets its whole place. The status display has a
//! builder of its own ($B794), so its pieces are known one by one.

use crate::resting::Resting;
use crate::tiles::TileBank;
use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use widescreen::Sprite;

/// The list is begun, a thing is asked for, a piece has its place, and the status display's piece count is known.
const BEGIN: u32 = 0xb018;
const BEGIN_STAGE: u32 = 0xad76;
const THING: u32 = 0xb658;
const PIECE: u32 = 0xb73c;
const PIECE_WIDE: u32 = 0xb780;
const DISPLAY: u32 = 0xb7ba;
/// The list goes to the chip.
const SENT: u32 = 0x13a8a;
/// Pieces listed so far.
const COUNT: i32 = 0x1016;
const MOST: usize = 160;
/// Bytes between a picture's first byte and its pieces, by two bits of that byte.
const SKIP: i32 = 0xb654;
/// A thing whose number of pieces is in the thing.
const COUNTED: i32 = 0x74;
/// Things thrown, then everybody else.
const NEAR_THINGS: i32 = 0x1178;
const THINGS: i32 = 0x1500;
const LAST_THING: i32 = 0x1c80;
const THING_SIZE: i32 = 0x78;

/// How many pieces the status display has: it is listed first, part by part ($AD76).
fn display_pieces(rom: &[u8], ram: &[u8]) -> usize {
    let mut parts = vec![0x1092, 0x107c];
    if ram.u8(0xd0c) != 0 {
        parts.push(0x1066);
    }
    if ram.u16(0xcc8) != 4 {
        parts.push(0x10a8);
    }
    if ram.u8(0x1026) == 0 {
        parts.push(0x10d4);
        if ram.u8(0x1042) == 0 {
            parts.push(0x10ea);
        }
    }
    if ram.u8(0x13e4) != 0 && (ram.u8(0x1026) != 0 || ram.u8(0x1042) == 0) {
        parts.push(0x10be);
    }
    let mut count = 0;
    for part in parts {
        let pictures = (ram.u32(part + 0xc) & 0xff_ffff) as i32;
        if ram.u8(part + 1) & 0x10 != 0 || pictures < 0x200 || (pictures + 512) as usize >= rom.len() {
            continue;
        }
        count += rom.u16(pictures + rom.s16(pictures + ram.u8(part + 0x10) * 2));
    }
    count.min(80) as usize
}

#[derive(Clone)]
pub struct List {
    /// The game's own pieces: the whole place across, as the chip counts.
    pub across: [i32; 80],
    /// Whether a piece is the status display's.
    pub display: [bool; 80],
    /// What the game left out.
    pub sprites: Vec<Sprite>,
}

impl Default for List {
    fn default() -> Self {
        List { across: [0; 80], display: [false; 80], sprites: Vec::new() }
    }
}

#[derive(Default)]
pub struct Pieces {
    making: List,
    /// The list that belongs to the picture being shown.
    pub shown: List,
    /// Pixels wanted beside the console's picture.
    pub left: i32,
    pub right: i32,
    resting: Resting,
    pub tiles: TileBank,
}

impl Pieces {
    pub fn watch(watches: &mut Watches) {
        [BEGIN, BEGIN_STAGE, THING, PIECE, PIECE_WIDE, DISPLAY, SENT].into_iter().for_each(|at| watches.code(at));
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        let (ram, rom) = (&board.mem.ram[..], board.mem.rom());
        match cpu.pc {
            BEGIN | BEGIN_STAGE => {
                if ram.u16(COUNT) == 0 {
                    self.making = List::default();
                }
            }
            THING => self.left_out(rom, ram, (cpu.r[8] & 0xffff) as i32),
            PIECE | PIECE_WIDE => {
                // D2 is the number of the next piece, D3 this one's place.
                let n = (cpu.r[2] & 0xff) as usize;
                if let Some(across) = n.checked_sub(1).and_then(|n| self.making.across.get_mut(n)) {
                    *across = i32::from(cpu.r[3] as i16);
                }
            }
            DISPLAY => {
                let from = (cpu.r[3] & 0xffff) as usize;
                let to = from + (cpu.r[1] & 0xffff) as usize;
                self.making.display.iter_mut().take(to).skip(from).for_each(|d| *d = true);
            }
            _ => {
                self.shown.clone_from(&self.making);
                if self.left + self.right > 0 {
                    let (shown, tiles) = (&mut self.shown, &mut self.tiles);
                    self.resting.draw(rom, ram, -self.left - 64, 320 + self.right + 64, |(thing, x, y)| {
                        add(shown, tiles, rom, thing, 0, [x, y], false);
                    });
                }
            }
        }
    }

    /// After a jump to a saved moment the list about to be sent is made again from work RAM.
    pub fn forget(&mut self, rom: &[u8], ram: &[u8]) {
        (self.making, self.shown) = (List::default(), List::default());
        self.resting.forget();
        let display = display_pieces(rom, ram);
        self.making.display.iter_mut().take(display).for_each(|d| *d = true);
        let mut thing = NEAR_THINGS;
        while thing <= LAST_THING {
            if thing == NEAR_THINGS + 4 * THING_SIZE {
                thing = THINGS;
            }
            if ram.u8(thing) != 0 && ram.u8(thing + 1) & 1 != 0 {
                self.left_out(rom, ram, thing);
            }
            thing += THING_SIZE;
        }
    }

    fn left_out(&mut self, rom: &[u8], ram: &[u8], thing: i32) {
        let flags = ram.u8(thing + 1);
        // $80 and $20: too far; $10: not to be seen.
        if flags & 0xa0 == 0 || flags & 0x10 != 0 {
            return;
        }
        let place = [ram.s16(thing + 0x24), ram.s16(thing + 0x26)];
        add(&mut self.making, &mut self.tiles, rom, ram, thing, place, true);
    }
}

/// The builder's own sums for a thing at a place as the chip counts.
fn add(list: &mut List, tiles: &mut TileBank, rom: &[u8], ram: &[u8], thing: i32, [x, y]: [i32; 2], started: bool) {
    let flags = ram.u8(thing + 1);
    let pictures = (ram.u32(thing + 0xc) & 0xff_ffff) as i32;
    if ram.u8(thing + 0x10) == 0xfd || pictures < 0x200 || pictures as usize >= rom.len() || !(0x20..=0x1c0).contains(&y) {
        return;
    }
    let mut at = pictures + rom.s16(pictures + ram.u8(thing + 0x10) * 2);
    let first = rom.u8(at);
    let mut pieces = first & 0x1f;
    if ram.u8(thing) == COUNTED && ram.u8(thing + 0x54) != 0 {
        pieces = ram.u8(thing + 0x54);
    }
    at += rom.u8(SKIP + (first >> 5 & 3));
    let mirrored = flags & 0x40 != 0;
    let turned = (ram.u8(thing + 6) & 7) << 13 | if mirrored { 0x800 } else { 0 };
    let Some(moved) = tiles.move_to(rom, ram, thing, started) else { return };
    while pieces > 0 && list.sprites.len() < MOST && (at + 8) as usize <= rom.len() {
        let (mut dx, dy);
        if first & 0x80 != 0 {
            (dx, dy) = (rom.s16(at), rom.s16(at + 2));
            at += 4;
        } else {
            (dx, dy) = (i32::from(rom.u8(at) as i8), i32::from(rom.u8(at + 1) as i8));
            at += 2;
        }
        let size = rom.u8(at);
        if mirrored {
            dx = -(dx + ((size & 0xc) << 1) + 8);
        }
        let look = ((rom.u16(at + 2) ^ turned) + ram.u16(thing + 0x14)) & 0xffff;
        let attr = (look + moved) & 0xffff;
        list.sprites.push(Sprite { x: x + dx - 128, y: y + dy - 128, size, attr, bank: moved != 0 });
        at += 4;
        pieces -= 1;
    }
}
