// SPDX-License-Identifier: GPL-3.0-only
//! What still sleeps in a level. The cartridge has a list of each level's things, by their place across, and work RAM one
//! long for each: 0 while it sleeps, the thing's place while it is awake, -1 when it was got or beaten. The game wakes a
//! thing 64 pixels left or right of the picture, or 32 above or below it. A bigger picture shows more than that, so each is
//! made here first, on a second processor and a copy of work RAM, by the game's own routines. It stands in its first frame
//! until the game wakes it. Its tiles are kept in a bank of our own. The console's memory is not touched.

use crate::map::{CAMERA_X, CAMERA_Y};
use crate::sprites::{ENTRIES, FIRST, FRAME, LAST_THING, LIST, LIVE, NEXT_FRAME, SCREEN_X, SCREEN_Y};
use crate::sprites::{THINGS, THINGS_END, THING_SIZE, TYPE, X, Y};
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{Bank, Sprite};

/// The level's list in the cartridge: type, across, down; type 0 ends it.
const PLACES: i32 = 0x2dbc;
const STATES: i32 = 0x0d76;
const GONE: u32 = 0xffff_ffff;
/// Asleep, but touched before: a flag that has been passed. And the same, awake.
const PASSED: u32 = 0xffff_fffe;
const PASSED_AWAKE: u32 = 0xffff_fffd;
const MOST: i32 = 500;
/// The frame of a thing that is awake but not shown yet: it has no pieces.
const NO_FRAME: u32 = 0xe1ae;
/// Makes a thing of a type at a place; sends a frame's tiles; lists a thing's pieces with their tiles; lists their places.
const MAKE: u32 = 0xe55a;
const DRAW_NEW: u32 = 0xdce6;
const SHOW_NEW: u32 = 0xde70;
const SHOW: u32 = 0xdfc8;
/// Round things of one 16-pixel piece: they share tiles that are always in video memory.
pub const ORB: i32 = 0x22;
pub const ORBS_END: i32 = 0x81;
/// Which entries of the list and which tiles are taken.
const TAKEN: [(i32, usize); 2] = [(0x3148, 80), (0x3306, 128)];
/// Tiles of things on their way to the chip, and the tile they are for.
const TILES: i32 = 0x4000;
const FIRST_TILE: i32 = 0x600;
const LAST_TILE: i32 = 0x780;
const STACK: i32 = 0xfff0;
const STEPS: usize = 40000;
/// Making one takes a while: this many in one frame.
const AT_ONCE: u32 = 2;

/// Something of the level's list that is still in the level.
pub struct Listed {
    pub kind: i32,
    pub x: i32,
    pub y: i32,
    pub passed: bool,
    /// Where in work RAM it is while it is awake.
    pub thing: Option<i32>,
    /// Its number in the list.
    pub n: i32,
}

/// Goes through all that is still in this level.
pub fn everything(ram: &[u8], rom: &[u8], mut give: impl FnMut(Listed)) {
    let list = ram.u32(PLACES) as usize;
    if list == 0 || list + MOST as usize * 6 > rom.len() {
        return;
    }
    let list = list as i32;
    for n in 0..MOST {
        let kind = rom.u16(list + n * 6);
        if kind == 0 {
            return;
        }
        let state = ram.u32(STATES + n * 4);
        if state == GONE {
            continue;
        }
        let awake = (0xff0000 | THINGS as u32..0xff0000 | THINGS_END as u32).contains(&state);
        give(Listed {
            kind,
            x: rom.u16(list + n * 6 + 2),
            y: rom.u16(list + n * 6 + 4),
            passed: state == PASSED || state == PASSED_AWAKE,
            thing: awake.then_some((state & 0xffff) as i32),
            n,
        });
    }
}

/// A thing as it is made: pieces with places counted from the thing's. A piece with tiles of its own names them from the
/// first of `tiles`, which are those of the frame `frame`.
struct Stance {
    pieces: Vec<Sprite>,
    frame: u32,
    tiles: Vec<u8>,
}

#[derive(Default)]
pub struct Resting {
    twin: Option<Twin>,
    registers: [u32; 16],
    /// By number in the list and whether it was passed.
    seen: HashMap<(i32, bool), Option<Stance>>,
}

fn put(ram: &mut [u8], at: i32, word: i32) {
    ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
}

impl Resting {
    pub fn forget(&mut self) {
        self.seen.clear();
    }

    /// Adds the pieces of what sleeps between the two corners, with places in the level.
    pub fn draw(&mut self, rom: &[u8], ram: &[u8], [left, top, right, bottom]: [i32; 4], bank: &mut Bank, out: &mut Vec<Sprite>) {
        let mut made = 0;
        everything(ram, rom, |listed| {
            let Listed { kind, mut x, mut y, passed, thing, n } = listed;
            if let Some(thing) = thing {
                // Awake, but the game shows it only from its next turn on.
                if ram.u32(thing + FRAME) != NO_FRAME || ram.u16(thing + TYPE) != kind {
                    return;
                }
                (x, y) = (ram.s16(thing + X), ram.s16(thing + Y));
            } else if passed && ram.u32(STATES + n * 4) == PASSED_AWAKE {
                return;
            }
            if x < left || x > right || y < top || y > bottom {
                return;
            }
            if !self.seen.contains_key(&(n, passed)) {
                if made >= AT_ONCE {
                    return;
                }
                made += 1;
                let stance = self.make(rom, ram, kind, [x, y], passed);
                self.seen.insert((n, passed), stance);
            }
            let Some(Some(stance)) = self.seen.get(&(n, passed)) else { return };
            let first = if stance.tiles.is_empty() { None } else { bank.place(stance.frame, || Some(stance.tiles.clone())) };
            out.extend(stance.pieces.iter().filter_map(|&piece| {
                let attr = if piece.bank { piece.attr & 0xf800 | ((piece.attr & 0x7ff) + first?) & 0x7ff } else { piece.attr };
                Some(Sprite { x: x + piece.x, y: y + piece.y, attr, ..piece })
            }));
        });
    }

