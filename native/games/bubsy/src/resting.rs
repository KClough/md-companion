// SPDX-License-Identifier: GPL-3.0-only
//! What still sleeps in a chapter. The game goes through a list of the chapter's things and wakes each when the camera has
//! it 368 pixels to its right or 112 to its left. At a chapter's ends, and on a very wide screen, the picture shows more
//! than that, so each is woken here first, on a second processor and a copy of work RAM, by the game's own routines and
//! until it asks to be drawn, to see how it stands. It stands still until the game wakes it. Its tiles come from the
//! cartridge. The console's memory is not touched.

use crate::map::{CAMERA_X, CAMERA_Y};
use crate::sprites::{pieces, DRAW, ENTRY, LIST, NEXT, PICTURE, PICTURES, THINGS, THINGS_END, THING_SIZE, TYPE, X, Y};
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{Bank, Sprite};

/// The list: a place across and down and a number, 6 bytes each, by the place across.
const SLEEPERS: i32 = 0xeb28;
const SLEEPERS_END: i32 = 0xfb28;
/// A bit for each number under $7000: got or beaten.
const GONE: i32 = 0x24a;
/// Where the game wakes: from this far left of the camera to this far right.
const BEHIND: i32 = 112;
const AHEAD: i32 = 368;
/// Puts the thing of list entry A0 into a free place.
const WAKE: u32 = 0x140690;
/// A thing's routine, and its marks (bit 3: it has been drawn).
const TURN: i32 = 0x0e;
const MARKS: i32 = 0x22;
/// Which of the changing places for tiles are taken, every second byte.
const TAKEN: i32 = 0x1b6f;
/// Copies to video memory asked for: the source's low word, its high byte, and the place; 16 of each, and whose turn it is.
const COPIES: i32 = 0x1b4e;
const COPY_BANK: i32 = 0x20;
const COPY_TO: i32 = 0x40;
const COPY_TURN: i32 = 0x1bae;
const TURNS: usize = 12;
const STEPS: usize = 4000;
const STACK: u32 = 0xfff0;
/// Waking takes a while: this many in one frame.
const AT_ONCE: usize = 3;

/// Goes through what is still in the list between two places across: its place in work RAM, across, down and number.
pub fn asleep(ram: &[u8], from: i32, to: i32, mut give: impl FnMut(i32, i32, i32, i32)) {
    // The first entry is an empty one, and one far to the right ends the list.
    for at in (SLEEPERS + 6..SLEEPERS_END).step_by(6) {
        let x = ram.u16(at);
        if x >= to {
            return;
        }
        let kind = ram.u16(at + 4);
        let gone = kind < 0x7000 && ram.u8(GONE + (kind >> 3)) & 1 << (kind & 7) != 0;
        if x >= from && kind < 0x8000 && !gone {
            give(at, x, ram.s16(at + 2), kind);
        }
    }
}

/// A thing as it stands when it wakes: pieces with places counted from the thing's.
struct Stance {
    pieces: Vec<Sprite>,
    /// Where its tiles lie in the cartridge, and the tile its entry names; None for tiles the console holds.
    tiles: Option<(i32, i32)>,
}

#[derive(Default)]
pub struct Resting {
    twin: Option<Twin>,
    registers: [u32; 16],
    seen: HashMap<(i32, i32), Option<Stance>>,
}

fn put(ram: &mut [u8], at: i32, word: i32) {
    ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
}

/// The place in work RAM of the thing with this number.
fn awake(ram: &[u8], kind: i32) -> Option<i32> {
    (THINGS..THINGS_END).step_by(THING_SIZE).find(|&at| ram.u16(at + TYPE) == kind)
}

impl Resting {
    pub fn forget(&mut self) {
        self.seen.clear();
    }

    /// Adds what sleeps between `from` and `to`, counted from the camera, with places in the chapter.
    pub fn draw(&mut self, rom: &[u8], ram: &[u8], [from, to]: [i32; 2], bank: &mut Bank, out: &mut Vec<Sprite>) {
        if from >= -BEHIND && to <= AHEAD - 16 {
            return;
        }
        let camera = ram.u16(CAMERA_X);
        let mut woken = 0;
        asleep(ram, (camera + from).max(0), camera + to, |at, x, y, kind| {
            let thing = awake(ram, kind);
            // Awake but not drawn yet, its tiles still on their way: shown where it is by now.
            let drawn = match thing {
                Some(thing) => ram.u8(thing + MARKS) & 8 != 0,
                None => x >= camera - BEHIND && x < camera + AHEAD,
            };
            if drawn {
                return;
            }
            let (now_x, now_y) = thing.map_or((x, y), |thing| (ram.s16(thing + X), ram.s16(thing + Y)));
            if !self.seen.contains_key(&(kind, x)) {
                if woken >= AT_ONCE {
                    return;
                }
                woken += 1;
                let stance = self.wake(rom, ram, at, [x, y], kind);
                self.seen.insert((kind, x), stance);
            }
            let Some(Some(stance)) = self.seen.get(&(kind, x)) else { return };
            // How far its tiles lie in the bank from the ones its entries name.
            let moved = match stance.tiles {
                None => 0,
                Some((source, named)) => {
                    // A picture's tiles: a length in bytes, then the tiles.
                    let load = || {
                        let long = rom.u16(source) as usize;
                        rom.get(source as usize + 2..)?.get(..long).map(<[u8]>::to_vec)
                    };
                    let Some(at) = bank.place(source as u32, load) else { return };
                    at - named
                }
            };
            out.extend(stance.pieces.iter().map(|&piece| {
                let attr = piece.attr & 0xf800 | (piece.attr + moved) & 0x7ff;
                Sprite { x: now_x + piece.x, y: now_y + piece.y, attr, bank: stance.tiles.is_some(), ..piece }
            }));
        });
    }

