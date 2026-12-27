// SPDX-License-Identifier: GPL-3.0-only
//! What stands beside the console's picture. The game moves every thing of a level each frame wherever it is, but has a
//! thing draw itself only while it touches the picture. A thing's own routine puts lines on a list in work RAM: a place
//! on the sheet, a picture in the cartridge, its size. Here the routines of the things beside the picture are run on a
//! copy of the work RAM, and the lines they make are drawn from the cartridge. The game itself is not touched.

use crate::memory::{A_PART, CAMERA_X, CAMERA_Y, PART, THING, THINGS};
use shared::{scratch, Bytes};
use std::rc::Rc;
use widescreen::{Machine, Round, Sprite};

/// The list: 31 lines of 16 bytes, a line that begins with 0 ends it. Where the next line goes.
pub const LIST: i32 = 0x0fc6;
pub const LINES: i32 = 31;
pub const LINE: i32 = 16;
pub const NEXT: i32 = 0x0faa;
/// The routines by kind, six bytes each; what the caller leaves in RAM for them.
pub const ROUTINES: i32 = 0x1aaac;
pub const HEIGHT_NOW: i32 = 0x0f8c;
/// The routines that draw a line of the list, by its first word.
pub const DRAWERS: i32 = 0x1adf2;
pub const DRAWER_KINDS: i32 = 27;
/// The things' colours, a row of sixteen for each group; the chip holds one group's at a time, in its second row.
pub const GROUPS: i32 = 0x1cb4;
pub const GROUP_COUNT: i32 = 16;
/// The longest routine met takes 427 instructions.
pub const STEPS: i32 = 3000;
/// The sheet's place 16 is the picture's place 0.
pub const SHIFT: i32 = 16;
pub const MAX: i32 = 200;
pub const BANK_TILES: i32 = 0x800;

const STACK: u32 = 0x100 - 4;

#[derive(Default)]
pub struct Sprites {
    rom: Option<Rc<[u8]>>,
    /// The margins, in pixels.
    pub left: i32,
    pub right: i32,
    /// The next free tile of the bank.
    bank: i32,
    /// For each colour of a group the nearest of those the chip holds, and what that was worked out for.
    near: [u8; 16],
    near_for: (i32, [u16; 15]),
}

impl Sprites {
    /// Lays out what the picture about to be drawn needs beside the console's.
    pub fn step(&mut self, m: &Machine, round: &mut Round) {
        round.extras.clear();
        self.bank = 1;
        let (rom, ram) = (m.rom, m.ram);
        let x = ram.u16(CAMERA_X);
        let y = ram.u16(CAMERA_Y);
        // The things in the picture that reach out of it are on the game's own list.
        self.list(m, round, ram, x, y, -1);
        if self.left == 0 && self.right == 0 {
            return;
        }
        let first = THINGS + (ram.u8(PART) & 1) * A_PART * THING;
        let mut copy = Vec::new();
        for i in 0..A_PART {
            let at = first + i * THING;
            // The game's own walk along the things ends at the first empty place.
            if ram.u16(at) == 0 {
                break;
            }
            let kind = ram.u16(at + 0x28);
            let from = ram.s16(at) - SHIFT - x;
            let to = from + ram.u16(at + 4);
            let top = ram.s16(at + 2) - y;
            if kind == 0 || top > 192 || top + ram.u16(at + 6) < 0 {
                continue;
            }
            if (from <= 320 && to >= 0) || from > 320 + self.right || to < -self.left {
                continue;
            }
            if copy.is_empty() {
                copy = ram.to_vec();
            }
            if self.run(rom, &mut copy, at, kind, i) {
                self.list(m, round, &copy, x, y, ram.u8(at + 9));
            }
        }
    }

    /// One thing draws itself on the copy.
    fn run(&mut self, rom: &[u8], copy: &mut Vec<u8>, at: i32, kind: i32, i: i32) -> bool {
        let code = self.rom.get_or_insert_with(|| Rc::from(rom));
        let mut ram = copy.clone();
        ram[LIST as usize..][..(LINES * LINE) as usize].fill(0);
        ram[NEXT as usize..][..4].fill(0);
        ram.copy_within(at as usize + 0x32..at as usize + 0x34, HEIGHT_NOW as usize);
        let mut registers = [0; 16];
        registers[7] = (i as u32) << 8;
        registers[8] = 0xff_0000 + at as u32;
        let start = (ROUTINES + (kind - 1) * 6) as u32;
        match scratch::call(code, ram, start, STACK, &mut registers, STEPS as usize) {
            Some(after) => {
                *copy = after;
                true
            }
            None => false,
        }
    }