    /// Runs a routine of the game to its end, with these words as what it is given.
    fn call(&mut self, pc: u32, given: &[i32]) -> bool {
        let Some(twin) = &mut self.twin else { return false };
        let ram = &mut twin.ram_mut()[..];
        ram[(STACK - 4) as usize..STACK as usize].fill(0);
        for (i, &v) in (0..).zip(given) {
            put(ram, STACK + i * 2, v);
        }
        self.registers[15] = 0xff0000 | (STACK - 4) as u32;
        twin.start(pc, self.registers);
        let done = twin.run(0, STEPS, |_, _| {});
        self.registers = twin.cpu.r;
        done
    }

    /// The stance of a thing of this kind woken at a place; None when it shows nothing.
    fn make(&mut self, rom: &[u8], live: &[u8], kind: i32, [x, y]: [i32; 2], passed: bool) -> Option<Stance> {
        let twin = self.twin.get_or_insert_with(|| Twin::new(rom.to_vec()));
        let ram = &mut twin.ram_mut()[..];
        ram.copy_from_slice(live);
        ram[(THINGS + THING_SIZE) as usize..THINGS_END as usize].fill(0);
        for (at, long) in TAKEN {
            ram[at as usize..][..long].fill(0);
        }
        ram[LIST as usize..][..ENTRIES * 8].fill(0);
        // In the middle of the picture, so that no piece is put away for being outside it.
        put(ram, CAMERA_X, x - 160);
        put(ram, CAMERA_Y, y - 112);
        put(ram, LAST_THING, 0xff);
        put(ram, LAST_THING + 2, THINGS);
        let made = self.call(MAKE, &[kind, x, y]);
        let stance = if made { self.shown(rom, kind, passed) } else { None };
        // A routine that did not end, or wanted more than the copies hold, leaves them in no state to be used again.
        if !made || self.twin.as_ref().is_some_and(|t| t.strayed() || t.cpu.pc != 0) {
            self.twin = None;
            return None;
        }
        stance
    }

    fn shown(&mut self, rom: &[u8], kind: i32, passed: bool) -> Option<Stance> {
        let ram = &self.twin.as_ref()?.ram()[..];
        let thing = (THINGS + THING_SIZE..THINGS_END).step_by(THING_SIZE as usize).find(|&at| ram.u8(at) & LIVE != 0)?;
        // A flag that has been passed shows the frame after its first.
        let frame = ram.u32(thing + NEXT_FRAME).wrapping_add(if passed { 0x1a } else { 0 });
        let (high, low) = ((frame >> 16) as i32, frame as i32 & 0xffff);
        if (ORB..=ORBS_END).contains(&kind) {
            // Making one can move it aside after its place on the screen is set.
            let ram = &mut self.twin.as_mut()?.ram_mut()[..];
            put(ram, thing + SCREEN_X, ram.u16(thing + X) - ram.u16(CAMERA_X));
            put(ram, thing + SCREEN_Y, ram.u16(thing + Y) - ram.u16(CAMERA_Y));
        } else {
            let ram = &mut self.twin.as_mut()?.ram_mut()[..];
            put(ram, thing + FRAME, high);
            put(ram, thing + FRAME + 2, low);
            if passed && !self.call(DRAW_NEW, &[0xff, thing, high, low]) {
                return None;
            }
            if !self.call(SHOW_NEW, &[0xff, thing]) {
                return None;
            }
        }
        if !self.call(SHOW, &[0xff, thing]) {
            return None;
        }
        let ram = &self.twin.as_ref()?.ram()[..];
        let first = ram.u16(thing + FIRST);
        let count = rom.u16(frame as i32 + 0x0a);
        let mut stance = Stance { pieces: Vec::new(), frame, tiles: Vec::new() };
        for n in first..(first + count).min(ENTRIES as i32) {
            let at = LIST + n * 8;
            if ram.u16(at) == 0 {
                continue;
            }
            let size = ram.u8(at + 2);
            let entry = ram.u16(at + 4);
            let tile = entry & 0x7ff;
            let mut piece = Sprite {
                x: ram.s16(at + 6) - 128 - 160,
                y: ram.s16(at) - 128 - 112,
                size,
                attr: entry,
                bank: false,
            };
            if (FIRST_TILE..LAST_TILE).contains(&tile) {
                let long = ((size & 3) + 1) * (((size >> 2) & 3) + 1);
                // One frame's pieces stand one after the other.
                let to = (n - first) * long;
                stance.tiles.resize(stance.tiles.len().max(((count * long) * 32) as usize), 0);
                let from = (TILES + (tile - FIRST_TILE) * 32) as usize;
                stance.tiles.get_mut((to * 32) as usize..)?.get_mut(..(long * 32) as usize)?.copy_from_slice(ram.get(from..)?.get(..(long * 32) as usize)?);
                (piece.attr, piece.bank) = (entry & 0xf800 | to, true);
            }
            stance.pieces.push(piece);
        }
        Some(stance)
    }
}
