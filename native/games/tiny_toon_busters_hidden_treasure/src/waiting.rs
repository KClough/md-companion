// SPDX-License-Identifier: GPL-3.0-only
//! Things of the round that the game has not made yet, shown as they first look. The game makes a thing when the camera comes
//! near ($14524), and marks its placement as taken; that mark ends the still picture.
//!
//! What a thing looks like is found by running the game's own routines for it ($E97C and $112CE) on copies of the cartridge
//! and of work RAM.

use crate::pieces::frame_at;
use crate::wideview::{cell_entry, ROUND, SCREEN_HEIGHT, SCREEN_WIDTH};
use shared::twin::Twin;
use shared::Bytes;
use widescreen::Sprite;

/// For each round the offset of its things from here, a word. There the first word skips an index by camera places ($143A6).
const PLACEMENTS: i32 = 0x2b3cc;
const ROUNDS_WITH_THINGS: i32 = 40;
/// The camera of the picture being built ($AED4), a frame before the chip scrolls to it.
const NEXT_CAMERA_X: i32 = 0xbcbe;
const NEXT_CAMERA_Y: i32 = 0xbcc2;
/// A byte for each placement; bit 0: taken.
const TAKEN: i32 = 0xba8d;

/// The objects: Buster, two pools of 64 bytes each, and the end of the second.
const OBJECTS: i32 = 0xa000;
const FIRST_POOL: i32 = 0x200;
const SECOND_POOL: i32 = 0x800;
const POOLS_END: i32 = 0xfc0;
/// Where a thing stands on the copies, counted as the chip does.
const AT: (i32, i32) = (320, 240);
/// Instructions, and turns of all objects, after which a thing is given up.
const STEPS: usize = 8192;
const TURNS: usize = 8;

/// A frame of an object, from the place of the thing it belongs to.
struct Part {
    frame: i32,
    attr: i32,
    dx: i32,
    dy: i32,
}

struct Thing {
    x: i32,
    y: i32,
    kind: i32,
    /// None until it was looked for.
    parts: Option<Vec<Part>>,
}

fn things(rom: &[u8], round: i32) -> Vec<Thing> {
    if !(0..ROUNDS_WITH_THINGS).contains(&round) {
        return Vec::new();
    }
    let index = PLACEMENTS + rom.u16(PLACEMENTS + 2 * round);
    let first = index + rom.u16(index);
    let all = (0..511).map(|n| first + n * 6).take_while(|&at| at + 6 <= rom.len() as i32 && rom.u16(at) != 0xffff);
    all.map(|at| Thing { x: rom.u16(at), y: rom.u16(at + 2), kind: rom.u16(at + 4), parts: None }).collect()
}

fn put(ram: &mut [u8], at: i32, word: i32) {
    ram[at as usize..][..2].copy_from_slice(&(word as u16).to_be_bytes());
}

/// Lets the object at offset `slot` take its turn. Returns where the turn ends.
fn begin(twin: &mut Twin, slot: i32) -> u32 {
    let second = slot >= SECOND_POOL;
    let r = &mut twin.cpu.r;
    r[7] = slot as u32;
    (r[12], r[13]) = if second { (POOLS_END as u32, 0x11348) } else { (SECOND_POOL as u32, 0xe9c0) };
    r[15] = 0xffff_ff00;
    let (from, to) = if second { (0x112ce, 0x112ea) } else { (0xe97c, 0xe99a) };
    twin.cpu.pc = from;
    to
}

/// The first object from `slot` on, before `end`, that has a routine.
fn next(ram: &[u8], slot: i32, end: i32) -> i32 {
    (slot..end).step_by(64).find(|at| ram.u16(OBJECTS + at + 0x24) != 0).unwrap_or(end)
}