    fn list(&mut self, m: &Machine, round: &mut Round, ram: &[u8], x: i32, y: i32, group: i32) {
        let rom = m.rom;
        for i in 0..LINES {
            let at = LIST + i * LINE;
            let drawer = ram.u16(at);
            if drawer == 0 {
                return;
            }
            if drawer > DRAWER_KINDS {
                continue;
            }
            let (wide, high) = match drawer {
                1 | 2 => (16, 16),
                3 | 4 => (32, 32),
                _ => (ram.u16(at + 10), ram.u16(at + 12)),
            };
            let thing = Thing {
                art: ram.address(at + 6) & 0xff_ffff,
                flip: ram.u8(at + 6) >= 0x80,
                x: ram.s16(at + 2) - SHIFT - x,
                y: ram.s16(at + 4) - y,
                wide,
                high,
                from: 0,
                to: high,
                palette: if drawer == 13 { 2 } else { 1 },
                group,
            };
            if drawer < 7 || drawer == 13 {
                self.thing(m, round, thing);
                continue;
            }
            // A thing that comes up out of the ground or down from above: as much of it as is out.
            let routine = rom.address(DRAWERS + (drawer - 1) * 6 + 2);
            let found = (routine..routine + 0x60).step_by(2).find(|&c| rom.u16(c) == 0x30fc && rom.u16(c + 4) == 0x30fc);
            let Some(c) = found else { continue };
            let (whole, width) = (rom.s16(c + 6), rom.u16(c + 2));
            let thing = Thing { wide: width, palette: 1, ..thing };
            if whole > 0 {
                self.thing(m, round, Thing { high: whole, from: 0, to: high, ..thing });
            } else {
                self.thing(m, round, Thing { y: thing.y + high + whole, high: -whole, from: -whole - high, to: -whole, ..thing });
            }
        }
    }

    /// A picture cut into the chip's sprites as the game cuts it ($10A8E): columns of 32 pixels from its first edge, each
    /// in pieces of 32 from the top, tile after tile.
    fn thing(&mut self, m: &Machine, round: &mut Round, thing: Thing) {
        let Thing { mut art, flip, x, y, wide, high, from, to, palette, group } = thing;
        if art == 0 || wide > 256 || high > 256 {
            return;
        }
        // Nothing of it beside the picture: the game has drawn all there is.
        if x >= 0 && x + wide <= 320 {
            return;
        }
        let tall = (high + 7) & !7;
        let colours = if group >= 0 && palette == 1 { self.colours(m, group) } else { None };
        for column in (0..wide).step_by(32) {
            let w = 32.min((wide - column + 7) & !7);
            let across = if flip && wide > 32 { x + wide - column - w } else { x + column };
            for row in (0..tall).step_by(32) {
                let h = 32.min(tall - row);
                let tiles = (w * h) >> 6;
                if round.extras.len() >= MAX as usize || self.bank + tiles > BANK_TILES {
                    return;
                }
                let start = self.bank as usize * 32;
                let bank = &mut round.bank.tiles_mut()[start..start + tiles as usize * 32];
                for (n, four) in (0..).zip(bank.chunks_exact_mut(4)) {
                    let line = row + n % h;
                    let shown = line >= from && line < to;
                    for (b, byte) in (n * 4..).zip(four) {
                        let two = if shown { m.rom.u8(art + b) as u8 } else { 0 };
                        *byte = colours.map_or(two, |c| c[usize::from(two >> 4)] << 4 | c[usize::from(two & 15)]);
                    }
                }
                let attr = (palette << 13) | if flip { 0x800 } else { 0 } | self.bank;
                let size = ((w / 8 - 1) << 2) | (h / 8 - 1);
                round.extras.push(Sprite { x: across, y: y + row, size, attr, bank: true });
                self.bank += tiles;
                art += tiles * 32;
            }
        }
    }

    /// The chip holds the colours of the group last met. A thing of another group gets the nearest of them.
    fn colours(&mut self, m: &Machine, group: i32) -> Option<[u8; 16]> {
        if group >= GROUP_COUNT {
            return None;
        }
        let own = |i: usize| m.rom.u16(GROUPS + group * 32 + i as i32 * 2);
        let held: [u16; 15] = std::array::from_fn(|i| m.vdp.cram[17 + i]);
        if (1..16).all(|i| own(i) & 0xeee == i32::from(held[i - 1]) & 0xeee) {
            return None;
        }
        if self.near_for != (group + 1, held) {
            self.near_for = (group + 1, held);
            for i in 1..16 {
                let apart = |j: &usize| {
                    let (want, have) = (own(i), i32::from(held[*j - 1]));
                    [1, 5, 9].iter().map(|bit| (((want >> bit) & 7) - ((have >> bit) & 7)).pow(2)).sum::<i32>()
                };
                self.near[i] = (1..16).min_by_key(apart).unwrap_or(1) as u8;
            }
        }
        Some(self.near)
    }
}

/// One picture of the list: where its art lies, its place and size, which of its rows show, and its colours.
#[derive(Clone, Copy)]
struct Thing {
    art: i32,
    flip: bool,
    x: i32,
    y: i32,
    wide: i32,
    high: i32,
    from: i32,
    to: i32,
    palette: i32,
    group: i32,
}
