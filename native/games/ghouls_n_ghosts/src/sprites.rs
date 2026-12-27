// SPDX-License-Identifier: GPL-3.0-only
//! The things beside the console's picture. The game keeps a thing alive for a while past its picture, but lists sprites
//! only for what is within about 64 pixels of it. Each frame a thing asks to be listed; the ones that were too far away
//! are drawn here from the same record, by the list builder's own sums.

use crate::code::Code;
use crate::waiting::Waiting;
use mdengine::game::Watches;
use mdengine::genesis::Board;
use mdengine::m68k::M68k;
use shared::Bytes;
use std::collections::BTreeSet;
use widescreen::Sprite;

/// Where a thing asks: enemies and items, shots, sparks, two that ask by themselves. A1 is the thing.
pub const ASKS: [u32; 6] = [0xe196, 0xe30e, 0xe38e, 0xe40c, 0x1c7aa, 0x1c7ec];
/// The list is begun; a thing's sprites are listed (A1 the thing, D6 the sprites so far).
const BEGIN: u32 = 0x104fa;
const LIST: u32 = 0x10b0c;
/// Not 0 while the second list is made.
const WHICH: i32 = 0xf764;
/// The camera the list is made with.
pub const CAMERA_X: i32 = 0xe4b8;
pub const CAMERA_Y: i32 = 0xe4ba;
const MOST: usize = 160;
const LOWEST: i32 = 288;
const HIGHEST: i32 = -96;

#[derive(Clone)]
pub struct Sprites {
    /// What the game left out.
    pub extras: Vec<Sprite>,
    /// For a sprite of the game's own whose place does not fit the chip's nine bits: its whole place, or 0.
    pub whole: [i32; 80],
}

impl Default for Sprites {
    fn default() -> Self {
        Sprites { extras: Vec::new(), whole: [0; 80] }
    }
}

#[derive(Default)]
pub struct Things {
    lists: [Sprites; 2],
    /// Which of the two belongs to the picture being shown.
    shown: usize,
    asked: BTreeSet<i32>,
    waiting: Waiting,
    code: Option<&'static Code>,
}

impl Things {
    pub fn watch(&mut self, code: &'static Code, rom: &[u8], watches: &mut Watches) {
        self.code = Some(code);
        self.waiting.power_on(rom, code.moved);
        let moved = code.moved as u32;
        for at in ASKS.into_iter().chain([BEGIN, LIST]) {
            watches.code(at + moved);
        }
        code.sent.iter().for_each(|&at| watches.code(at as u32));
    }

    pub fn shown(&self) -> &Sprites {
        &self.lists[self.shown]
    }

    pub fn reached(&mut self, cpu: &M68k, board: &Board) {
        let Some(code) = self.code else { return };
        if let Some(list) = code.sent.iter().position(|&at| at as u32 == cpu.pc) {
            self.shown = list;
            return;
        }
        let (ram, rom) = (&board.mem.ram[..], board.mem.rom());
        let making = usize::from(ram.u8(WHICH) != 0);
        let at = cpu.pc.wrapping_sub(code.moved as u32);
        let thing = (cpu.r[9] & 0xffff) as i32;
        match at {
            BEGIN => {
                self.lists[making] = Sprites::default();
                // Not listed ($24 is 0): too far away.
                for &thing in self.asked.iter().filter(|&&t| ram.u8(t + 8) != 0 && ram.u8(t + 0x24) == 0) {
                    add(&mut self.lists[making], rom, ram, thing, None);
                }
                self.waiting.add(cpu, rom, ram, &self.asked, &mut self.lists[making]);
                self.asked.clear();
            }
            LIST => add(&mut self.lists[making], rom, ram, thing, Some((cpu.r[6] & 0xff) as usize)),
            _ => {
                self.asked.insert(thing);
            }
        }
    }

    /// After a jump to a saved moment the lists are another moment's.
    pub fn forget(&mut self) {
        self.lists = Default::default();
        self.asked.clear();
        self.waiting.forget();
    }
}

/// `first`: the number the game gives the thing's first sprite; none when it does not list it.
pub fn add(list: &mut Sprites, rom: &[u8], ram: &[u8], thing: i32, first: Option<usize>) {
    let frame = ram.u8(thing + 0xe);
    if frame & 0x80 != 0 {
        return;
    }
    let x = i32::from((ram.u16(thing) - ram.u16(CAMERA_X)) as i16);
    let y = 240 - i32::from((ram.u16(thing + 4) - ram.u16(CAMERA_Y)) as i16);
    // The game leaves out a listed thing that is more than 64 pixels to a side.
    let own = first.filter(|_| (-32..416).contains(&x));
    let pictures = ram.address(thing + 0x30) & 0xff_ffff;
    if pictures < 0x200 || (pictures + 0x200) as usize > rom.len() || !(HIGHEST..=LOWEST).contains(&y) {
        return;
    }
    let mut base = rom.u16(pictures);
    let mut flags = ram.u8(thing + 9);
    if base & 0x800 != 0 {
        base &= !0x800;
        flags ^= 0x80;
    }
    let mut at = pictures + rom.s16(pictures + 2 + frame * 2);
    if at < 0x200 || (at + 0x200) as usize > rom.len() {
        return;
    }
    let turned = if flags & 0x80 != 0 { 0x800 } else { 0 } | if flags & 0x10 != 0 { 0x1000 } else { 0 };
    let pieces = rom.u8(at);
    // More than this mean nothing to draw ($10B66).
    if pieces > 0x80 {
        return;
    }
    at += 1;
    for n in 0..pieces as usize {
        let size = rom.u8(at + 1);
        let mut dy = i32::from(rom.u8(at) as i8);
        let mut dx = i32::from(rom.u8(at + 4) as i8);
        if flags & 0x10 != 0 {
            dy = -dy - ((size & 3) + 1) * 8;
        }
        if flags & 0x80 != 0 {
            dx = -dx - ((size >> 2 & 3) + 1) * 8;
        }
        let px = x - 32 + dx;
        match own {
            Some(first) => {
                if !(-128..384).contains(&px) && first + n < 80 {
                    list.whole[first + n] = px;
                }
            }
            None if list.extras.len() < MOST => {
                let attr = ((rom.u16(at + 2) + base) & 0xffff) ^ turned;
                list.extras.push(Sprite { x: px, y: y + dy, size, attr, bank: false });
            }
            None => {}
        }
        at += 5;
    }
}