/// The first frames of a thing and of what it makes. None when it shows nothing, or its routine wants more of the console.
fn first_look(twin: &mut Twin, live: &[u8], thing: &Thing, number: i32) -> Option<Vec<Part>> {
    let &Thing { x, y, kind, .. } = thing;
    // $14534: bit 12 chooses the pool.
    let slot = if kind & 0x1000 != 0 { SECOND_POOL } else { FIRST_POOL };
    let object = OBJECTS + slot;
    let camera = ((x & 0xfff0) - (AT.0 - 128), (y & 0xfff0) - (AT.1 - 128));
    let ram = &mut twin.ram_mut()[..];
    ram.fill(0);
    ram[0xc000..0xc800].copy_from_slice(&live[0xc000..0xc800]);
    put(ram, 0xf700, camera.0);
    put(ram, 0xf708, camera.1);
    put(ram, ROUND, live.u16(ROUND));
    // A platform that comes and goes waits for one of two switches ($13E7A, $13E84).
    let timed = kind & 0x10ff == 0x1069;
    if timed {
        ram[if kind & 0x100 != 0 { 0xbcdf } else { 0xbcd1 }] = 1;
    }
    // Some things look where Buster is. $10848 and $106C6 start one that crosses the picture when he is on its row; $F7FE
    // wants him at most 64 pixels away, $14036 at least 256 above.
    let buster = match kind {
        0x41 => (AT.0 - 32, AT.1 + 48),
        0x43 => (0, AT.1),
        0x186d => (0, AT.1 - 256),
        _ if kind & 0x10ff == 0x1b => (AT.0 - 64, 0),
        _ => (0, 0),
    };
    put(ram, OBJECTS + 2, buster.0);
    put(ram, OBJECTS + 6, buster.1);
    put(ram, object + 2, AT.0);
    put(ram, object + 6, AT.1);
    put(ram, object + 0x12, 3);
    put(ram, object + 0x1a, (kind >> 1) & 0x7f80);
    put(ram, object + 0x24, (kind & 255) * 2);
    put(ram, object + 0x28, number);
    // How far it may be from the camera's middle.
    put(ram, object + 0x2c, 512 + 32 * (x & 15));
    put(ram, object + 0x2e, 416 + 32 * (y & 15));
    let mut r = [0; 16];
    r[14] = 0xffff_0000 | OBJECTS as u32;
    twin.start(0, r);

    let mut parts = Vec::new();
    let (mut current, mut turns, mut tile) = (slot, 0, 0);
    let mut end = begin(twin, current);
    for _ in 0..STEPS {
        if twin.strayed() || twin.cpu.halted {
            return None;
        }
        let ram = &twin.ram()[..];
        if twin.cpu.pc == end {
            let at = OBJECTS + current;
            if ram.u16(at) != 0 && ram.u16(at + 0x24) != 0 {
                let dx = if kind == 0x43 { 0 } else { ram.s16(at + 2) - AT.0 };
                parts.push(Part { frame: ram.u16(at), attr: ram.u16(at + 0x12), dx, dy: ram.s16(at + 6) - AT.1 });
            }
            // What the thing made in a later place has its turn too ($E716).
            current = next(ram, current + 64, POOLS_END);
            if current >= POOLS_END {
                if !parts.is_empty() {
                    return Some(parts);
                }
                turns += 1;
                if turns >= TURNS || ram.u16(object + 0x24) == 0 {
                    return None;
                }
                // In an earlier place ($E094) it has it only now.
                current = next(ram, FIRST_POOL, slot);
                if timed {
                    // The part of its time in which it is seen ($13EB6).
                    let clock = (0x55 - ram.u16(object + 0x30)) & 255;
                    put(&mut twin.ram_mut()[..], 0xbccc, clock);
                }
            }
            end = begin(twin, current);
            continue;
        }
        let place = |r: u32, camera: i32| ((r as i32 >> 16) + camera - 128) >> 3;
        match twin.cpu.pc {
            // It reads the ground under a place from plane A: here from the round's whole layout.
            0x87dc => tile = cell_entry(twin.rom(), live, place(twin.cpu.r[1], camera.0), place(twin.cpu.r[0], camera.1)),
            0x8812 => {
                let cpu = &mut twin.cpu;
                cpu.r[2] = cpu.r[2] & 0xffff_0000 | tile as u32;
                (cpu.n, cpu.z) = (tile as u32 >> 15, (tile == 0) as u32);
                cpu.pc = 0x8818;
                continue;
            }
            // Asks for a sound: on to the end of that routine.
            0x4a0 => twin.cpu.pc = 0x4be,
            _ => {}
        }
        twin.step();
    }
    None
}

#[derive(Default)]
pub struct Waiting {
    twin: Option<Twin>,
    round: Option<i32>,
    things: Vec<Thing>,
}

impl Waiting {
    pub fn power_on(&mut self, rom: &[u8]) {
        *self = Waiting { twin: Some(Twin::new(rom.to_vec())), ..Waiting::default() };
    }

    /// Adds the sprites of the things in a picture of this size round the console's.
    pub fn add(&mut self, rom: &[u8], ram: &[u8], (width, height): (i32, i32), out: &mut Vec<Sprite>) {
        let Some(twin) = &mut self.twin else { return };
        let round = ram.u16(ROUND);
        if self.round.replace(round) != Some(round) {
            self.things = things(rom, round);
        }
        let camera = (ram.u16(NEXT_CAMERA_X), ram.u16(NEXT_CAMERA_Y));
        let (left, top) = (-((width - SCREEN_WIDTH) >> 1), -((height - SCREEN_HEIGHT) >> 1));
        for (n, thing) in (0..).zip(&mut self.things) {
            if ram.u8(TAKEN + n) & 1 != 0 {
                continue;
            }
            let (x, y) = ((thing.x & 0xfff0) - camera.0, (thing.y & 0xfff0) - camera.1);
            let (wide, tall) = (128 + 16 * (thing.x & 15), 128 + 16 * (thing.y & 15));
            if !(left - wide..left + width + wide).contains(&x) || !(top - tall..top + height + tall).contains(&y) {
                continue;
            }
            if thing.parts.is_none() {
                thing.parts = Some(first_look(twin, ram, thing, n).unwrap_or_default());
            }
            for part in thing.parts.iter().flatten() {
                frame_at(rom, part.frame, part.attr, x + part.dx, y + part.dy, out);
            }
        }
    }
}
