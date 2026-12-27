// SPDX-License-Identifier: GPL-3.0-only
//! What stands past the edges of the console's picture. The game makes a thing when its column of the level's map comes
//! up at the picture's edge, by a list with a kind for every block; and it leaves out every piece of a thing that starts
//! past the right edge. Both are added here: the pieces left out, by the game's own figures, and the things still
//! waiting, standing where they will be made. For those the game's own maker, its first pose and its fall to the ground
//! run on a copy of the memory.

use crate::memory::*;
use shared::twin::Twin;
use shared::Bytes;
use std::collections::HashMap;
use widescreen::{Bank, Sprite};

/// A byte a block of the table: the kind of thing waiting there.
const WAITING: i32 = 0xd147;
/// Every record: RoboCop's two first, then the level's things.
const RECORDS: i32 = 0x009e;
const COUNT: i32 = 35;
const END: i32 = RECORDS + COUNT * THING_SIZE;
const ROBOCOP_X: i32 = 0x0062;
/// The picture shakes by this.
const SHAKE: i32 = 0xf08a;
/// The makers' addresses, four bytes a kind; the turn that picks a thing's picture; the fall to the ground.
const MAKERS: i32 = 0x186a88;
const POSES: u32 = 0x184f8c;
const FALLS: u32 = 0x185e96;
/// The least and most the game's writer takes, across and down, counted as the chip does.
const ACROSS: i32 = 0x1bf;
const DOWN: i32 = 0x15f;
const BIAS: i32 = 128;
const MOST: usize = 400;
/// Turns a waiting thing gets to reach the ground, three pixels each.
const FALL: usize = 24;
const STEPS: usize = 60_000;

/// A waiting thing as it will first stand: its picture, place, look and side.
#[derive(Clone, Copy)]
struct Still {
    frame: i32,
    x: i32,
    y: i32,
    look: i32,
    left: bool,
}

/// Runs one of the game's routines on the copies, with the registers as they are; false when it wants more than memory,
/// or does not end.
fn run(twin: &mut Twin, at: u32) -> bool {
    let mut r = twin.cpu.r;
    r[15] = 0xffff_7ff8;
    // It returns to 0, where the run ends.
    twin.ram_mut()[0x7ff8..0x7ffc].fill(0);
    twin.start(at, r);
    twin.run(0, STEPS, |_, _| {}) && !twin.strayed()
}

fn put(ram: &mut [u8], at: usize, value: i32) {
    ram[at..at + 2].copy_from_slice(&(value as u16).to_be_bytes());
}

/// The thing of `kind` waiting at a block, or None when there is nothing to see.
fn still(twin: &mut Twin, ram: &[u8], kind: i32, column: i32, row: i32) -> Option<Still> {
    let maker = twin.rom().u32(MAKERS + kind * 4);
    if !(0x186000..=0x18a000).contains(&maker) {
        return None;
    }
    let own = twin.ram_mut();
    own.copy_from_slice(ram);
    for i in 0..COUNT {
        own[(RECORDS + i * THING_SIZE) as usize] = 0;
    }
    // The tiles' places in video memory are all free, no sound is asked for, nothing is paused.
    own[0xf14a..0xf198].fill(0);
    (own[0xf1bf], own[0xf1e7]) = (0, 0);
    put(own, 0x0012, column * 16);
    put(own, 0x0014, row * 16);
    put(own, 0xf1e0, 0xfff0);
    put(own, 0xf1e2, 0xf0);
    twin.cpu.r = [0; 16];
    twin.cpu.r[8] = 0xff_0000 + LAYOUT as u32;
    twin.cpu.r[10] = 0xff_0000 + WAITING as u32;
    twin.cpu.r[2] = (ram.u16(LAYOUT + row * ram.u16(ROW_BYTES) + column * 2) >> 1) as u32;
    twin.cpu.r[3] = kind as u32;
    if !run(twin, maker) {
        return None;
    }
    let at = (THINGS..END).step_by(THING_SIZE as usize).find(|&at| twin.ram()[at as usize] != 0)?;
    twin.ram_mut()[TURN as usize] = 1;
    if !run(twin, POSES) || twin.ram()[at as usize] == 0 {
        return None;
    }
    if twin.ram().u8(at + 6) & 1 != 0 {
        for _ in 0..FALL {
            let y = twin.ram().u16(at + 4);
            if !run(twin, FALLS) {
                return None;
            }
            if twin.ram().u16(at + 4) <= y {
                break;
            }
        }
    }
    let (own, size) = (twin.ram(), twin.rom().len());
    let frame = own.u32(at + 0x14) as usize;
    // Bit 3: a thing of the picture, not of the level. Bit 5: not shown.
    if frame < 0x200 || frame >= size || own.u8(at + 6) & 8 != 0 || own.u8(at + 7) & 0x20 != 0 {
        return None;
    }
    let (x, y, look) = (own.u16(at + 2), own.u16(at + 4), own.u16(at + 0x1e));
    Some(Still { frame: frame as i32, x, y, look, left: own.u8(at + 9) != 0 })
}