    fn ram(&mut self) -> &mut [u8] {
        self.twin.as_mut().map_or(&mut [], |twin| &mut twin.ram_mut()[..])
    }

    /// Runs a routine to its end, or until it asks for the thing to be drawn. True when what was asked for came about.
    fn call(&mut self, pc: u32, to_draw: bool) -> bool {
        let Some(twin) = &mut self.twin else { return false };
        twin.ram_mut()[STACK as usize..][..4].fill(0);
        self.registers[15] = 0xff0000 | STACK;
        twin.start(pc, self.registers);
        let mut steps = 0;
        while twin.cpu.pc != 0 && !(to_draw && twin.cpu.pc == DRAW) && steps < STEPS && !twin.cpu.halted && !twin.cpu.stopped {
            twin.step();
            steps += 1;
        }
        self.registers = twin.cpu.r;
        twin.cpu.pc == if to_draw { DRAW } else { 0 }
    }

    /// False when the routines wanted more than the copies hold. The processor is then made anew.
    fn sound(&mut self) -> bool {
        let sound = self.twin.as_ref().is_some_and(|t| !t.strayed() && !t.cpu.halted);
        if !sound {
            self.twin = None;
        }
        sound
    }

    fn wake(&mut self, rom: &[u8], live: &[u8], entry: i32, [x, y]: [i32; 2], kind: i32) -> Option<Stance> {
        let twin = self.twin.get_or_insert_with(|| Twin::new(rom.to_vec()));
        let ram = &mut twin.ram_mut()[..];
        ram.copy_from_slice(live);
        ram[THINGS as usize..THINGS_END as usize].fill(0);
        for at in (THINGS..THINGS_END).step_by(THING_SIZE) {
            put(ram, at + TYPE, 0xffff);
        }
        for i in (0..26).step_by(2) {
            ram[(TAKEN + i) as usize] = 0;
        }
        ram[COPY_TURN as usize] = 0;
        for i in (0..32).step_by(2) {
            put(ram, COPIES + COPY_TO + i, 0);
        }
        // The camera where it wakes the thing from.
        put(ram, CAMERA_X, (x - AHEAD + 8).max(0));
        put(ram, CAMERA_Y, (y - 112).max(0));
        self.registers[8] = 0xff0000 | entry as u32;
        let woke = self.call(WAKE, false);
        if !self.sound() || !woke {
            return None;
        }
        let thing = awake(self.ram(), kind)?;
        let mut copies = HashMap::new();
        for _ in 0..TURNS {
            put(self.ram(), NEXT, 0xff);
            put(self.ram(), NEXT + 2, LIST);
            self.registers[13] = 0xff0000 | thing as u32;
            let routine = self.ram().u32(thing + TURN) & 0xff_ffff;
            let drawn = self.call(routine, true);
            if !self.sound() {
                return None;
            }
            let ram = self.ram();
            for i in (0..32).step_by(2) {
                let to = ram.u16(COPIES + COPY_TO + i);
                if to != 0 {
                    copies.insert(to >> 5, ram.u8(COPIES + COPY_BANK + i) << 16 | ram.u16(COPIES + i));
                }
                put(ram, COPIES + COPY_TO + i, 0);
            }
            if drawn {
                return Some(self.stance(rom, thing, [x, y], &copies));
            }
            if ram.u16(thing + TYPE) != kind {
                return None;
            }
        }
        None
    }

    fn stance(&mut self, rom: &[u8], thing: i32, [x, y]: [i32; 2], copies: &HashMap<i32, i32>) -> Stance {
        let ram = &*self.ram();
        let entry = ram.u16(thing + ENTRY);
        let tiles = copies.get(&(entry & 0x7ff)).map(|&source| (source, entry & 0x7ff));
        let read = |at: i32| {
            let byte = if at >= 0xff0000 { Some(ram.u8(at & 0xffff)) } else { rom.get(at as usize).map(|&b| i32::from(b)) };
            byte.unwrap_or(0xff)
        };
        let place = [ram.s16(thing + X) - x, ram.s16(thing + Y) - y];
        let mut stance = Stance { pieces: Vec::new(), tiles };
        let pictures = (ram.u32(thing + PICTURES) & 0xff_ffff) as i32;
        pieces(read, pictures, ram.u8(thing + PICTURE), place, entry, |piece| stance.pieces.push(piece));
        stance
    }
}