/// The pieces of one picture, as the game's writer places them. `waiting`: none of them is in its list, and their tiles
/// are in the bank.
fn pieces(out: &mut Vec<Sprite>, rom: &[u8], frame: i32, [x, y]: [i32; 2], left: bool, mut tile: i32, waiting: bool) {
    let count = rom.u16(frame) + 1;
    if count > 64 {
        return;
    }
    for p in (frame + 8..).step_by(12).take(count as usize) {
        let shape = rom.u16(p);
        let across = if left { (-rom.u8(p + 2) - rom.u8(shape + 8)) & 0xff } else { rom.u8(p + 2) };
        let at_x = across + x;
        let at_y = rom.u8(p + 3) + y - 0x100;
        let attr = (tile & 0x7fff) | if left { 0x0800 } else { 0 };
        tile += rom.u16(p + 10);
        let taken = !waiting && (0..ACROSS).contains(&at_x) && (0..DOWN).contains(&at_y);
        if taken || !(96..DOWN).contains(&at_y) || at_x.abs() > 1000 || out.len() >= MOST {
            continue;
        }
        let (x, y) = (at_x - BIAS, at_y - BIAS);
        out.push(Sprite { x, y, size: rom.u8(shape + 6), attr, bank: waiting });
    }
}

/// A picture's tiles, by the sendings the game would make of them.
fn tiles(rom: &[u8], frame: i32) -> Option<Vec<u8>> {
    let count = (rom.u16(frame) + 1).min(64) as usize;
    let mut all = Vec::new();
    for p in (frame + 8..).step_by(12).take(count) {
        // The sending as the chip takes it: bytes 5, 7 and 9 are the source's.
        let from = ((rom.u8(p + 9) & 0x7f) << 17 | rom.u8(p + 7) << 9 | rom.u8(p + 5) << 1) as usize;
        all.extend_from_slice(rom.get(from..from + rom.u16(p + 10) as usize * 32)?);
    }
    Some(all)
}

#[derive(Default)]
pub struct Sprites {
    stills: HashMap<(i32, i32, i32, bool), Option<Still>>,
    /// The level they belong to.
    level: (i32, u32),
}

impl Sprites {
    /// The sides' things for the picture about to be shown, which reaches `sides` pixels past the console's.
    pub fn gather(&mut self, twin: &mut Twin, ram: &[u8], sides: [i32; 2], bank: &mut Bank, out: &mut Vec<Sprite>) {
        live(out, twin.rom(), ram);
        self.waiting(twin, ram, sides, bank, out);
    }

    fn waiting(&mut self, twin: &mut Twin, ram: &[u8], [left, right]: [i32; 2], bank: &mut Bank, out: &mut Vec<Sprite>) {
        let level = (ram.u8(LEVEL), ram.u32(BLOCKS));
        if level != self.level {
            self.level = level;
            self.stills.clear();
        }
        let (camera_x, camera_y) = (ram.u16(CAMERA_X), ram.u16(CAMERA_Y));
        let across = ram.u16(ROW_BYTES) >> 1;
        let seen = ram.u16(ROBOCOP_X);
        let columns = ((camera_x - left) >> 4).max(0)..((camera_x + 400 + right) >> 4).min(across);
        let first = ((camera_y >> 4) - 1).max(0);
        for row in first..ram.u16(ROWS).min(first + 18) {
            for column in columns.clone() {
                let block = ram.u16(LAYOUT + row * across * 2 + column * 2) >> 1;
                let kind = if WAITING + block < 0x10000 { ram.u8(WAITING + block) } else { 0 };
                if kind == 0 {
                    continue;
                }
                // Some turn to the side RoboCop is on.
                let key = (row, column, kind, seen < column * 16);
                let found = *self.stills.entry(key).or_insert_with(|| still(twin, ram, kind, column, row));
                let Some(s) = found else { continue };
                let Some(tile) = bank.place(s.frame as u32, || tiles(twin.rom(), s.frame)) else { continue };
                let at = [s.x - camera_x, s.y - camera_y];
                pieces(out, twin.rom(), s.frame, at, s.left, (s.look & 0xe000) | tile, true);
            }
        }
    }
}

/// The pieces of the game's own things that its writer leaves out past the right edge.
fn live(out: &mut Vec<Sprite>, rom: &[u8], ram: &[u8]) {
    let camera_x = ram.u16(CAMERA_X);
    let camera_y = ram.u16(CAMERA_Y) + ram.u16(SHAKE);
    for at in (RECORDS..END).step_by(THING_SIZE as usize) {
        let frame = ram.u32(at + 0x14) as usize;
        if ram.u8(at) == 0 || frame == 0 || frame >= rom.len() || ram.u8(at + 7) & 0x20 != 0 || ram.u8(at + 6) & 8 != 0 {
            continue;
        }
        let frame = frame as i32;
        let fixed = ram.u8(at + 0x42) & 0x80 != 0;
        let loaded = ram.u32(at + 0x2e);
        // Its tiles are not in video memory yet.
        if !fixed && loaded == 0 {
            continue;
        }
        let tile = match fixed {
            true => rom.u16(frame + 4) | ram.u16(at + 0x1e),
            false => ((loaded & 0xffff) >> 5) as i32 + ram.u16(at + 0x1e),
        };
        let place = [ram.u16(at + 2) - camera_x, ram.u16(at + 4) - camera_y];
        pieces(out, rom, frame, place, ram.u8(at + 9) != 0, tile, false);
    }
}
